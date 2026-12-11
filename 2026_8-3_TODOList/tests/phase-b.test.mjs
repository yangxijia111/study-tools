import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ = 'America/New_York';
import { readAppSource } from './helpers/app-source.mjs';
const source = readAppSource();
function setup(storage = new Map()) {
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : ['2026-10-31T16:00:00Z'])); }
    static now() { return new Clock().getTime(); }
  }
  const elements = new Map();
  const el = id => {
    if (!elements.has(id)) elements.set(id, { value: '', style: { display: 'none' }, focus() {} });
    return elements.get(id);
  };
  const ctx = vm.createContext({
    console, Date: Clock, document: { addEventListener() {}, getElementById: el },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) }
  });
  vm.runInContext(source + `
    globalThis.api = { DB, State, getPlanDates, getVisibleTasks, getTodayOverview, applyViewContext, confirmSettings };
    globalThis.messages = [];
    showToast = message => messages.push(message);
    renderTasks = () => {};
    ThemeManager.applyTheme = () => {};
  `, ctx);
  ctx.api.DB.load();
  return { ...ctx.api, ctx, storage, el };
}

test('fresh users start today with no demo tasks, routines, projects or deadlines', async () => {
  const p = setup();
  assert.equal(p.State.currentView, 'today');
  for (const key of ['tasks', 'projects', 'reminders', 'deadlines']) assert.equal(p.DB[key].length, 0);
  const reloaded = setup(p.storage);
  assert.equal(reloaded.DB._isNew, false);
  assert.equal(reloaded.DB.deadlines.length, 0);
});

test('legacy examples and user edits remain untouched on loading the new UI', async () => {
  const p = setup();
  const legacy = p.DB._exampleData();
  legacy.tasks = [p.DB._migrateTask({ id: 'old', title: '用户编辑过的内容', status: 'completed', dueDate: '2026-10-30' })];
  legacy.deadlines[0].status = 'completed';
  const raw = JSON.stringify(legacy);
  p.storage.set('flowtask_v2', raw);
  const q = setup(p.storage);
  assert.equal(q.storage.get('flowtask_v2'), raw);
  assert.equal(q.DB.tasks[0].status, 'completed');
  assert.equal(q.DB.deadlines[0].status, 'completed');
  assert.equal(q.DB.reminders.length, 3);
});

test('seven-day navigation crosses month and DST boundaries without skipping days', async () => {
  const p = setup();
  assert.deepEqual(Array.from(p.getPlanDates()), ['2026-10-31','2026-11-01','2026-11-02','2026-11-03','2026-11-04','2026-11-05','2026-11-06']);
  assert.equal(p.getPlanDates(7)[0], '2026-11-07');
  assert.equal(p.getPlanDates(-7)[0], '2026-10-24');
});

test('plan shows the selected day or week, excluding deferred and undated tasks', async () => {
  const p = setup();
  for (const task of [
    {title:'today',dueDate:'2026-10-31'}, {title:'tomorrow',dueDate:'2026-11-01'},
    {title:'next week',dueDate:'2026-11-07'}, {title:'inbox'},
    {title:'deferred',dueDate:'2026-11-01',frozen:true}
  ]) p.DB.addTask(task);
  p.State.currentView = 'upcoming';
  assert.deepEqual(Array.from(p.getVisibleTasks(),t=>t.title), ['today','tomorrow']);
  p.State.planDate = '2026-11-01';
  assert.deepEqual(Array.from(p.getVisibleTasks(),t=>t.title), ['tomorrow']);
  p.State.planDate = null; p.State.planOffset = 7;
  assert.deepEqual(Array.from(p.getVisibleTasks(),t=>t.title), ['next week']);
});

test('selected plan day is a default only, never overwrites an explicit parsed date', async () => {
  const p = setup(); p.State.currentView = 'upcoming'; p.State.planDate = '2026-11-03';
  assert.equal(p.applyViewContext({}).dueDate, '2026-11-03');
  assert.equal(p.applyViewContext({dueDate:'2026-11-05'}).dueDate, '2026-11-05');
  p.State.planDate = null;
  assert.equal(p.applyViewContext({}).dueDate, undefined);
});

test('today overview reports unknown estimates and excludes completed or deferred work', async () => {
  const p = setup();
  p.DB.addTask({title:'next action',dueDate:'2026-10-31',estimatedMinutes:180});
  p.DB.addTask({title:'not estimated',dueDate:'2026-10-31'});
  p.DB.addTask({title:'deferred',dueDate:'2026-10-31',estimatedMinutes:300,frozen:true});
  const completed = p.DB.addTask({title:'done',dueDate:'2026-10-31',estimatedMinutes:120});
  p.DB.completeTask(completed.id);
  p.DB.settings.dailyWorkloadLimit = 120;
  const overview = p.getTodayOverview();
  assert.equal(overview.active.length, 2);
  assert.equal(overview.estimated, 180);
  assert.equal(overview.unknown, 1);
  assert.equal(overview.completed, 1);
  assert.equal(overview.capacity, 120);
  assert.equal(overview.active[0].title, 'next action');
});

test('settings validation and persistence failure retain the form and original values', async () => {
  const p = setup();
  p.el('settings-overlay').style.display = 'flex';
  p.el('settings-theme').value = 'light';
  p.el('settings-capacity').value = '0';
  await p.confirmSettings();
  assert.equal(p.DB.settings.dailyWorkloadLimit, 360);
  p.el('settings-capacity').value = '120';
  p.ctx.localStorage.setItem = () => { throw new Error('QuotaExceeded'); };
  await assert.rejects(async () => await p.confirmSettings(), {name:'FlowTaskSaveError'});
  assert.equal(p.DB.settings.dailyWorkloadLimit, 360);
  assert.equal(p.DB.settings.theme, 'dark');
  assert.equal(p.el('settings-capacity').value, '120');
  assert.equal(p.el('settings-overlay').style.display, 'flex');
  assert.equal(p.ctx.messages.includes('设置已保存'), false);
});
