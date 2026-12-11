'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const vm = require('node:vm');
const { CHANNELS } = require('../desktop/planner-task-contract.cjs');

const mainFile = path.resolve(__dirname, '../desktop/main.cjs');
const mainSource = readFileSync(mainFile, 'utf8');
const requireMain = createRequire(mainFile);
const plannerUrl = 'study://planner/index.html';
const tick = () => new Promise(setImmediate);
const noop = () => {};

async function fixture(t) {
  const handlers = new Map();
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn), removeHandler: name => handlers.delete(name) };
  const contents = new Map();
  const loads = [];
  const tasks = [];
  class WebContents extends EventEmitter {
    mainFrame = { url: '' };
    isDestroyed() { return false; }
    getURL() { return this.mainFrame.url; }
    focus() {}
    setWindowOpenHandler() {}
    setZoomFactor() {}
    async executeJavaScript() {}
    async insertCSS() {}
    send(channel, data) { if (channel === CHANNELS.create) tasks.push(data); }
    loadURL(url) {
      contents.set(url, this);
      return new Promise(resolve => {
        const finish = () => {
          this.mainFrame = { url };
          this.emit('did-finish-load');
          resolve();
        };
        if (url === plannerUrl) {
          loads.push({ finish });
          this.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false }, url);
        } else finish();
      });
    }
  }
  class View {
    webContents = new WebContents();
    setVisible() {}
    setBounds() {}
    setBackgroundColor() {}
  }
  class Window extends EventEmitter {
    webContents = new WebContents();
    contentView = { addChildView: noop };
    isDestroyed() { return false; }
    isVisible() { return true; }
    isMinimized() { return false; }
    isFocused() { return true; }
    getContentSize() { return [1500, 960]; }
    setAlwaysOnTop() {}
    loadURL(url) { return this.webContents.loadURL(url); }
  }
  const app = Object.assign(new EventEmitter(), {
    requestSingleInstanceLock: () => true, whenReady: () => Promise.resolve(),
    setName: noop, setPath: noop, setAppLogsPath: noop, getVersion: () => '1.0.0', commandLine: { appendSwitch: noop },
  });
  t.after(() => app.emit('will-quit'));
  // Run the complete main entrypoint and real task/host IPC bridges without Electron or writes.
  const stubs = {
    electron: { app, BrowserWindow: Window, WebContentsView: View, ipcMain,
      protocol: { registerSchemesAsPrivileged: noop, handle: noop },
      session: { defaultSession: { setPermissionRequestHandler: noop, on: noop } },
      dialog: { showErrorBox: (title, details) => assert.fail(`${title}: ${details}`) },
    },
    'node:fs': { existsSync: () => false, mkdirSync: noop, readFileSync },
    './planner-backups.cjs': { createPlannerBackups: noop },
    './lab-bridge.cjs': { registerLabBridge: noop },
    './c-syntax-bridge.cjs': { registerCSyntaxBridge: noop },
    './native-c/bridge.cjs': { registerNativeC: () => ({ stop: noop }) },
    './notes-store.cjs': { ...requireMain('./notes-store.cjs'), createNotesStore: noop },
    './english-store.cjs': { ...requireMain('./english-store.cjs'), createEnglishStore: noop },
    './english-ai.cjs': { createEnglishAiService: noop },
    './politics-store.cjs': { createPoliticsStore: noop, registerPoliticsBridge: noop },
    './politics-textbooks.cjs': { createTextbookLibrary: noop },
    './assistant-host.cjs': { mountAssistant: noop },
    './boot-host.cjs': { mountBootAnimation: () => ({ start: noop, isActive: () => false, lastReason: noop, layout: noop, raise: noop }) },
    './workbench-settings.cjs': { createWorkbenchSettings: () => ({
      get: () => ({ zoom: 100, uiOpacity: 100 }), remember: noop, startupModule: () => null,
    }) },
    './text-size.cjs': { applyTextSize: async () => {} },
  };
  vm.runInNewContext(mainSource, {
    __dirname: path.dirname(mainFile), process: { argv: [], env: {} }, console: { ...console, log: noop },
    require(id) {
      if (Object.hasOwn(stubs, id)) return stubs[id];
      if (id.endsWith('study-backend.js')) return { startStudyBackend: () => ({ detectToolchains: async () => [] }) };
      if (id.endsWith('runner-core.cjs')) return {};
      return requireMain(id);
    },
  }, { filename: mainFile });
  await tick();
  const invoke = (sender, channel, ...args) => handlers.get(channel)({ sender, senderFrame: sender.mainFrame }, ...args);
  const hub = contents.get('study://hub/index.html');
  for (const id of ['notes', 'english']) assert.equal((await invoke(hub, 'study:open', id)).ok, true);
  return {
    loads, tasks,
    create: (id, title) => invoke(contents.get(`study://${id}/index.html`), `${id}:add-review-task`, { title }),
    navigatePlanner(details) {
      contents.get(plannerUrl).emit('did-start-navigation', details, plannerUrl);
    },
    async ready() {
      const wc = contents.get(plannerUrl);
      const token = await invoke(wc, CHANNELS.connect);
      assert.equal(await invoke(wc, CHANNELS.ready, token), true);
    },
    reply: (request, result) => invoke(contents.get(plannerUrl), CHANNELS.result,
      { token: request.token, requestId: request.requestId, result }),
  };
}

function createBoth(f) {
  const settled = [];
  const pending = Promise.allSettled([['notes', '随心记复习'], ['english', '英语阅读复习']].map(([id, title]) =>
    f.create(id, title).then(value => { settled.push(value); return value; }, error => {
      settled.push(error.message);
      throw error;
    })));
  return { pending, settled };
}

test('concurrent host tasks share one cold Planner load and get separate save confirmations', async t => {
  const f = await fixture(t);
  const { pending, settled } = createBoth(f);
  assert.equal(f.loads.length, 1);
  await tick();
  assert.deepEqual(settled, [], 'neither host may fail before the shared load completes');
  assert.deepEqual(f.tasks, []);

  f.navigatePlanner({ isMainFrame: false, isSameDocument: false });
  f.navigatePlanner({ isMainFrame: true, isSameDocument: true });
  f.loads[0].finish();
  await tick();
  assert.deepEqual(f.tasks, [], 'loadURL alone is not the domain readiness handshake');
  assert.deepEqual(settled, []);
  await f.ready();
  assert.deepEqual(f.tasks.map(task => task.draft.title).sort(), ['英语阅读复习', '随心记复习']);
  assert.equal(new Set(f.tasks.map(task => task.requestId)).size, 2);
  assert.deepEqual(settled, []);
  const expected = ['随心记复习', '英语阅读复习'].map((title, index) => ({ ok: true, id: `task-${index}`, title }));
  for (const result of expected.slice().reverse()) {
    assert.equal(await f.reply(f.tasks.find(task => task.draft.title === result.title), result), true);
  }
  assert.deepEqual(await pending, expected.map(value => ({ status: 'fulfilled', value })));
});

test('a new Planner document rejects both host tasks waiting on the old cold load', async t => {
  const f = await fixture(t);
  const { pending, settled } = createBoth(f);
  await tick();
  assert.deepEqual(settled, []);
  f.navigatePlanner({ isMainFrame: true, isSameDocument: false });
  f.loads[0].finish();
  await tick();
  await f.ready();
  assert.deepEqual(f.tasks, [], 'old requests must not reach the replacement document');
  assert.equal(settled.length, 2);
  for (const outcome of await pending) {
    assert.equal(outcome.status, 'rejected');
    assert.match(outcome.reason.message, /学习计划.*(未就绪|已变化)/);
  }

  const result = { ok: true, id: 'new-task', title: '重新打开后创建' };
  const next = f.create('notes', result.title);
  assert.equal(f.loads.length, 2);
  f.loads[1].finish();
  await tick();
  await f.ready();
  assert.equal(f.tasks.length, 1);
  assert.equal(await f.reply(f.tasks[0], result), true);
  assert.deepEqual(await next, result);
});
