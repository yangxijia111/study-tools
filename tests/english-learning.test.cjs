'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// 执行真实前端函数，仅替换 DOM、IPC 与时钟适配层。
const source = fs.readFileSync(path.resolve(__dirname, '../2026_10-24_FlashEnglish/app.js'), 'utf8');
function section(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert(a >= 0 && b > a, `找不到生产函数：${start}`);
  return source.slice(a, b);
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const noop = () => {};
class Node {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.events = {};
    this.textContent = ''; this.hidden = false; this.disabled = false; this.value = ''; this.style = {};
    this.classList = { add: noop, remove: noop, toggle: noop };
  }
  get textContent() { return this._text || ''; }
  set textContent(value) { this._text = value; this.children = []; }
  append(...nodes) { this.children.push(...nodes); }
  addEventListener(name, fn) { this.events[name] = fn; }
  setAttribute(name, value) { this[name] = value; }
  focus() {}
  showModal() { this.open = true; }
  close(value) { this.open = false; this.returnValue = value; }
  descendants(tag) { return this.children.filter((child) => child instanceof Node).flatMap((child) => [...(child.tagName === tag.toUpperCase() ? [child] : []), ...child.descendants(tag)]); }
}
function reviewFixture() {
  const nodes = new Map();
  const $ = (id) => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
  const grades = [new Node('button'), new Node('button'), new Node('button')];
  const session = { queue: ['word-a', 'word-b'], index: 0, mode: 'flip', stats: { remember: 0, fuzzy: 0, forgot: 0 }, lastResult: null };
  const state = { session, view: 'review' }, calls = [], timers = [], messages = [];
  const item = { id: 'word-a', review: { box: 0, due: '2026-11-27' } };
  const response = deferred();
  const context = vm.createContext({ state, $, document: { querySelectorAll: () => grades },
    bridge: { grade: async (value) => { calls.push(value); return response.promise; } },
    INTERVALS: [1, 2, 4, 7, 15, 30, 60, 120], itemsById: () => new Map([[item.id, item]]),
    refresh: async () => {}, toast: (message) => messages.push(message),
    setTimeout: (fn) => { timers.push(fn); }, showCard: () => { context.shown++; }, finishSession: () => { context.finished++; }, shown: 0, finished: 0,
  });
  vm.runInContext(section('  async function submitGrade(', '  function finishSession(') + '\nglobalThis.submitGrade = submitGrade;', context);
  $('#card-back').hidden = false;
  return { context, state, session, calls, timers, grades, response, messages, $ };
}
const result = () => ({ repeated: false, review: { box: 1, due: '2026-11-29' } });

test('复习反馈在 IPC 与下一张延时期间均拒绝重复键盘提交', async () => {
  const f = reviewFixture();
  const first = f.context.submitGrade('remember');
  const duplicate = f.context.submitGrade('forgot');
  assert.equal(f.calls.length, 1, '同一张卡片只能产生一次在途反馈');
  f.response.resolve(result()); await first; await duplicate;
  await f.context.submitGrade('fuzzy');
  assert.equal(f.calls.length, 1, '等待下一张期间也不能再次反馈');
  f.timers.forEach((fn) => fn());
  assert.equal(f.session.index, 1);
  assert.equal(f.context.shown, 1);
  assert.equal(f.session.stats.remember, 1);
});
test('结束复习后到达的反馈不会排入旧会话回调或改写提示', async () => {
  const f = reviewFixture();
  const pending = f.context.submitGrade('remember');
  f.state.session = null;
  f.response.resolve(result()); await pending;
  assert.equal(f.timers.length, 0);
  assert.equal(f.$('#next-due-hint').textContent, '');
});
test('旧会话的延时回调不能推进后来开始的新会话', async () => {
  const f = reviewFixture();
  const pending = f.context.submitGrade('remember');
  f.response.resolve(result()); await pending;
  const replacement = { queue: ['word-b'], index: 0 };
  f.state.session = replacement;
  f.timers.forEach((fn) => fn());
  assert.equal(f.session.index, 0);
  assert.equal(replacement.index, 0);
  assert.equal(f.context.shown, 0);
});
test('未翻面不能提交反馈，保存失败后允许重试且不增加统计', async () => {
  const f = reviewFixture();
  const originalGrade = f.context.bridge.grade;
  f.context.bridge.grade = async (value) => { f.calls.push(value); return result(); };
  f.$('#card-back').hidden = true;
  await f.context.submitGrade('remember');
  assert.equal(f.calls.length, 0);
  f.context.bridge.grade = originalGrade;
  f.$('#card-back').hidden = false;
  const pending = f.context.submitGrade('remember');
  f.response.reject(new Error('磁盘写入失败')); await pending;
  assert.equal(f.session.stats.remember, 0);
  assert.equal(f.grades.every((button) => !button.disabled), true);
  f.context.bridge.grade = async (value) => { f.calls.push(value); return result(); };
  await f.context.submitGrade('remember');
  assert.equal(f.calls.length, 2);
  assert.equal(f.session.stats.remember, 1);
});

test('词句本中已删除的原文显示删除状态且不再提供原文定位', () => {
  const nodes = new Map();
  const $ = (id) => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
  const article = { id: 'article-a', title: '已删除文章', deletedAt: '2026-11-26T00:00:00.000Z' };
  const item = { id: 'word-a', text: 'water', tags: [], review: { box: 0, due: '2026-11-27' }, context: { articleId: article.id, start: 0, end: 5, sentence: 'water flows', stale: false } };
  const context = vm.createContext({ $, state: { items: [item], vocabSearch: '', vocabTag: 'all', vocabSource: 'all', today: '2026-11-27' },
    document: { createElement: (tag) => new Node(tag) }, articlesById: () => new Map([[article.id, article]]),
    dueLabel: (value) => value, renderVocabFilters: noop,
  });
  vm.runInContext(section('  function renderVocab() {', '  function renderVocabFilters(') + '\nrenderVocab();', context);
  const list = $('#vocab-list');
  assert.equal(list.descendants('button').some((button) => button.textContent.includes('原文定位')), false);
  assert.equal(list.descendants('span').some((span) => span.textContent === '原文已删除'), true);
});

function maskedSentence(sentence, text, hideTarget = true) {
  const target = new Node();
  const context = vm.createContext({ document: { createElement: (tag) => new Node(tag) } });
  vm.runInContext(section('  function renderContextSentence(', '  function revealCard(') + '\nglobalThis.renderContextSentence = renderContextSentence;', context);
  context.renderContextSentence(target, { text, context: { sentence } }, hideTarget);
  const plain = (node) => typeof node === 'string' ? node : node.textContent + node.children.map(plain).join('');
  return { target, text: plain(target), holes: target.descendants('span').length };
}
test('拼写自测遮住原句中所有完整目标，不泄露第二次及大小写命中', () => {
  const result = maskedSentence('We share because we SHARE.', 'share');
  assert.equal(result.holes, 2);
  assert.doesNotMatch(result.text, /share/i);
});
test('拼写遮挡不命中词内子串、连字符词或词形变化', () => {
  const result = maskedSentence("The he he's well-he he-he them he.", 'he');
  assert.equal(result.holes, 2);
  assert.match(result.text, /The/);
  assert.match(result.text, /he's well-he he-he them/);
});
test('拼写遮挡支持完整短语、撇号及连字符，且翻卡保留原句', () => {
  assert.equal(maskedSentence('In fact, in FACT we learn.', 'in fact').holes, 2);
  assert.equal(maskedSentence("Today's plans differ from today's forecast.", "today's").holes, 2);
  assert.equal(maskedSentence('Well-known examples are well-known.', 'well-known').holes, 2);
  assert.equal(maskedSentence('Water flows.', 'water', false).text, '“Water flows.”');
});

function libraryFixture() {
  const nodes = new Map();
  const $ = (id) => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
  const original = { id: 'article-water', kind: 'article', title: 'Water Moves', text: 'Water moves. Water returns.', author: '原创学习短文', source: '已核验来源', link: 'https://example.org/source' };
  const entry = { id: 'water-cycle', title: original.title, level: 'A2–B1', topic: '水循环', summary: '阅读水的循环。', pack: { articles: [original], items: [{ id: 'water-card' }] } };
  const state = { articles: [], items: [] }, calls = [], opened = [], messages = [];
  const preview = { token: 'preview-water', articles: 1, items: 1, titles: [original.title] };
  const context = vm.createContext({ $, state, window: { FE_READING_LIBRARY: [entry] },
    WORD_RE: /[A-Za-z]+(?:[’'][A-Za-z]+)?(?:-[A-Za-z]+)*/g,
    document: { createElement: (tag) => new Node(tag) },
    bridge: {
      importLibraryPreview: async (id) => { calls.push(['preview', id]); return preview; },
      importPick: async () => { calls.push(['pick']); return preview; },
      importConfirm: async (token) => { calls.push(['confirm', token]); state.articles.push({ ...original }); return { articles: 1, items: 1 }; },
    }, refresh: async () => {}, setView: (view) => { state.view = view; }, openArticle: async (id) => opened.push(id), toast: (message) => messages.push(message),
  });
  vm.runInContext(section("  const dlgImport = $('#dlg-import');", '  // —— 复习任务联动学习计划 ——') + '\nglobalThis.libraryApi = { renderReadingLibrary, previewLibraryEntry, showImportPreview };', context);
  return { $, state, entry, original, calls, opened, messages, preview, context, api: context.libraryApi };
}
test('精选目录离线展示主题、教学估计难度、词卡数量和来源，浏览不调用导入', () => {
  const f = libraryFixture();
  f.$('#btn-reading-library').events.click();
  assert.equal(f.$('#dlg-reading-library').open, true);
  const card = f.$('#reading-library-list').children[0];
  const paragraphs = card.descendants('p').map((node) => node.textContent).join('\n');
  assert.match(paragraphs, /水循环.*A2–B1（教学估计）.*4 词.*1 张词句卡/);
  assert.match(paragraphs, /已核验来源.*https:\/\/example.org\/source/);
  assert.deepEqual(f.calls, []);
  assert.equal(f.state.articles.length, 0);
});
test('精选预览只传白名单ID，取消或Esc不确认且清除旧令牌', async () => {
  const f = libraryFixture();
  f.$('#btn-reading-library').events.click();
  await f.api.previewLibraryEntry(f.entry, new Node('button'));
  assert.deepEqual(f.calls, [['preview', 'water-cycle']]);
  assert.equal(f.$('#dlg-import').open, true);
  assert.equal(f.$('#dlg-import').dataset.token, 'preview-water');
  assert.equal(f.state.articles.length, 0);
  f.$('#import-cancel').events.click();
  await f.$('#import-confirm').events.click();
  assert.equal(f.calls.length, 1);
  assert.equal(f.$('#dlg-import').dataset.token, undefined);
  f.api.showImportPreview(f.preview, '再次预览', f.entry.id);
  f.$('#dlg-import').events.cancel();
  assert.equal(f.$('#dlg-import').dataset.token, undefined);
  assert.equal(f.$('#dlg-import').dataset.libraryId, undefined);
});
test('精选只有确认才导入，成功后打开阅读且已有内容明确提示副本语义', async () => {
  const f = libraryFixture();
  f.$('#btn-reading-library').events.click();
  await f.api.previewLibraryEntry(f.entry, new Node('button'));
  await f.$('#import-confirm').events.click();
  assert.deepEqual(f.calls, [['preview', 'water-cycle'], ['confirm', 'preview-water']]);
  assert.equal(f.state.articles.length, 1);
  assert.equal(f.state.view, 'read');
  assert.deepEqual(f.opened, ['article-water']);
  assert.equal(f.$('#dlg-import').dataset.token, undefined);
  f.api.renderReadingLibrary();
  const labels = f.$('#reading-library-list').descendants('button').map((node) => node.textContent);
  assert.deepEqual(labels, ['阅读已导入文章', '再次预览导入（会新增副本）']);
});
test('预览异常保留目录可重试，已关闭目录的迟到响应不会弹出导入', async () => {
  const f = libraryFixture(), button = new Node('button');
  f.$('#btn-reading-library').events.click();
  f.context.bridge.importLibraryPreview = async () => { throw new Error('校验失败'); };
  await f.api.previewLibraryEntry(f.entry, button);
  assert.equal(button.disabled, false);
  assert.equal(f.$('#dlg-reading-library').open, true);
  assert.match(f.messages[0], /校验失败/);
  const pending = deferred();
  f.context.bridge.importLibraryPreview = () => pending.promise;
  const previewing = f.api.previewLibraryEntry(f.entry, button);
  f.$('#reading-library-close').events.click();
  pending.resolve(f.preview); await previewing;
  assert.notEqual(f.$('#dlg-import').open, true);
  assert.equal(f.$('#dlg-import').dataset.token, undefined);
});
test('目录关闭后重开不会展示或确认上一轮迟到的预览令牌', async () => {
  const f = libraryFixture(), pending = deferred();
  f.$('#btn-reading-library').events.click();
  f.context.bridge.importLibraryPreview = () => pending.promise;
  const oldRequest = f.api.previewLibraryEntry(f.entry, new Node('button'));
  f.$('#reading-library-close').events.click();
  f.$('#btn-reading-library').events.click();
  pending.resolve({ ...f.preview, token: 'stale-token' }); await oldRequest;
  assert.equal(f.$('#dlg-reading-library').open, true);
  assert.notEqual(f.$('#dlg-import').open, true);
  assert.equal(f.$('#dlg-import').dataset.token, undefined);
  await f.$('#import-confirm').events.click();
  assert.deepEqual(f.calls, []);
});
test('目录重开可立即请求新预览，旧响应和清理不能覆盖新请求', async () => {
  const f = libraryFixture(), old = deferred(), current = deferred();
  let requests = 0;
  f.context.bridge.importLibraryPreview = () => (++requests === 1 ? old.promise : current.promise);
  f.$('#btn-reading-library').events.click();
  const oldRequest = f.api.previewLibraryEntry(f.entry, new Node('button'));
  f.$('#reading-library-close').events.click();
  f.$('#btn-reading-library').events.click();
  const currentRequest = f.api.previewLibraryEntry(f.entry, new Node('button'));
  assert.equal(requests, 2, '新目录不应被上一轮的在途锁阻塞');
  old.resolve({ ...f.preview, token: 'stale-token' }); await oldRequest;
  assert.equal(f.$('#dlg-import').dataset.token, undefined);
  await f.api.previewLibraryEntry(f.entry, new Node('button'));
  assert.equal(requests, 2, '旧请求完成不能清掉新请求的在途锁');
  current.resolve({ ...f.preview, token: 'current-token' }); await currentRequest;
  assert.equal(f.$('#dlg-import').dataset.token, 'current-token');
});
test('导入确认在途时锁取消、Esc与新预览，失败后原令牌仍可重试', async () => {
  const f = libraryFixture(), pending = deferred();
  f.api.showImportPreview(f.preview, '原预览', f.entry.id);
  f.context.bridge.importConfirm = (token) => { f.calls.push(['confirm', token]); return pending.promise; };
  const confirming = f.$('#import-confirm').events.click();
  assert.equal(f.$('#import-cancel').disabled, true);
  f.$('#import-cancel').events.click();
  let prevented = false;
  f.$('#dlg-import').events.cancel({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  f.$('#btn-reading-library').events.click();
  await f.$('#btn-import').events.click();
  await f.api.previewLibraryEntry(f.entry, new Node('button'));
  f.api.showImportPreview({ ...f.preview, token: 'new-token' }, '不能插入的新预览');
  assert.equal(f.$('#dlg-import').open, true);
  assert.equal(f.$('#dlg-import').dataset.token, 'preview-water');
  assert.deepEqual(f.calls, [['confirm', 'preview-water']]);
  pending.reject(new Error('磁盘写入失败')); await confirming;
  assert.equal(f.$('#import-cancel').disabled, false);
  assert.equal(f.$('#dlg-import').dataset.token, 'preview-water');
  f.context.bridge.importConfirm = async (token) => { f.calls.push(['confirm', token]); return { articles: 1, items: 1 }; };
  await f.$('#import-confirm').events.click();
  assert.deepEqual(f.calls, [['confirm', 'preview-water'], ['confirm', 'preview-water']]);
  assert.equal(f.$('#dlg-import').open, false);
});
test('文件导入继续复用相同真实预览并保留正文重复与编号冲突提示', async () => {
  const f = libraryFixture();
  Object.assign(f.preview, { duplicates: 1, duplicateTitles: ['Water Moves'], articleConflicts: 1, itemConflicts: 1 });
  await f.$('#btn-import').events.click();
  assert.deepEqual(f.calls, [['pick']]);
  assert.match(f.$('#import-summary').textContent, /将保存为新副本/);
  assert.match(f.$('#import-duplicates').textContent, /Water Moves.*确认导入后仍会全部入库/);
  assert.equal(f.$('#dlg-import').dataset.libraryId, undefined);
});

function progressFixture() {
  const nodes = new Map();
  const $ = (id) => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
  $('#reader').dataset.id = 'article-progress';
  Object.assign($('#reader-body'), { scrollHeight: 2800, clientHeight: 800, scrollTop: 2000 });
  const article = { id: 'article-progress', progress: { offset: 1 } }, calls = [];
  const context = vm.createContext({ $, state: { suppressScroll: false }, articlesById: () => new Map([[article.id, article]]),
    bridge: { saveProgress: async (value) => calls.push({ ...value }) }, toast: noop, hideSelectButtons: noop, clearTimeout: noop, setTimeout: noop,
  });
  vm.runInContext(section('  function updateProgressBar(', '  async function openArticle(') +
    section('  const pendingProgress', '  // —— 字号 ——') + '\nglobalThis.progressApi = { updateProgressBar, captureProgress, flushProgress };', context);
  return { $, article, calls, api: context.progressApi };
}
test('分数像素末端再次采样不得把已保存的完成进度覆盖为0.9997', async () => {
  const f = progressFixture();
  await f.api.flushProgress({ strict: true });
  assert.equal(f.calls[0].offset, 1);
  // scrollHeight/clientHeight 为整数；缩放后真实末端 scrollTop 可比两者差值小0.6像素。
  f.$('#reader-body').scrollTop = 1999.4;
  f.api.captureProgress();
  await f.api.flushProgress({ capture: false, strict: true });
  assert.equal(f.article.progress.offset, 1);
  assert.equal(f.calls.at(-1).offset, 1);
  assert.equal(f.$('#reader-progress-bar').style.width, '100%');
});
test('末端容差只归一化最后1像素，保留中途真实比例与上下界', () => {
  const f = progressFixture(), body = f.$('#reader-body');
  for (const [scrollTop, expected] of [[1999, 1], [1999.4, 1], [2000, 1], [2000.8, 1], [1998.8, 1998.8 / 2000], [840, 0.42], [0, 0], [-0.6, 0]]) {
    body.scrollTop = scrollTop;
    assert.equal(f.api.updateProgressBar(), expected, `滚动位置${scrollTop}应保留正确比例`);
  }
  Object.assign(body, { scrollHeight: 800, clientHeight: 800, scrollTop: 0 });
  assert.equal(f.api.updateProgressBar(), 1, '无需滚动的正文维持已完成语义');
});

function articleLearningFixture() {
  const nodes = new Map();
  const $ = (id) => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
  const article = { id: 'article-water', title: 'Water Moves' };
  const state = { items: [
    { id: 'due', context: { articleId: article.id }, review: { due: '2026-11-27' } },
    { id: 'future', context: { articleId: article.id }, review: { due: '2026-12-01' } },
    { id: 'deleted', context: { articleId: article.id }, review: { due: '2026-11-27' }, deletedAt: '2026-11-26' },
    { id: 'other', context: { articleId: 'article-other' }, review: { due: '2026-11-27' } },
  ], today: '2026-11-27', vocabSearch: '旧关键词', vocabTag: '旧标签', vocabSource: 'all' };
  let queue = null;
  const context = vm.createContext({ $, state, currentArticle: () => article, toast: noop,
    setView: (view) => { state.view = view; }, startSession: (items) => { queue = items; },
  });
  vm.runInContext(section('  function articleItems(', '  // 摘录的原文出处') + '\nglobalThis.articleApi = { articleItems, renderArticleLearning, openArticleVocab, reviewArticle };', context);
  return { $, state, article, api: context.articleApi, getQueue: () => queue };
}
test('本篇词句入口清除其他搜索与标签，仅筛本篇且正确统计到期', () => {
  const f = articleLearningFixture();
  f.api.renderArticleLearning(f.article);
  assert.match(f.$('#reader-learning-status').textContent, /已收藏 2 条词句 · 到期 1 条/);
  f.api.openArticleVocab();
  assert.equal(f.state.view, 'vocab');
  assert.equal(f.state.vocabSource, f.article.id);
  assert.equal(f.state.vocabSearch, '');
  assert.equal(f.state.vocabTag, 'all');
  assert.equal(f.$('#vocab-search').value, '');
});
test('本篇自由复习只收本篇存活词句，包含未到期且空篇不启动', () => {
  const f = articleLearningFixture();
  f.api.reviewArticle();
  assert.equal(f.state.view, 'review');
  assert.deepEqual(Array.from(f.getQueue(), (item) => item.id), ['due', 'future']);
  f.state.items = [];
  f.api.renderArticleLearning(f.article);
  assert.equal(f.$('#btn-article-vocab').disabled, true);
  assert.equal(f.$('#btn-article-review').disabled, true);
});
