'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { registerExperimentBridge, experimentPayload } = require('../desktop/experiment-bridge.cjs');
const { taskDraft, taskSource } = require('../desktop/planner-task-contract.cjs');
const { createFeedbackAttachments } = require('../desktop/workbench-feedback-attachments.cjs');
const valid = { title: '马鞍面观察', route: '/space?snapshot=snapshot_123', body: '我观察到两个方向弯曲不同。' };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+X+iZ4wAAAABJRU5ErkJggg==', 'base64');

test('数学实验来源契约只允许有编号的本地快照和有界文本', () => {
  assert.deepEqual(experimentPayload(valid, true), valid);
  const source = { moduleId: 'math', route: valid.route, label: valid.title };
  assert.deepEqual(taskDraft({ title: valid.title, source }).source, source);
  for (const route of ['/space', '/space?snapshot=../file', '//other/space?snapshot=a', '/space?snapshot=a&path=file', '/space?snapshot=' + 'x'.repeat(81)]) {
    assert.throws(() => experimentPayload({ ...valid, route }, true), /无效/);
    assert.throws(() => taskSource({ ...source, route }), /无效/);
  }
  assert.throws(() => experimentPayload({ ...valid, path: '/secret' }, true), /无效/);
  assert.throws(() => experimentPayload({ ...valid, body: 'x'.repeat(30001) }, true), /无效/);
  assert.throws(() => taskSource({ ...source, moduleId: 'notes' }), /无效/);
});

test('实验桥验证可信页面后才保存，任务保留快照来源，失败不伪报成功', async () => {
  const handlers = new Map(), notes = [], tasks = [];
  const bridge = registerExperimentBridge({
    ipcMain: { handle: (channel, fn) => handlers.set(channel, fn), removeHandler: channel => handlers.delete(channel) },
    isTrusted: event => event.trusted === true,
    notesStore: { saveNote: async draft => { notes.push(draft); return { id: 'note-1' }; } },
    createPlannerTask: async draft => { tasks.push(draft); return { ok: false, error: '保存失败' }; },
  });
  await assert.rejects(handlers.get('experiment:save-note')({}, valid), /不可信/);
  assert.equal(notes.length, 0);
  assert.deepEqual(await handlers.get('experiment:save-note')({ trusted: true }, valid), { ok: true, id: 'note-1' });
  assert.equal(notes[0].link.route, valid.route);
  assert.deepEqual(await handlers.get('experiment:create-task')({ trusted: true }, { title: valid.title, route: valid.route }), { ok: false, error: '保存失败' });
  assert.equal(tasks[0].source.route, valid.route);
  bridge.dispose(); assert.equal(handlers.size, 0);
});

test('反馈截图仅返回受控令牌、主动读取图片，损坏记录和目录跳转拒绝', t => {
  const testRoot = path.join(__dirname, '../.cache/feedback-tests');
  fs.mkdirSync(testRoot, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(testRoot, 'run-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const store = createFeedbackAttachments({ dataDir });
  const input = path.join(dataDir, '截图.png'); fs.writeFileSync(input, png);
  const chosen = store.select(input);
  assert.match(chosen.token, /^fbimg_[a-f0-9]{32}$/);
  assert.equal(chosen.mime, 'image/png');
  assert.match(chosen.previewUrl, /^data:image\/png;base64,/);
  assert.equal(store.get(chosen.token).dataBase64, png.toString('base64'));
  assert.throws(() => store.get('../file'), /编号无效/);
  const record = path.join(dataDir, 'workbench-learning', 'attachments', `${chosen.token}.json`);
  fs.writeFileSync(record, '{}'); assert.throws(() => store.get(chosen.token), /损坏/);
  const invalid = path.join(dataDir, 'bad.png'); fs.writeFileSync(invalid, 'not image');
  assert.throws(() => store.select(invalid), /有效的/);
});
