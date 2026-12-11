'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createNotesStore } = require('../desktop/notes-store.cjs');
const { createAssistantStore } = require('../desktop/assistant-store.cjs');

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function makeStore(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-recovery-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  return { dataDir, store: createNotesStore({ dataDir, moduleIds: ['planner'] }) };
}

test('笔记主 JSON 提交失败时回滚本次新附件，旧附件与笔记保持完整', async (t) => {
  const { dataDir, store } = makeStore(t);
  const original = await store.saveNote({
    title: '原笔记', body: '保留的数据',
    newAttachments: [{ name: 'original.png', mime: 'image/png', dataBase64: PNG_BASE64 }],
  });
  const file = path.join(dataDir, 'notes.json');
  const attachmentDir = path.join(dataDir, 'attachments', original.id);
  const before = fs.readFileSync(file);
  const oldFiles = fs.readdirSync(attachmentDir);
  const originalRename = fs.renameSync;
  const rename = t.mock.method(fs, 'renameSync', (source, target) => {
    if (path.resolve(target) === file) throw Object.assign(new Error('injected ENOSPC'), { code: 'ENOSPC' });
    return originalRename(source, target);
  });
  try {
    await assert.rejects(store.saveNote({
      id: original.id, title: '新标题', body: '新正文', attachments: original.attachments,
      newAttachments: [{ name: 'new.png', mime: 'image/png', dataBase64: PNG_BASE64 }],
    }), /injected ENOSPC/);
  } finally {
    rename.mock.restore();
  }
  assert.deepEqual(fs.readFileSync(file), before, '失败的 JSON 提交不能改变主库');
  assert.deepEqual(fs.readdirSync(attachmentDir), oldFiles, '失败快照留下的新附件必须清理');
  assert.deepEqual(store.list().notes[0], original, '旧笔记仍可读取');
  assert.equal((await store.readAttachment(original.id, original.attachments[0].id)).dataBase64, PNG_BASE64);
});

test('笔记附件不能同时标记为保留和移除，拒绝时旧数据不变', async (t) => {
  const { dataDir, store } = makeStore(t);
  const original = await store.saveNote({
    title: '原笔记', body: '保留的数据',
    newAttachments: [{ name: 'original.png', mime: 'image/png', dataBase64: PNG_BASE64 }],
  });
  const file = path.join(dataDir, 'notes.json');
  const before = fs.readFileSync(file);
  const attachmentDir = path.join(dataDir, 'attachments', original.id);
  const oldFiles = fs.readdirSync(attachmentDir);
  await assert.rejects(store.saveNote({
    id: original.id, title: '冲突请求', body: '', attachments: original.attachments,
    removedAttachmentIds: [original.attachments[0].id],
  }), /同时保留和移除/);
  assert.deepEqual(fs.readFileSync(file), before);
  assert.deepEqual(fs.readdirSync(attachmentDir), oldFiles);
  assert.deepEqual(store.list().notes[0], original);
  assert.equal((await store.readAttachment(original.id, original.attachments[0].id)).dataBase64, PNG_BASE64);
});

test('助手创建会话索引失败时回滚不可见会话文件，重启仍可用', (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'assistant-recovery-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const store = createAssistantStore(dataDir);
  const before = store.list();
  const indexFile = path.join(dataDir, 'conversations.json');
  const conversationsDir = path.join(dataDir, 'conversations');
  const indexBytes = fs.readFileSync(indexFile);
  const originalRename = fs.renameSync;
  const rename = t.mock.method(fs, 'renameSync', (source, target) => {
    if (path.resolve(target) === indexFile) throw Object.assign(new Error('injected ENOSPC'), { code: 'ENOSPC' });
    return originalRename(source, target);
  });
  try {
    assert.throws(() => store.create(), /injected ENOSPC/);
  } finally {
    rename.mock.restore();
  }
  assert.deepEqual(fs.readFileSync(indexFile), indexBytes, '索引提交失败不能改变现有目录');
  assert.deepEqual(fs.readdirSync(conversationsDir), [`${before.activeId}.json`], '失败创建不能留下孤儿会话');
  const restarted = createAssistantStore(dataDir);
  assert.deepEqual(restarted.list(), before);
  assert.equal(restarted.session().messages.length, 0);
});

test('附件回收失败不把已提交的保存报成失败，标记待回收并可重试', async (t) => {
  const { dataDir, store } = makeStore(t);
  const original = await store.saveNote({ title: '原笔记', body: '正文',
    newAttachments: [{ name: 'old.png', mime: 'image/png', dataBase64: PNG_BASE64 }] });
  const attachmentDir = path.join(dataDir, 'attachments', original.id);
  const oldPath = path.join(attachmentDir, `${original.attachments[0].id}.png`);
  const originalRm = fs.rmSync;
  const rm = t.mock.method(fs, 'rmSync', (target, options) => {
    if (path.resolve(target) === path.resolve(oldPath)) throw Object.assign(new Error('injected EPERM'), { code: 'EPERM' });
    return originalRm(target, options);
  });
  const saved = await store.saveNote({ id: original.id, title: '新标题', body: '新正文', attachments: [], removedAttachmentIds: [original.attachments[0].id] });
  assert.equal(saved.title, '新标题');
  assert.equal(Object.hasOwn(saved, 'cleanupPending'), false);
  assert.equal(store.list().cleanupPending, 1);
  assert.equal(store.status().cleanupPending, 1);
  rm.mock.restore();
  assert.deepEqual(await store.retryCleanup(original.id), { noteId: original.id, cleanupPending: 0 });
  assert.equal(fs.existsSync(oldPath), false);
});

test('附件回收失败不把已提交保存报成失败，待回收意图重启后可重试', async (t) => {
  const { dataDir, store } = makeStore(t);
  const original = await store.saveNote({ title: '原笔记', body: '正文',
    newAttachments: [{ name: 'old.png', mime: 'image/png', dataBase64: PNG_BASE64 }] });
  const oldPath = path.join(dataDir, 'attachments', original.id, `${original.attachments[0].id}.png`);
  const originalRm = fs.rmSync;
  const rm = t.mock.method(fs, 'rmSync', (target, options) => {
    if (path.resolve(target) === path.resolve(oldPath)) throw Object.assign(new Error('injected EPERM'), { code: 'EPERM' });
    return originalRm(target, options);
  });
  let saved;
  try {
    saved = await store.saveNote({ id: original.id, title: '已提交的新标题', body: '新正文', attachments: [],
      removedAttachmentIds: [original.attachments[0].id] });
  } finally { rm.mock.restore(); }
  assert.equal(saved.title, '已提交的新标题', '磁盘提交成功后清理失败不能让调用方误以为保存失败');
  assert.equal(Object.hasOwn(saved, 'cleanupPending'), false, 'note 返回契约不应混入清理状态');
  assert.equal(store.status().cleanupPending, 1, '待回收数量应被持久化并对调用方可见');
  const reloaded = createNotesStore({ dataDir, moduleIds: ['planner'] });
  assert.equal(reloaded.status().cleanupPending, 1, '待回收意图必须跨重启保留');
  assert.deepEqual(await reloaded.retryCleanup(original.id), { noteId: original.id, cleanupPending: 0 });
  assert.equal(reloaded.status().cleanupPending, 0, '显式重试成功后应清除标记');
  assert.equal(fs.existsSync(oldPath), false, '旧附件最终应被清理');
  assert.deepEqual(reloaded.list().notes[0].attachments, []);
});

test('永久删除多篇笔记时逐附件保留所属 ID，目录回收失败不回滚删除', async (t) => {
  const { dataDir, store } = makeStore(t);
  const first = await store.saveNote({ title: '第一篇', body: '正文', newAttachments: [{ name: 'first.png', mime: 'image/png', dataBase64: PNG_BASE64 }] });
  const second = await store.saveNote({ title: '第二篇', body: '正文', newAttachments: [{ name: 'second.png', mime: 'image/png', dataBase64: PNG_BASE64 }] });
  await store.deleteNote(first.id); await store.deleteNote(second.id);
  const firstDir = path.join(dataDir, 'attachments', first.id);
  const originalRm = fs.rmSync;
  const removedTargets = [];
  const rm = t.mock.method(fs, 'rmSync', (target, options) => {
    removedTargets.push(path.resolve(target));
    if (path.resolve(target) === path.resolve(firstDir)) throw Object.assign(new Error('injected EPERM'), { code: 'EPERM' });
    return originalRm(target, options);
  });
  try {
    const result = await store.purgeAll();
    assert.deepEqual(removedTargets, [path.resolve(firstDir), path.resolve(path.join(dataDir, 'attachments', second.id))]);
    assert.deepEqual(result, { count: 2, cleanupPending: 1 });
    assert.equal(store.list().notes.length, 0, '主库永久删除是已提交结果');
    assert.equal(fs.existsSync(path.join(dataDir, 'attachments', second.id)), false, '其他笔记目录已清理');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'notes.json'), 'utf8')).pendingCleanup, [{ noteId: first.id, kind: 'note-dir' }]);
    assert.equal(store.status().cleanupPending, 1);
  } finally { rm.mock.restore(); }
  await store.retryCleanup(first.id);
  assert.equal(store.status().cleanupPending, 0);
  assert.equal(fs.existsSync(firstDir), false);
});

test('批量导入提交失败时清理已写入附件，不遗留未引用文件', async (t) => {
  const source = makeStore(t);
  const target = makeStore(t);
  const incoming = await source.store.saveNote({
    title: '导入笔记', body: '内容',
    newAttachments: [{ name: 'import.png', mime: 'image/png', dataBase64: PNG_BASE64 }],
  });
  const parsed = target.store.parseImport(source.store.buildExport());
  const baseline = await target.store.saveNote({ title: '目标笔记', body: '必须保留' });
  const file = path.join(target.dataDir, 'notes.json');
  const before = fs.readFileSync(file);
  const originalRename = fs.renameSync;
  const rename = t.mock.method(fs, 'renameSync', (from, to) => {
    if (path.resolve(to) === file) throw Object.assign(new Error('injected ENOSPC'), { code: 'ENOSPC' });
    return originalRename(from, to);
  });
  try {
    await assert.rejects(target.store.applyImport(parsed.bundle), /injected ENOSPC/);
  } finally {
    rename.mock.restore();
  }
  assert.deepEqual(fs.readFileSync(file), before);
  const savedNotes = target.store.list().notes;
  assert.equal(savedNotes.length, 1);
  assert.equal(savedNotes[0].id, baseline.id);
  const attachmentRoot = path.join(target.dataDir, 'attachments');
  const filesUnder = (directory) => fs.existsSync(directory)
    ? fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const child = path.join(directory, entry.name);
      return entry.isDirectory() ? filesUnder(child) : [child];
    }) : [];
  assert.deepEqual(filesUnder(attachmentRoot), [], '导入提交失败必须清理所有本次写入附件');
  assert.equal(incoming.attachments.length, 1);
});
