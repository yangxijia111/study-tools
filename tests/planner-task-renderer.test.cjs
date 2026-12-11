'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { webcrypto } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const local = createRequire(path.join(root, '2026_8-3_TODOList/package.json'));
const { IDBFactory, IDBObjectStore } = local('fake-indexeddb');
const folder = path.join(root, '2026_8-3_TODOList');
const html = fs.readFileSync(path.join(folder, 'index.html'), 'utf8');
const source = ['src/storage/primary.js', 'src/storage/checkpoints.js',
  ...[...html.matchAll(/<script src="([^"]+)"/g)].map(match => match[1]).filter(file => !file.startsWith('src/storage/') && file !== 'src/ui/execution.js')]
  .map(file => fs.readFileSync(path.join(folder, file), 'utf8')).join('\n');
const draft = () => ({ title: '复习真实事务', priority: 2, dueDate: '2026-11-19', tags: ['数学'], isQuick: false });
async function page(factory = new IDBFactory(), storage = new Map()) {
  const context = vm.createContext({ indexedDB: factory, crypto: webcrypto, structuredClone, console: { log() {}, error() {} },
    document: { addEventListener() {} }, localStorage: {
      getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key),
    } });
  vm.runInContext(source + '\nglobalThis.api = { db: DB, store: PrimaryStore, create: createHostReviewTask, summary: getPlannerSummary, renderSource: renderTaskSource }; showToast=()=>{}; Audio.playAdd=()=>{}; renderTasks=()=>{}; renderProjects=()=>{};', context);
  await context.api.db.loadPrimary();
  return { ...context.api, context, factory, storage };
}
test('renderer domain command acknowledges only committed primary data and survives an independent reload', async () => {
  const f = await page();
  const result = await f.create(draft());
  assert.equal(result.ok, true);
  const reopened = await page(f.factory, f.storage);
  const saved = reopened.db.tasks.find(task => task.id === result.id);
  assert.equal(saved.title, draft().title); assert.equal(saved.priority, 2); assert.equal(saved.dueDate, draft().dueDate);
  assert.equal(saved.isQuick, false); assert.deepEqual(Array.from(saved.tags), draft().tags);
});
test('renderer cannot acknowledge a task before the actual transaction finishes', async () => {
  const f = await page(); const commit = f.store.commit;
  let release; const gate = new Promise(resolve => { release = resolve; });
  f.store.commit = async (...args) => { await gate; return commit(...args); };
  let confirmed = false; const pending = f.create(draft()).then(result => { confirmed = true; return result; });
  await new Promise(setImmediate); assert.equal(confirmed, false); assert.equal(f.db.tasks.length, 0);
  release(); assert.equal((await pending).ok, true);
});
test('aborted transaction rejects without an acknowledgement or persisted task', async () => {
  const f = await page(); const original = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) { const request = original.apply(this, args); if (this.name === 'state') this.transaction.abort(); return request; };
  try { await assert.rejects(f.create(draft()), /未保存/); }
  finally { IDBObjectStore.prototype.put = original; }
  assert.equal(f.db.tasks.length, 0); assert.equal((await page(f.factory, f.storage)).db.tasks.length, 0);
});
test('unavailable primary storage and malformed domain payloads never write', async () => {
  const f = await page();
  for (const input of [{ ...draft(), dueDate: '2026-02-30' }, { ...draft(), title: '' }, { ...draft(), notes: 'not allowed' },
    { ...draft(), priority: 4 }, { ...draft(), tags: ['#bad'] }]) await assert.rejects(f.create(input), /无效/);
  f.db._loadFailed = true; await assert.rejects(f.create(draft()), /主库/);
  assert.equal((await f.store.read()).data.tasks.length, 0);
});
test('failed read-back is explicitly uncertain and does not retry a committed write', async () => {
  const f = await page(); f.db.currentRaw = async () => { throw new Error('read unavailable'); };
  await assert.rejects(f.create(draft()), /结果未确认/);
  assert.equal((await page(f.factory, f.storage)).db.tasks.length, 1);
});
test('display refresh failure after commit still returns the durable task confirmation', async () => {
  const f = await page(); vm.runInContext('renderTasks=()=>{throw new Error("display failed")};', f.context);
  const result = await f.create(draft()); assert.equal(result.ok, true);
  assert.equal((await page(f.factory, f.storage)).db.tasks[0].id, result.id);
});

test('数学快照来源经白名单校验后随任务落盘，重新加载仍可回到原实验', async () => {
  const f = await page();
  const source = { moduleId: 'math', route: '/space?snapshot=snapshot_123', label: '空间实验' };
  const result = await f.create({ ...draft(), source });
  const reopened = await page(f.factory, f.storage);
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.db.tasks.find(task => task.id === result.id).source)), source);
  const label = { textContent: '' }, button = { hidden: true };
  f.context.document.getElementById = id => id === 'btn-task-source' ? button : id === 'task-source-label' ? label : null;
  const calls = []; f.context.window = { studyPlanner: { openSource: async value => { calls.push(value); return { ok: true }; } } };
  f.renderSource({ source });
  assert.equal(button.hidden, false); assert.equal(label.textContent, source.label);
  await button.onclick(); assert.deepEqual(JSON.parse(JSON.stringify(calls)), [source]);
  f.renderSource({ source: { ...source, route: 'https://example.invalid' } });
  assert.equal(button.hidden, true); assert.equal(button.onclick, null);
});
test('renderer拒绝任意来源模块、路径、查询参数、超长ID和额外字段', async () => {
  const f = await page();
  const good = { moduleId: 'math', route: '/space?snapshot=safe-id', label: '快照' };
  for (const source of [null, [], { ...good, moduleId: 'notes' }, { ...good, route: '/space?snapshot=id&path=file' },
    { ...good, route: '/space?snapshot=' + 'a'.repeat(81) }, { ...good, route: '/space?snapshot=../file' },
    { ...good, label: 'x'.repeat(161) }, { ...good, label: '\n' }, { ...good, extra: true }]) {
    await assert.rejects(f.create({ ...draft(), source }), /来源参数无效/);
  }
  assert.equal((await f.store.read()).data.tasks.length, 0);
});
test('今日摘要限量投影已提交主库并排除草稿、暂停和已完成任务', async () => {
  const f = await page();
  const today = vm.runInContext('getTodayStr()', f.context);
  assert.equal(f.summary().ready, true);
  for (let i = 0; i < 7; i++) await f.db.write('addTask', { title: '学'.repeat(210), dueDate: today, estimatedMinutes: 30 });
  await f.db.write('addTask', { title: '逾期', dueDate: '2000-01-01' });
  await f.db.write('addTask', { title: '暂缓', dueDate: today, frozen: true });
  const completed = await f.db.write('addTask', { title: '已完成', dueDate: today }); await f.db.write('completeTask', completed.id);
  const revision = f.db._revision, raw = await f.db.currentRaw();
  f.db._pendingFailed = { tasks: [{ title: '失败草稿', dueDate: today }] };
  f.db._data.tasks.push({ id: 'draft', title: '未提交草稿', dueDate: today, status: 'active' });
  const summary = f.summary();
  assert.equal(summary.todayCount, 7); assert.equal(summary.overdueCount, 1); assert.equal(summary.today.length, 5);
  assert(summary.today.every(item => item.title.length === 200 && item.route === '/today' && item.estimatedMinutes === 30));
  assert.equal(f.db._revision, revision); assert.equal(await f.db.currentRaw(), raw);
  f.db._inFlight = 1; assert.equal(f.summary().ready, false);
  f.db._inFlight = 0; f.db._loadFailed = true; assert.equal(f.summary().ready, false);
});
test('今日摘要只投影已提交快照来源，损坏来源回退且草稿不污染', async () => {
  const f = await page();
  const today = vm.runInContext('getTodayStr()', f.context);
  const source = { moduleId: 'math', route: '/space?snapshot=snapshot_123', label: '马鞍面观察' };
  const snapshotTask = await f.db.write('addTask', { title: '回到三维快照', dueDate: today, estimatedMinutes: 25, source });
  const damagedTask = await f.db.write('addTask', { title: '损坏来源回退', dueDate: today });
  f.db._baseline.tasks.find(task => task.id === damagedTask.id).source = {
    moduleId: 'math', route: 'https://example.invalid', label: '不安全来源',
  };
  f.db._pendingFailed = { tasks: [{ id: 'failed-draft', title: '失败草稿', dueDate: today, status: 'active', source }] };
  f.db._data.tasks.push({ id: 'memory-draft', title: '内存草稿', dueDate: today, status: 'active', source });

  const summary = f.summary();
  assert.equal(summary.todayCount, 2);
  const snapshot = summary.today.find(task => task.id === snapshotTask.id);
  assert.equal(snapshot.route, source.route);
  assert.equal(snapshot.moduleId, 'math');
  assert.equal(snapshot.title, '回到三维快照');
  const fallback = summary.today.find(task => task.id === damagedTask.id);
  assert.equal(fallback.route, '/today');
  assert.equal(Object.hasOwn(fallback, 'moduleId'), false);
  assert.equal(summary.today.some(task => ['failed-draft', 'memory-draft'].includes(task.id)), false);
});
test('旧象限记录保持原解释，新未分类与明确Q4重载后仍可区分', async () => {
  const f = await page();
  const old = f.db._migrateTask({ id: 'legacy', title: '旧任务', urgent: 0, important: 0 });
  assert.equal(Object.hasOwn(old, 'quadrantAssigned'), false); assert.equal(f.db.getQuadrant(old), 4);
  const fresh = await f.db.write('addTask', { title: '未分类' });
  const explicit = await f.db.write('addTask', { title: '明确Q4', urgent: 0, important: 0, quadrantAssigned: true });
  const reopened = await page(f.factory, f.storage);
  assert.equal(reopened.db.getQuadrant(reopened.db.tasks.find(t => t.id === fresh.id)), 0);
  assert.equal(reopened.db.getQuadrant(reopened.db.tasks.find(t => t.id === explicit.id)), 4);
});
