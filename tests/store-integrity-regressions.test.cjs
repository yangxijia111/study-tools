'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createAssistantStore } = require('../desktop/assistant-store.cjs');
const { createPoliticsStore } = require('../desktop/politics-store.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'store-integrity-'));
  t.after(() => {
    assert.ok(path.basename(directory).startsWith('store-integrity-'));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return directory;
}
const clock = () => new Date('2026-10-25T10:00:00.000Z');
const importData = (pointStates = {}) => ({
  format: 'study-tools/politics-export', version: 1, pointStates,
  recallAnswers: [], quizAnswers: [], shortAnswers: [], materialWork: [], structureResults: [],
});

test('助手拒绝UTF-8超限对话，之前的会话与索引逐字保留且可重启读取', (t) => {
  const directory = fixture(t);
  const store = createAssistantStore(directory);
  const id = store.list().activeId;
  store.append(id, [{ role: 'user', text: '已保存的内容' }]);
  const sessionFile = path.join(directory, 'conversations', `${id}.json`);
  const indexFile = path.join(directory, 'conversations.json');
  const oldSession = fs.readFileSync(sessionFile);
  const oldIndex = fs.readFileSync(indexFile);
  // 12 Mi 个中文字符：字符数不足旧16 Mi上限，UTF-8文件却超过读取32 Mi预算。
  const text = '中'.repeat(12 * 1024 * 1024);
  assert.throws(() => store.append(id, [{ role: 'assistant', text }]), /对话过长/);
  assert.deepEqual(fs.readFileSync(sessionFile), oldSession);
  assert.deepEqual(fs.readFileSync(indexFile), oldIndex);
  assert.equal(createAssistantStore(directory).session(id).messages[0].text, '已保存的内容');
});

test('助手接受预算内的多字节内容，实际格式化文件可立即与重启后读回', (t) => {
  const directory = fixture(t);
  const store = createAssistantStore(directory);
  const id = store.list().activeId;
  const text = '中'.repeat(5 * 1024 * 1024);
  const saved = store.append(id, [{ role: 'user', text }]);
  const file = path.join(directory, 'conversations', `${id}.json`);
  assert.equal(fs.statSync(file).size, Buffer.byteLength(JSON.stringify(saved, null, 2), 'utf8'));
  assert.ok(fs.statSync(file).size <= 16 * 1024 * 1024);
  assert.equal(store.session(id).messages[0].text, text);
  assert.equal(createAssistantStore(directory).session(id).messages[0].text, text);
});

test('政治导入确认保留预览后更新的进度、新考点和新发生的冲突', async (t) => {
  const directory = fixture(t);
  const store = createPoliticsStore({ dataDir: directory, now: clock });
  await store.recordLearn({ pointId: 'point-existing', readingDone: true });
  const parsed = store.parseImport(importData({
    'point-conflict': { readingDone: true },
    'point-imported': { readingDone: true },
  }));
  assert.equal(parsed.preview.statesAdded, 2);
  await store.recordLearn({ pointId: 'point-existing', recallDone: true });
  await store.deferPoint({ pointId: 'point-existing', days: 4 });
  await store.recordLearn({ pointId: 'point-new', recallDone: true });
  await store.recordLearn({ pointId: 'point-conflict', recallDone: true });
  const latest = store.list().pointStates;
  await store.applyImport(parsed.bundle);
  const reloaded = createPoliticsStore({ dataDir: directory, now: clock }).list().pointStates;
  for (const id of ['point-existing', 'point-new', 'point-conflict']) {
    assert.deepEqual(reloaded[id], latest[id], `确认导入必须保留最新的 ${id}`);
  }
  assert.equal(reloaded['point-imported'].readingDone, true);
});

test('政治导入写入失败不改变磁盘；之后重试仍基于最新状态合并', async (t) => {
  const directory = fixture(t);
  const store = createPoliticsStore({ dataDir: directory, now: clock });
  await store.recordLearn({ pointId: 'point-existing', readingDone: true });
  const parsed = store.parseImport(importData({ 'point-imported': { readingDone: true } }));
  await store.recordLearn({ pointId: 'point-new', recallDone: true });
  const file = path.join(directory, 'politics.json');
  const before = fs.readFileSync(file);
  const originalRename = fs.renameSync;
  const rename = t.mock.method(fs, 'renameSync', (source, target) => {
    if (path.resolve(target) === file) throw Object.assign(new Error('injected ENOSPC'), { code: 'ENOSPC' });
    return originalRename(source, target);
  });
  try {
    await assert.rejects(store.applyImport(parsed.bundle), /injected ENOSPC/);
    assert.deepEqual(fs.readFileSync(file), before);
    assert.ok(store.list().pointStates['point-new']);
    assert.equal(store.list().pointStates['point-imported'], undefined);
  } finally {
    rename.mock.restore();
  }
  await store.recordLearn({ pointId: 'point-existing', recallDone: true });
  await store.applyImport(parsed.bundle);
  const reloaded = createPoliticsStore({ dataDir: directory, now: clock }).list();
  assert.equal(reloaded.pointStates['point-existing'].recallDone, true);
  assert.ok(reloaded.pointStates['point-new']);
  assert.equal(reloaded.pointStates['point-imported'].readingDone, true);
});
