'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const bridges = [
  ['notes', require('../desktop/notes-store.cjs').registerNotesBridge],
  ['english', require('../desktop/english-store.cjs').registerEnglishBridge],
  ['politics', require('../desktop/politics-store.cjs').registerPoliticsBridge],
];
for (const [moduleId, register] of bridges) {
  test(`${moduleId} IPC 同预览双击确认只提交一次，旧提交不清空新预览`, async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'study-import-bridge-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'synthetic.json'); fs.writeFileSync(file, '{"id":"old"}');
    const callbacks = new Map(); const calls = [];
    let resolve;
    const gate = new Promise(done => { resolve = done; });
    register({ ipcMain: { handle: (channel, fn) => callbacks.set(channel, fn) },
      store: { parseImport: bundle => ({ bundle, preview: {} }), applyImport: async bundle => {
        calls.push(bundle.id); if (bundle.id === 'old') await gate; return { id: bundle.id };
      } }, manifest: [], isTrusted: event => event.trusted,
      getWindow: () => null, dialog: { showOpenDialog: async () => ({ filePaths: [file] }) } });
    const invoke = (suffix, ...args) => callbacks.get(`${moduleId}:${suffix}`)({ trusted: true }, ...args);
    const firstPreview = await invoke('import-pick');
    const a = invoke('import-confirm', firstPreview.token);
    const b = invoke('import-confirm', firstPreview.token);
    await Promise.resolve(); assert.deepEqual(calls, ['old']);
    fs.writeFileSync(file, '{"id":"new"}');
    const nextPreview = await invoke('import-pick');
    resolve(); assert.deepEqual(await Promise.all([a, b]), [{ id: 'old' }, { id: 'old' }]);
    assert.deepEqual(await invoke('import-confirm', nextPreview.token), { id: 'new' });
    assert.deepEqual(calls, ['old', 'new']);
    await assert.rejects(invoke('import-confirm', firstPreview.token), /已失效/);
    assert.throws(() => callbacks.get(`${moduleId}:import-confirm`)({ trusted: false }, nextPreview.token), /不可信/);
  });
}
