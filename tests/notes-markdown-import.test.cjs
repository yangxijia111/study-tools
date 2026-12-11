'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createNotesStore, registerNotesBridge, EXPORT_FORMAT } = require('../desktop/notes-store.cjs');

const MAX_BODY_CHARS = 200000;
const fixturesRoot = path.resolve(__dirname, '../.cache/notes-markdown-tests');

function setup(t, initialStore) {
  fs.mkdirSync(fixturesRoot, { recursive: true });
  const directory = fs.mkdtempSync(path.join(fixturesRoot, 'case-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const store = initialStore ?? createNotesStore({ dataDir: path.join(directory, 'data') });
  const handlers = new Map();
  const trusted = {};
  const dialogs = { openChoice: { canceled: true }, saveChoice: { canceled: true }, openOptions: [], saveOptions: [] };
  registerNotesBridge({
    ipcMain: { handle: (channel, callback) => handlers.set(channel, callback) },
    store, manifest: [], isTrusted: event => event === trusted, getWindow: () => null,
    dialog: {
      showOpenDialog: async (_window, options) => { dialogs.openOptions.push(options); return dialogs.openChoice; },
      showSaveDialog: async (_window, options) => { dialogs.saveOptions.push(options); return dialogs.saveChoice; },
    },
  });
  return {
    directory, store, dialogs, handlers,
    invoke: (channel, ...args) => handlers.get(`notes:${channel}`)(trusted, ...args),
    choose(name, content) {
      const file = path.join(directory, name);
      fs.writeFileSync(file, content);
      dialogs.openChoice = { canceled: false, filePaths: [file] };
      return file;
    },
  };
}

test('Markdown 中文与 BOM：预览不写笔记，确认仅新增，保存及重开保留全部正文空白', async t => {
  const fixture = setup(t);
  const original = await fixture.store.saveNote({ title: '中文标题', body: '原有笔记' });
  const body = '  \r\n# 中文标题\r\n\r\n```python\r\n  print("中文")  \r\n\r\n\r\n\r\n```\r\n\r\n  ';
  fixture.choose('中文.MD', `\uFEFF${body}`);
  const preview = await fixture.invoke('import-pick');
  assert.equal(preview.kind, 'markdown');
  assert.equal(preview.count, 1);
  assert.deepEqual(preview.titles, ['中文标题']);
  assert.deepEqual(preview.conflicts, []);
  assert.equal(preview.attachmentCount, 0);
  assert.equal(fixture.store.list().notes.length, 1);
  assert.deepEqual(fixture.dialogs.openOptions[0].filters.flatMap(filter => filter.extensions).sort(), ['json', 'markdown', 'md']);
  const result = await fixture.invoke('import-confirm', preview.token);
  assert.deepEqual(result, { imported: 1, copied: 0, noteId: result.noteId });
  assert.match(result.noteId, /^n_/);
  assert.notEqual(result.noteId, original.id);
  const imported = fixture.store.list().notes.find(note => note.id === result.noteId);
  assert.equal(imported.body, body);
  assert.equal(fixture.store.list().notes.find(note => note.id === original.id).body, '原有笔记');
  await fixture.store.saveNote({ ...imported, title: '再保存' });
  const reopened = createNotesStore({ dataDir: fixture.store.dataDirectory });
  assert.equal(reopened.list().notes.find(note => note.id === result.noteId).body, body);
  const disk = JSON.parse(fs.readFileSync(path.join(fixture.store.dataDirectory, 'notes.json'), 'utf8'));
  assert.equal(disk.version, 1);
  assert.ok(disk.notes.every(note => Object.keys(note).every(key => !key.startsWith('__'))));
  await assert.rejects(fixture.invoke('import-confirm', preview.token), /失效/);
});

test('Markdown 标题：忽略围栏内标题，支持 setext，无一级标题时使用文件名', async t => {
  const cases = [
    ['反引号.md', '```md\n# 假标题\n```\n# 真标题 ###\n正文', '真标题'],
    ['波浪围栏.markdown', '~~~~txt\n# 假标题\n```\n# 仍在围栏\n~~~~\n# 波浪后标题', '波浪后标题'],
    ['长围栏.md', '````\n# 假标题\n```\n# 仍在围栏\n````\n# 长围栏后', '长围栏后'],
    ['缩进围栏.md', '   ```md\n# 假标题\n   ```\n   # 缩进标题', '缩进标题'],
    ['setext.md', '```\n假标题\n===\n```\n真正标题\n=====\n正文', '真正标题'],
    ['首个标题.md', '# 首个\n# 第二个', '首个'],
    ['没有一级标题.MARKDOWN', '## 二级标题\n#不是标题\n内容', '没有一级标题'],
    ['未闭合围栏.md', '```\n# 不是标题', '未闭合围栏'],
    ['缩进代码.md', '    # 缩进代码\n正文', '缩进代码'],
    ['JSON样式.md', '{"title":"不能按 JSON 导入"}', 'JSON样式'],
  ];
  for (const [filename, body, title] of cases) {
    const fixture = setup(t);
    fixture.choose(filename, body);
    const preview = await fixture.invoke('import-pick');
    assert.equal(preview.kind, 'markdown', filename);
    assert.deepEqual(preview.titles, [title], filename);
    const result = await fixture.invoke('import-confirm', preview.token);
    assert.equal(fixture.store.list().notes[0].body, body, filename);
    assert.equal(fixture.store.list().notes[0].id, result.noteId, filename);
  }
});

test('Markdown 空文件与错误编码：明确拒绝，失败不产生可确认的笔记', async t => {
  const fixture = setup(t);
  const cases = [
    ['', /内容为空/], ['\uFEFF', /内容为空/], [' \r\n\t', /内容为空/],
    [Buffer.from([0xff, 0xfe, 0x23, 0]), /UTF-8/],
    [Buffer.from([0xc0, 0xaf]), /UTF-8/],
    [Buffer.from([0x23, 0x20, 0xe4, 0xb8]), /UTF-8/],
  ];
  for (const [content, message] of cases) {
    fixture.choose('无效.md', content);
    await assert.rejects(fixture.invoke('import-pick'), message);
    assert.equal(fixture.store.list().notes.length, 0);
  }
  await assert.rejects(fixture.invoke('import-confirm', '无令牌'), /失效/);
});

test('Markdown 限额：字节和字符超限拒绝，不截断；20 万中文字符及 BOM 边界可导入', async t => {
  const fixture = setup(t);
  fixture.choose('字节超限.md', Buffer.alloc(MAX_BODY_CHARS * 3 + 4, 0x61));
  await assert.rejects(fixture.invoke('import-pick'), /字节上限/);
  fixture.choose('字符超限.md', 'a'.repeat(MAX_BODY_CHARS + 1));
  await assert.rejects(fixture.invoke('import-pick'), /200000.*字符/);
  fixture.choose('中文超限.md', '文'.repeat(MAX_BODY_CHARS + 1));
  await assert.rejects(fixture.invoke('import-pick'), /200000.*字符/);
  assert.equal(fixture.store.list().notes.length, 0);
  const body = '文'.repeat(MAX_BODY_CHARS);
  fixture.choose('边界.md', `\uFEFF${body}`);
  const preview = await fixture.invoke('import-pick');
  assert.equal(preview.size, 600003);
  const result = await fixture.invoke('import-confirm', preview.token);
  assert.equal(fixture.store.list().notes.find(note => note.id === result.noteId).body, body);
});

test('Markdown 确认：双击共用一次提交，旧确认完成不撤销新预览，成功后令牌失效', async t => {
  const fixture = setup(t);
  const apply = fixture.store.applyImport;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let calls = 0;
  fixture.store.applyImport = async bundle => {
    calls++;
    if (calls === 1) await gate;
    return apply(bundle);
  };
  fixture.choose('第一篇.md', '# 第一篇');
  const first = await fixture.invoke('import-pick');
  const a = fixture.invoke('import-confirm', first.token);
  const b = fixture.invoke('import-confirm', first.token);
  await Promise.resolve();
  assert.equal(calls, 1);
  fixture.choose('第二篇.md', '# 第二篇');
  const next = await fixture.invoke('import-pick');
  release();
  const results = await Promise.all([a, b]);
  assert.deepEqual(results[0], results[1]);
  assert.equal(fixture.store.list().notes.length, 1);
  await assert.rejects(fixture.invoke('import-confirm', first.token), /失效/);
  const final = await fixture.invoke('import-confirm', next.token);
  assert.notEqual(final.noteId, results[0].noteId);
  assert.equal(calls, 2);
  assert.equal(fixture.store.list().notes.length, 2);
});

test('Markdown 确认：提交失败可用原令牌重试，取消选文件不创建笔记', async t => {
  const fixture = setup(t);
  assert.deepEqual(await fixture.invoke('import-pick'), { canceled: true });
  assert.equal(fs.existsSync(path.join(fixture.store.dataDirectory, 'notes.json')), false);
  fixture.choose('重试.md', '# 重试\n\n正文');
  const preview = await fixture.invoke('import-pick');
  const apply = fixture.store.applyImport;
  let calls = 0;
  fixture.store.applyImport = bundle => {
    if (++calls === 1) return Promise.reject(new Error('模拟磁盘失败'));
    return apply(bundle);
  };
  await assert.rejects(fixture.invoke('import-confirm', preview.token), /模拟磁盘失败/);
  assert.equal(fixture.store.list().notes.length, 0);
  const result = await fixture.invoke('import-confirm', preview.token);
  assert.equal(result.imported, 1);
  assert.equal(calls, 2);
  assert.equal(fixture.store.list().notes.length, 1);
});

test('JSON 备份兼容：原文完整往返，返回 backup kind，确认保持旧形状与冲突复制语义', async t => {
  const fixture = setup(t);
  const body = ' \r\n```txt\r\n\r\n\r\n\r\n内容  \r\n```\r\n ';
  const original = await fixture.store.saveNote({ title: '原笔记', body });
  const bundle = fixture.store.buildExport();
  assert.equal(bundle.format, EXPORT_FORMAT);
  fixture.choose('备份.studynotes.json', JSON.stringify(bundle));
  const preview = await fixture.invoke('import-pick');
  assert.equal(preview.kind, 'backup');
  assert.deepEqual(preview.conflicts, [original.id]);
  const result = await fixture.invoke('import-confirm', preview.token);
  assert.deepEqual(result, { imported: 1, copied: 1 });
  assert.equal(fixture.store.list().notes.length, 2);
  assert.ok(fixture.store.list().notes.every(note => note.body === body));
  fixture.dialogs.saveChoice = { canceled: false, filePath: path.join(fixture.directory, '再次备份.json') };
  const exported = await fixture.invoke('export');
  assert.equal(exported.notes, 2);
  assert.ok(JSON.parse(fs.readFileSync(exported.filePath, 'utf8')).notes.every(note => note.body === body));
});

test('Markdown 单篇导出：使用安全默认文件名，UTF-8 只写原始正文，取消不落盘', async t => {
  const fixture = setup(t);
  const body = '\uFEFF \r\n# 自带标题\r\n\r\n```txt\r\n  文本  \r\n\r\n\r\n\r\n```\r\n  ';
  const filePath = path.join(fixture.directory, '输出.md');
  fixture.dialogs.saveChoice = { canceled: false, filePath };
  const result = await fixture.invoke('export-markdown', { title: '../CON:<标题>?* ', body });
  assert.deepEqual(result, { canceled: false, filePath });
  assert.deepEqual(fs.readFileSync(filePath), Buffer.from(body, 'utf8'));
  const options = fixture.dialogs.saveOptions[0];
  assert.match(options.defaultPath, /\.md$/);
  assert.equal(path.basename(options.defaultPath), options.defaultPath);
  assert.doesNotMatch(options.defaultPath, /[<>:"/\\|?*\x00-\x1f]/);
  assert.equal(fixture.store.list().notes.length, 0);
  fixture.dialogs.saveChoice = { canceled: true, filePath };
  assert.deepEqual(await fixture.invoke('export-markdown', { title: '取消', body: '不应覆盖' }), { canceled: true });
  assert.deepEqual(fs.readFileSync(filePath), Buffer.from(body, 'utf8'));
  assert.throws(() => fixture.handlers.get('notes:export-markdown')({}, { title: 'x', body }), /不可信/);
});

test('Markdown 导出校验：拒绝错误类型、超限及无效 Unicode，允许空正文且不做静默截断', async t => {
  const fixture = setup(t);
  for (const payload of [null, {}, { title: 1, body: '' }, { title: 'x', body: [] }]) {
    await assert.rejects(fixture.invoke('export-markdown', payload), /文本/);
  }
  await assert.rejects(fixture.invoke('export-markdown', { title: 'x'.repeat(201), body: '' }), /标题.*200/);
  await assert.rejects(fixture.invoke('export-markdown', { title: 'x', body: '文'.repeat(MAX_BODY_CHARS + 1) }), /正文.*200000/);
  await assert.rejects(fixture.invoke('export-markdown', { title: 'x', body: '\ud800' }), /无效字符/);
  assert.equal(fixture.dialogs.saveOptions.length, 0);
  const filePath = path.join(fixture.directory, '空正文.md');
  fixture.dialogs.saveChoice = { canceled: false, filePath };
  assert.deepEqual(await fixture.invoke('export-markdown', { title: '', body: '' }), { canceled: false, filePath });
  assert.equal(fs.statSync(filePath).size, 0);
  for (const title of ['CON', 'NUL.txt', 'COM1', 'LPT9.md', '..', '/\\', '汉'.repeat(200)]) {
    fixture.dialogs.saveChoice = { canceled: true };
    await fixture.invoke('export-markdown', { title, body: '' });
    const name = fixture.dialogs.saveOptions.at(-1).defaultPath;
    assert.match(name, /\.md$/);
    assert.doesNotMatch(name, /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i);
    assert.doesNotMatch(name, /[<>:"/\\|?*\x00-\x1f]/);
  }
});

test('preload exportMarkdown：只通过 notes:export-markdown 通道转发单篇 payload', async () => {
  const calls = [];
  let bridge;
  const marker = Promise.resolve({ canceled: true });
  const electron = {
    contextBridge: { exposeInMainWorld: (name, api) => { assert.equal(name, 'studyNotes'); bridge = api; } },
    ipcRenderer: { invoke: (...args) => { calls.push(args); return marker; } },
  };
  const script = fs.readFileSync(path.resolve(__dirname, '../desktop/notes-preload.cjs'), 'utf8');
  vm.runInNewContext(script, { require: name => { assert.equal(name, 'electron'); return electron; } });
  const payload = { title: '标题', body: '\n原文  \n' };
  assert.strictEqual(bridge.exportMarkdown(payload), marker);
  assert.deepEqual(calls, [['notes:export-markdown', payload]]);
});
