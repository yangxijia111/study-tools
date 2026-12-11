'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.resolve(__dirname, '../2026_10-24_QuickNotes/app.js'), 'utf8');
function section(start, end) {
  const from = source.indexOf(start), to = source.indexOf(end, from + start.length);
  assert(from >= 0 && to > from, `production section not found: ${start}`);
  return source.slice(from, to);
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const settle = async () => { for (let i = 0; i < 24; i++) await Promise.resolve(); };
const noop = () => {};
function fixture(attachmentCount = 0) {
  const note = (id, attachments = []) => ({ id, title: id, body: '', tags: [], subject: '编程', link: null, attachments });
  const a = note('A', Array.from({ length: attachmentCount }, (_, i) => ({ id: `a-${i}`, name: `${i}.png` })));
  const state = { notes: [a, note('B')], selectedId: 'A', draft: { title: 'A' }, pending: [], savedAttachments: [...a.attachments],
    removedIds: [], status: 'clean', view: 'list', subjects: ['编程'], subjectFilter: 'all' };
  const elements = Object.fromEntries(['note-title', 'note-body', 'note-tags'].map((id) => [id, { value: id === 'note-title' ? 'A' : '', focus: noop }]));
  const readers = [], saves = [], messages = [], timers = new Map(), routeChanges = [];
  const location = { hash: '#/?note=A' };
  const history = { replaceState(_state, _title, hash) { routeChanges.push(hash); location.hash = hash; } };
  let timerId = 0;
  class FileReader {
    constructor() { readers.push(this); }
    readAsDataURL(file) { this.file = file; }
    load(data = 'data:image/png;base64,YQ==') { this.result = data; this.onload(); }
    fail() { this.onerror(); }
    abort() { this.onabort?.(); }
  }
  const context = vm.createContext({ state, elements, FileReader, window: { confirm: () => false },
    autosaveTimer: 0, AUTOSAVE_DELAY: 1200, pendingCounter: 0, editSession: 1, editRevision: 0, savePromise: null,
    attachmentReads: new Map(),
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; }, clearTimeout(id) { timers.delete(id); },
    bridge: { save(payload) { const saving = deferred(); saves.push({ payload, ...saving }); return saving.promise; } },
    parseTags: (text) => text.split(' ').filter(Boolean), subjectValue: () => '编程', currentLinkFromControls: () => null,
    renderSaveState: noop, renderAttachments: noop, renderList: noop, renderSubjectFilter: noop, renderFootMeta: noop, syncPreviewTabs: noop,
    fillEditor() { for (const key of ['title', 'body', 'tags']) elements[`note-${key}`].value = state.draft[key] ?? ''; },
    toast: (message) => messages.push(message), currentNote: () => state.notes.find((item) => item.id === state.selectedId),
    location, history, URLSearchParams,
    isDirty: () => ['dirty', 'saving', 'error'].includes(state.status),
  });
  // 连同真实路由辅助函数执行，只替换浏览器地址和历史记录适配层。
  vm.runInContext(section('  function parseNoteRoute(', '  function renderBody(') +
    section('  function markDirty()', "  document.addEventListener('paste'") +
    section('  window.__studyToolsFlush =', '  async function refresh()') +
    '\nglobalThis.api = { acceptFile, selectNote, newDraft, openDraft, performSave, leaveEditing, flush: window.__studyToolsFlush };', context);
  function resolveSave(index = saves.length - 1) {
    const save = saves[index], payload = save.payload;
    const attachments = [...payload.attachments, ...payload.newAttachments.map((item, i) => ({ id: `new-${index}-${i}`, name: item.name }))];
    save.resolve({ ...payload, id: payload.id || 'draft-id', attachments });
  }
  return { state, elements, readers, saves, messages, timers, routeChanges, location, context, resolveSave, api: context.api };
}
test('导入导出的严格保存保护：写盘失败保留草稿，重试成功后才允许继续', async () => {
  const f = fixture();
  f.state.status = 'dirty';
  f.elements['note-body'].value = '# 仍在编辑的原稿\n\n不能丢失。';
  const leaving = f.api.leaveEditing({ requireSaved: true });
  await settle();
  assert.equal(f.saves.length, 1);
  f.saves[0].reject(new Error('模拟磁盘写入失败'));
  assert.equal(await leaving, false);
  assert.equal(f.state.selectedId, 'A');
  assert.equal(f.state.status, 'error');
  assert.equal(f.elements['note-body'].value, '# 仍在编辑的原稿\n\n不能丢失。');
  assert(f.messages.some((message) => message.includes('草稿与图片已保留')));

  const retrying = f.api.leaveEditing({ requireSaved: true });
  await settle();
  assert.equal(f.saves.length, 2);
  f.resolveSave();
  assert.equal(await retrying, true);
  assert.equal(f.state.status, 'saved');
  assert.equal(f.saves[1].payload.body, '# 仍在编辑的原稿\n\n不能丢失。');
});

const image = (name = 'A.png') => ({ name, type: 'image/png', size: 10 });

test('Switching from A to B waits for A image reads and saves the image only to A', async () => {
  const f = fixture();
  f.api.acceptFile(image());
  let switched = false;
  const switching = f.api.selectNote('B').then(() => { switched = true; });
  await settle();
  assert.equal(f.state.selectedId, 'A', 'A must remain active while its image is still being read');
  assert.equal(f.location.hash, '#/?note=A', '图片仍在读取时不能提前更新笔记地址');
  assert.deepEqual(f.routeChanges, []);
  assert.equal(switched, false);
  assert.equal(f.saves.length, 0);
  f.readers[0].load();
  await settle();
  assert.equal(f.state.selectedId, 'A', 'navigation must also await the actual save');
  assert.equal(f.saves.length, 1);
  assert.equal(f.saves[0].payload.id, 'A');
  assert.deepEqual(Array.from(f.saves[0].payload.newAttachments, (item) => item.name), ['A.png']);
  f.resolveSave();
  await switching;
  assert.equal(f.state.selectedId, 'B');
  assert.equal(f.location.hash, '#/?note=B', '图片与原笔记保存完成后才更新目标地址');
  assert.deepEqual(f.routeChanges, ['#/?note=B']);
  assert.equal(f.state.pending.length, 0);
  assert.equal(f.state.savedAttachments.length, 0);
  assert.equal(f.state.notes.find((item) => item.id === 'A').attachments[0].name, 'A.png');
});

test('Pending reads reserve slots so two files cannot exceed the 24-image limit', () => {
  const f = fixture(23);
  f.api.acceptFile(image('first.png'));
  f.api.acceptFile(image('second.png'));
  assert.equal(f.readers.length, 1);
  assert.equal(f.messages.at(-1), '每条笔记最多 24 张图片。');
  f.readers[0].load();
  assert.equal(f.state.pending.length, 1);
});

test('The last available slot is assigned once across concurrent reads', () => {
  const f = fixture(22);
  f.api.acceptFile(image('first.png'));
  f.api.acceptFile(image('second.png'));
  f.api.acceptFile(image('third.png'));
  assert.equal(f.readers.length, 2);
  f.readers[1].load();
  f.readers[0].load();
  assert.equal(f.state.pending.length, 2);
  assert.equal(f.state.pending.length + f.state.savedAttachments.length, 24);
});

test('Workspace exit waits for image read and saves its result before resolving', async () => {
  const f = fixture();
  f.api.acceptFile(image());
  let exited = false;
  const flushing = f.api.flush().then(() => { exited = true; });
  await settle();
  assert.equal(exited, false);
  assert.equal(f.saves.length, 0);
  f.readers[0].load();
  await settle();
  assert.equal(exited, false);
  assert.equal(f.saves.length, 1);
  f.resolveSave();
  await flushing;
  assert.equal(exited, true);
  assert.equal(f.state.status, 'saved');
});

test('A read that finishes after editing session changes never attaches to the new note', async () => {
  const f = fixture();
  f.api.acceptFile(image());
  f.api.openDraft();
  f.readers[0].load();
  await settle();
  assert.equal(f.state.pending.length, 0);
  assert.equal(f.state.selectedId, null);
  assert.equal(f.location.hash, '#/', '新草稿应移除旧笔记编号');
  assert.deepEqual(f.routeChanges, ['#/']);
});

test('Read errors release reserved slots and allow a later image to be accepted', () => {
  const f = fixture(23);
  f.api.acceptFile(image('bad.png'));
  f.readers[0].fail();
  f.api.acceptFile(image('good.png'));
  assert.equal(f.readers.length, 2);
  f.readers[1].load();
  assert.equal(f.state.pending.length, 1);
});
