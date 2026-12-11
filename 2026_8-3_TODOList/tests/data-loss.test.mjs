import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'Asia/Shanghai';
import { readAppSource } from './helpers/app-source.mjs';
const source = readAppSource();
function openPage(storage = new Map()) {
  const context = vm.createContext({
    console: { warn() {} },
    document: { addEventListener() {} },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key)
    }
  });
  vm.runInContext(source + `
    globalThis.db = DB;
    globalThis.messages = [];
    showToast = (message, type) => messages.push({ message, type });
  `, context);
  // Existing-user fixture, explicitly seeded rather than relying on startup demos.
  if (!storage.has('flowtask_v2')) storage.set('flowtask_v2', JSON.stringify(context.db._exampleData()));
  context.db.load();
  return { db: context.db, context, storage };
}

test('a legacy optional date must not hide every task and completed DDL', () => {
  const { db, storage } = openPage();
  db.addTask({ title: 'today plan', dueDate: '2026-09-08' });
  db.toggleDeadlineComplete('ddl-1');
  const data = JSON.parse(storage.get('flowtask_v2'));
  data.deadlines[0].startDate = '';
  storage.set('flowtask_v2', JSON.stringify(data));
  const reloaded = openPage(storage).db;
  assert.equal(reloaded.tasks.some(t => t.title === 'today plan'), true);
  assert.equal(reloaded.deadlines.find(d => d.id === 'ddl-1')?.status, 'completed');
  assert.equal(reloaded._loadFailed, false);
});

test('an older page adding a task must retain another page new plan and DDL completion', () => {
  const a = openPage();
  const b = openPage(a.storage);
  const plan = a.db.addTask({ title: 'today plan', dueDate: '2026-09-08' });
  a.db.toggleDeadlineComplete('ddl-1');
  b.db.addTask({ title: 'another task' });
  const reloaded = openPage(a.storage).db;
  assert.equal(reloaded.tasks.some(t => t.id === plan.id), true, 'new plan disappeared');
  assert.equal(reloaded.deadlines.find(d => d.id === 'ddl-1').status, 'completed', 'DDL returned to active');
});

test('an unrelated settings save cannot restore completed DDL to active', () => {
  const a = openPage();
  const b = openPage(a.storage);
  a.db.toggleDeadlineComplete('ddl-1');
  b.db.settings.theme = 'light';
  b.db.save();
  assert.equal(openPage(a.storage).db.deadlines.find(d => d.id === 'ddl-1').status, 'completed');
});

test('a quota failure must abort a completion rather than show a check that vanishes on reload', () => {
  const { db, context, storage } = openPage();
  const before = storage.get('flowtask_v2');
  context.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.throws(() => db.toggleDeadlineComplete('ddl-1'));
  assert.equal(db.deadlines.find(d => d.id === 'ddl-1').status, 'active');
  assert.equal(storage.get('flowtask_v2'), before);
});

test('loading is read-only and retains completed tasks, nested checks and original fields', () => {
  const a = openPage();
  const task = a.db.addTask({ title: 'plan', priority: 1 });
  a.db.completeTask(task.id);
  a.db.toggleDeadlineMilestone('ddl-1', 'm2');
  const raw = JSON.parse(a.storage.get('flowtask_v2'));
  raw.tasks[0].priority = '1';
  raw.tasks[0]._diagShown = true;
  raw.projects[0].color = '#abc';
  a.storage.set('flowtask_v2', JSON.stringify(raw));
  const before = a.storage.get('flowtask_v2');
  const b = openPage(a.storage);
  assert.equal(a.storage.get('flowtask_v2'), before);
  assert.equal(b.db.tasks[0].status, 'completed');
  assert.equal(b.db.tasks[0]._diagShown, true);
  assert.equal(b.db.tasks[0].priority, 1);
  assert.equal(b.db.deadlines[0].milestones.find(m => m.id === 'm2').done, true);
  assert.equal(b.db.projects[0].color, '#aabbcc');
});

test('one malformed record does not hide other records; original record is retained', () => {
  const a = openPage();
  a.db.addTask({ title: 'valid plan' });
  const raw = JSON.parse(a.storage.get('flowtask_v2'));
  raw.tasks.push(null);
  raw.deadlines[0].milestones.push(null);
  a.storage.set('flowtask_v2', JSON.stringify(raw));
  const b = openPage(a.storage);
  assert.equal(b.db.tasks[0].title, 'valid plan');
  assert.equal(b.db._data.recoveryRecords.some(r => r.kind === 'tasks' && r.original === null), true);
  b.db.addTask({ title: 'next plan' });
  assert.equal(JSON.parse(a.storage.get('flowtask_recovery_previous')).tasks.includes(null), true);
});

test('a stale page does not resurrect a deleted task', () => {
  const a = openPage();
  const task = a.db.addTask({ title: 'delete this' });
  const b = openPage(a.storage);
  a.db.deleteTask(task.id);
  b.db.toggleDeadlineComplete('ddl-1');
  assert.equal(openPage(a.storage).db.tasks.some(t => t.id === task.id), false);
});

test('different fields and different milestone checks merge without regression', () => {
  const a = openPage();
  const b = openPage(a.storage);
  a.db.toggleDeadlineMilestone('ddl-1', 'm2');
  b.db.toggleDeadlineMilestone('ddl-1', 'm3');
  b.db.updateDeadline('ddl-1', { notes: 'updated notes' });
  const item = openPage(a.storage).db.deadlines[0];
  assert.equal(item.milestones.find(m => m.id === 'm2').done, true);
  assert.equal(item.milestones.find(m => m.id === 'm3').done, true);
  assert.equal(item.notes, 'updated notes');
});

test('conflicting edits keep stored content and keep a copy of the failed draft', () => {
  const a = openPage();
  const task = a.db.addTask({ title: 'original' });
  const b = openPage(a.storage);
  a.db.updateTask(task.id, { title: 'page A title' });
  assert.throws(() => b.db.updateTask(task.id, { title: 'page B title' }), { name: 'FlowTaskSaveError' });
  assert.equal(openPage(a.storage).db.tasks[0].title, 'page A title');
  assert.equal(b.db._pendingFailed.tasks[0].title, 'page B title');
});

test('storage sync updates completion and tasks without writing a snapshot back', () => {
  const a = openPage();
  const b = openPage(a.storage);
  a.db.addTask({ title: 'new plan' });
  a.db.toggleDeadlineComplete('ddl-1');
  const raw = a.storage.get('flowtask_v2');
  assert.equal(b.db.syncFromStorage(), true);
  assert.equal(b.db.tasks[0].title, 'new plan');
  assert.equal(b.db.deadlines[0].status, 'completed');
  assert.equal(a.storage.get('flowtask_v2'), raw);
});

test('deleted storage is not replaced by a stale page snapshot', () => {
  const a = openPage();
  a.storage.delete('flowtask_v2');
  assert.throws(() => a.db.addTask({ title: 'new plan' }), { name: 'FlowTaskSaveError' });
  assert.equal(a.storage.has('flowtask_v2'), false);
});

test('first backup is retained and previous backup tracks the last successful snapshot', () => {
  const a = openPage();
  const initial = a.storage.get('flowtask_v2');
  a.db.addTask({ title: 'first' });
  const previous = a.storage.get('flowtask_v2');
  a.db.addTask({ title: 'second' });
  assert.equal(a.storage.get('flowtask_recovery_original'), initial);
  assert.equal(a.storage.get('flowtask_recovery_previous'), previous);
});

test('repeated save and reload does not accumulate duplicate recovery records', () => {
  const a = openPage();
  const raw = JSON.parse(a.storage.get('flowtask_v2'));
  raw.deadlines[0].startDate = '';
  a.storage.set('flowtask_v2', JSON.stringify(raw));
  let db = openPage(a.storage).db;
  db.save();
  const count = db._data.recoveryRecords.length;
  for (let i = 0; i < 5; i++) {
    db = openPage(a.storage).db;
    db.save();
    assert.equal(db._data.recoveryRecords.length, count);
  }
});
