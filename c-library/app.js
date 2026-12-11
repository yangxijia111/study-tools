'use strict';

const $ = (id) => document.getElementById(id);
const storageKey = 'study-tools-study-library-v1';
const legacyStorageKey = 'study-tools-c-library-v1';
// 学科顺序：全部视图按此顺序分组；单科视图只显示该科。
const SUBJECT_ORDER = ['C 语言', '数据结构'];
// 学科 -> 资料协议文件名（catalog.json/index.json 沿用 C 语言原名，旧版可直接回退）。
const SUBJECT_FILES = {
  'C 语言': { catalog: 'library-data/catalog.json', index: 'library-data/index.json' },
  '数据结构': { catalog: 'library-data/catalog-ds.json', index: 'library-data/index-ds.json' },
};
const TYPES = ['讲解', '例题', '易错点'];
let documents = []; // [{ name, object, pages, subject, searchPages }]
let subjectState = []; // [{ subject, ok, reason }]
let libraryIndexes = {}; // 学科 -> 分析后的索引或 null
let activeSubject = '全部';
let current;
let pageNumber = 1;
let pendingPage;
let saved = {};
try { saved = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { /* A fresh reading session can still open. */ }

function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

// 与编目/校验脚本一致的原文预处理与空白压缩口径。
function pageBody(text) {
  return String(text)
    .replace(/公众号：像素时光机[\s\S]*?强哥计算机/g, ' ')
    .replace(/第\s*\d+\s*页共\s*\d+\s*页/g, ' ');
}
function squash(text) {
  return String(text).replace(/\s+/g, '');
}

// 文档身份 = 学科 + 文件名（两科存在同名文件，必须带学科才唯一）。
function docKey(doc) {
  return doc.subject + '::' + doc.name;
}
function splitKey(key) {
  const at = key.indexOf('::');
  return { subject: key.slice(0, at), name: key.slice(at + 2) };
}
function docByName(name, subject) {
  return documents.find((doc) => doc.name === name && doc.subject === subject) ?? null;
}

function topicLabel(id) {
  for (const subject of Object.keys(libraryIndexes)) {
    const topic = libraryIndexes[subject]?.topics.find((item) => item.id === id);
    if (topic) return topic.label;
  }
  return id;
}

function subjectsWithData() {
  return subjectState.filter((item) => item.ok).map((item) => item.subject);
}

// 兼容旧版续读数据：旧文件名只在 C 学科内映射，分别记录两科最后阅读的文档和页码。
function migrateSaved() {
  if (saved.subjects) return;
  const legacy = (() => { try { return JSON.parse(localStorage.getItem(legacyStorageKey)) || {}; } catch { return {}; } })();
  const next = { subjects: {} };
  if (legacy.last && documents.some((doc) => doc.name === legacy.last && doc.subject === 'C 语言')) {
    next.subjects['C 语言'] = { last: legacy.last, pages: legacy.pages ?? {} };
  }
  saved = next;
  persist();
}

function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(saved)); } catch { /* Reading works without persistence. */ }
}

function subjectSaved(subject) {
  return saved.subjects?.[subject] ?? {};
}

// 校验并裁剪索引，保证旧索引不会把读者带到内容不符的页面：
// ① 同名 PDF 内容被替换或页数变化（index.documents 指纹不符）→ 该文档全部旧条目隐藏；
// ② 条目指向未知文档/越界页/非法类型 → 隐藏；
// ③ 摘录在当前页面原文中已找不到（资料或条目被改动）→ 隐藏。
// 全部条目失效时退回 null，按索引缺失处理；部分失效时保留可用条目并在专题视图提示。
function analyzeIndex(data, subject, docs) {
  try {
    if (!data || data.version !== 2 || data.subject !== subject ||
        !Array.isArray(data.entries) || !Array.isArray(data.topics)) return null;
    const byName = new Map(docs.map((doc) => [doc.name, doc]));
    const meta = (data.documents && typeof data.documents === 'object' && !Array.isArray(data.documents))
      ? data.documents : {};
    const changedDocs = new Set();
    for (const doc of byName.values()) {
      const reg = meta[doc.name];
      if (reg && (reg.object !== doc.object || reg.pages !== doc.pages.length)) changedDocs.add(doc.name);
    }
    let dropped = 0;
    const entries = [];
    for (const raw of data.entries) {
      const doc = byName.get(raw?.file);
      if (!doc || changedDocs.has(raw?.file)) { dropped += 1; continue; }
      if (!Number.isInteger(raw.page) || raw.page < 1 || raw.page > doc.pages.length ||
          !TYPES.includes(raw.type) || typeof raw.quote !== 'string' || !raw.quote.trim() ||
          typeof raw.topic !== 'string' || !raw.topic) { dropped += 1; continue; }
      const body = squash(pageBody(doc.pages[raw.page - 1] ?? ''));
      if (!body.includes(squash(raw.quote).replace(/……$/, ''))) { dropped += 1; continue; }
      entries.push(raw);
    }
    if (!entries.length) return null;
    const used = new Set(entries.map((entry) => entry.topic));
    const topics = data.topics
      .filter((topic) => topic && used.has(topic.id))
      .map((topic) => ({ ...topic, count: entries.filter((entry) => entry.topic === topic.id).length }));
    return { subject, entries, topics, dropped, changedDocs: [...changedDocs], total: data.entries.length };
  } catch {
    return null;
  }
}

// 把 text 按检索词命中位置拆成文本节点与 <mark>：全程 indexOf，不用正则与 innerHTML，
// 检索词含 .、+、( 等特殊字符时也不会错位或注入，未命中时原样返回纯文本。
function highlightText(text, query, normalizedSource = false) {
  const fragment = document.createDocumentFragment();
  if (normalizedSource && query) {
    const segments = [...new Intl.Segmenter().segment(text)];
    const chars = [];
    const positions = [];
    for (const { segment, index } of segments) {
      const value = segment.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
      if (value === ' ' && (!chars.length || chars.at(-1) === ' ')) continue;
      for (let i = 0; i < value.length; i += 1) {
        chars.push(value[i]);
        positions.push([index, index + segment.length]);
      }
    }
    const match = chars.join('').indexOf(query);
    if (match >= 0) {
      const [start] = positions[match];
      const [, end] = positions[match + query.length - 1];
      const mark = document.createElement('mark');
      mark.textContent = text.slice(start, end);
      fragment.append(text.slice(0, start), mark, text.slice(end));
      return fragment;
    }
  }
  let from = 0;
  while (query) {
    const at = text.indexOf(query, from);
    if (at < 0) break;
    if (at > from) fragment.append(text.slice(from, at));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(at, at + query.length);
    fragment.append(mark);
    from = at + query.length;
  }
  if (from < text.length) fragment.append(text.slice(from));
  return fragment;
}

// 全部视图在条目标题上加学科前缀，方便识别同名资料与跨科结果。
function withSubject(title, subject) {
  return activeSubject === '全部' && subjectsWithData().length > 1 ? subject + ' · ' + title : title;
}

function addEntry(doc, page, detail, query, list, titles) {
  const button = document.createElement('button');
  button.className = 'entry';
  button.type = 'button';
  button.dataset.document = docKey(doc);
  if (page) button.dataset.page = page;
  // 同一文档的正文命中共用标题高亮；缓存仅活到本次渲染，查询和学科切换不会残留旧标题。
  let template = titles.get(doc);
  if (!template) {
    template = document.createElement('strong');
    template.append(highlightText(withSubject(doc.name, doc.subject), query, true));
    titles.set(doc, template);
  }
  const title = template.cloneNode(true);
  if (page) title.append(' · 第 ' + page + ' 页');
  const caption = document.createElement('span');
  caption.append(highlightText(detail, query));
  button.append(title, caption);
  button.addEventListener('click', () => select(doc, page || subjectSaved(doc.subject).pages?.[doc.name] || 1));
  list.append(button);
}

function addSubjectHeader(subject, list) {
  const header = document.createElement('h3');
  header.className = 'subject-group';
  header.textContent = subject;
  list.append(header);
}

function markSelection() {
  for (const button of document.querySelectorAll('#results .entry, #topic-results .entry')) {
    const key = splitKey(button.dataset.document);
    const active = current && key.subject === current.subject && key.name === current.name &&
      (!button.dataset.page || Number(button.dataset.page) === pageNumber);
    const value = String(active);
    if (button.getAttribute('aria-current') !== value) button.setAttribute('aria-current', value);
  }
}

function visibleDocuments() {
  return activeSubject === '全部' ? documents : documents.filter((doc) => doc.subject === activeSubject);
}

function renderResults() {
  const query = normalize($('search').value);
  const list = document.createDocumentFragment();
  const titles = new Map();
  const docs = visibleDocuments();
  if (activeSubject === '全部' && subjectsWithData().length > 1) {
    for (const subject of SUBJECT_ORDER) {
      const group = docs.filter((doc) => doc.subject === subject);
      if (!group.length) continue;
      addSubjectHeader(subject, list);
      for (const doc of group) {
        if (!query || normalize(doc.name).includes(query)) {
          addEntry(doc, null, doc.pages.length + ' 页' + (doc.pages.some(Boolean) ? '' : ' · 图像资料'), query, list, titles);
        }
        if (query) doc.searchPages.forEach((text, index) => {
          const offset = text.indexOf(query);
          if (offset < 0) return;
          const start = Math.max(0, offset - 23);
          const end = Math.min(text.length, offset + query.length + 40);
          addEntry(doc, index + 1, (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : ''), query, list, titles);
        });
      }
    }
  } else {
    for (const doc of docs) {
      if (!query || normalize(doc.name).includes(query)) {
        addEntry(doc, null, doc.pages.length + ' 页' + (doc.pages.some(Boolean) ? '' : ' · 图像资料'), query, list, titles);
      }
      if (query) doc.searchPages.forEach((text, index) => {
        const offset = text.indexOf(query);
        if (offset < 0) return;
        const start = Math.max(0, offset - 23);
        const end = Math.min(text.length, offset + query.length + 40);
        addEntry(doc, index + 1, (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : ''), query, list, titles);
      });
    }
  }
  const count = list.querySelectorAll('.entry').length;
  $('list-title').textContent = query ? '检索结果 · ' + count : '资料目录';
  if (!count) {
    const hint = document.createElement('p');
    hint.className = 'empty';
    hint.textContent = '没有匹配的资料。图像资料可以按文件名检索。';
    list.append(hint);
  }
  $('results').replaceChildren(list);
  markSelection();
}

function topicEntry(entry) {
  const button = document.createElement('button');
  button.className = 'entry';
  button.type = 'button';
  button.dataset.document = (entry.subject ?? activeSubject) + '::' + entry.file;
  button.dataset.page = entry.page;
  button.dataset.type = entry.type;
  button.dataset.topic = entry.topic;
  const title = document.createElement('strong');
  title.textContent = (entry.note ? '⚠ ' : '') + entry.type + ' · ' + topicLabel(entry.topic);
  if (entry.note) title.title = entry.note;
  const caption = document.createElement('span');
  const quote = entry.quote.length > 92 ? entry.quote.slice(0, 90) + '…' : entry.quote;
  caption.textContent = withSubject(entry.file, entry.subject ?? activeSubject) + ' · 第 ' + entry.page + ' 页 — ' + quote;
  button.append(title, caption);
  button.addEventListener('click', () => select(docByName(entry.file, entry.subject ?? activeSubject), entry.page));
  return button;
}

// 当前视图下可用的学科索引（全部视图合并两科；单科视图只取该科）。
function activeIndexes() {
  if (activeSubject === '全部') {
    return Object.entries(libraryIndexes).filter(([, index]) => index);
  }
  const index = libraryIndexes[activeSubject];
  return index ? [[activeSubject, index]] : [];
}

function renderTopicResults() {
  const list = document.createDocumentFragment();
  const indexes = activeIndexes();
  const entries = indexes.flatMap(([subject, index]) =>
    index.entries.filter((entry) =>
      (activeType === '全部' || entry.type === activeType) &&
      (!activeTopic || entry.topic === activeTopic))
      .map((entry) => ({ ...entry, subject })));
  for (const entry of entries) list.append(topicEntry(entry));
  $('topic-results').replaceChildren(list);
  $('list-title').textContent = '专题索引 · ' + entries.length;
  const total = indexes.reduce((sum, [, index]) => sum + index.total, 0);
  const dropped = indexes.reduce((sum, [, index]) => sum + index.dropped, 0);
  const changed = indexes.flatMap(([, index]) => index.changedDocs);
  const topics = new Set(indexes.flatMap(([, index]) => index.topics.map((topic) => topic.id))).size;
  if (indexes.length) {
    const parts = ['索引共 ' + total + ' 条', '专题 ' + topics + ' 个'];
    if (dropped) parts.push('已隐藏 ' + dropped + ' 条与当前资料不符');
    if (changed.length) parts.push('资料已变更：' + changed.join('、'));
    $('topic-count').textContent = parts.join(' · ');
  } else {
    $('topic-count').textContent = activeSubject === '全部'
      ? '两科专题索引均不可用'
      : activeSubject + '专题索引不可用，目录与检索仍可用';
  }
  markSelection();
}

function buildTopicOptions() {
  const select = $('topic-select');
  const options = [];
  const all = document.createElement('option');
  all.value = '';
  all.textContent = '全部专题';
  options.push(all);
  const seen = new Map();
  for (const [, index] of activeIndexes()) {
    for (const topic of index.topics) {
      if (seen.has(topic.id)) continue;
      seen.set(topic.id, true);
      const option = document.createElement('option');
      option.value = topic.id;
      option.textContent = topic.label + (Number.isInteger(topic.count) ? '（' + topic.count + '）' : '');
      options.push(option);
    }
  }
  select.replaceChildren(...options);
  if (!seen.has(activeTopic)) activeTopic = '';
  select.value = activeTopic;
}

function showView(topics) {
  $('tab-catalog').setAttribute('aria-pressed', String(!topics));
  $('tab-topics').setAttribute('aria-pressed', String(topics));
  $('results').hidden = topics;
  $('topic-filter').hidden = !topics;
  $('topic-results').hidden = !topics;
  if (topics) {
    buildTopicOptions();
    renderTopicResults();
  } else {
    renderResults();
  }
}

function showSheet(doc, number) {
  const source = 'library-data/objects/' + doc.object + '/' + number + '.webp';
  const title = doc.subject + ' ' + doc.name + '，第 ' + number + ' 页';
  if (pendingPage?.getAttribute('src') === source) {
    pendingPage.alt = title;
    return;
  }
  const viewport = $('viewport');
  const sheet = $('sheet');
  const loading = $('image-loading');
  const error = $('image-error');
  if (pendingPage) pendingPage.removeAttribute('src');
  pendingPage = undefined;
  if (!sheet.hidden && sheet.getAttribute('src') === source && sheet.naturalWidth) {
    sheet.alt = title;
    viewport.removeAttribute('aria-busy');
    sheet.removeAttribute('aria-hidden');
    loading.hidden = true;
    return;
  }

  const next = new Image();
  next.id = 'sheet';
  next.alt = title;
  next.src = source;
  pendingPage = next;
  viewport.setAttribute('aria-busy', 'true');
  sheet.setAttribute('aria-hidden', 'true');
  loading.textContent = '正在加载第 ' + number + ' 页…';
  loading.hidden = false;
  error.hidden = true;

  function finish() {
    pendingPage = undefined;
    viewport.removeAttribute('aria-busy');
    loading.hidden = true;
    viewport.scrollTo(0, 0);
  }
  next.decode().then(() => {
    if (pendingPage !== next) return;
    next.classList.add('page-arrived');
    sheet.replaceWith(next);
    finish();
  }, () => {
    if (pendingPage !== next) return;
    sheet.hidden = true;
    sheet.removeAttribute('src');
    error.hidden = false;
    finish();
  });
}

function select(doc, page) {
  if (!doc) return;
  current = doc;
  const wanted = Math.trunc(Number(page)) || 1;
  pageNumber = Math.min(doc.pages.length, Math.max(1, wanted));
  if (wanted !== pageNumber) {
    $('page-note').textContent = '原页码 ' + wanted + ' 超出范围，已回退到第 ' + pageNumber + ' 页';
    $('page-note').hidden = false;
  } else {
    $('page-note').hidden = true;
  }
  $('empty').hidden = true;
  $('reader').hidden = false;
  $('library-pane-toggle').disabled = false;
  $('document-name').textContent = doc.subject + ' · ' + doc.name;
  $('page').max = doc.pages.length;
  $('page').value = pageNumber;
  $('total').textContent = '/ ' + doc.pages.length;
  $('previous').disabled = pageNumber === 1;
  $('next').disabled = pageNumber === doc.pages.length;
  showSheet(doc, pageNumber);
  $('page-text').textContent = doc.pages[pageNumber - 1] || '这一页没有可提取文字，请查看上方图像。';
  const state = { ...subjectSaved(doc.subject) };
  state.last = doc.name;
  state.pages = { ...state.pages, [doc.name]: pageNumber };
  saved.subjects = { ...saved.subjects, [doc.subject]: state };
  persist();
  markSelection();
}

function showPane(pane, focus = false) {
  $('library-layout').dataset.pane = pane;
  const catalog = pane === 'catalog';
  const toggle = $('library-pane-toggle');
  toggle.setAttribute('aria-expanded', String(catalog));
  toggle.textContent = catalog ? '返回阅读' : '打开资料目录';
  if (focus && matchMedia('(max-width: 760px)').matches) {
    if (catalog) ($('search').disabled ? $('list-title') : $('search')).focus();
    else ($('reader').hidden ? toggle : $('document-name')).focus();
  }
}

$('library-pane-toggle').addEventListener('click', () => {
  showPane($('library-layout').dataset.pane === 'reader' ? 'catalog' : 'reader', true);
});
for (const id of ['results', 'topic-results']) {
  $(id).addEventListener('click', (event) => {
    if (event.target.closest('.entry')) showPane('reader', true);
  });
}
$('previous').addEventListener('click', () => select(current, pageNumber - 1));
$('next').addEventListener('click', () => select(current, pageNumber + 1));
$('page').addEventListener('change', () => select(current, $('page').value));
$('zoom').addEventListener('click', () => {
  const viewport = $('viewport');
  const sheet = $('sheet');
  const before = sheet.getBoundingClientRect();
  const frame = viewport.getBoundingClientRect();
  const centerX = frame.left + viewport.clientWidth / 2;
  const centerY = frame.top + viewport.clientHeight / 2;
  const zoomed = viewport.classList.toggle('zoomed');
  $('zoom').setAttribute('aria-pressed', String(zoomed));
  $('zoom').textContent = zoomed ? '适合宽度' : '放大';
  if (before.width && before.height) {
    // Keep the same part of the document under the centre of the reader.
    const after = sheet.getBoundingClientRect();
    const x = (centerX - before.left) / before.width;
    const y = (centerY - before.top) / before.height;
    viewport.scrollBy(after.left + x * after.width - centerX, after.top + y * after.height - centerY);
  }
});
$('search').addEventListener('input', () => {
  if (catalogView()) renderResults();
  else if (normalize($('search').value)) showView(false);
});
// 输入法组合期间（compositionstart 到 compositionend）Enter/Esc 属于选字与取消组合，
// 不能触发检索快捷键；keydown 里再核对 isComposing 与 keyCode 229 兜底各引擎差异。
let composing = false;
$('search').addEventListener('compositionstart', () => { composing = true; });
$('search').addEventListener('compositionend', () => { composing = false; });
$('search').addEventListener('keydown', (event) => {
  if (composing || event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Enter') {
    // 有结果时 Enter 打开第一条（无结果、或停留在专题视图时不动作）。
    const first = catalogView() ? $('results').querySelector('.entry') : null;
    if (first) {
      event.preventDefault();
      first.click();
    }
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    if (!$('search').value) return;
    $('search').value = '';
    // 专题视图不重渲染目录，避免覆盖「专题索引」列表标题。
    if (catalogView()) renderResults();
  }
});
$('tab-catalog').addEventListener('click', () => showView(false));
$('tab-topics').addEventListener('click', () => {
  // 按钮禁用时不触发；当前学科无索引时仍进入专题视图，由 #topic-count 说明具体状态
  showView(true);
});
for (const chip of document.querySelectorAll('#type-filter .type-chip')) {
  chip.addEventListener('click', () => {
    activeType = chip.dataset.type;
    for (const other of document.querySelectorAll('#type-filter .type-chip')) {
      other.setAttribute('aria-pressed', String(other === chip));
    }
    renderTopicResults();
  });
}
$('topic-select').addEventListener('change', () => {
  activeTopic = $('topic-select').value;
  renderTopicResults();
});
for (const button of document.querySelectorAll('#subject-tabs .subject-tab')) {
  button.addEventListener('click', () => {
    activeSubject = button.dataset.subject;
    for (const other of document.querySelectorAll('#subject-tabs .subject-tab')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
    activeTopic = '';
    if (!catalogView()) showView(topicsAvailable());
    else renderResults();
  });
}

let activeType = '全部';
let activeTopic = '';

// 当前是否停留在“资料目录”视图（搜索只作用于目录视图）。
function catalogView() {
  return !$('results').hidden;
}

function topicsAvailable() {
  return activeIndexes().length > 0;
}

// 学科切换按钮：只启用有资料的学科；某科缺数据时保留按钮并给出具体状态，另一科继续可用。
function renderSubjectTabs() {
  const available = subjectsWithData();
  for (const button of document.querySelectorAll('#subject-tabs .subject-tab')) {
    const subject = button.dataset.subject;
    const usable = subject === '全部' || available.includes(subject);
    button.disabled = !usable;
    const broken = subjectState.find((item) => item.subject === subject && !item.ok);
    if (broken) button.title = subject + '资料不可用：' + broken.reason;
    else button.title = '';
  }
  if (activeSubject !== '全部' && !available.includes(activeSubject)) activeSubject = '全部';
  for (const button of document.querySelectorAll('#subject-tabs .subject-tab')) {
    button.setAttribute('aria-pressed', String(button.dataset.subject === activeSubject));
  }
}

function renderSummary() {
  const parts = [];
  for (const subject of SUBJECT_ORDER) {
    const state = subjectState.find((item) => item.subject === subject);
    if (!state || !state.ok) continue;
    const docs = documents.filter((doc) => doc.subject === subject);
    const pages = docs.reduce((sum, doc) => sum + doc.pages.length, 0);
    const index = libraryIndexes[subject];
    parts.push(subject + ' ' + docs.length + ' 份 · ' + pages + ' 页' + (index ? ' · ' + index.topics.length + ' 个专题' : ''));
  }
  if (!parts.length) {
    $('summary').textContent = '本地资料尚未导入';
    return;
  }
  const broken = subjectState.filter((item) => !item.ok);
  $('summary').textContent = parts.join('；') + (broken.length ? '；' + broken.map((item) => item.subject + '不可用').join('、') : '');
}

async function loadSubject(subject) {
  const files = SUBJECT_FILES[subject];
  try {
    const response = await fetch(files.catalog, { cache: 'no-store' });
    if (response.status === 404) return { ok: false, reason: '资料目录未导入' };
    if (!response.ok) throw new Error('无法读取资料目录');
    const data = await response.json();
    const subjectName = data.version === 2 ? (data.subject ?? subject) : subject; // v1 目录视为 C 语言
    if (subjectName !== subject) throw new Error('资料学科不匹配');
    if (!Array.isArray(data.documents) || !data.documents.length) throw new Error('资料目录格式无效');
    const docs = data.documents.map((doc) => {
      if (typeof doc.name !== 'string' || !/^[a-f0-9]{64}$/.test(doc.object) ||
          !Array.isArray(doc.pages) || !doc.pages.length || doc.pages.some((page) => typeof page !== 'string')) {
        throw new Error('资料条目格式无效');
      }
      return { ...doc, subject, searchPages: doc.pages.map(normalize) };
    });
    let index = null;
    try {
      const indexResponse = await fetch(files.index, { cache: 'no-store' });
      if (indexResponse.ok) index = analyzeIndex(await indexResponse.json(), subject, docs);
    } catch { /* 专题索引按缺失处理 */ }
    return { ok: true, docs, index };
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) };
  }
}

async function init() {
  const results = {};
  for (const subject of SUBJECT_ORDER) {
    results[subject] = await loadSubject(subject);
  }
  subjectState = SUBJECT_ORDER.map((subject) => ({
    subject,
    ok: Boolean(results[subject].ok),
    reason: results[subject].reason ?? '',
  }));
  documents = SUBJECT_ORDER.flatMap((subject) => results[subject].docs ?? []);
  for (const subject of SUBJECT_ORDER) {
    libraryIndexes[subject] = results[subject].index ?? null;
  }
  renderSubjectTabs();
  renderSummary();
  if (!documents.length) {
    $('empty').textContent = '请在项目目录运行 scripts/import-c-library.py 分别导入 C 语言与数据结构 PDF 文件夹，再重新加载资料库。';
    return;
  }
  migrateSaved();
  const anyTopics = topicsAvailable();
  $('tab-topics').disabled = !anyTopics;
  $('tab-topics').title = anyTopics ? '按专题浏览讲解、例题与易错点' : '专题索引缺失，目录与检索仍可用';
  $('search').disabled = false;
  const first = documents[0];
  const state = subjectSaved(first.subject);
  const last = state.last ? docByName(state.last, first.subject) : null;
  select(last ?? first, state.pages?.[last?.name] ?? 1);
  renderResults();
}

void init();
