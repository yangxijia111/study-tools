'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const { createEnglishStore, registerEnglishBridge } = require('../desktop/english-store.cjs');

const LIBRARY_REQUEST = '../2026_10-24_FlashEnglish/content/reading-library.js';
const STORE_FILE = require.resolve('../desktop/english-store.cjs');

function libraryFixture(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'english-library-bridge-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const library = [{
    id: 'test-reading', title: '内置阅读测试', level: 'B1', topic: '测试', summary: '仅用于隔离验证',
    pack: {
      format: 'study-tools/english-export', version: 2,
      articles: [{ id: 'a_library', title: '内置阅读测试', text: 'Ocean water is blue.' }],
      items: [{ id: 'w_library', text: 'Ocean', meaning: '海洋', context: { articleId: 'a_library', start: 0, end: 5 } }],
    },
  }];
  const originalLoad = Module._load;
  t.mock.method(Module, '_load', function (request, parent, isMain) {
    if (request === LIBRARY_REQUEST && parent?.filename === STORE_FILE) return library;
    return originalLoad.call(this, request, parent, isMain);
  });
  const store = createEnglishStore({ dataDir, now: () => new Date('2026-11-27T12:00:00.000Z') });
  const handlers = new Map();
  const file = path.join(dataDir, 'synthetic.flashenglish.json');
  fs.writeFileSync(file, JSON.stringify(library[0].pack));
  registerEnglishBridge({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    store, manifest: [], isTrusted: event => event.trusted,
    getWindow: () => null,
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [file] }) },
  });
  const invoke = async (channel, ...args) => {
    const handler = handlers.get(`english:${channel}`);
    assert.equal(typeof handler, 'function', `缺少受控桥接：english:${channel}`);
    return handler({ trusted: true }, ...args);
  };
  return { store, library, handlers, invoke, dataDir };
}

test('英语内置阅读桥：只接受受信页面的白名单 ID，拒绝路径、任意包和未知 ID', async t => {
  const { store, handlers, invoke } = libraryFixture(t);
  const before = store.list();
  const handler = handlers.get('english:import-library-preview');
  assert.equal(typeof handler, 'function', '必须注册内置阅读预览桥');
  assert.throws(() => handler({ trusted: false }, 'test-reading'), /不可信/);
  for (const invalid of [null, '', '../content/private', 'C:\\private.json', 'unknown-reading', { id: 'test-reading' }, { format: 'study-tools/english-export', articles: [], items: [] }]) {
    await assert.rejects(invoke('import-library-preview', invalid), /无效|未找到|不存在/);
  }
  assert.deepEqual(store.list(), before, '非法请求不能写库');
});

test('英语内置阅读桥：预览不写库，确认一次落盘且不修改内置内容缓存', async t => {
  const { store, library, invoke, dataDir } = libraryFixture(t);
  const before = store.list();
  const beforeBytes = fs.readFileSync(path.join(dataDir, 'english.json'), 'utf8');
  const libraryBefore = structuredClone(library);
  const preview = await invoke('import-library-preview', 'test-reading');
  assert.equal(preview.canceled, false);
  assert.equal(typeof preview.file, 'string');
  assert.ok(Number.isInteger(preview.size) && preview.size > 0);
  assert.equal(preview.articles, 1);
  assert.equal(preview.items, 1);
  assert.equal(preview.translations, 0);
  assert.deepEqual(preview.titles, ['内置阅读测试']);
  assert.equal(typeof preview.token, 'string');
  assert.deepEqual(store.list(), before);
  assert.equal(fs.readFileSync(path.join(dataDir, 'english.json'), 'utf8'), beforeBytes);
  const [first, second] = await Promise.all([invoke('import-confirm', preview.token), invoke('import-confirm', preview.token)]);
  assert.deepEqual(first, { articles: 1, items: 1, translations: 0 });
  assert.deepEqual(second, first);
  assert.equal(store.list().articles.length, 1);
  assert.equal(store.list().items.length, 1);
  await assert.rejects(invoke('import-confirm', preview.token), /失效/);
  await store.saveProgress({ id: 'a_library', offset: 0.73 });
  await store.grade({ id: 'w_library', grade: 'remember' });
  const userState = store.list();
  const repeated = await invoke('import-library-preview', 'test-reading');
  assert.equal(repeated.duplicates, 1);
  assert.equal(repeated.articleConflicts, 1);
  assert.equal(repeated.itemConflicts, 1);
  await invoke('import-confirm', repeated.token);
  const listed = createEnglishStore({ dataDir }).list();
  assert.equal(listed.articles.length, 2);
  assert.equal(listed.items.length, 2);
  assert.deepEqual(listed.articles.find(entry => entry.id === 'a_library'), userState.articles[0]);
  assert.deepEqual(listed.items.find(entry => entry.id === 'w_library'), userState.items[0]);
  assert.deepEqual(library, libraryBefore, '预览、冲突合并不能污染 require 缓存中的白名单包');
});

test('英语内置阅读桥：与文件导入共享同一预览确认会话', async t => {
  const { store, invoke } = libraryFixture(t);
  store.list();
  const fromFile = await invoke('import-pick');
  const fromLibrary = await invoke('import-library-preview', 'test-reading');
  await assert.rejects(invoke('import-confirm', fromFile.token), /失效/);
  const newerFile = await invoke('import-pick');
  await assert.rejects(invoke('import-confirm', fromLibrary.token), /失效/);
  await invoke('import-confirm', newerFile.token);
  assert.equal(store.list().articles.length, 1);
});

test('英语真实十包：白名单预览零写入，顺序导入112卡且保留旧学习状态及来源定位', async t => {
  const library = require(LIBRARY_REQUEST);
  assert.equal(library.length, 10);
  assert.equal(library.reduce((sum, entry) => sum + entry.pack.items.length, 0), 112);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'english-real-library-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const store = createEnglishStore({ dataDir, now: () => new Date('2026-11-27T12:00:00.000Z') });
  const oldArticle = await store.saveArticle({ title: '用户原有文章', text: 'Keep this existing reading progress.' });
  await store.saveProgress({ id: oldArticle.id, offset: 0.73 });
  const oldItem = await store.saveItem({ text: 'Keep', meaning: '保留', context: { articleId: oldArticle.id, start: 0, end: 4, sentence: oldArticle.text } });
  await store.grade({ id: oldItem.id, grade: 'remember' });
  const original = store.list();
  const handlers = new Map();
  registerEnglishBridge({ ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    store, manifest: [], isTrusted: event => event.trusted, getWindow: () => null });
  const invoke = (channel, ...args) => handlers.get(`english:${channel}`)({ trusted: true }, ...args);
  let importedCards = 0;
  for (const [index, entry] of library.entries()) {
    const count = index < 4 ? 10 : 12;
    const before = store.list();
    const bytes = fs.readFileSync(path.join(dataDir, 'english.json'));
    const preview = await invoke('import-library-preview', entry.id);
    assert.equal(preview.articles, 1);
    assert.equal(preview.items, count);
    assert.equal(preview.duplicates, 0);
    assert.deepEqual(fs.readFileSync(path.join(dataDir, 'english.json')), bytes);
    assert.deepEqual(store.list(), before);
    assert.deepEqual(await invoke('import-confirm', preview.token), { articles: 1, items: count, translations: 0 });
    const after = store.list();
    for (const prior of before.articles) assert.deepEqual(after.articles.find(article => article.id === prior.id), prior);
    for (const prior of before.items) assert.deepEqual(after.items.find(item => item.id === prior.id), prior);
    const article = after.articles.find(article => article.id === entry.pack.articles[0].id);
    for (const key of ['title', 'text', 'author', 'source', 'link']) assert.equal(article[key], entry.pack.articles[0][key]);
    const cards = after.items.filter(item => item.context.articleId === article.id);
    assert.equal(cards.length, count);
    for (const card of cards) assert.equal(article.text.slice(card.context.start, card.context.end), card.text);
    assert.deepEqual(after.reviewedLog, original.reviewedLog);
    importedCards += count;
  }
  const reloaded = createEnglishStore({ dataDir }).list();
  assert.equal(reloaded.articles.length, original.articles.length + 10);
  assert.equal(reloaded.items.length, original.items.length + 112);
  assert.equal(importedCards, 112);
  assert.deepEqual(reloaded.articles.find(article => article.id === oldArticle.id), original.articles[0]);
  assert.deepEqual(reloaded.items.find(item => item.id === oldItem.id), original.items[0]);
  assert.equal(new Set(reloaded.items.map(item => item.id)).size, reloaded.items.length);
});
