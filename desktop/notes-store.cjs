'use strict';
// 随心记（跨学科笔记）主进程存储与桥接。
// 数据结构保存于 <dataDir>/notes/notes.json，图片附件按笔记分目录存放：
//   <dataDir>/notes/attachments/<noteId>/<attachmentId>.<ext>
// 全部写入使用串行队列 + 临时文件改名，保证 notes.json 不会出现半截快照。
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { TextDecoder } = require('node:util');
const { isInside, validRoute } = require('./paths.cjs');
const { createImportConfirmation } = require('./import-confirmation.cjs');

const SCHEMA_VERSION = 1;
const STORE_FORMAT = 'study-tools/notes';
const EXPORT_FORMAT = 'study-tools/notes-export';
const MAX_NOTES = 5000;
const MAX_TITLE_CHARS = 200;
const MAX_BODY_CHARS = 200000;
// 每个 UTF-16 字符最多对应 3 个 UTF-8 字节，另留文件头 BOM 的空间。
const MAX_MARKDOWN_BYTES = MAX_BODY_CHARS * 3 + 3;
const MAX_TAG_COUNT = 12;
const MAX_TAG_CHARS = 40;
const MAX_ATTACHMENTS_PER_NOTE = 24;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const MAX_IMPORT_BYTES = 200 * 1024 * 1024;
const IMAGE_EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif',
  'image/webp': 'webp', 'image/bmp': 'bmp', 'image/svg+xml': 'svg',
};
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{3,63}$/;
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const nowIso = () => new Date().toISOString();
const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${randomBytes(5).toString('hex')}`;

function safeText(value, max, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const text = value.replace(/[\x00\r]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return text.length > max ? text.slice(0, max) : text;
}

function safeBody(value) {
  // 正文保留原始空白与 CRLF；已有保存及 JSON 备份仍沿用字符上限。
  return typeof value === 'string' ? value.slice(0, MAX_BODY_CHARS) : '';
}

function readMarkdown(file) {
  const descriptor = fs.openSync(file, 'r');
  let bytes;
  try {
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile()) throw new Error('请选择 Markdown 文件');
    if (stat.size > MAX_MARKDOWN_BYTES) throw new Error('Markdown 文件超过读取字节上限（600003 字节），无法导入');
    // 多读一个字节检测读取期间增长的文件，避免只依赖选择时的文件大小。
    const buffer = Buffer.alloc(MAX_MARKDOWN_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const count = fs.readSync(descriptor, buffer, size, buffer.length - size, null);
      if (!count) break;
      size += count;
    }
    if (size > MAX_MARKDOWN_BYTES) throw new Error('Markdown 文件超过读取字节上限（600003 字节），无法导入');
    bytes = buffer.subarray(0, size);
  } finally { fs.closeSync(descriptor); }
  let body;
  try { body = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error('Markdown 文件不是有效的 UTF-8 编码，请转换为 UTF-8 后重试'); }
  if (body.length > MAX_BODY_CHARS) throw new Error('Markdown 正文超过 200000 字符上限，无法导入');
  if (!body.trim()) throw new Error('Markdown 文件内容为空');
  return { body, size: bytes.length };
}

function markdownTitle(body, file) {
  let fence = null;
  let previous = '';
  for (const line of body.split(/\r\n|\n|\r/)) {
    if (fence) {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (closing && closing[1][0] === fence[0] && closing[1].length >= fence.length) fence = null;
      previous = '';
      continue;
    }
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (opening && (opening[1][0] !== '`' || !opening[2].includes('`'))) {
      fence = opening[1];
      previous = '';
      continue;
    }
    const heading = /^ {0,3}#[ \t]+(.+?)\s*$/.exec(line);
    if (heading) {
      const title = safeText(heading[1].replace(/[ \t]+#+[ \t]*$/, ''), MAX_TITLE_CHARS);
      if (title) return title;
    }
    if (/^ {0,3}=+[ \t]*$/.test(line) && previous) return safeText(previous, MAX_TITLE_CHARS);
    previous = /^ {0,3}\S/.test(line) ? line.trim() : '';
  }
  return safeText(path.basename(file, path.extname(file)), MAX_TITLE_CHARS) || '未命名笔记';
}

function sanitizeTags(value) {
  if (!Array.isArray(value)) return [];
  const tags = [];
  for (const raw of value.slice(0, MAX_TAG_COUNT)) {
    if (typeof raw !== 'string') continue;
    const tag = raw.replace(/^#/, '').replace(/[\x00\s#]/g, '').slice(0, MAX_TAG_CHARS).toLowerCase();
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return tags.slice(0, MAX_TAG_COUNT);
}

function sanitizeLink(value, knownModuleIds) {
  if (!value || typeof value !== 'object') return null;
  if (typeof value.moduleId !== 'string' || !knownModuleIds.includes(value.moduleId)) return null;
  const route = value.route === undefined || value.route === null ? undefined : String(value.route);
  if (route !== undefined && !validRoute(route)) return null;
  return {
    moduleId: value.moduleId,
    ...(route !== undefined ? { route } : {}),
    label: safeText(value.label, 80) || '已关联的学习内容',
    ...(typeof value.resource === 'string' && value.resource.trim()
      ? { resource: safeText(value.resource, 120) } : {}),
  };
}

function decodeAttachmentData(entry) {
  if (!entry || typeof entry !== 'object') throw new Error('附件数据无效');
  let { mime, dataBase64 } = entry;
  if (typeof dataBase64 !== 'string' || !dataBase64) throw new Error('附件内容为空');
  const dataUrl = /^data:([^;,]+);base64,(.+)$/s.exec(dataBase64);
  if (dataUrl) { mime = mime || dataUrl[1]; dataBase64 = dataUrl[2]; }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)) throw new Error('附件不是有效的 base64 数据');
  const bytes = Buffer.from(dataBase64, 'base64');
  if (bytes.length === 0) throw new Error('附件内容为空');
  if (bytes.length > MAX_ATTACHMENT_BYTES) throw new Error('单张图片不能超过 8 MB');
  mime = IMAGE_EXT[mime] ? mime : (dataUrl?.[1] && IMAGE_EXT[dataUrl[1]] ? dataUrl[1] : null);
  if (!mime) throw new Error('仅支持 png / jpg / gif / webp / bmp / svg 图片');
  const name = safeText(String(entry.name || '图片').split(/[\\/]/).pop(), 80, '图片').replace(/[<>:"|?*]/g, '') || '图片';
  return { mime, name, bytes, ext: IMAGE_EXT[mime] };
}

function sanitizeStoredNote(note) {
  // 只用于对外返回与导入时的形状校验，不改变磁盘内容。
  return {
    id: note.id, title: note.title, body: note.body, tags: [...note.tags], subject: note.subject,
    link: note.link ? { ...note.link } : null,
    attachments: note.attachments.map((file) => ({ ...file })),
    createdAt: note.createdAt, updatedAt: note.updatedAt, deletedAt: note.deletedAt ?? null,
  };
}

function createNotesStore({ dataDir, moduleIds = [] }) {
  const directory = path.resolve(dataDir);
  const knownModuleIdList = moduleIds.map(String);
  const attachmentsRoot = path.join(directory, 'attachments');
  const storeFile = path.join(directory, 'notes.json');
  // 串行化所有写操作，避免并发快照互相覆盖。
  let queue = Promise.resolve();
  const enqueue = (operation) => {
    const run = () => operation();
    queue = queue.then(run, run);
    return queue;
  };
  function cleanupStatus(store, noteId = null) {
    const pending = Array.isArray(store.pendingCleanup) ? store.pendingCleanup : [];
    return noteId == null ? pending.length : pending.filter(item => item.noteId === String(noteId)).length;
  }
  function status() {
    const store = readStore();
    return { cleanupPending: cleanupStatus(store) };
  }
  function retryCleanup(noteId) {
    return enqueue(() => {
      if (noteId !== undefined && noteId !== null && !ID_PATTERN.test(String(noteId))) throw new Error('笔记编号无效');
      const updated = cleanupPending(readStore(), noteId == null ? null : String(noteId));
      return { noteId: noteId == null ? null : String(noteId), cleanupPending: cleanupStatus(updated, noteId) };
    });
  }

  function assertUnlinkedDirectory(target) {
    if (!isInside(directory, target)) throw new Error('随心记目录超出数据范围');
    for (let folder = target; ; folder = path.dirname(folder)) {
      let stat;
      try { stat = fs.lstatSync(folder); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw new Error('随心记目录不能通过链接跳转');
      if (folder === directory) break;
    }
  }

  function safeDirectory(target) {
    assertUnlinkedDirectory(target);
    fs.mkdirSync(target, { recursive: true });
  }

  function readStore() {
    safeDirectory(directory);
    if (!fs.existsSync(storeFile)) return { format: STORE_FORMAT, version: SCHEMA_VERSION, savedAt: null, notes: [], pendingCleanup: [] };
    if (fs.lstatSync(storeFile).isSymbolicLink()) throw new Error('随心记数据文件不能是链接');
    const raw = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
    if (raw.format !== STORE_FORMAT || !Array.isArray(raw.notes)) throw new Error('随心记数据文件格式无效');
    raw.pendingCleanup = Array.isArray(raw.pendingCleanup) ? raw.pendingCleanup.filter(item =>
      item && ID_PATTERN.test(String(item.noteId)) && (item.kind === 'note-dir' ||
        (ID_PATTERN.test(String(item.attachmentId)) && Object.hasOwn(IMAGE_EXT, item.mime)))) : [];
    return raw;
  }

  function cleanupPending(store, noteId = null) {
    const pending = store.pendingCleanup;
    if (!pending.length) return store;
    const notesById = new Map(store.notes.map(note => [note.id, note]));
    const remaining = pending.filter(item => {
      if (noteId !== null && item.noteId !== noteId) return true;
      const activeNote = notesById.get(item.noteId);
      const wholeDirectory = item.kind === 'note-dir';
      // A later restore or import can reuse an ID. Never delete its live data.
      if (activeNote && (wholeDirectory || activeNote.attachments.some(file =>
        file.id === item.attachmentId && IMAGE_EXT[file.mime] === IMAGE_EXT[item.mime]))) return false;
      try {
        const dir = attachmentDir(item.noteId);
        assertUnlinkedDirectory(wholeDirectory ? attachmentsRoot : dir);
        const target = wholeDirectory ? dir : path.join(dir, `${item.attachmentId}.${IMAGE_EXT[item.mime]}`);
        if (!isInside(attachmentsRoot, target)) return true;
        fs.rmSync(target, { recursive: wholeDirectory, force: true });
        return false;
      } catch { return true; }
    });
    if (remaining.length === pending.length) return store;
    const cleaned = { ...store, pendingCleanup: remaining };
    // The deletion is idempotent; retain the durable intent if its acknowledgement fails.
    try { writeStore(cleaned, store.savedAt); }
    catch { return store; }
    return cleaned;
  }

  function queueCleanup(store, files) {
    const pending = Array.isArray(store.pendingCleanup) ? store.pendingCleanup : [];
    const keyOf = item => item.kind === 'note-dir'
      ? `${item.noteId}/<directory>` : `${item.noteId}/${item.attachmentId}.${IMAGE_EXT[item.mime]}`;
    const seen = new Set(pending.map(keyOf));
    for (const item of files) {
      if (!ID_PATTERN.test(String(item.noteId))) throw new Error('待回收附件记录无效');
      if (item.kind === 'note-dir') {
        const key = keyOf(item);
        if (!seen.has(key)) { pending.push({ noteId: item.noteId, kind: 'note-dir' }); seen.add(key); }
        continue;
      }
      if (!ID_PATTERN.test(String(item.id)) || !Object.hasOwn(IMAGE_EXT, item.mime)) throw new Error('待回收附件记录无效');
      const key = keyOf({ ...item, attachmentId: item.id });
      if (!seen.has(key)) {
        pending.push({ noteId: item.noteId, attachmentId: item.id, mime: item.mime });
        seen.add(key);
      }
    }
    return pending;
  }

  function writeStore(store, savedAt = nowIso()) {
    safeDirectory(directory);
    const payload = { ...store, format: STORE_FORMAT, version: SCHEMA_VERSION, savedAt };
    const temp = `${storeFile}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(temp, `${JSON.stringify(payload, null, 1)}\n`, 'utf8');
      fs.renameSync(temp, storeFile);
      store.savedAt = savedAt;
    } catch (error) {
      try { fs.rmSync(temp, { force: true }); } catch { /* preserve the original write error */ }
      throw error;
    }
  }

  function attachmentDir(noteId) {
    if (!ID_PATTERN.test(noteId)) throw new Error('笔记编号无效');
    return path.join(attachmentsRoot, noteId);
  }

  function writeAttachment(noteId, attachment) {
    const file = path.join(attachmentDir(noteId), `${attachment.id}.${attachment.ext}`);
    if (!isInside(attachmentsRoot, file)) throw new Error('附件路径超出数据范围');
    safeDirectory(path.dirname(file));
    fs.writeFileSync(file, attachment.bytes);
  }

  function publicStore(store) {
    return {
      version: store.version, savedAt: store.savedAt,
      notes: store.notes.map(sanitizeStoredNote), cleanupPending: cleanupStatus(store),
    };
  }

  function saveNote(input) {
    return enqueue(() => {
      if (!input || typeof input !== 'object') throw new Error('笔记内容无效');
      const store = readStore();
      if (store.notes.length >= MAX_NOTES) throw new Error('笔记数量已达上限（5000 条）');
      const existing = input.id ? store.notes.find((note) => note.id === input.id) : null;
      if (input.id !== undefined && !ID_PATTERN.test(String(input.id))) throw new Error('笔记编号无效');
      const keptIds = Array.isArray(input.attachments) ? input.attachments.map((file) => file?.id).filter(Boolean) : [];
      const removedIds = Array.isArray(input.removedAttachmentIds) ? [...new Set(input.removedAttachmentIds.map(String))] : [];
      const conflict = keptIds.find((id) => removedIds.includes(id));
      if (conflict) throw new Error(`附件 ${conflict} 不能同时保留和移除`);
      const fresh = Array.isArray(input.newAttachments) ? input.newAttachments : [];
      const totalAttachments = keptIds.filter((id) => !removedIds.includes(id)).length + fresh.length;
      if (totalAttachments > MAX_ATTACHMENTS_PER_NOTE) throw new Error(`每条笔记最多 ${MAX_ATTACHMENTS_PER_NOTE} 张图片`);
      const decoded = fresh.map(decodeAttachmentData);
      const title = safeText(input.title, MAX_TITLE_CHARS, '') || '未命名笔记';
      const note = existing ?? {
        id: input.id ? String(input.id) : newId('n'),
        createdAt: nowIso(),
        attachments: [],
      };
      // 保存前的附件清单：写盘成功后据此清理被移除的图片文件。
      const previousAttachments = existing ? [...existing.attachments] : [];
      const attachments = existing
        ? existing.attachments.filter((file) => !removedIds.includes(file.id) || keptIds.includes(file.id))
        : [];
      const prepared = [];
      try {
        for (const attachment of decoded) {
          const record = { id: newId('a'), name: attachment.name, mime: attachment.mime, bytes: attachment.bytes.length };
          const file = path.join(attachmentDir(note.id), `${record.id}.${attachment.ext}`);
          prepared.push({ record, file });
          writeAttachment(note.id, { ...attachment, id: record.id });
        }
        const link = sanitizeLink(input.link, knownModuleIdList);
        Object.assign(note, {
          title, body: safeBody(input.body),
          tags: sanitizeTags(input.tags), subject: safeText(input.subject, 30, '') || '未分类',
          link, updatedAt: nowIso(),
          attachments: [...attachments, ...prepared.map((item) => item.record)],
        });
        if (!existing) store.notes.push(note);
        const removedFiles = removedIds.flatMap((removed) => {
          const target = previousAttachments.find((file) => file.id === removed);
          return target ? [{ id: target.id, mime: target.mime, ext: IMAGE_EXT[target.mime] ?? 'bin' }] : [];
        });
        store.pendingCleanup = queueCleanup(store, removedFiles.map(file => ({ ...file, noteId: note.id })));

        writeStore(store);
      } catch (error) {
        for (const item of prepared) {
          try { fs.rmSync(item.file, { force: true }); } catch { /* report the original save failure */ }
        }
        throw error;
      }
      cleanupPending(store);
      return sanitizeStoredNote(note);
    });
  }

  function setDeleted(id, deleted) {
    return enqueue(() => {
      const store = readStore();
      const note = store.notes.find((item) => item.id === id);
      if (!note) throw new Error('笔记不存在');
      note.deletedAt = deleted ? nowIso() : null;
      writeStore(store);
      return sanitizeStoredNote(note);
    });
  }

  function purgeNotes(ids) {
    return enqueue(() => {
      const store = readStore();
      const removing = store.notes.filter((note) => note.deletedAt && (ids === null || ids.includes(note.id)));
      if (!removing.length) return { count: 0 };
      store.notes = store.notes.filter((note) => !removing.includes(note));
      const cleanup = removing.map(note => ({ noteId: note.id, kind: 'note-dir' }));
      store.pendingCleanup = queueCleanup(store, cleanup);
      writeStore(store);
      const committed = cleanupPending(store);
      const remaining = cleanupStatus(committed);
      return { count: removing.length, ...(remaining ? { cleanupPending: remaining } : {}) };
    });
  }

  async function readAttachment(noteId, attachmentId) {
    const store = readStore();
    const note = store.notes.find((item) => item.id === noteId);
    const file = note?.attachments.find((item) => item.id === attachmentId);
    if (!file) throw new Error('附件不存在');
    const target = path.join(attachmentDir(noteId), `${file.id}.${IMAGE_EXT[file.mime] ?? 'bin'}`);
    if (!isInside(attachmentsRoot, target) || !fs.existsSync(target) || fs.lstatSync(target).isSymbolicLink()) {
      throw new Error('附件文件缺失或不可读');
    }
    return { mime: file.mime, name: file.name, dataBase64: fs.readFileSync(target).toString('base64') };
  }

  function buildExport() {
    const store = readStore();
    return {
      format: EXPORT_FORMAT, version: SCHEMA_VERSION, exportedAt: nowIso(),
      notes: store.notes.map((note) => ({
        ...sanitizeStoredNote(note),
        attachments: note.attachments.map((file) => ({
          ...file,
          dataBase64: fs.readFileSync(path.join(attachmentDir(note.id), `${file.id}.${IMAGE_EXT[file.mime] ?? 'bin'}`)).toString('base64'),
        })),
      })),
    };
  }

  // 导入只做校验和整理，真正落盘必须再走 applyImport（用户确认之后）。
  function parseImport(raw) {
    if (!raw || typeof raw !== 'object' || raw.format !== EXPORT_FORMAT || !Array.isArray(raw.notes)) {
      throw new Error('不是有效的随心记导出文件');
    }
    if (raw.version > SCHEMA_VERSION) throw new Error(`导出文件版本（v${raw.version}）高于当前程序支持`);
    const store = readStore();
    const existingIds = new Set(store.notes.map((note) => note.id));
    const incoming = raw.notes.slice(0, MAX_NOTES).map((item) => {
      if (!item || typeof item !== 'object') throw new Error('导出文件包含无效笔记');
      const attachments = (Array.isArray(item.attachments) ? item.attachments : []).slice(0, MAX_ATTACHMENTS_PER_NOTE)
        .map((file) => {
          const decoded = decodeAttachmentData(file);
          return { name: decoded.name, mime: decoded.mime, bytes: decoded.bytes.length, id: newId('a'), data: decoded.bytes };
        });
      const createdAt = ISO_PATTERN.test(item.createdAt) ? item.createdAt : nowIso();
      return {
        id: ID_PATTERN.test(String(item.id)) ? String(item.id) : newId('n'),
        title: safeText(item.title, MAX_TITLE_CHARS, '') || '未命名笔记',
        body: safeBody(item.body),
        tags: sanitizeTags(item.tags),
        subject: safeText(item.subject, 30, '') || '未分类',
        link: sanitizeLink(item.link, knownModuleIdList ?? []),
        attachments: attachments.map(({ data, ...rest }) => ({ ...rest, __bytes: data })),
        createdAt, updatedAt: ISO_PATTERN.test(item.updatedAt) ? item.updatedAt : createdAt,
        deletedAt: null,
        __attachmentsData: attachments.map(({ data }) => data),
      };
    });
    const conflicts = incoming.filter((note) => existingIds.has(note.id)).map((note) => note.id);
    const attachmentBytes = incoming.reduce((total, note) =>
      total + note.__attachmentsData.reduce((sum, bytes) => sum + bytes.length, 0), 0);
    return {
      bundle: {
        format: EXPORT_FORMAT, version: SCHEMA_VERSION, exportedAt: safeText(raw.exportedAt, 40, nowIso()),
        notes: incoming,
      },
      preview: {
        count: incoming.length,
        conflicts,
        withAttachments: incoming.filter((note) => note.attachments.length).length,
        attachmentCount: incoming.reduce((total, note) => total + note.attachments.length, 0),
        attachmentBytes,
        titles: incoming.map((note) => note.title).slice(0, 50),
      },
    };
  }

  function applyImport(bundle) {
    return enqueue(() => {
      if (!bundle || bundle.format !== EXPORT_FORMAT || !Array.isArray(bundle.notes)) throw new Error('导入内容无效或已过期');
      const store = readStore();
      if (store.notes.length + bundle.notes.length > MAX_NOTES) throw new Error('导入后超过 5000 条上限');
      const existingIds = new Set(store.notes.map((note) => note.id));
      let imported = 0;
      let copied = 0;
      const createdFiles = [];
      try {
        for (const incoming of bundle.notes) {
          const note = { ...incoming, attachments: [], link: incoming.link ? { ...incoming.link } : null };
          // ID 冲突时生成新副本，绝不覆盖现有笔记。
          if (existingIds.has(note.id)) { note.id = newId('n'); copied++; }
          existingIds.add(note.id);
          note.attachments = incoming.attachments.map((file, index) => {
            const bytes = incoming.__attachmentsData[index];
            const record = { id: file.id, name: file.name, mime: file.mime, bytes: file.bytes };
            const ext = IMAGE_EXT[record.mime];
            const target = path.join(attachmentDir(note.id), `${record.id}.${ext}`);
            createdFiles.push(target);
            writeAttachment(note.id, { id: record.id, name: record.name, mime: record.mime, bytes, ext });
            return record;
          });
          delete note.__attachmentsData;
          store.notes.push(note);
          imported++;
        }
        writeStore(store);
      } catch (error) {
        for (const file of createdFiles) {
          try { fs.rmSync(file, { force: true }); } catch { /* report the original import failure */ }
        }
        throw error;
      }
      return { imported, copied, ...(bundle.__kind === 'markdown' ? { noteId: store.notes[store.notes.length - 1].id } : {}) };
    });
  }

  function learningProjection(query = '', limit = 20) {
    // 工作台只读索引：不得调用 list()/cleanupPending()，缺库时也不创建目录或文件。
    const maxFileBytes = 32 * 1024 * 1024;
    if (typeof query !== 'string' || query.length > 100 || !Number.isInteger(limit) || limit < 0 || limit > 20) throw new Error('随心记搜索边界参数无效');
    const needle = query.trim().toLocaleLowerCase();
    assertUnlinkedDirectory(directory);
    let stat;
    try { stat = fs.lstatSync(storeFile); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('随心记数据文件不能是链接或非普通文件');
    if (stat.size > maxFileBytes) throw new Error('随心记只读索引超过 32 MiB 字节上限');
    let raw;
    let descriptor;
    try {
      descriptor = fs.openSync(storeFile, 'r');
      stat = fs.fstatSync(descriptor);
      if (!stat.isFile() || stat.size > maxFileBytes) throw new Error('随心记只读索引超过 32 MiB 字节上限或不是普通文件');
      // 最多读取检查时文件大小再加一个字节，读取期间增长的文件拒绝解析。
      const bytes = Buffer.alloc(stat.size + 1);
      let size = 0;
      while (size < bytes.length) {
        const count = fs.readSync(descriptor, bytes, size, bytes.length - size, null);
        if (!count) break;
        size += count;
      }
      if (size > stat.size) throw new Error('随心记索引文件读取期间发生变化，请重试');
      raw = JSON.parse(bytes.subarray(0, size).toString('utf8'));
    } catch (error) { throw new Error(`随心记只读索引读取失败：${error.message}`); }
    finally { if (descriptor !== undefined) fs.closeSync(descriptor); }
    if (raw.format !== STORE_FORMAT || !Array.isArray(raw.notes)) throw new Error('随心记数据文件格式无效');
    if (raw.notes.length > MAX_NOTES) throw new Error(`随心记只读索引数量超过 ${MAX_NOTES} 条扫描上限`);
    const results = [];
    for (const note of raw.notes) {
      if (results.length >= limit) break;
      if (!note || typeof note !== 'object' || !ID_PATTERN.test(String(note.id)) || note.deletedAt) continue;
      const title = safeText(note.title, MAX_TITLE_CHARS);
      if (typeof note.body === 'string' && note.body.length > MAX_BODY_CHARS) throw new Error('随心记索引正文超过字符上限');
      const body = typeof note.body === 'string'
        ? note.body.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`~]/g, ' ').replace(/\s+/g, ' ').trim()
        : '';
      const source = safeText(note.subject, 30) || '未分类';
      const matchesTitle = needle && title.toLocaleLowerCase().includes(needle);
      const matchesBody = needle && body.toLocaleLowerCase().includes(needle);
      const matchesSource = needle && source.toLocaleLowerCase().includes(needle);
      if (needle && !matchesTitle && !matchesBody && !matchesSource) continue;
      let summary = body.slice(0, 180);
      if (matchesBody && !matchesTitle) {
        const matchAt = body.toLocaleLowerCase().indexOf(needle);
        const start = Math.max(0, Math.min(matchAt - 60, body.length - 180));
        summary = body.slice(start, start + 180);
      }
      results.push({
        id: String(note.id), title,
        summary: safeText(summary, 180), source,
        updatedAt: typeof note.updatedAt === 'string' ? note.updatedAt : '',
      });
    }
    return results;
  }

  return {
    dataDirectory: directory,
    learningProjection,
    list: () => publicStore(cleanupPending(readStore())),
    status,
    retryCleanup,
    saveNote,
    deleteNote: (id) => setDeleted(id, true),
    restoreNote: (id) => setDeleted(id, false),
    purgeNote: (id) => purgeNotes([id]),
    purgeAll: () => purgeNotes(null),
    readAttachment,
    buildExport,
    parseImport,
    applyImport,
    drain: () => queue,
  };
}

// —— 桌面桥接：只信任随心记页面的主框架请求 ——
function registerNotesBridge({ ipcMain, store, dialog, isTrusted, manifest, getStudyContext, openModule, createPlannerTask, getWindow }) {
  const imports = createImportConfirmation({
    applyImport: (bundle) => store.applyImport(bundle),
    createToken: () => newId('t'),
    invalidMessage: '导入会话已失效，请重新选择文件',
  });
  const moduleIds = manifest.map((item) => item.id);
  const linkTargets = manifest.map(({ id, name, subject, kind, shortcuts }) => ({
    id, name, subject, kind: kind ?? 'subject',
    shortcuts: (shortcuts ?? []).map(({ label, route }) => ({ label, route })),
  }));
  const handle = (channel, callback) => ipcMain.handle(channel, (event, ...args) => {
    if (!isTrusted(event)) throw new Error('拒绝不可信的随心记请求。');
    return callback(...args);
  });

  handle('notes:list', () => ({
    ...store.list(),
    modules: linkTargets,
    subjects: [...new Set(manifest.map((item) => item.subject))],
    studyContext: getStudyContext?.() ?? null,
  }));
  handle('notes:save', (note) => store.saveNote(note));
  handle('notes:delete', (id) => store.deleteNote(id));
  handle('notes:restore', (id) => store.restoreNote(id));
  handle('notes:purge', (id) => store.purgeNote(id));
  handle('notes:purge-all', () => store.purgeAll());
  handle('notes:attachment', (noteId, attachmentId) => store.readAttachment(noteId, attachmentId));
  handle('notes:cleanup-status', () => store.status());
  handle('notes:cleanup-retry', (noteId) => store.retryCleanup(noteId));

  handle('notes:export', async () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const choice = await dialog.showSaveDialog(getWindow(), {
      title: '导出随心记',
      defaultPath: `随心记-${stamp}.studynotes.json`,
      filters: [{ name: '随心记导出文件', extensions: ['json'] }],
    });
    if (choice.canceled || !choice.filePath) return { canceled: true };
    const bundle = store.buildExport();
    fs.writeFileSync(choice.filePath, JSON.stringify(bundle), 'utf8');
    return { canceled: false, filePath: choice.filePath, notes: bundle.notes.length };
  });

  handle('notes:export-markdown', async (payload) => {
    if (!payload || typeof payload.title !== 'string' || typeof payload.body !== 'string') {
      throw new Error('Markdown 标题和正文必须是文本');
    }
    if (payload.title.length > MAX_TITLE_CHARS) throw new Error('Markdown 标题超过 200 字符上限');
    if (payload.body.length > MAX_BODY_CHARS) throw new Error('Markdown 正文超过 200000 字符上限');
    if (!payload.body.isWellFormed()) throw new Error('Markdown 正文包含无效字符，无法保存为 UTF-8');
    let name = payload.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/^[. ]+|[. ]+$/g, '');
    name = name.replace(/\.(?:md|markdown)$/i, '') || '未命名笔记';
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = `_${name}`;
    const choice = await dialog.showSaveDialog(getWindow(), {
      title: '导出 Markdown',
      defaultPath: `${name}.md`,
      filters: [{ name: 'Markdown 文件', extensions: ['md'] }],
    });
    if (choice.canceled || !choice.filePath) return { canceled: true };
    fs.writeFileSync(choice.filePath, payload.body, 'utf8');
    return { canceled: false, filePath: choice.filePath };
  });

  handle('notes:import-pick', async () => {
    const choice = await dialog.showOpenDialog(getWindow(), {
      title: '导入随心记',
      properties: ['openFile'],
      filters: [{ name: 'Markdown 或随心记备份', extensions: ['md', 'markdown', 'json'] }],
    });
    if (choice.canceled || !choice.filePaths?.length) return { canceled: true };
    const file = choice.filePaths[0];
    const kind = /\.(?:md|markdown)$/i.test(file) ? 'markdown' : 'backup';
    let parsed;
    let size;
    if (kind === 'markdown') {
      const markdown = readMarkdown(file);
      size = markdown.size;
      parsed = store.parseImport({
        format: EXPORT_FORMAT, version: SCHEMA_VERSION,
        notes: [{ id: newId('n'), title: markdownTitle(markdown.body, file), body: markdown.body }],
      });
      // 仅确认结果需要此标记，applyImport 只会存储 bundle.notes。
      parsed.bundle.__kind = 'markdown';
    } else {
      const stat = fs.statSync(file);
      if (stat.size > MAX_IMPORT_BYTES) throw new Error('导出文件超过 200 MB，无法导入');
      size = stat.size;
      parsed = store.parseImport(JSON.parse(fs.readFileSync(file, 'utf8')));
    }
    const token = imports.preview(parsed.bundle);
    return { canceled: false, file, size, ...parsed.preview, token, kind };
  });

  handle('notes:import-confirm', (token) => imports.confirm(token));

  handle('notes:open-module', (moduleId, route) => {
    if (!moduleIds.includes(moduleId)) throw new Error('未知的学习模块');
    return openModule(moduleId, route);
  });

  handle('notes:add-review-task', async (draft) => {
    const title = safeText(draft?.title, MAX_TITLE_CHARS, '');
    if (!title) throw new Error('请先填写复习任务标题');
    const priority = Number(draft.priority ?? 0);
    if (!Number.isInteger(priority) || priority < 0 || priority > 3) throw new Error('优先级必须是 0～3');
    const tags = sanitizeTags(draft.tags).slice(0, 6);
    let dueDate = null;
    if (draft.dueDate) {
      if (!DATE_PATTERN.test(String(draft.dueDate))) throw new Error('截止日期格式无效');
      dueDate = String(draft.dueDate);
    }
    return createPlannerTask({ title, priority, dueDate, tags, isQuick: false });
  });

  return { drain: () => store.drain() };
}

module.exports = { createNotesStore, registerNotesBridge, STORE_FORMAT, EXPORT_FORMAT, SCHEMA_VERSION };
