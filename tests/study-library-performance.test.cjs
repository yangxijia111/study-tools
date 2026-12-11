'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const source = fs.readFileSync(path.join(__dirname, '../c-library/app.js'), 'utf8');
const sample = require('../scripts/c-library-fixtures/synthetic-catalog.json');
const normalize = (text) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

// Run the complete production module; adapt only DOM, storage and fetch. No GUI profile or private data.
async function fixture(catalogs, indexes = {}, moduleSource = source) {
  const metrics = { segments: 0, liveInsertions: 0, selectionWrites: 0 };
  class Node {
    constructor(tag, id = '') {
      this.tagName = tag; this.id = id; this.children = [];
      this.dataset = new Proxy({}, { set(target, key, value) { target[key] = String(value); return true; } });
      this.attributes = {};
      this.listeners = {}; this.value = ''; this.hidden = false; this.disabled = false; this.parent = null;
      const classes = new Set();
      this.classList = { toggle(name) { if (classes.has(name)) { classes.delete(name); return false; } classes.add(name); return true; } };
    }
    get connected() { return Boolean(this.id) || Boolean(this.parent?.connected); }
    set textContent(value) { this.children = [String(value)]; }
    get textContent() { return this.children.map((child) => typeof child === 'string' ? child : child.textContent).join(''); }
    append(...children) {
      if (this.connected) metrics.liveInsertions++;
      for (const child of children) {
        if (child instanceof Node && child.tagName === '#fragment') {
          const moved = child.children; child.children = []; this.appendDetached(...moved);
        } else this.appendDetached(child);
      }
    }
    appendDetached(...children) {
      for (const child of children) {
        this.children.push(child);
        if (child instanceof Node) child.parent = this;
      }
    }
    replaceChildren(...children) {
      for (const child of this.children) if (child instanceof Node) child.parent = null;
      this.children = []; this.append(...children);
    }
    cloneNode(deep) {
      const clone = new Node(this.tagName);
      clone.className = this.className; clone.dataset = { ...this.dataset }; clone.attributes = { ...this.attributes };
      if (deep) clone.appendDetached(...this.children.map((child) => typeof child === 'string' ? child : child.cloneNode(true)));
      return clone;
    }
    setAttribute(key, value) { this.attributes[key] = String(value); if (key === 'aria-current') metrics.selectionWrites++; }
    getAttribute(key) { return this.attributes[key] ?? null; }
    addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
    dispatch(name, props = {}) {
      const event = { key: '', keyCode: 0, isComposing: false, defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; }, ...props };
      for (const fn of this.listeners[name] ?? []) fn(event);
      return event;
    }
    click() { if (!this.disabled) this.dispatch('click'); }
    scrollTo() {}
    querySelectorAll(selector) {
      const result = [];
      const visit = (node) => {
        for (const child of node.children) if (child instanceof Node) {
          if (selector === '.entry' ? child.className === 'entry' : child.tagName === selector) result.push(child);
          visit(child);
        }
      };
      visit(this); return result;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  }
  const elements = new Map();
  const get = (id) => { if (!elements.has(id)) elements.set(id, new Node('div', id)); return elements.get(id); };
  get('topic-results').hidden = true;
  const subjects = ['全部', 'C 语言', '数据结构'].map((subject) => {
    const button = new Node('button', 'subject-' + subject); button.dataset.subject = subject; return button;
  });
  const types = ['全部', '讲解', '例题', '易错点'].map((type) => {
    const button = new Node('button', 'type-' + type); button.dataset.type = type; return button;
  });
  const document = {
    getElementById: get,
    createElement: (tag) => new Node(tag),
    createDocumentFragment: () => new Node('#fragment'),
    querySelectorAll(selector) {
      if (selector === '#subject-tabs .subject-tab') return subjects;
      if (selector === '#type-filter .type-chip') return types;
      if (selector === '#results .entry, #topic-results .entry') return [...get('results').querySelectorAll('.entry'), ...get('topic-results').querySelectorAll('.entry')];
      throw new Error('Unexpected selector: ' + selector);
    },
  };
  const storage = new Map();
  const routes = {
    'library-data/catalog.json': catalogs['C 语言'], 'library-data/catalog-ds.json': catalogs['数据结构'],
    'library-data/index.json': indexes['C 语言'], 'library-data/index-ds.json': indexes['数据结构'],
  };
  const context = vm.createContext({ document,
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    fetch: async (url) => ({ ok: Boolean(routes[url]), status: routes[url] ? 200 : 404, json: async () => routes[url] }),
    Intl: { Segmenter: class extends Intl.Segmenter { constructor(...args) { super(...args); metrics.segments++; } } },
  });
  assert.match(moduleSource, /void init\(\);\s*$/, 'Keep the fixture attached to the real module entry point');
  vm.runInContext(moduleSource.replace(/void init\(\);\s*$/, 'globalThis.ready = init(); globalThis.api = { renderResults, markSelection, analyzeIndex };'), context);
  await context.ready;
  const resetMetrics = () => { for (const key of Object.keys(metrics)) metrics[key] = 0; };
  const query = (value) => { get('search').value = value; get('search').dispatch('input'); };
  const rows = (id = 'results') => get(id).querySelectorAll('.entry');
  return { get, query, rows, subjects, types, metrics, resetMetrics, api: context.api };
}

function ordinaryCatalog(subject, count = 12, pageCount = 16) {
  return { version: 2, subject, documents: Array.from({ length: count }, (_, doc) => ({
    name: (doc === 0 ? 'printf Ａ＋(1)' : '第' + (doc + 1) + '讲') + '.pdf',
    object: (subject === 'C 语言' ? 'a' : 'b').repeat(62) + doc.toString(16).padStart(2, '0'),
    pages: Array.from({ length: pageCount }, (_, page) => subject + ' 第' + (doc + 1) + '讲 第' + (page + 1) + '页：printf 与指针、线性表；本页为普通学习资料。'),
  })) };
}
function topicIndex(catalog) {
  const entries = catalog.documents.flatMap((doc, i) => doc.pages.map((text, page) => ({
    id: 'e-' + i + '-' + page, file: doc.name, page: page + 1, topic: 'topic-' + (i % 4), type: page % 2 ? '例题' : '讲解', quote: text,
  })));
  return { version: 2, subject: catalog.subject, documents: Object.fromEntries(catalog.documents.map((doc) => [doc.name, { object: doc.object, pages: doc.pages.length }])),
    entries, topics: Array.from({ length: 4 }, (_, i) => ({ id: 'topic-' + i, label: '专题' + i })) };
}
function expectedRows(catalogs, query, subject = '全部') {
  query = normalize(query);
  return ['C 语言', '数据结构'].filter((name) => subject === '全部' || subject === name).flatMap((name) =>
    (catalogs[name]?.documents ?? []).flatMap((doc) => [
      ...(!query || normalize(doc.name).includes(query) ? [name + '::' + doc.name + '|'] : []),
      ...(query ? doc.pages.flatMap((page, index) => normalize(page).includes(query) ? [name + '::' + doc.name + '|' + (index + 1)] : []) : []),
    ]));
}
const identities = (rows) => rows.map((row) => row.dataset.document + '|' + (row.dataset.page ?? ''));

// These deterministic operation budgets catch the measured hotspots without wall-clock CI thresholds.
test('普通学习目录复用标题高亮并批量提交列表；翻页不重复写未变化的选中态', async (t) => {
  const catalogs = { 'C 语言': ordinaryCatalog('C 语言'), '数据结构': ordinaryCatalog('数据结构') };
  const f = await fixture(catalogs);
  f.resetMetrics();
  const start = performance.now(); f.query('printf'); const queryMs = performance.now() - start;
  const queryMetrics = { ...f.metrics };
  assert.deepEqual(identities(f.rows()), expectedRows(catalogs, 'printf'));
  f.resetMetrics(); f.api.markSelection();
  const repeatSelectionWrites = f.metrics.selectionWrites;
  t.diagnostic(JSON.stringify({ documents: 24, pages: 384, rows: f.rows().length, queryMs: Number(queryMs.toFixed(2)), ...queryMetrics, repeatSelectionWrites }));
  assert.ok(queryMetrics.segments <= 24, '相同文档标题应每次检索最多分词一次，实际 ' + queryMetrics.segments);
  assert.ok(queryMetrics.liveInsertions <= 1, '目录应一次提交 DOM，实际 ' + queryMetrics.liveInsertions);
  assert.equal(repeatSelectionWrites, 0, '无选中态变化时不应写入每一行');
  f.resetMetrics(); f.get('next').click();
  assert.ok(f.metrics.selectionWrites <= 2, '翻页只应变更旧页和新页选中态');
  assert.equal(f.rows().find((row) => row.dataset.page && row.getAttribute('aria-current') === 'true').dataset.page, '2');
});

test('全文复用现有 searchPages，保持文件优先、页序、跨学科同名、特殊字符和空结果', async () => {
  const catalogs = { 'C 语言': ordinaryCatalog('C 语言', 3, 3), '数据结构': ordinaryCatalog('数据结构', 2, 2) };
  catalogs['C 语言'].documents.push({ name: '仅图像.pdf', object: 'c'.repeat(64), pages: ['', ''] });
  const f = await fixture(catalogs);
  for (const query of ['', 'printf', 'ＰＲＩＮＴＦ', 'a+(1)', '指针', '  线性表  ', '不存在的词', '仅图像']) {
    f.query(query);
    assert.deepEqual(identities(f.rows()), expectedRows(catalogs, query), query);
    if (!f.rows().length) assert.match(f.get('results').textContent, /没有匹配/);
  }
  f.query('a+(1)');
  assert.equal(f.rows()[0].querySelector('mark').textContent, 'Ａ＋(1)');
  assert.match(f.rows()[0].querySelector('strong').textContent, /^C 语言 ·/);
  f.query('printf');
  const documentMark = f.rows()[0].querySelector('mark');
  const pageMark = f.rows()[1].querySelector('mark');
  assert.notEqual(documentMark, pageMark, '标题高亮克隆必须独立，不能从前一行移走');
  assert.equal(documentMark.textContent, 'printf'); assert.equal(pageMark.textContent, 'printf');
  f.subjects.find((button) => button.dataset.subject === '数据结构').click();
  f.query('printf');
  assert.deepEqual(identities(f.rows()), expectedRows(catalogs, 'printf', '数据结构'));
  assert.doesNotMatch(f.rows()[0].querySelector('strong').textContent, /数据结构 ·/);
  f.subjects.find((button) => button.dataset.subject === '全部').click();
  assert.match(f.rows()[0].querySelector('strong').textContent, /^C 语言 ·/);
});

test('Enter/Escape、输入法组合、列表点击及越界回退保留', async () => {
  const catalog = ordinaryCatalog('C 语言', 2, 3);
  const f = await fixture({ 'C 语言': catalog });
  f.query('指针');
  f.rows()[2].click(); assert.equal(f.get('page').value, 3);
  f.get('search').dispatch('compositionstart');
  f.get('search').dispatch('keydown', { key: 'Enter' }); assert.equal(f.get('page').value, 3);
  f.get('search').dispatch('keydown', { key: 'Escape' }); assert.equal(f.get('search').value, '指针');
  f.get('search').dispatch('compositionend');
  for (const props of [{ key: 'Enter', isComposing: true }, { key: 'Enter', keyCode: 229 }]) f.get('search').dispatch('keydown', props);
  assert.equal(f.get('page').value, 3);
  assert.equal(f.get('search').dispatch('keydown', { key: 'Enter' }).defaultPrevented, true);
  assert.equal(f.get('page').value, 1);
  f.get('search').dispatch('keydown', { key: 'Escape' });
  assert.equal(f.get('search').value, ''); assert.equal(f.rows().length, 2);
  f.get('page').value = 99; f.get('page').dispatch('change');
  assert.equal(f.get('page').value, 3); assert.match(f.get('page-note').textContent, /回退到第 3 页/);
  f.query('无匹配');
  assert.equal(f.get('search').dispatch('keydown', { key: 'Enter' }).defaultPrevented, false);
});

test('专题列表批量提交，筛选、点击、缺失及失效索引回退保持可用', async (t) => {
  const catalog = ordinaryCatalog('C 语言', 8, 8);
  const index = topicIndex(catalog);
  const f = await fixture({ 'C 语言': catalog }, { 'C 语言': index });
  f.resetMetrics(); f.get('tab-topics').click();
  const insertions = f.metrics.liveInsertions;
  assert.equal(f.rows('topic-results').length, 64);
  t.diagnostic(JSON.stringify({ topicRows: 64, liveInsertions: insertions }));
  // One options replacement and one list replacement; neither should append each row live.
  assert.ok(insertions <= 2, '专题列表应一次提交，实际 ' + insertions);
  f.types.find((button) => button.dataset.type === '例题').click();
  assert.equal(f.rows('topic-results').length, 32);
  f.get('topic-select').value = 'topic-0'; f.get('topic-select').dispatch('change');
  assert.equal(f.rows('topic-results').length, 8);
  f.rows('topic-results')[0].click(); assert.equal(f.get('page').value, 2);
  f.resetMetrics(); f.api.markSelection(); assert.equal(f.metrics.selectionWrites, 0);
  f.get('next').click(); assert.ok(f.metrics.selectionWrites <= 2);
  assert.equal(f.get('page').value, 3);
  f.rows('topic-results')[0].click();
  f.query('printf');
  f.get('search').dispatch('keydown', { key: 'Enter' }); assert.equal(f.get('page').value, 2);
  f.get('search').dispatch('keydown', { key: 'Escape' }); assert.match(f.get('list-title').textContent, /专题索引/);
  f.get('tab-catalog').click(); assert.equal(f.rows().length, 8);
  const partial = structuredClone(index); partial.entries[0].quote = '不在原文的摘录';
  const usable = f.api.analyzeIndex(partial, catalog.subject, catalog.documents);
  assert.equal(usable.dropped, 1); assert.equal(usable.entries.length, 63);
  const stale = structuredClone(index);
  for (const doc of Object.values(stale.documents)) doc.object = '0'.repeat(64);
  assert.equal(f.api.analyzeIndex(stale, catalog.subject, catalog.documents), null);
  const fallback = await fixture({ 'C 语言': catalog }, { 'C 语言': stale });
  assert.equal(fallback.get('tab-topics').disabled, true);
  fallback.query('指针'); assert.equal(fallback.rows().length, 64);
});

test('已提交的小目录样例与缺失学科可继续检索和阅读', async () => {
  const f = await fixture({ 'C 语言': sample });
  for (const query of ['main', '野指针', '图册', '第2 页']) {
    f.query(query); assert.deepEqual(identities(f.rows()), expectedRows({ 'C 语言': sample }, query));
  }
  assert.equal(f.subjects.find((button) => button.dataset.subject === '数据结构').disabled, true);
  f.query('main'); f.rows()[0].click(); assert.match(f.get('page-text').textContent, /main 函数/);
});
