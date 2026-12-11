'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createWorkbenchSettings } = require('../desktop/workbench-settings.cjs');

function fixture(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-settings-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const create = () => createWorkbenchSettings({ dataDir, moduleIds: ['algorithms', 'notes'] });
  return { dataDir, create };
}
test('缺失或损坏的设置安全回退，部分有效选择继续保留', (t) => {
  const { dataDir, create } = fixture(t);
  const defaults = create().get();
  assert.deepEqual(defaults, { theme: 'dark', uiOpacity: 80, zoom: 100, textSize: 100, alwaysOnTop: false, startupPage: 'home' });
  const filename = path.join(dataDir, 'workbench-settings.json');
  fs.writeFileSync(filename, '{broken');
  const corruptedBytes = fs.readFileSync(filename);
  const damaged = create();
  assert.deepEqual(damaged.get(), defaults);
  assert.equal(damaged.status().ok, false, '损坏的设置应暴露读取状态');
  assert.match(damaged.status().error, /读取失败/);
  assert.throws(() => damaged.remember('notes'), /读取失败/, '普通导航记忆必须报告未保存');
  assert.deepEqual(fs.readFileSync(filename), corruptedBytes, '普通记忆不能静默覆盖损坏文件');
  assert.deepEqual(damaged.save({ zoom: 110 }), { ...defaults, zoom: 110 }, '显式保存允许修复设置');
  assert.equal(create().status().ok, true);
  fs.writeFileSync(path.join(dataDir, 'workbench-settings.json'), JSON.stringify({ uiOpacity: 60, zoom: -10, alwaysOnTop: true, startupPage: 'missing' }));
  assert.deepEqual(create().get(), { ...defaults, uiOpacity: 60, alwaysOnTop: true });
});
test('合法修改落盘，重建后恢复设置和上次模块，返回总览不丢失上次模块', (t) => {
  const { create } = fixture(t);
  const store = create();
  store.save({ theme: 'light', zoom: 125, uiOpacity: 30, textSize: 120, alwaysOnTop: true, startupPage: 'last' });
  assert.deepEqual(store.remember('notes'), { ok: true });
  assert.deepEqual(create().get(), store.get());
  assert.equal(create().startupModule(), 'notes');
  assert.deepEqual(store.remember(null), { ok: true });
  assert.equal(create().startupModule(), 'notes');
  store.save({ startupPage: 'algorithms' });
  assert.equal(create().startupModule(), 'algorithms');
});
test('拒绝未知键、错误类型和超界值，拒绝请求后不改变磁盘或有效设置', (t) => {
  const { dataDir, create } = fixture(t);
  const store = create();
  store.save({ zoom: 110 });
  const filename = path.join(dataDir, 'workbench-settings.json');
  const before = fs.readFileSync(filename, 'utf8');
  for (const patch of [null, [], 'x', { other: true }, { theme: 'forest' }, { uiOpacity: 0 }, { uiOpacity: 101 }, { uiOpacity: 31 },
    { zoom: 126 }, { zoom: 103 }, { zoom: '100' }, { textSize: 70 }, { textSize: 150 }, { textSize: 105 }, { textSize: '120' }, { alwaysOnTop: 1 }, { startupPage: 'missing' }, { lastModule: 'notes' }]) {
    assert.throws(() => store.save(patch), /设置无效/);
    assert.equal(fs.readFileSync(filename, 'utf8'), before);
  }
  const copy = store.get(); copy.zoom = 125;
  assert.equal(store.get().zoom, 110);
});
test('保存失败时保留内存中的有效设置', (t) => {
  const { dataDir, create } = fixture(t);
  const store = create();
  fs.mkdirSync(path.join(dataDir, 'workbench-settings.json.tmp'));
  assert.throws(() => store.save({ zoom: 120 }));
  assert.equal(store.get().zoom, 100);
});
