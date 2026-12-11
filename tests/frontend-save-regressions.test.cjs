'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Run the real production functions, isolating only their DOM/IPC/time adapters.
function section(file, start, end) {
  const source = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert(a >= 0 && b > a, `production section not found: ${file} / ${start}`);
  return source.slice(a, b);
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function clock() {
  const timers = new Map(); let sequence = 0;
  return { timers, setTimeout(fn) { timers.set(++sequence, fn); return sequence; }, clearTimeout(id) { timers.delete(id); } };
}
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const noop = () => {};
function notesFixture() {
  const state = { notes: [], selectedId: null, draft: {}, pending: [], savedAttachments: [], removedIds: [], status: 'dirty' };
  const elements = Object.fromEntries(['note-title', 'note-body', 'note-tags'].map((id) => [id, { value: id === 'note-title' ? 'title' : '' }]));
  const saves = [];
  const context = vm.createContext({ state, elements, ...clock(), autosaveTimer: 0, AUTOSAVE_DELAY: 1200,
    editRevision: 0, editSession: 1, savePromise: null,
    bridge: { save(payload) { const d = deferred(); saves.push({ payload, ...d }); return d.promise; } },
    parseTags: (text) => text.split(' ').filter(Boolean), subjectValue: () => '编程', currentLinkFromControls: () => null,
    renderSaveState: noop, renderAttachments: noop, renderList: noop, renderSubjectFilter: noop, renderFootMeta: noop,
    toast: noop, currentNote: () => state.notes.find((note) => note.id === state.selectedId),
    isDirty: () => ['dirty', 'saving', 'error'].includes(state.status), window: { confirm: () => false },
  });
  vm.runInContext(section('2026_10-24_QuickNotes/app.js', '  function markDirty()', '  // 同步重置编辑器') + '\nglobalThis.api = { markDirty, performSave, leaveEditing };', context);
  return { state, elements, saves, api: context.api };
}
function saved(payload, attachments) { return { ...payload, id: 'note-1', tags: [], attachments }; }

test('Notes serializes edits and new attachments made while save is in flight', async () => {
  const f = notesFixture();
  f.state.pending = [{ key: 'a', name: 'a.png', mime: 'image/png', dataUrl: 'data:image/png;base64,YQ==' }];
  const saving = f.api.performSave('auto');
  f.elements['note-body'].value = 'new text';
  f.state.pending.push({ key: 'b', name: 'b.png', mime: 'image/png', dataUrl: 'data:image/png;base64,Yg==' });
  f.api.markDirty();
  assert.equal(f.api.performSave('auto'), saving);
  f.saves[0].resolve(saved(f.saves[0].payload, [{ id: 'image-a', name: 'a.png' }]));
  await settle();
  assert.equal(f.saves.length, 2);
  assert.equal(f.saves[1].payload.body, 'new text');
  assert.equal(f.saves[1].payload.newAttachments.length, 1);
  assert.equal(f.saves[1].payload.newAttachments[0].name, 'b.png');
  assert.equal(f.state.status, 'saving');
  f.saves[1].resolve(saved(f.saves[1].payload, [{ id: 'image-a' }, { id: 'image-b' }]));
  await saving;
  assert.equal(f.state.status, 'saved');
  assert.equal(f.state.pending.length, 0);
  assert.equal(f.state.draft.body, 'new text');
});
test('Notes removes an attachment discarded while its upload was in flight', async () => {
  const f = notesFixture();
  f.state.pending = [{ key: 'a', name: 'a.png', mime: 'image/png', dataUrl: 'data:image/png;base64,YQ==' }];
  const saving = f.api.performSave('auto');
  f.state.pending = []; f.api.markDirty();
  f.saves[0].resolve(saved(f.saves[0].payload, [{ id: 'image-a' }]));
  await settle();
  assert.deepEqual(Array.from(f.saves[1].payload.removedAttachmentIds), ['image-a']);
  assert.equal(f.saves[1].payload.attachments.length, 0);
  f.saves[1].resolve(saved(f.saves[1].payload, []));
  await saving;
  assert.equal(f.state.savedAttachments.length, 0);
});
test('Notes navigation waits for the actual save and a failed save retains the draft', async () => {
  const f = notesFixture();
  f.elements['note-body'].value = 'retain me';
  const saving = f.api.performSave('auto');
  let left = false;
  const leaving = f.api.leaveEditing().then((value) => { left = value; });
  await settle(); assert.equal(left, false);
  f.saves[0].reject(new Error('disk full'));
  await saving; await leaving;
  assert.equal(left, false);
  assert.equal(f.state.status, 'error');
  assert.equal(f.elements['note-body'].value, 'retain me');
});
function englishFixture() {
  const reader = { hidden: false, dataset: { id: 'article-a' } };
  const nodes = { '#reader': reader, '#reader-body': { addEventListener: noop }, '#translate-panel': {}, '#suggest-panel': {} };
  const articles = new Map(['article-a', 'article-b'].map((id) => [id, { id, progress: { offset: 0 } }]));
  const calls = [];
  const context = vm.createContext({ ...clock(), state: { suppressScroll: false }, wordSeq: 0,
    $: (id) => nodes[id], articlesById: () => articles, offset: 0.8, updateProgressBar: () => context.offset,
    bridge: { saveProgress: async (value) => { calls.push({ ...value }); } }, toast: noop,
    stopAutoPrepare: noop, hideWordCard: noop, renderArticleList: noop, restoreScroll: noop, maybeStartAutoPrepare: noop,
    renderReader: (article) => { reader.dataset.id = article.id; }, hideSelectButtons: noop,
  });
  vm.runInContext(section('2026_10-24_FlashEnglish/app.js', '  const pendingProgress', '  // —— 字号 ——') +
    section('2026_10-24_FlashEnglish/app.js', '  async function openArticle(', '  // 渲染完成后') +
    '\nglobalThis.api = { captureProgress, flushProgress, openArticle };', context);
  return { context, calls, reader, articles, api: context.api };
}
test('English prunes deleted article progress so later articles and strict exit can save', async () => {
  const f = englishFixture(), saved = [];
  let writable = false;
  f.context.bridge.saveProgress = async (value) => {
    f.calls.push({ ...value });
    if (!f.articles.has(value.id)) throw new Error('文章不存在');
    if (!writable) throw new Error('disk full');
    saved.push({ ...value });
  };
  await assert.rejects(f.api.flushProgress({ strict: true }), /disk full/);
  f.articles.delete('article-a');
  writable = true;
  f.reader.dataset.id = 'article-b'; f.context.offset = 0.4;
  await f.api.flushProgress();
  const exitError = await f.api.flushProgress({ capture: false, strict: true }).then(() => null, (err) => err.message);
  assert.deepEqual({ calls: f.calls, saved, exitError }, {
    calls: [{ id: 'article-a', offset: 0.8 }, { id: 'article-b', offset: 0.4 }],
    saved: [{ id: 'article-b', offset: 0.4 }],
    exitError: null,
  });
});
test('English skips trashed article progress without hiding a live article write failure', async () => {
  const f = englishFixture();
  const writeError = new Error('disk full');
  f.context.bridge.saveProgress = async (value) => { f.calls.push({ ...value }); throw writeError; };
  await assert.rejects(f.api.flushProgress({ strict: true }), (err) => err === writeError);
  f.articles.get('article-a').deletedAt = '2026-11-19T00:00:00.000Z';
  f.reader.dataset.id = 'article-b'; f.context.offset = 0.6;
  await assert.rejects(f.api.flushProgress({ strict: true }), (err) => err === writeError);
  assert.deepEqual(f.calls, [{ id: 'article-a', offset: 0.8 }, { id: 'article-b', offset: 0.6 }]);
  f.context.bridge.saveProgress = async (value) => { f.calls.push({ ...value }); };
  await f.api.flushProgress({ capture: false, strict: true });
  assert.deepEqual(f.calls.at(-1), { id: 'article-b', offset: 0.6 });
});
test('English captures the old article identity and offset before rendering the next article', async () => {
  const f = englishFixture();
  await f.api.openArticle('article-b');
  await f.api.flushProgress({ capture: false, strict: true });
  assert.equal(f.reader.dataset.id, 'article-b');
  assert.deepEqual(f.calls, [{ id: 'article-a', offset: 0.8 }]);
});
test('English keeps the latest in-flight progress and retries failed snapshots', async () => {
  const f = englishFixture();
  const first = deferred();
  f.context.bridge.saveProgress = (value) => { f.calls.push({ ...value }); return f.calls.length === 1 ? first.promise : Promise.resolve(); };
  const saving = f.api.flushProgress({ strict: true });
  await settle();
  f.context.offset = 0.9; f.api.captureProgress();
  first.resolve(); await saving;
  assert.deepEqual(f.calls, [{ id: 'article-a', offset: 0.8 }, { id: 'article-a', offset: 0.9 }]);
  f.context.bridge.saveProgress = async () => { throw new Error('disk full'); };
  f.context.offset = 0.95;
  await assert.rejects(f.api.flushProgress({ strict: true }), /disk full/);
  f.context.bridge.saveProgress = async (value) => { f.calls.push({ ...value }); };
  await f.api.flushProgress({ capture: false, strict: true });
  assert.equal(f.calls.at(-1).offset, 0.95);
});
test('English retries the latest offset captured while an older save fails', async () => {
  const f = englishFixture(), first = deferred();
  f.context.bridge.saveProgress = (value) => {
    f.calls.push({ ...value });
    return f.calls.length === 1 ? first.promise : Promise.resolve();
  };
  const saving = f.api.flushProgress({ strict: true });
  const failed = assert.rejects(saving, /disk full/);
  await settle();
  f.context.offset = 0.2; f.api.captureProgress();
  first.reject(new Error('disk full')); await failed;
  await f.api.flushProgress({ capture: false, strict: true });
  assert.deepEqual(f.calls, [{ id: 'article-a', offset: 0.8 }, { id: 'article-a', offset: 0.2 }]);
});
test('English refreshes article list when returning from another view after import or restore', () => {
  let rendered = 0;
  const articles = new Map([['a_sample', { id: 'a_sample', deletedAt: null }]]);
  const location = { hash: '#/vocab' };
  const routes = [];
  const context = vm.createContext({ state: { view: 'vocab', selectedId: 'a_sample' },
    document: { querySelectorAll: () => [] }, location,
    history: { replaceState(_state, _title, hash) { routes.push(hash); location.hash = hash; } },
    articlesById: () => articles, window: { FE_ROUTE: require('../2026_10-24_FlashEnglish/route.js') },
    renderArticleList: () => { rendered++; }, renderVocab: noop, renderReviewHome: noop, renderTrash: noop,
    renderExcerptList: noop, hideSelectButtons: noop, hideWordCard: noop, flushProgress: async () => {},
  });
  // 执行完整生产函数及真实路由模块，保留列表刷新和文章地址断言。
  const source = fs.readFileSync(path.resolve(__dirname, '../2026_10-24_FlashEnglish/app.js'), 'utf8');
  const start = source.indexOf('  function setView(');
  const end = source.indexOf('\n  for (const button of document.querySelectorAll', start);
  assert(start >= 0 && end > start, '必须截取完整的英语视图函数');
  vm.runInContext(source.slice(start, end) + '\nsetView("read");', context);
  assert.equal(rendered, 1);
  assert.equal(context.state.view, 'read');
  assert.equal(location.hash, '#/read?article=a_sample');
  assert.deepEqual(routes, ['#/read?article=a_sample']);
  articles.get('a_sample').deletedAt = '2026-11-20T00:00:00.000Z';
  vm.runInContext('setView("vocab"); setView("read");', context);
  assert.equal(rendered, 2);
  assert.equal(location.hash, '#/read', '已删除文章不能继续出现在阅读地址中');
});
function politicsQueue() {
  const context = vm.createContext({ ...clock(), window: {}, toast: noop });
  vm.runInContext(section('2026_10_25_Politics/app.js', '  const pendingFlush', '  // —— 小工具 ——') + '\nglobalThis.api = { debounce, flush: window.__studyToolsFlush };', context);
  return context.api;
}
test('Politics debounce retains only the latest callback for each draft key', async () => {
  const api = politicsQueue(), calls = [];
  for (let i = 0; i < 80; i++) api.debounce('same-key', async () => { calls.push(i); });
  await api.flush();
  assert.deepEqual(calls, [79]);
});
test('Politics flush awaits in-flight saves and propagates a failure before retry', async () => {
  const api = politicsQueue(), d = deferred(); let calls = 0, finished = false;
  api.debounce('draft', async () => { calls++; await d.promise; });
  const flushing = api.flush().then(() => { finished = true; });
  await settle(); assert.equal(finished, false);
  d.resolve(); await flushing; assert.equal(finished, true); assert.equal(calls, 1);
  let fail = true;
  api.debounce('draft', async () => { if (fail) throw new Error('disk full'); calls++; });
  await assert.rejects(api.flush(), /政治草稿保存失败/);
  fail = false; await api.flush(); assert.equal(calls, 2);
});
function desktopCloseFixture({ rendererFlush = async () => {}, backendDrain = async () => {}, backendShutdown = async () => {} } = {}) {
  const calls = [];
  const handlers = new Map();
  const renderer = vm.createContext({ window: { __studyToolsFlush: rendererFlush, dispatchEvent() { calls.push('beforeunload'); } },
    document: { activeElement: { blur() { calls.push('blur'); } } }, Event: class {}, setTimeout(fn) { fn(); } });
  const contents = { isDestroyed: () => false, close() { calls.push('renderer-close'); },
    executeJavaScript(source) { return vm.runInContext(source, renderer); } };
  const context = vm.createContext({
    views: new Map([['codebench', { webContents: contents }]]),
    backend: { async drain() { calls.push('backend-drain'); await backendDrain(); },
      async shutdown() { calls.push('backend-shutdown'); await backendShutdown(); } },
    backendClosed: false, session: { defaultSession: { async flushStorageData() { calls.push('storage'); } } },
    labBridge: { async drain() { calls.push('lab'); } }, notesBridge: { async drain() { calls.push('notes'); } },
    englishBridge: { async drain() { calls.push('english'); } }, politicsBridge: { async drain() { calls.push('politics'); } },
    learningStore: { async drain() { calls.push('learning'); } },
    win: { on(name, callback) { handlers.set(name, callback); }, close() { calls.push('window-close'); } },
    quitting: false, state: {}, boot: { close() {} }, publish() {}, companion: { close() {} }, settingsView: null,
    utilityContents: { isDestroyed: () => true },
    dialog: { showErrorBox(title, message) { calls.push(['error', title, message]); } },
  });
  vm.runInContext(section('desktop/main.cjs', 'async function flushAndClose()', '\nif (!app.requestSingleInstanceLock())') +
    section('desktop/main.cjs', "    win.on('close', (event) => {", "    win.webContents.on('did-finish-load'") , context);
  return { calls, context, close: () => handlers.get('close')({ preventDefault() { calls.push('prevent-close'); } }) };
}

const settleDesktopClose = () => new Promise((resolve) => setImmediate(resolve));

test('桌面关闭等待renderer最后保存、后端队列及正常关库后再销毁窗口', async () => {
  const renderer = deferred(), backend = deferred(), database = deferred();
  const f = desktopCloseFixture({ rendererFlush: () => renderer.promise, backendDrain: () => backend.promise,
    backendShutdown: () => database.promise });
  f.close();
  await settleDesktopClose();
  assert.equal(f.calls.includes('backend-drain'), false);
  assert.equal(f.calls.includes('renderer-close'), false);
  renderer.resolve(); await settleDesktopClose();
  assert.equal(f.calls.includes('backend-drain'), true);
  assert.equal(f.calls.includes('storage'), false);
  assert.equal(f.calls.includes('window-close'), false);
  backend.resolve(); await settleDesktopClose();
  assert.equal(f.calls.includes('backend-shutdown'), true);
  assert.equal(f.calls.includes('renderer-close'), false);
  database.resolve(); await settleDesktopClose();
  assert.equal(f.calls.at(-1), 'window-close');
  assert(f.calls.indexOf('storage') < f.calls.indexOf('backend-shutdown'));
  assert(f.calls.indexOf('backend-shutdown') < f.calls.indexOf('renderer-close'));
  assert.equal(f.context.backendClosed, true);
});

test('桌面renderer保存、后端drain或关库失败均保留窗口并恢复重试保护', async () => {
  for (const failure of ['rendererFlush', 'backendDrain', 'backendShutdown']) {
    const f = desktopCloseFixture({ [failure]: async () => { throw new Error(`${failure} failed`); } });
    f.close(); await settleDesktopClose();
    assert.equal(f.calls.includes('renderer-close'), false, failure);
    assert.equal(f.calls.includes('window-close'), false, failure);
    assert.equal(f.context.state.closing, false, failure);
    assert.equal(f.context.backendClosed, false, failure);
    assert.match(f.calls.at(-1)[2], new RegExp(`${failure} failed`));
  }
});

class Element {
  constructor(tag, cls, text) { this.tag = tag; this.className = cls; this.textContent = text; this.children = []; this.events = new Map(); this.value = ''; this.style = {}; }
  append(...nodes) { for (const node of nodes) { if (node.parent) node.parent.children = node.parent.children.filter((n) => n !== node); node.parent = this; this.children.push(node); } }
  replaceChildren(...nodes) { for (const node of this.children) node.parent = null; this.children = []; this.append(...nodes); }
  addEventListener(name, fn) { this.events.set(name, fn); }
  fire(name) { return this.events.get(name)?.(); }
  all(tag) { return this.children.flatMap((node) => [ ...(node.tag === tag ? [node] : []), ...node.all(tag) ]); }
}
test('Politics guided/independent mode changes preserve all four live draft fields', async () => {
  const root = new Element('root'); const saves = []; let latest;
  const question = { id: 'question-1', prompt: 'question', guided: {}, reference: [], commonIssues: [] };
  const group = { id: 'group-1', chapterId: 'chapter-1', material: { text: 'text' }, questions: [question] };
  const context = vm.createContext({ MATERIALS: [group], route: { params: { id: group.id } },
    chapterById: new Map([['chapter-1', { title: 'chapter' }]]), store: { materialWork: [{ questionId: question.id, steps: { evidence: 'old evidence', answer: 'old answer' } }] },
    el: (tag, cls, text) => new Element(tag, cls, text), sourceLabel: () => '', CONTENT_VERSION: 'v1',
    loadLocalDraft: () => '', saveLocalDraft: noop, debounce: (_key, fn) => { latest = fn; }, refreshStore: async () => {},
    bridge: { saveMaterial: async (value) => saves.push(value) }, toast: noop,
  });
  vm.runInContext(section('2026_10_25_Politics/app.js', '  async function buildMaterial(', '  // ============ 学习记录') + '\nglobalThis.build = buildMaterial;', context);
  await context.build(root);
  const boxes = root.all('textarea');
  boxes[0].value = 'new evidence'; boxes[0].fire('input');
  boxes[3].value = 'new answer'; boxes[3].fire('input');
  const toggle = root.all('button')[0]; toggle.fire('click');
  assert.equal(root.all('textarea')[0], boxes[3]);
  assert.equal(root.all('textarea')[0].value, 'new answer');
  boxes[3].value = 'independent answer'; boxes[3].fire('input');
  await latest();
  assert.equal(saves.at(-1).steps.evidence, 'new evidence');
  assert.equal(saves.at(-1).steps.answer, 'independent answer');
  toggle.fire('click');
  assert.equal(root.all('textarea')[0], boxes[0]);
  assert.equal(root.all('textarea')[0].value, 'new evidence');
  assert.equal(root.all('textarea')[3].value, 'independent answer');
});
