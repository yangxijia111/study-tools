'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createNotesStore, registerNotesBridge } = require('../desktop/notes-store.cjs');

// 1×1 透明 PNG，用作测试图片。
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const pngBytes = () => Buffer.from(PNG_BASE64, 'base64');

function tempStore(moduleIds = ['algorithms', 'structures', 'planner']) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-store-'));
  return { dataDir, store: createNotesStore({ dataDir, moduleIds }) };
}

test('随心记存储：新建、更新、标签与关联清洗后可完整读回', async () => {
  const { dataDir, store } = tempStore();
  try {
    const created = await store.saveNote({
      title: '  链表反转要点  ', body: '头插法\n```c\nnode->next = head;\n```',
      tags: ['#LinkedList', '链表', '链表'], subject: '编程',
      link: { moduleId: 'structures', route: '/course/3', label: '第 3 章', resource: 'chapter-3' },
    });
    assert.match(created.id, /^n_/);
    assert.equal(created.title, '链表反转要点');
    assert.deepEqual(created.tags, ['linkedlist', '链表']);
    assert.equal(created.link.moduleId, 'structures');
    assert.equal(created.link.route, '/course/3');
    assert.equal(created.deletedAt, null);
    const updated = await store.saveNote({
      id: created.id, title: '更新后的标题', body: '新正文', tags: [], subject: '数学',
      link: { moduleId: '不存在的模块', route: '/x' },
    });
    assert.equal(updated.id, created.id);
    assert.equal(updated.subject, '数学');
    assert.equal(updated.link, null, '未知模块的关联应被丢弃');
    const listed = store.list();
    assert.equal(listed.notes.length, 1);
    assert.equal(listed.notes[0].title, '更新后的标题');
    assert.equal(listed.version, 1);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('随心记附件：写入、读回、随保存删除，物理文件与记录一致', async () => {
  const { dataDir, store } = tempStore();
  try {
    const note = await store.saveNote({
      title: '带图的笔记', body: '截图说明',
      newAttachments: [{ name: '截图.png', mime: 'image/png', dataBase64: PNG_BASE64 }],
    });
    assert.equal(note.attachments.length, 1);
    const file = note.attachments[0];
    assert.equal(file.bytes, pngBytes().length);
    const read = await store.readAttachment(note.id, file.id);
    assert.equal(read.dataBase64, PNG_BASE64);
    assert.equal(read.mime, 'image/png');
    const dir = path.join(dataDir, 'attachments', note.id);
    assert.equal(fs.readdirSync(dir).length, 1);
    // 再保存：移除旧图 + 新增一张。
    const second = await store.saveNote({
      id: note.id, title: '替换图片', body: '', attachments: [], removedAttachmentIds: [file.id],
      newAttachments: [{ name: '第二张.jpg', mime: 'image/jpeg', dataBase64: PNG_BASE64 }],
    });
    assert.equal(second.attachments.length, 1);
    assert.notEqual(second.attachments[0].id, file.id);
    const names = fs.readdirSync(dir);
    assert.equal(names.length, 1, '旧图片文件应被清理');
    assert(names[0].endsWith('.jpg'));
    await assert.rejects(() => store.readAttachment(note.id, file.id), /附件不存在/);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('随心记回收站：删除、恢复、彻底删除与清空', async () => {
  const { dataDir, store } = tempStore();
  try {
    const a = await store.saveNote({ title: 'A', body: '1' });
    const b = await store.saveNote({ title: 'B', body: '2', newAttachments: [{ name: 'x.png', mime: 'image/png', dataBase64: PNG_BASE64 }] });
    const trashed = await store.deleteNote(a.id);
    assert.ok(trashed.deletedAt);
    assert.equal(store.list().notes.filter((note) => !note.deletedAt).length, 1);
    const restored = await store.restoreNote(a.id);
    assert.equal(restored.deletedAt, null);
    await store.deleteNote(b.id);
    const purged = await store.purgeNote(b.id);
    assert.deepEqual(purged, { count: 1 });
    assert.equal(fs.existsSync(path.join(dataDir, 'attachments', b.id)), false, '彻底删除应移除附件目录');
    await store.deleteNote(a.id);
    assert.deepEqual(await store.purgeAll(), { count: 1 });
    assert.equal(store.list().notes.length, 0);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('随心记导出导入：包含图片、先预览再合并、编号冲突生成新副本', async () => {
  const source = tempStore();
  const target = tempStore();
  try {
    const note = await source.store.saveNote({
      title: '要迁移的笔记', body: '$$\nE=mc^2\n$$', tags: ['物理'], subject: '数学',
      link: { moduleId: 'planner', route: '/today', label: '今日任务' },
      newAttachments: [
        { name: 'a.png', mime: 'image/png', dataBase64: PNG_BASE64 },
        { name: 'b.png', mime: 'image/png', dataBase64: PNG_BASE64 },
      ],
    });
    await source.store.saveNote({ title: '第二篇', body: '内容' });
    const bundle = source.store.buildExport();
    assert.equal(bundle.notes.length, 2);
    assert.equal(bundle.notes[0].attachments.length, 2);
    assert.equal(bundle.notes[0].attachments[0].dataBase64, PNG_BASE64);

    // 非法文件被拒绝。
    assert.throws(() => source.store.parseImport({ format: '别的软件' }), /不是有效的随心记导出文件/);
    const parsed = target.store.parseImport(JSON.parse(JSON.stringify(bundle)));
    assert.equal(parsed.preview.count, 2);
    assert.equal(parsed.preview.attachmentCount, 2);
    assert.deepEqual(parsed.preview.conflicts, []);
    const applied = await target.store.applyImport(parsed.bundle);
    assert.deepEqual(applied, { imported: 2, copied: 0 });
    const moved = target.store.list().notes.find((item) => item.title === '要迁移的笔记');
    assert.equal(moved.attachments.length, 2);
    assert.equal((await target.store.readAttachment(moved.id, moved.attachments[0].id)).dataBase64, PNG_BASE64);

    // 再次导入同一文件：ID 冲突 → 新副本，原笔记不被覆盖。
    const again = target.store.parseImport(JSON.parse(JSON.stringify(bundle)));
    assert.equal(again.preview.conflicts.length, 2);
    const appliedAgain = await target.store.applyImport(again.bundle);
    assert.deepEqual(appliedAgain, { imported: 2, copied: 2 });
    assert.equal(target.store.list().notes.length, 4);
    const original = target.store.list().notes.find((item) => item.id === moved.id);
    assert.equal(original.title, '要迁移的笔记', '原笔记保持不变');
  } finally {
    fs.rmSync(source.dataDir, { recursive: true, force: true });
    fs.rmSync(target.dataDir, { recursive: true, force: true });
  }
});

test('随心记输入校验：非法 MIME、损坏 base64、越界路由与并发保存', async () => {
  const { dataDir, store } = tempStore();
  try {
    await assert.rejects(() => store.saveNote({ title: 'x', newAttachments: [{ name: 'a.exe', mime: 'application/octet-stream', dataBase64: 'AAAA' }] }), /仅支持/);
    await assert.rejects(() => store.saveNote({ title: 'x', newAttachments: [{ name: 'a.png', mime: 'image/png', dataBase64: '不是base64!!' }] }), /base64/);
    // 非本地路由的关联会被清洗为 null，而不是让整次保存失败。
    const dropped = await store.saveNote({ title: 'x', link: { moduleId: 'planner', route: 'https://example.com' } });
    assert.equal(dropped.link, null);
    await assert.rejects(() => store.saveNote({ title: 'x', id: 'BAD ID' }), /编号无效/);
    // 并发保存串行化，最终快照完整且可读。
    const saved = await Promise.all(Array.from({ length: 12 }, (_, index) =>
      store.saveNote({ title: `批量 ${index}`, body: '并发' })));
    assert.equal(new Set(saved.map((note) => note.id)).size, 12);
    assert.equal(store.list().notes.length, 13, '含前面清洗关联时创建的 1 条');
    // 保存失败（数据目录被文件占用）不应产生半截记录。
    const broken = createNotesStore({ dataDir: path.join(dataDir, 'notes.json', 'nested'), moduleIds: [] });
    await assert.rejects(() => broken.saveNote({ title: '失败' }));
    assert.equal(store.list().notes.length, 13);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('随心记桥接：仅信任随心记页面，导入确认需要有效令牌，复习任务先校验', async () => {
  const { dataDir } = tempStore();
  const store = createNotesStore({ dataDir, moduleIds: ['planner'] });
  const handlers = new Map();
  const trusted = { valid: true };
  const manifest = [
    { id: 'planner', name: '学习计划', subject: '学习管理', kind: 'tool', shortcuts: [{ label: '今天的任务', route: '/today' }] },
    { id: 'notes', name: '随心记', subject: '学习管理', kind: 'tool', shortcuts: [] },
  ];
  let opened = null;
  let plannerDraft = null;
  const dialog = {
    showSaveDialog: async () => ({ canceled: false, filePath: path.join(dataDir, 'export.studynotes.json') }),
    showOpenDialog: async () => ({ canceled: false, filePaths: [path.join(dataDir, 'export.studynotes.json')] }),
  };
  registerNotesBridge({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    store, dialog, manifest,
    isTrusted: (event) => event === trusted,
    getStudyContext: () => ({ moduleId: 'planner', route: '/today', label: '学习计划 · 当前页面', moduleName: '学习计划' }),
    openModule: (id, route) => { opened = { id, route }; return { ok: true }; },
    createPlannerTask: async (draft) => { plannerDraft = draft; return { ok: true, id: 't1' }; },
    getWindow: () => null,
  });
  try {
    await assert.rejects(async () => handlers.get('notes:save')({}, { title: 'x' }), /不可信/);
    const saved = await handlers.get('notes:save')(trusted, { title: '桥接笔记', body: 'ok', subject: '学习管理' });
    assert.match(saved.id, /^n_/);
    const listed = await handlers.get('notes:list')(trusted);
    assert.equal(listed.notes.length, 1);
    assert.equal(listed.modules.length, 2);
    assert.equal(listed.studyContext.moduleId, 'planner');
    assert.deepEqual(listed.subjects, ['学习管理'], 'subjects 来自模块清单去重');
    assert.equal(listed.cleanupPending, 0);
    assert.deepEqual(await handlers.get('notes:cleanup-status')(trusted), { cleanupPending: 0 });
    await assert.rejects(async () => handlers.get('notes:cleanup-status')({},), /不可信/);
    await assert.rejects(async () => handlers.get('notes:cleanup-retry')({}, saved.id), /不可信/);
    assert.deepEqual(await handlers.get('notes:cleanup-retry')(trusted, saved.id), { noteId: saved.id, cleanupPending: 0 });

    await handlers.get('notes:open-module')(trusted, 'notes');
    assert.deepEqual(opened, { id: 'notes', route: undefined });
    await assert.rejects(async () => handlers.get('notes:open-module')(trusted, '未知模块', undefined), /未知的学习模块/);

    // 导出 → 导入预览 → 无令牌确认被拒 → 有效令牌确认成功。
    const exported = await handlers.get('notes:export')(trusted);
    assert.equal(exported.canceled, false);
    assert.ok(fs.statSync(exported.filePath).size > 100);
    const picked = await handlers.get('notes:import-pick')(trusted);
    assert.equal(picked.canceled, false);
    assert.equal(picked.count, 1);
    await assert.rejects(async () => handlers.get('notes:import-confirm')(trusted, '错误令牌'), /失效/);
    const imported = await handlers.get('notes:import-confirm')(trusted, picked.token);
    assert.deepEqual(imported, { imported: 1, copied: 1 }, '自身导出再导入：ID 冲突生成新副本');

    // 复习任务：字段先在桥接层校验，再交给学习计划的创建流程。
    await assert.rejects(async () => handlers.get('notes:add-review-task')(trusted, { title: '  ' }), /标题/);
    await assert.rejects(async () => handlers.get('notes:add-review-task')(trusted, { title: 'x', priority: 9 }), /优先级/);
    await assert.rejects(async () => handlers.get('notes:add-review-task')(trusted, { title: 'x', dueDate: '明天' }), /截止日期/);
    const task = await handlers.get('notes:add-review-task')(trusted, { title: '复习：链表', priority: 2, dueDate: '2026-10-25', tags: ['#复习', '链表'] });
    assert.deepEqual(task, { ok: true, id: 't1' });
    assert.deepEqual(plannerDraft, { title: '复习：链表', priority: 2, dueDate: '2026-10-25', tags: ['复习', '链表'], isQuick: false });
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});
