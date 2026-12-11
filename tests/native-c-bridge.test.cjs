'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { registerNativeC } = require('../desktop/native-c/bridge.cjs');
function setup() {
  const handlers = new Map();
  registerNativeC({ ipcMain: { handle: (name, handler) => handlers.set(name, handler) }, root: path.resolve(__dirname, '..'), dataDir: path.resolve(__dirname, '../artifacts/native-c-bridge'), isTrusted: (event) => event.trusted === true, getToolchains: async () => { throw new Error('invalid request reached toolchain'); } });
  return handlers;
}
test('不可信页面不能运行或停止原生 C 进程', async () => {
  const handlers = setup();
  await assert.rejects(handlers.get('c-native:run')({ trusted: false }, { id: 1, source: 'int main(){}', input: '' }), /不可信/);
  assert.throws(() => handlers.get('c-native:cancel')({ trusted: false }, 1), /不可信/);
});
test('校验源码、输入和请求编号后才能准备工具链', async () => {
  const handlers = setup();
  const event = { trusted: true };
  for (const request of [null, { id: -1, source: '', input: '' }, { id: 1, source: 123, input: '' }, { id: 1, source: 'a'.repeat(262145), input: '' }, { id: 1, source: '', input: 'a'.repeat(65537) }]) {
    await assert.rejects(handlers.get('c-native:run')(event, request), /无效/);
  }
});
