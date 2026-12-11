'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const directory = path.resolve(__dirname, '../2026_10-24_QuickNotes');
const source = fs.readFileSync(path.join(directory, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(directory, 'index.html'), 'utf8');

function section(start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert(from >= 0 && to > from, `必须截取完整生产代码：${start}`);
  return source.slice(from, to);
}
const copy = (value) => JSON.parse(JSON.stringify(value));
const noop = () => {};
const settle = async () => { for (let index = 0; index < 24; index++) await Promise.resolve(); };
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function note(id, body = id, deletedAt = null) {
  return { id, title: id, body, tags: ['复习'], subject: '编程', link: null, attachments: [],
    deletedAt, createdAt: '2026-11-20T00:00:00.000Z', updatedAt: '2026-11-20T00:00:00.000Z' };
}
class Element {
  constructor() {
    this.value = ''; this.textContent = ''; this.hidden = false; this.disabled = false;
    this.children = []; this.events = new Map(); this.attributes = new Map(); this.dataset = {}; this.open = false;
  }
  addEventListener(name, listener) { this.events.set(name, listener); }
  fire(name, event = {}) { return this.events.get(name)?.(event); }
  append(child) { this.children.push(child); }
  focus() {}
  setAttribute(name, value) { this.attributes.set(name, value); }
  showModal() { this.open = true; }
  close() { this.open = false; }
}
function fixture({ hash = '#/?note=n_aaaa', selectedId = 'n_aaaa', dirty = false, picked } = {}) {
  const records = [note('n_aaaa', '# 原文\n\n尚待补充'), note('n_bbbb', '# 第二篇'), note('n_trash', '', '2026-11-20T01:00:00.000Z')];
  const state = { notes: copy(records), selectedId, draft: null, savedAttachments: [], pending: [], removedIds: [],
    status: dirty ? 'dirty' : 'clean', savedAt: null, error: '', view: 'list', subjects: ['编程'], modules: [],
    subjectFilter: 'all', search: '', bodyView: 'edit' };
  const elements = Object.fromEntries(['note-title', 'note-body', 'note-tags', 'search-input', 'subject-filter',
    'btn-import', 'btn-export', 'btn-export-markdown', 'dlg-import', 'import-summary', 'import-kind-note', 'import-titles',
    'import-cancel', 'import-confirm', 'tab-list', 'tab-trash', 'tab-edit', 'tab-split', 'tab-preview', 'body-preview',
    'editor', 'editor-empty'].map((id) => [id, new Element()]));
  elements['note-body'].parentElement = { dataset: {} };
  function fillEditor() {
    elements['note-title'].value = state.draft?.title ?? '';
    elements['note-body'].value = state.draft?.body ?? '';
    elements['note-tags'].value = state.draft?.tags ?? '';
  }
  if (selectedId) {
    const selected = state.notes.find((item) => item.id === selectedId);
    state.draft = { title: selected.title, body: selected.body, tags: selected.tags.join(' '), subject: selected.subject, link: null };
    fillEditor();
  }
  const calls = { saves: [], picks: 0, confirms: [], exports: 0, markdown: [], hashes: [], messages: [], discard: 0, lists: 0, renderedNotes: [] };
  const location = { hash };
  const browserEvents = new Map();
  const documentEvents = new Map();
  const timers = new Map(); let timerId = 0;
  const bridge = {
    onShown(listener) { browserEvents.set('shown', listener); },
    async list() { calls.lists++; return { notes: copy(records), subjects: ['编程'], modules: [], studyContext: null }; },
    async save(payload) {
      calls.saves.push(copy(payload));
      const saved = { ...note(payload.id || 'n_draft'), ...copy(payload), attachments: copy(payload.attachments) };
      const index = records.findIndex((item) => item.id === saved.id);
      if (index < 0) records.push(saved); else records[index] = saved;
      return copy(saved);
    },
    async importPick() {
      calls.picks++;
      return picked ?? { canceled: false, token: 't_markdown', kind: 'markdown', file: '手机改稿.md', size: 128,
        count: 1, titles: ['手机改稿'], conflicts: [], withAttachments: 0, attachmentCount: 0, attachmentBytes: 0 };
    },
    async importConfirm(token) {
      calls.confirms.push(token);
      if (token === 't_backup') { records.push(note('n_copy', '# 备份副本')); return { imported: 1, copied: 1 }; }
      records.push(note('n_imported', '# 手机改稿\n\n从手机回传的正文。'));
      return { imported: 1, copied: 0, noteId: 'n_imported' };
    },
    async exportFile() { calls.exports++; return { canceled: false, notes: records.length, filePath: '随心记.json' }; },
    async exportMarkdown(payload) { calls.markdown.push(copy(payload)); return { canceled: false, filePath: '正文.md' }; },
  };
  const context = vm.createContext({ state, elements, location, URLSearchParams, bridge,
    history: { replaceState(_state, _title, next) { calls.hashes.push(next); location.hash = next; } },
    window: { addEventListener(name, listener) { browserEvents.set(name, listener); },
      confirm() { calls.discard++; return true; } },
    document: { createElement: () => new Element(), addEventListener(name, listener) { documentEvents.set(name, listener); } },
    autosaveTimer: 0, AUTOSAVE_DELAY: 1200, editRevision: dirty ? 1 : 0, editSession: 1, savePromise: null,
    attachmentReads: new Map(),
    setTimeout(listener) { timers.set(++timerId, listener); return timerId; }, clearTimeout(id) { timers.delete(id); },
    parseTags: (text) => text.split(/\s+/).filter(Boolean), subjectValue: () => state.draft?.subject ?? '编程',
    currentLinkFromControls: () => null, currentNote: () => state.notes.find((item) => item.id === state.selectedId),
    activeNotes: () => state.notes.filter((item) => !item.deletedAt),
    renderList: () => calls.renderedNotes.push(state.notes.filter((item) => !item.deletedAt).map((item) => item.id)), renderSubjectFilter: noop, renderSaveState: noop, renderAttachments: noop, renderFootMeta: noop,
    fillLinkControls: noop, fillEditor, renderPreview: noop, toast: (message) => calls.messages.push(message),
  });
  // 执行真实的保存、选笔记、导入导出和路由函数，隔离的只有 DOM、IPC 与时钟适配层。
  vm.runInContext(section('  let noteRouteSequence', '  function renderBody(') +
    section('  function markDirty()', '  // —— 图片：') +
    section('  // —— 导出 / 导入 ——', '  // —— 复习任务 ——') +
    section('  function syncPreviewTabs()', '\n  for (const view of') +
    section('  async function setView(', "  elements['search-input'].addEventListener") +
    section('  async function refresh()', '  // 从其他模块切回') +
    section('  // 从其他模块切回', '  (async () => {') +
    '\nglobalThis.api = { parseNoteRoute, noteRouteHash, syncSelectedNoteHash, applyNoteRoute, selectNote, newDraft, leaveEditing, performSave, refresh };', context);
  return { state, records, elements, calls, location, browserEvents, bridge, context, api: context.api };
}

test('接力说明区分单篇正文与带图片 JSON，并保留原有基础选择器', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(ids.length, new Set(ids).size, '元素编号不能重复');
  for (const id of ['btn-import', 'btn-export', 'btn-export-markdown', 'import-confirm', 'import-cancel', 'dlg-import',
    'subject-filter', 'tab-list', 'tab-trash', 'tab-edit', 'tab-split', 'tab-preview', 'note-body', 'body-preview']) {
    assert(ids.includes(id), `必须保留原选择器 #${id}`);
  }
  const guide = /<details id="handoff-guide"[\s\S]*?<\/details>/.exec(html)?.[0];
  assert(guide, '接力说明需要原生可折叠入口');
  assert.match(guide, /<summary>[^<]*手动接力/);
  assert.match(guide, /手机[\s\S]*编辑[\s\S]*传回/);
  assert.match(guide, /只含[\s\S]*Markdown 正文，不含图片附件、标签、学科、关联/);
  assert.match(guide, /JSON[\s\S]*笔记及图片附件/);
  assert.match(guide, /不会实时同步/);
  assert.match(guide, /不会把其他学习模块的数据一并迁移/);
  assert.match(html, /编号冲突[\s\S]*新副本[\s\S]*原笔记保留/);
  assert.match(html, /取消[\s\S]*不会导入文件中的笔记/);
});

test('Markdown 导入预览及取消不写笔记，也不放弃正在编辑的正文', async () => {
  const f = fixture({ dirty: true });
  f.elements['note-body'].value = '# 未保存的本机草稿';
  const before = copy(f.records);
  await f.elements['btn-import'].fire('click');
  assert.equal(f.elements['dlg-import'].open, true);
  assert.match(f.elements['import-summary'].textContent, /手机改稿.md/);
  assert.match(f.elements['import-kind-note'].textContent, /只包含 Markdown 正文，不含图片附件/);
  assert.deepEqual(f.calls.saves, []);
  assert.deepEqual(f.calls.confirms, []);
  assert.deepEqual(f.records, before);
  f.elements['import-cancel'].fire('click');
  await f.elements['import-confirm'].fire('click');
  assert.equal(f.elements['dlg-import'].open, false);
  assert.equal(f.elements['note-body'].value, '# 未保存的本机草稿');
  assert.equal(f.state.status, 'dirty');
  assert.deepEqual(f.calls.saves, []);
  assert.deepEqual(f.calls.confirms, []);
  assert.deepEqual(f.records, before);
});

test('Escape 取消导入后不会遗留可确认的导入 token', async () => {
  const f = fixture();
  await f.elements['btn-import'].fire('click');
  let prevented = false;
  f.elements['dlg-import'].fire('cancel', { preventDefault() { prevented = true; } });
  await f.elements['import-confirm'].fire('click');
  assert.equal(prevented, true);
  assert.equal(f.elements['dlg-import'].open, false);
  assert.deepEqual(f.calls.confirms, []);
});

test('JSON 导入预览明示附件数量与冲突副本，只有确认后才调用写入', async () => {
  const f = fixture({ picked: { canceled: false, token: 't_backup', kind: 'backup', file: '随心记.json', size: 2048,
    count: 1, titles: ['笔记备份'], conflicts: ['n_aaaa'], withAttachments: 1, attachmentCount: 2, attachmentBytes: 1024 } });
  await f.elements['btn-import'].fire('click');
  assert.match(f.elements['import-summary'].textContent, /1 条笔记[\s\S]*2 张[\s\S]*1 条[\s\S]*新副本/);
  assert.match(f.elements['import-kind-note'].textContent, /图片附件[\s\S]*不会同步设备或迁移其他学习模块/);
  assert.deepEqual(f.calls.confirms, []);
  const original = copy(f.records[0]);
  await f.elements['import-confirm'].fire('click');
  assert.deepEqual(f.calls.confirms, ['t_backup']);
  assert.deepEqual(f.records[0], original);
  assert.equal(f.elements['dlg-import'].open, false);
  assert(f.calls.messages.some((message) => message.includes('1 条保存为新副本')));
});

test('确认 Markdown 导入后选择新笔记并打开原有预览模式', async () => {
  const f = fixture({ hash: '#/?from=workbench&note=n_aaaa' });
  await f.elements['btn-import'].fire('click');
  await f.elements['import-confirm'].fire('click');
  assert.equal(f.state.selectedId, 'n_imported');
  assert.equal(f.state.bodyView, 'preview');
  assert.equal(f.elements['tab-preview'].attributes.get('aria-selected'), 'true');
  assert.equal(f.elements['note-body'].value, '# 手机改稿\n\n从手机回传的正文。');
  assert.deepEqual(f.calls.confirms, ['t_markdown']);
  assert.equal(new URLSearchParams(f.location.hash.split('?')[1]).get('from'), 'workbench');
});

test('导入确认和两种导出均要求当前草稿真实保存成功', async () => {
  const f = fixture({ dirty: true });
  const original = '# 不能丢失的草稿';
  f.elements['note-body'].value = original;
  f.bridge.save = async (payload) => { f.calls.saves.push(copy(payload)); throw new Error('磁盘已满'); };
  await f.elements['btn-import'].fire('click');
  await f.elements['import-confirm'].fire('click');
  assert.equal(f.state.status, 'error');
  assert.equal(f.elements['dlg-import'].open, true);
  assert.deepEqual(f.calls.confirms, []);
  await f.elements['btn-export'].fire('click');
  await f.elements['btn-export-markdown'].fire('click');
  assert.equal(f.calls.exports, 0);
  assert.deepEqual(f.calls.markdown, []);
  assert.equal(f.elements['note-body'].value, original);
  assert.equal(f.calls.discard, 0, '严格保护不能通过确认丢弃草稿绕过');
});

test('单篇 Markdown 导出保持原正文并沿用原有桥接 API', async () => {
  const f = fixture({ dirty: true });
  const body = '# 中文正文\n\n**原文** 与 `代码`。\n';
  f.elements['note-body'].value = body;
  await f.elements['btn-export-markdown'].fire('click');
  assert.equal(f.calls.saves[0].body, body);
  assert.deepEqual(f.calls.markdown, [{ title: 'n_aaaa', body }]);
  assert.equal(f.elements['btn-export-markdown'].disabled, false);
});

test('深链接只接受受限笔记编号，并兼容原列表和回收站', () => {
  const f = fixture();
  assert.deepEqual(copy(f.api.parseNoteRoute('#/')), { view: 'list' });
  assert.deepEqual(copy(f.api.parseNoteRoute('#/trash')), { view: 'trash' });
  assert.deepEqual(copy(f.api.parseNoteRoute('#/?from=search&note=n_bbbb')), { view: 'list', noteId: 'n_bbbb' });
  for (const invalid of ['', 'abc', '-aaaa', 'N_aaaa', '../secret', 'https://example.com', 'a'.repeat(65)]) {
    assert.equal(f.api.parseNoteRoute(`#/?note=${encodeURIComponent(invalid)}`).invalidNote, true, invalid);
  }
});

test('已有未删除笔记可由深链接定位，保留其他查询且不反复改写地址', async () => {
  const f = fixture({ selectedId: null, hash: '#/?from=search&note=n_bbbb' });
  await f.api.applyNoteRoute();
  assert.equal(f.state.selectedId, 'n_bbbb');
  assert.equal(f.elements['note-body'].value, '# 第二篇');
  assert.equal(f.location.hash, '#/?from=search&note=n_bbbb');
  assert.deepEqual(f.calls.hashes, []);
  await f.api.applyNoteRoute();
  assert.deepEqual(f.calls.hashes, []);
  assert.deepEqual(f.calls.saves, []);
  assert(f.browserEvents.has('hashchange'));
  f.location.hash = '#/?from=search&note=n_aaaa';
  f.browserEvents.get('hashchange')();
  await settle();
  assert.equal(f.state.selectedId, 'n_aaaa', '真实 hashchange 监听器也必须定位到已有笔记');
  assert.equal(f.location.hash, '#/?from=search&note=n_aaaa');
  assert.match(source, /await refresh\(\);\s*await applyNoteRoute\(\);/);
});

test('缺失、已删除或无效笔记链接有明确消息，并保持当前正文', async () => {
  const f = fixture();
  const original = f.elements['note-body'].value;
  for (const id of ['n_missing', 'n_trash', '../secret']) {
    f.location.hash = `#/?note=${encodeURIComponent(id)}`;
    await f.api.applyNoteRoute();
    assert.equal(f.state.selectedId, 'n_aaaa');
    assert.equal(f.elements['note-body'].value, original);
  }
  assert.match(f.calls.messages[0], /找不到这篇笔记/);
  assert.match(f.calls.messages[1], /回收站/);
  assert.match(f.calls.messages[2], /编号无效/);
  assert.deepEqual(f.calls.saves, []);
});

test('深链接切换等待真实保存完成后才定位目标笔记', async () => {
  const f = fixture({ dirty: true, hash: '#/?from=search&note=n_bbbb' });
  const saving = deferred();
  f.elements['note-body'].value = '# 在途草稿';
  f.bridge.save = (payload) => { f.calls.saves.push(copy(payload)); return saving.promise; };
  const navigating = f.api.applyNoteRoute();
  await settle();
  assert.equal(f.state.selectedId, 'n_aaaa');
  assert.equal(f.elements['note-body'].value, '# 在途草稿');
  assert.equal(f.calls.saves.length, 1);
  saving.resolve({ ...note('n_aaaa'), ...f.calls.saves[0], attachments: [] });
  await navigating;
  assert.equal(f.state.selectedId, 'n_bbbb');
  assert.equal(f.state.notes.find((item) => item.id === 'n_aaaa').body, '# 在途草稿');
  assert.equal(new URLSearchParams(f.location.hash.split('?')[1]).get('from'), 'search');
});

test('深链接保存失败不得通过丢弃确认切走，并恢复原笔记地址', async () => {
  const f = fixture({ dirty: true, hash: '#/?from=search&note=n_bbbb' });
  f.elements['note-body'].value = '# 保存失败仍需保留';
  f.bridge.save = async () => { throw new Error('磁盘已满'); };
  await f.api.applyNoteRoute();
  assert.equal(f.state.selectedId, 'n_aaaa');
  assert.equal(f.state.status, 'error');
  assert.equal(f.elements['note-body'].value, '# 保存失败仍需保留');
  assert.equal(f.calls.discard, 0);
  assert.equal(f.location.hash, '#/?from=search&note=n_aaaa');
});

test('从工作台重新聚焦刷新出模块新笔记并保留未保存草稿', async () => {
  const f = fixture({ dirty: true });
  const draft = f.state.draft;
  const unsavedBody = '# 尚未保存的编辑内容';
  f.elements['note-body'].value = unsavedBody;
  f.bridge.list = async () => {
    f.calls.lists++;
    return { notes: [...copy(f.records), note('n_external', '# 工作台刚保存的快照')], subjects: ['编程'], modules: [], studyContext: null };
  };

  const focus = f.browserEvents.get('focus');
  assert.equal(typeof focus, 'function', '随心记必须监听模块重新获焦');
  focus();
  await settle();

  assert.equal(f.calls.lists, 1);
  assert(f.calls.renderedNotes.at(-1).includes('n_external'), '刷新后的列表应包含外部模块保存的笔记');
  assert.equal(f.state.selectedId, 'n_aaaa');
  assert.equal(f.state.draft, draft);
  assert.equal(f.elements['note-body'].value, unsavedBody);
  assert.equal(f.state.status, 'dirty');
  assert.deepEqual(f.calls.saves, []);
});

test('原生视图重新显示通知刷新外部笔记，不依赖 DOM 聚焦事件', async () => {
  const f = fixture({ dirty: true });
  f.elements['note-body'].value = '# 尚未保存的正文';
  f.records.push(note('n_native_snapshot', '# 数学快照'));
  const shown = f.browserEvents.get('shown');
  assert.equal(typeof shown, 'function');
  shown();
  await settle();
  assert(f.calls.renderedNotes.at(-1).includes('n_native_snapshot'));
  assert.equal(f.elements['note-body'].value, '# 尚未保存的正文');
  assert.equal(f.state.status, 'dirty');
  assert.deepEqual(f.calls.saves, []);
});

test('外部深链接等待延迟刷新后打开缓存中未出现的新笔记', async () => {
  const f = fixture({ hash: '#/?note=n_external' });
  const listing = deferred();
  f.bridge.list = () => { f.calls.lists++; return listing.promise; };
  const navigating = f.api.applyNoteRoute();
  await settle();
  assert.equal(f.state.selectedId, 'n_aaaa');
  assert.deepEqual(f.calls.messages, [], '刷新完成前不能依据旧缓存误报不存在');
  assert.equal(f.calls.lists, 1);
  listing.resolve({ notes: [...copy(f.records), note('n_external', '# 外部新建笔记')], subjects: ['编程'], modules: [], studyContext: null });
  await navigating;
  assert.equal(f.state.selectedId, 'n_external');
  assert.equal(f.elements['note-body'].value, '# 外部新建笔记');
});

test('延迟刷新期间新 hash 优先，旧定位不能覆盖后来选择', async () => {
  const f = fixture({ hash: '#/?note=n_bbbb' });
  const listing = deferred();
  f.bridge.list = () => { f.calls.lists++; return listing.promise; };
  const older = f.api.applyNoteRoute();
  f.location.hash = '#/?note=n_external';
  const newer = f.api.applyNoteRoute();
  await settle();
  assert.equal(f.calls.lists, 1, '并发外部定位应等待同一个刷新请求');
  listing.resolve({ notes: [...copy(f.records), note('n_external')], subjects: ['编程'], modules: [], studyContext: null });
  await Promise.all([older, newer]);
  assert.equal(f.state.selectedId, 'n_external');
  assert.equal(f.location.hash, '#/?note=n_external');
  assert(!f.calls.hashes.includes('#/?note=n_bbbb'));
});

test('延迟刷新不清空当前脏草稿，定位仍等待真实保存', async () => {
  const f = fixture({ dirty: true, hash: '#/?note=n_external' });
  const listing = deferred(), saving = deferred();
  const draft = f.state.draft;
  let linkFills = 0;
  f.context.fillLinkControls = () => { linkFills++; };
  f.elements['note-body'].value = '# 必须保留的编辑';
  f.bridge.list = () => listing.promise;
  f.bridge.save = (payload) => { f.calls.saves.push(copy(payload)); return saving.promise; };
  const navigating = f.api.applyNoteRoute();
  listing.resolve({ notes: [note('n_external')], subjects: ['编程'], modules: [], studyContext: null });
  await settle();
  assert.equal(f.state.draft, draft, '刷新快照缺少当前笔记时也不能丢失脏草稿');
  assert.equal(linkFills, 0, '刷新不能重填正在编辑的关联控件');
  assert.equal(f.state.selectedId, 'n_aaaa');
  assert.equal(f.elements['note-body'].value, '# 必须保留的编辑');
  assert.equal(f.calls.saves.length, 1);
  assert.equal(f.calls.saves[0].id, 'n_aaaa');
  assert.equal(f.calls.saves[0].body, '# 必须保留的编辑');
  saving.resolve({ ...note('n_aaaa'), ...f.calls.saves[0], attachments: [] });
  await navigating;
  assert.equal(f.state.selectedId, 'n_external');
});

test('旧定位在严格保存等待后也不能覆盖新 hash', async () => {
  const f = fixture({ dirty: true, hash: '#/?note=n_bbbb' });
  const saving = deferred();
  f.bridge.save = (payload) => { f.calls.saves.push(copy(payload)); return saving.promise; };
  const older = f.api.applyNoteRoute();
  await settle();
  assert.equal(f.calls.saves.length, 1);
  f.location.hash = '#/?note=n_external';
  f.records.push(note('n_external'));
  const newer = f.api.applyNoteRoute();
  await settle();
  saving.resolve({ ...note('n_aaaa'), ...f.calls.saves[0], attachments: [] });
  await Promise.all([older, newer]);
  assert.equal(f.state.selectedId, 'n_external');
  assert.equal(f.location.hash, '#/?note=n_external');
  assert(!f.calls.hashes.includes('#/?note=n_bbbb'));
});

test('回收站 hash 和正常选笔记均保留原有查询参数', async () => {
  const f = fixture({ hash: '#/trash?from=workbench' });
  await f.api.applyNoteRoute();
  assert.equal(f.state.view, 'trash');
  f.location.hash = '#/?from=workbench&note=n_bbbb';
  await f.api.applyNoteRoute();
  assert.equal(f.state.view, 'list');
  assert.equal(f.state.selectedId, 'n_bbbb');
  await f.api.selectNote('n_aaaa');
  assert.equal(f.location.hash, '#/?from=workbench&note=n_aaaa');
  await f.api.newDraft();
  assert.equal(f.location.hash, '#/?from=workbench');
});
