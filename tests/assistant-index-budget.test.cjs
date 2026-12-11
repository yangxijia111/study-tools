'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAssistantStore } = require('../desktop/assistant-store.cjs');

function fixture(t, headroom = 1) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'assistant-index-budget-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const id = '00000000-0000-4000-8000-000000000001';
  const date = '2026-10-01T00:00:00.000Z';
  const store = createAssistantStore(directory);
  const indexFile = path.join(directory, 'conversations.json');
  const sessionFile = path.join(directory, 'conversations', `${id}.json`);
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  index.conversations.push({ id: '00000000-0000-4000-8000-000000000002', title: '近限索引', updatedAt: date, pinned: false, preview: '' });
  const budget = 4 * 1024 * 1024;
  const bytes = () => Buffer.byteLength(JSON.stringify(index, null, 2), 'utf8');
  index.conversations[1].preview = '中'.repeat(Math.floor((budget - bytes() - headroom) / 3));
  index.conversations[1].preview += 'x'.repeat(budget - bytes() - headroom);
  fs.writeFileSync(indexFile, JSON.stringify(index, null, 2), 'utf8');
  return { directory, id, indexFile, sessionFile, store: createAssistantStore(directory) };
}

test('助手索引接近字节上限时拒绝新建，保留可启动的索引和现有会话', (t) => {
  const f = fixture(t, 0);
  const before = fs.readFileSync(f.indexFile);
  const sessions = path.dirname(f.sessionFile);
  assert.equal(before.length, 4 * 1024 * 1024);
  assert.throws(() => f.store.create(), /索引.*上限/);
  assert.deepEqual(fs.readFileSync(f.indexFile), before);
  assert.deepEqual(fs.readdirSync(sessions), [`${f.id}.json`]);
  assert.equal(createAssistantStore(f.directory).list().activeId, f.id);
});

test('索引超预算预检在会话写入前运行，已有会话内容不受影响', (t) => {
  const f = fixture(t);
  const beforeIndex = fs.readFileSync(f.indexFile);
  const beforeSession = fs.readFileSync(f.sessionFile);
  assert.throws(() => f.store.append(f.id, [{ role: 'user', text: '学习记录'.repeat(30) }]), /索引.*上限/);
  assert.deepEqual(fs.readFileSync(f.indexFile), beforeIndex);
  assert.deepEqual(fs.readFileSync(f.sessionFile), beforeSession);
  assert.deepEqual(createAssistantStore(f.directory).session(f.id).messages, []);
});
