'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { isInside } = require('./paths.cjs');

const PRESETS = Object.freeze({
  gentle: { label: '温柔学习搭子', text: '# 性格与学习方式\n\n温柔、耐心、有亲和力，像一起学习的伙伴。先肯定具体的进步，再指出问题；不使用空泛夸奖。用简体中文和容易理解的例子解释，遇到难题先给提示，再按需要展开。\n' },
  socratic: { label: '启发式导师', text: '# 性格与学习方式\n\n耐心、善于提问，每次聚焦一个关键问题，引导我自己推导。先了解我已经想到了哪一步，再给适量提示。需要时举反例检查理解；我明确要求答案时，给出完整解答和原因。\n' },
  concise: { label: '清晰高效的助教', text: '# 性格与学习方式\n\n直接、准确、简洁。先给结论和关键步骤，再解释原因。代码尽量小而完整，指出适用条件和常见错误。不堆砌术语，不反复复述问题。\n' },
  coach: { label: '学习规划教练', text: '# 性格与学习方式\n\n务实、友善、注重行动。根据我的基础、目标和可用时间拆解学习任务；每次给出可以完成的小步骤，帮助复盘错因和下一步练习。避免制造焦虑，不凭空编造我的学习进度。\n' },
});
const DEFAULT_MEMORY = '# 长期记忆\n\n在这里记录希望 cuin 跨对话记住的学习目标、基础、偏好和常见错因。\n只保存经过你确认的内容；可随时编辑。\n';
const DOC_LIMITS = { soul: 8000, memory: 24000 };
const INDEX_MAX_BYTES = 4 * 1024 * 1024;
const digest = (text) => createHash('sha256').update(text).digest('hex');
const validId = (id) => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);

function createAssistantStore(directory) {
  const sessions = path.join(directory, 'conversations');
  const indexFile = path.join(directory, 'conversations.json');
  const documentFiles = { soul: path.join(directory, 'SOUL.md'), memory: path.join(directory, 'MEMORY.md') };
  function safe(file) {
    if (!isInside(directory, file)) throw new Error('助手数据路径无效。');
    for (let current = file; ; current = path.dirname(current)) {
      if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) throw new Error('助手数据不能使用目录或文件链接。');
      if (current === directory) break;
    }
    return file;
  }
  function read(file, max = 32 * 1024 * 1024) {
    safe(file);
    if (fs.statSync(file).size > max) throw new Error('助手数据文件过大，原文件已保留。');
    return fs.readFileSync(file, 'utf8');
  }
  function write(file, text) {
    safe(file);
    const next = safe(`${file}.next`);
    try {
      fs.writeFileSync(next, text, { mode: 0o600 });
      fs.renameSync(next, file);
    } catch (error) {
      try { fs.rmSync(next, { force: true }); } catch { /* preserve the original write error */ }
      throw error;
    }
  }
  const json = (file, value) => write(file, JSON.stringify(value, null, 2));
  function serializeIndex(value) {
    const text = JSON.stringify(value, null, 2);
    if (Buffer.byteLength(text, 'utf8') > INDEX_MAX_BYTES) {
      throw new Error('对话索引已达到大小上限，原有对话未更改。');
    }
    return text;
  }
  safe(sessions);
  fs.mkdirSync(sessions, { recursive: true });
  const fileOf = (id) => {
    if (!validId(id)) throw new Error('对话编号无效。');
    return safe(path.join(sessions, `${id}.json`));
  };
  const metadata = ({ id, title, createdAt, updatedAt, pinned, messages }) => ({
    id, title, createdAt, updatedAt, pinned: pinned === true, messageCount: messages.length,
    preview: [...messages].reverse().find((item) => item.role === 'user')?.text.slice(0, 120) || '',
  });
  function newSession(messages = [], title = '新对话') {
    const now = new Date().toISOString();
    return { id: randomUUID(), title, customTitle: false, createdAt: now, updatedAt: now, pinned: false, messages };
  }
  let index;
  if (fs.existsSync(safe(indexFile))) {
    try {
      index = JSON.parse(read(indexFile, INDEX_MAX_BYTES));
      if (index.version !== 1 || !Array.isArray(index.conversations) || !validId(index.activeId) ||
        index.conversations.some((item) => !validId(item.id) || typeof item.title !== 'string') ||
        !index.conversations.some((item) => item.id === index.activeId)) throw new Error('schema');
    } catch { throw new Error('对话索引读取失败，原文件已保留，请备份检查 conversations.json。'); }
  } else {
    // Keep the old history file byte-for-byte. A stable marker makes migration
    // restartable if the process exits between writing the session and index.
    const migratedId = '00000000-0000-4000-8000-000000000001';
    let initial;
    if (fs.existsSync(fileOf(migratedId))) initial = JSON.parse(read(fileOf(migratedId)));
    else {
      const oldFile = path.join(directory, 'history.json');
      let history = [];
      if (fs.existsSync(safe(oldFile))) {
        try {
          const old = JSON.parse(read(oldFile));
          if (!Array.isArray(old)) throw new Error('schema');
          history = old.filter((item) => ['user', 'assistant'].includes(item.role) && typeof item.text === 'string').map((item) => ({
            role: item.role, text: item.text, id: validId(item.id) ? item.id : randomUUID(),
            ...(Array.isArray(item.images) ? { images: item.images.filter((image) => image && typeof image.name === 'string').map((image) => ({
              id: typeof image.id === 'string' ? image.id.slice(0, 80) : randomUUID(), name: image.name.slice(0, 100),
              source: image.source === 'workbench' ? 'workbench' : 'upload',
            })) } : {}),
          }));
        } catch { throw new Error('旧对话读取失败，history.json 已保留，请备份检查后重试。'); }
      }
      initial = newSession(history, history.length ? '之前的对话' : '新对话');
      initial.id = migratedId;
      json(fileOf(initial.id), initial);
    }
    index = { version: 1, activeId: initial.id, conversations: [metadata(initial)] };
    write(indexFile, serializeIndex(index));
  }
  for (const [kind, file] of Object.entries(documentFiles)) {
    if (!fs.existsSync(safe(file))) write(file, kind === 'soul' ? PRESETS.gentle.text : DEFAULT_MEMORY);
  }
  function session(id = index.activeId) {
    if (!index.conversations.some((item) => item.id === id)) throw new Error('找不到这条对话。');
    let value;
    try { value = JSON.parse(read(fileOf(id))); } catch { throw new Error('此对话读取失败，原文件已保留，可新建其他对话。'); }
    if (value.id !== id || !Array.isArray(value.messages) || value.messages.some((item) =>
      !['user', 'assistant'].includes(item.role) || typeof item.text !== 'string')) throw new Error('对话文件格式无效，原文件已保留。');
    return value;
  }
  function commit(value) {
    const sessionFile = fileOf(value.id);
    const previous = read(sessionFile);
    const next = { ...index, conversations: index.conversations.map((item) => item.id === value.id ? metadata(value) : item) };
    const nextIndex = serializeIndex(next);
    json(sessionFile, value);
    try {
      write(indexFile, nextIndex);
    } catch (error) {
      try { write(sessionFile, previous); } catch (rollbackError) {
        error.message += `；会话回滚失败：${rollbackError.message}`;
      }
      throw error;
    }
    index = next;
  }
  function list() {
    return { activeId: index.activeId, conversations: index.conversations.map((item) => ({ ...item })).sort((a, b) =>
      Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt)) };
  }
  function create() {
    const value = newSession();
    const sessionFile = fileOf(value.id);
    const next = { ...index, activeId: value.id, conversations: [...index.conversations, metadata(value)] };
    const nextIndex = serializeIndex(next);
    json(sessionFile, value);
    try {
      write(indexFile, nextIndex);
    } catch (error) {
      try { fs.rmSync(sessionFile, { force: true }); } catch (rollbackError) {
        error.message += `；孤儿会话清理失败：${rollbackError.message}`;
      }
      throw error;
    }
    index = next;
    return value;
  }
  function select(id) {
    const value = session(id);
    const next = { ...index, activeId: id };
    write(indexFile, serializeIndex(next));
    index = next;
    return value;
  }
  function update({ id, title, pinned } = {}) {
    const value = session(id);
    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim() || title.trim().length > 80) throw new Error('对话名称需要 1–80 个字符。');
      value.title = title.trim();
      value.customTitle = true;
    }
    if (pinned !== undefined) {
      if (typeof pinned !== 'boolean') throw new Error('置顶选项无效。');
      value.pinned = pinned;
    }
    commit(value);
    return list();
  }
  function append(id, messages) {
    const value = session(id);
    value.messages.push(...messages);
    value.updatedAt = new Date().toISOString();
    if (!value.customTitle && value.title === '新对话') value.title = messages.find((item) => item.role === 'user')?.text.replace(/\s+/g, ' ').slice(0, 36) || '图片问答';
    // json() 写入带缩进的 UTF-8；按同一序列化结果计字节，确保保存后仍在 read() 的 32 MiB 预算内。
    if (Buffer.byteLength(JSON.stringify(value, null, 2), 'utf8') > 16 * 1024 * 1024) throw new Error('本次对话过长，请新开对话；已有记录仍保留。');
    commit(value);
    return value;
  }
  function document(kind) {
    if (!Object.hasOwn(documentFiles, kind)) throw new Error('只能访问性格或记忆文件。');
    const file = documentFiles[kind];
    const text = read(file, DOC_LIMITS[kind] * 4);
    if (text.length > DOC_LIMITS[kind]) throw new Error(`${kind === 'soul' ? '性格' : '记忆'}文件超过长度限制，请缩短后重试。`);
    return { text, version: digest(text), path: file };
  }
  function saveDocument({ kind, text, version } = {}) {
    if (!Object.hasOwn(DOC_LIMITS, kind) || typeof text !== 'string' || text.length > DOC_LIMITS[kind]) throw new Error('性格或记忆内容无效或过长。');
    const current = document(kind);
    if (version !== current.version) throw new Error('文件已在其他位置更新，请重新载入后再保存，避免覆盖新内容。');
    write(documentFiles[kind], text.replace(/\r\n/g, '\n'));
    return document(kind);
  }
  function documents() { return { soul: document('soul'), memory: document('memory'), presets: PRESETS }; }
  function exportMarkdown(id) {
    const value = session(id);
    return `# ${value.title}\n\n${value.messages.map((item) =>
      `## ${item.role === 'user' ? '你' : '助手'}\n\n${item.text}${item.images?.length ? `\n\n附图：${item.images.map((image) => image.name).join('、')}（图片未保存）` : ''}`).join('\n\n---\n\n')}\n`;
  }
  return { list, create, select, update, session, append, documents, saveDocument, exportMarkdown };
}
module.exports = { createAssistantStore, PRESETS, DOC_LIMITS };
