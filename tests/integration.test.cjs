'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { isInside, resolveAsset, validRoute } = require('../desktop/paths.cjs');
const { registerLabBridge } = require('../desktop/lab-bridge.cjs');
const root = path.resolve(__dirname, '..');

test('本地资源解析拒绝编码穿越、反斜杠、未知文件与兄弟目录', async () => {
  const assets = path.join(root, 'desktop/ui');
  assert.equal(resolveAsset(assets, '/'), path.join(assets, 'index.html'));
  for (const url of ['/../main.cjs', '/%2e%2e/main.cjs', '/%5c..%5cmain.cjs', '/%00', '/%zz', '/absent']) {
    assert.equal(resolveAsset(assets, url), null, url);
  }
  assert.equal(isInside(root, `${root}-other/index.html`), false);
  assert.equal(isInside(root, path.join(root, 'desktop/ui')), true);
});

test('模块跳转只接受本地路由，并保留题目筛选参数', () => {
  for (const route of ['/course/2', '/coding?chapter=5', '/sorting/bubble-sort', undefined]) assert(validRoute(route));
  for (const route of ['https://example.org', '//example.org', '/\\foo', '/bad\nroute', null, {}, '/'.repeat(4097)]) assert(!validRoute(route));
});

test('桌面学习数据库：并发保存串行化，重新加载得到最后一个完整快照', async () => {
  const directory = path.join(root, '.cache/test-lab');
  await fs.mkdir(directory, { recursive: true });
  const dataDir = await fs.mkdtemp(path.join(directory, 'case-'));
  const handlers = new Map();
  const trusted = { valid: true };
  const bridge = registerLabBridge({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    dialog: {}, runner: {}, dataDir,
    isTrusted: (event) => event === trusted,
    getWindow: () => null,
  });
  try {
    assert.equal(await handlers.get('db:load')(trusted), null);
    await Promise.all(Array.from({ length: 15 }, (_, i) => handlers.get('db:save')(trusted, new Uint8Array([i, 20, 30]))));
    await bridge.drain();
    assert.deepEqual([...await handlers.get('db:load')(trusted)], [14, 20, 30]);
    await assert.rejects(handlers.get('db:save')(trusted, 'invalid'));
    assert.deepEqual([...await handlers.get('db:load')(trusted)], [14, 20, 30]);
    await assert.rejects(handlers.get('db:reset')({ valid: true }), /不可信/);
    assert.deepEqual([...await handlers.get('db:load')(trusted)], [14, 20, 30]);
    await handlers.get('db:reset')(trusted);
    assert.equal(await handlers.get('db:load')(trusted), null);
  } finally {
    assert(isInside(directory, dataDir));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('本地判题桥先验证请求，只将原模块认可的载荷交给 Runner', async () => {
  const handlers = new Map();
  let calls = 0;
  registerLabBridge({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    dialog: {}, dataDir: path.join(root, '.cache/test-lab-unused'),
    isTrusted: (event) => event === 'structures', getWindow: () => null,
    runner: {
      LIMITS: { MAX_PATH_CHARS: 1024 },
      validateRunnerPayload: (value) => value === 'valid'
        ? { ok: true, value: { compiler: 'c', userCode: 'source', harness: 'harness', cases: ['case'], timeLimitMs: 500 } }
        : { ok: false, errors: ['参数非法'] },
      compileAndRun: (...args) => { calls++; return args; },
    },
  });
  await assert.rejects(handlers.get('runner:compileAndRun')('algorithms', 'valid'), /不可信/);
  await assert.rejects(handlers.get('runner:compileAndRun')('structures', 'invalid'), /参数非法/);
  assert.equal(calls, 0);
  assert.deepEqual(await handlers.get('runner:compileAndRun')('structures', 'valid'), ['c', 'source', 'harness', ['case'], 500]);
  assert.equal(calls, 1);
});
