'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { registerPlannerTasks } = require('../desktop/planner-task-bridge.cjs');
const { CHANNELS, taskDraft } = require('../desktop/planner-task-contract.cjs');
const draft = () => ({ title: '复习：导数', priority: 2, dueDate: '2026-11-19', tags: ['数学'], isQuick: false });
const tick = () => new Promise(setImmediate);
function fixture(options = {}) {
  const handlers = new Map();
  const wc = new EventEmitter();
  wc.mainFrame = { url: 'study://planner/index.html#/today' };
  wc.getURL = () => wc.mainFrame.url;
  wc.isDestroyed = () => false;
  const messages = [];
  wc.send = (channel, data) => messages.push({ channel, data });
  let current = wc;
  const bridge = registerPlannerTasks({ ipcMain: { handle: (channel, fn) => handlers.set(channel, fn), removeHandler: channel => handlers.delete(channel) },
    getWebContents: () => current, timeoutMs: 100, ...options });
  const event = { sender: wc, senderFrame: wc.mainFrame };
  const invoke = (channel, ...args) => handlers.get(channel)(event, ...args);
  async function ready() { const token = await invoke(CHANNELS.connect); await invoke(CHANNELS.ready, token); return token; }
  return { wc, event, handlers, bridge, messages, invoke, ready, setCurrent: value => { current = value; } };
}
test('host command waits for explicit readiness, sends one bounded draft and resolves only on matching commit reply', async () => {
  const f = fixture();
  try {
    let done = false;
    const pending = f.bridge.create(draft()).then(value => { done = true; return value; });
    assert.equal(f.messages.length, 0);
    const token = await f.ready();
    assert.equal(f.messages.length, 1); await tick(); assert.equal(done, false);
    const request = f.messages[0]; assert.equal(request.channel, CHANNELS.create);
    assert.deepEqual(request.data.draft, draft());
    assert.equal(await f.invoke(CHANNELS.result, { token: 'stale', requestId: request.data.requestId, result: { ok: true, id: 'task-1', title: draft().title } }), false);
    assert.equal(done, false);
    await f.invoke(CHANNELS.result, { token, requestId: request.data.requestId, result: { ok: true, id: 'task-1', title: draft().title } });
    assert.deepEqual(await pending, { ok: true, id: 'task-1', title: draft().title });
    assert.equal(await f.invoke(CHANNELS.result, { token, requestId: request.data.requestId, result: {} }), false);
  } finally { f.bridge.dispose(); }
});
test('connect/ready/result accept only current planner main frame at exact planner document URL', async () => {
  const f = fixture();
  try {
    for (const event of [{ sender: {}, senderFrame: f.wc.mainFrame }, { sender: f.wc, senderFrame: { url: f.wc.getURL() } }]) {
      assert.throws(() => f.handlers.get(CHANNELS.connect)(event), /不可信/);
    }
    for (const url of ['study://planner/index.html?other', 'study://planner/other.html', 'https://example.invalid/index.html']) {
      f.wc.mainFrame.url = url; assert.throws(() => f.invoke(CHANNELS.connect), /不可信/);
    }
    f.wc.mainFrame.url = 'study://planner/index.html';
    await f.ready(); f.setCurrent({ isDestroyed: () => false });
    assert.throws(() => f.invoke(CHANNELS.ready, 'stale'), /不可信/);
  } finally { f.bridge.dispose(); }
});
test('draft contract rejects unknown fields, oversized text, invalid dates and non-domain options', () => {
  for (const value of [null, [], { ...draft(), id: 'injected' }, { ...draft(), title: 'x'.repeat(201) },
    { ...draft(), title: 'bad\nline' }, { ...draft(), priority: '2' }, { ...draft(), dueDate: '2026-02-30' },
    { ...draft(), tags: Array(7).fill('tag') }, { ...draft(), tags: ['#tag'] }, { ...draft(), isQuick: true }]) {
    assert.throws(() => taskDraft(value), /参数无效/);
  }
  assert.deepEqual(taskDraft({ title: ' ok ' }), { title: 'ok', priority: 0, dueDate: null, tags: [], isQuick: false });
});
test('reload cancels in-flight requests, ignores old replies and reconnects without polling', async () => {
  const f = fixture();
  try {
    const token = await f.ready();
    const old = f.bridge.create(draft());
    const rejected = assert.rejects(old, /重新加载.*未确认/);
    f.wc.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    await rejected;
    assert.equal(await f.invoke(CHANNELS.result, { token, requestId: f.messages[0].data.requestId, result: { ok: true, id: 'old', title: draft().title } }), false);
    const next = f.bridge.create(draft());
    assert.equal(f.messages.length, 1);
    const nextToken = await f.ready();
    assert.notEqual(nextToken, token);
    const request = f.messages[1].data;
    await f.invoke(CHANNELS.result, { token: nextToken, requestId: request.requestId, result: { ok: false, error: '磁盘写入失败' } });
    assert.deepEqual(await next, { ok: false, error: '磁盘写入失败' });
  } finally { f.bridge.dispose(); }
});
test('same-document navigation preserves readiness, while load failure and destroyed renderer reject pending commands', async () => {
  for (const [event, args] of [['did-fail-load', [{}, -2, 'failed', '', true]], ['render-process-gone', []], ['destroyed', []]]) {
    const f = fixture();
    try {
      await f.ready(); f.wc.emit('did-start-navigation', {}, 'study://planner/index.html#/inbox', true, true);
      const pending = f.bridge.create(draft());
      assert.equal(f.messages.length, 1);
      const rejected = assert.rejects(pending, /失败|退出|关闭/); f.wc.emit(event, ...args); await rejected;
    } finally { f.bridge.dispose(); }
  }
});
test('timeouts distinguish unsent requests from uncertain commits and late replies cannot report success', async () => {
  const f = fixture({ timeoutMs: 10 });
  try {
    await assert.rejects(f.bridge.create(draft()), /未发送任务/);
    const token = await f.ready(); const pending = f.bridge.create(draft());
    await assert.rejects(pending, /结果未确认.*勿重复创建/);
    assert.equal(await f.invoke(CHANNELS.result, { token, requestId: f.messages[0].data.requestId, result: { ok: true, id: 'late', title: draft().title } }), false);
  } finally { f.bridge.dispose(); }
});
test('replaced WebContents cannot send a queued command and request titles must match confirmation', async () => {
  const f = fixture();
  try {
    const token = await f.ready();
    const pending = f.bridge.create(draft());
    const rejected = assert.rejects(pending, /不匹配/);
    await f.invoke(CHANNELS.result, { token, requestId: f.messages[0].data.requestId, result: { ok: true, id: 'wrong', title: 'other task' } });
    await rejected;
    f.wc.mainFrame.url = 'study://planner/other.html';
    await assert.rejects(f.bridge.create(draft()), /页面已变化/);
    assert.equal(f.messages.length, 1);
  } finally { f.bridge.dispose(); }
});
test('invalid confirmations fail closed and pending requests are bounded', async () => {
  const f = fixture({ maxPending: 1 });
  try {
    const token = await f.ready(); const pending = f.bridge.create(draft());
    await assert.rejects(f.bridge.create(draft()), /请求过多/);
    const rejected = assert.rejects(pending, /无效的保存确认/);
    await f.invoke(CHANNELS.result, { token, requestId: f.messages[0].data.requestId, result: { ok: true } });
    await rejected;
  } finally { f.bridge.dispose(); }
});
function preloadFixture(mainFrame = true) {
  const renderer = new EventEmitter(); const calls = []; let exposed;
  renderer.invoke = async (channel, value) => { calls.push({ channel, value }); return channel === CHANNELS.connect ? 'connection-token' : true; };
  const source = fs.readFileSync(path.join(__dirname, '../desktop/planner-preload.cjs'), 'utf8');
  vm.runInNewContext(source, { require: () => ({ contextBridge: { exposeInMainWorld: (_name, api) => { exposed = api; } }, ipcRenderer: renderer }), process: { isMainFrame: mainFrame } });
  return { renderer, calls, get api() { return exposed; } };
}
test('preload exposes finite main-frame operations and duplicate delivery executes a command once', async () => {
  assert.equal(preloadFixture(false).api, undefined);
  const f = preloadFixture(); let calls = 0;
  assert.deepEqual(Object.keys(f.api).sort(), ['backup', 'openSource', 'registerTaskHandler']);
  const source = { moduleId: 'math', route: '/space?snapshot=snapshot_123', label: '实验快照' };
  await f.api.openSource(source);
  assert.equal(f.calls[0].channel, 'planner:open-source');
  assert.deepEqual(f.calls[0].value, source);
  await f.api.registerTaskHandler(async () => { calls++; return { ok: true, id: 'task', title: draft().title }; });
  const request = { token: 'connection-token', requestId: 'same-request', draft: draft() };
  f.renderer.emit(CHANNELS.create, {}, { ...request, token: 'stale' });
  f.renderer.emit(CHANNELS.create, {}, request); f.renderer.emit(CHANNELS.create, {}, request);
  await tick();
  assert.equal(calls, 1);
  assert.equal(f.calls.filter(call => call.channel === CHANNELS.result).length, 2);
  await assert.rejects(f.api.registerTaskHandler(() => {}), /不可用/);
});
