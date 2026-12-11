import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'Asia/Shanghai';
import { readAppSource } from './helpers/app-source.mjs';
const source = readAppSource();
function setup(now = '2026-09-02T04:00:00Z') {
  const storage = new Map();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return new Clock().getTime(); }
  }
  const ctx = vm.createContext({
    Date: Clock, console: { warn() {} },
    document: { addEventListener() {} },
    localStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v)
    },
    confirm: () => true,
    FileReader: class {
      readAsText(text) { this.onload({ target: { result: text } }); }
    }
  });
  vm.runInContext(source + `
    globalThis.db = DB; globalThis.parser = NLParser;
    globalThis.messages = [];
    showToast = msg => messages.push(msg);
    renderProjects = renderTasks = closeDetail = closeSettings = () => {};
    updateStorageNotice = () => {};
    ThemeManager.setTheme = () => {};
  `, ctx);
  return { ctx, storage, db: ctx.db };
}

test('deleting all records stays empty after reload', () => {
  const { db } = setup();
  db.load();
  db._data.tasks = []; db._data.reminders = []; db._data.deadlines = [];
  db.save(); db.load();
  assert.equal(db._isNew, false);
  for (const key of ['tasks', 'reminders', 'deadlines']) assert.equal(db[key].length, 0);
});

test('first-run demo reuses existing projects', () => {
  const { db, ctx } = setup();
  db.load(); ctx.addDemoData();
  assert.equal(db.projects.length, 3);
  assert.equal(new Set(db.projects.map(p => p.name)).size, 3);
});

test('relative dates, calendar weeks and explicit years', () => {
  const { db, ctx } = setup(); db.load();
  for (const [input, expected] of [
    ['后天交作业', '2026-09-04'], ['大后天交作业', '2026-09-05'],
    ['下周五交作业', '2026-09-11'], ['下周一交作业', '2026-09-07'],
    ['本周一交作业', '2026-08-31'], ['2027-01-15交作业', '2027-01-15']
  ]) {
    const result = ctx.parser.parse(input);
    assert.equal(result.dueDate, expected, input);
    assert.equal(result.title, '交作业', input);
  }
  assert.equal(ctx.parser.parse('2月30日交作业').dueDate, null);
  assert.equal(ctx.parser.parse('2月30日交作业').title, '2月30日交作业');
});

test('tomorrow within 24 hours is not today', () => {
  const { ctx } = setup();
  const result = ctx.calculateDeadlineCountdown('2026-09-03', '09:00');
  assert.equal(result.isToday, false);
  assert.equal(result.hours, 21);
  assert.ok(!result.text.includes('今日截止'));
});

test('malformed import is atomic, including nested and unsafe fields', async () => {
  const { db, ctx, storage } = setup(); db.load();
  const before = JSON.stringify(db._data);
  const persisted = storage.get('flowtask_v2');
  for (const data of [
    { tasks: [], projects: {} },
    { tasks: [], reminders: [null] },
    { tasks: [], deadlines: [{ milestones: [null] }] },
    { tasks: [{ title: 123 }] },
    { tasks: [], projects: [{ color: '#fff\" onclick=\"alert(1)' }] },
    { tasks: [{ id: 'same' }, { id: 'same' }] },
    { tasks: [{ dueDate: '2026-02-30' }] }
  ]) {
    ctx.importData(JSON.stringify(data));
    await new Promise(setImmediate);
    assert.equal(JSON.stringify(db._data), before);
    assert.equal(storage.get('flowtask_v2'), persisted);
  }
});

test('storage quota failure during import retains existing snapshot', async () => {
  const { db, ctx } = setup(); db.load();
  const before = JSON.stringify(db._data);
  ctx.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  ctx.importData(JSON.stringify({ tasks: [{ title: 'replacement' }], projects: [] }));
  await new Promise(setImmediate);
  assert.equal(JSON.stringify(db._data), before);
  assert.ok(ctx.messages.at(-1).includes('现有数据未更改'));
});

test('corrupt local data is protected until a successful import', async () => {
  const { db, ctx, storage } = setup();
  storage.set('flowtask_v2', '{broken'); db.load();
  assert.throws(() => db.addTask({ title: 'temporary' }), { name: 'FlowTaskSaveError' });
  assert.equal(db.tasks.length, 0);
  assert.equal(storage.get('flowtask_v2'), '{broken');
  assert.equal(db._isNew, false);
  ctx.importData(JSON.stringify({ tasks: [], projects: [], reminders: [], deadlines: [] }));
  await new Promise(setImmediate);
  assert.equal(db._loadFailed, false);
  assert.equal(db.tasks.length, 0);
  assert.equal(JSON.parse(storage.get('flowtask_v2')).tasks.length, 0);
});

test('batch postponement preserves previous due date', () => {
  const { db } = setup(); db.load();
  const t = db.addTask({ title: 'overdue', dueDate: '2026-09-01' });
  db.postponeAllOverdueToToday();
  assert.equal(t.lastDueDate, '2026-09-01');
  assert.equal(t.dueDate, '2026-09-02');
});

test('relative past dates are correct at exact midnight', () => {
  const { ctx } = setup('2026-09-01T16:00:00Z');
  assert.equal(ctx.formatDate('2026-09-01'), '1天前');
  assert.equal(ctx.formatDate('2026-08-31'), '2天前');
});

test('reordering preserves task records and applies requested order', () => {
  const { db } = setup(); db.load();
  const first = db.addTask({ title: 'first' });
  const second = db.addTask({ title: 'second' });
  db.reorderTasks([second.id, first.id]);
  assert.equal(first.order, 1);
  assert.equal(second.order, 0);
  assert.equal(db.tasks.length, 2);
});

test('numeric ranges remain titles while explicit dates still parse', () => {
  const { db, ctx } = setup();
  db.load();
  for (const input of ['算法3-5道', '练习 3-5 道', '完成1/2章节', '第3-5章']) {
    const result = ctx.parser.parse(input);
    assert.equal(result.title, input);
    assert.equal(result.dueDate, null);
    assert.equal(ctx.parser.getPreviewTokens(input).some(token => token.type === 'date'), false);
  }
  for (const [input, title, date] of [
    ['3-5 提交作业', '提交作业', '2026-03-05'],
    ['提交作业 3/5', '提交作业', '2026-03-05'],
    ['3月5日交作业', '交作业', '2026-03-05'],
    ['2027-03-05交作业', '交作业', '2027-03-05']
  ]) {
    const result = ctx.parser.parse(input);
    assert.equal(result.title, title, input);
    assert.equal(result.dueDate, date, input);
  }
});
