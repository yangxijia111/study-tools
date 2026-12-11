import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

import { readAppSource } from './helpers/app-source.mjs';
const source = readAppSource();
function page(storage = new Map()) {
  const context = vm.createContext({ console: { warn() {} }, document: { addEventListener() {} },
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,String(v)) } });
  vm.runInContext(source + '\nglobalThis.db = DB; globalThis.dates = TaskDates; showToast = () => {};', context);
  context.db.load();
  return { db: context.db, dates: context.dates, storage, context };
}
function legacyPage() {
  const p = page();
  const data = p.db._defaultData();
  data.tasks = [{ id: 'old', title: '旧任务', dueDate: '2026-09-20', status: 'completed', subtasks: [{ id: 's', text: '步骤', done: true }] },
    { id: 'old2', title: '另一旧任务', dueDate: '2026-09-21', status: 'active' }];
  p.storage.set('flowtask_v2', JSON.stringify(data));
  return page(p.storage);
}

test('legacy load is read-only and optional date confirmation does not block a manual postponement', () => {
  const p = legacyPage(); const raw = p.storage.get('flowtask_v2');
  const q = page(p.storage);
  assert.equal(q.storage.get('flowtask_v2'), raw);
  assert.equal(q.db.tasks[0].dateResolution, 'pending');
  assert.equal(q.db.tasks[0].plannedDate, null);
  assert.equal(q.db.tasks[0].legacyDueDate, '2026-09-20');
  assert.equal(q.storage.get('flowtask_v2'), raw);
  q.db.postponeTask('old2','2026-09-23');
  const moved = page(q.storage).db.tasks.find(task => task.id === 'old2');
  assert.equal(moved.dueDate, '2026-09-23');
  assert.equal(moved.plannedDate, '2026-09-23');
  assert.equal(moved.legacyDueDate, '2026-09-21');
  assert.equal(moved.deadlineAt, null);
  assert.equal(moved.dateResolution, 'pending');
});

for (const choice of ['planned','deadline','both']) test(`date confirmation ${choice} preserves original and completion`, () => {
  const p = legacyPage(); const raw = p.db._lastRaw;
  const preview = p.db.previewDateResolution(['old'], choice);
  assert.equal(p.db.tasks[0].dateResolution, 'pending');
  assert.equal(preview.count, 1);
  p.db.confirmDateResolution(['old'], choice, raw);
  const q = page(p.storage); const task = q.db.tasks[0];
  assert.equal(task.legacyDueDate, '2026-09-20');
  assert.equal(task.plannedDate, choice === 'deadline' ? null : '2026-09-20');
  assert.equal(task.deadlineAt, choice === 'planned' ? null : '2026-09-20');
  assert.equal(task.status, 'completed'); assert.equal(task.subtasks[0].done, true);
  assert.equal(p.storage.get('flowtask_recovery_previous'), raw);
});

test('date confirmation is atomic on quota failure and refuses stale previews', () => {
  const p = legacyPage(); const raw = p.db._lastRaw;
  p.context.localStorage.setItem = () => { throw new Error('QuotaExceeded'); };
  assert.throws(() => p.db.confirmDateResolution(['old','old2'],'both',raw), { name: 'FlowTaskSaveError' });
  assert.equal(p.storage.get('flowtask_v2'),raw);
  assert.ok(p.db.tasks.every(t=>t.dateResolution==='pending'));
  const q = page(p.storage); q.db.updateTask('old2',{title:'其他页面修改'});
  assert.throws(() => p.db.confirmDateResolution(['old'],'planned',raw), /数据已变化/);
});

test('new task postponement, batch postponement and waking preserve the real deadline', () => {
  const p = page(); const task = p.db.addTask({ title:'交付', dueDate:'2020-01-01', deadlineAt:'2026-12-31' });
  p.db.postponeAllOverdueToToday();
  p.db.freezeTask(task.id); p.db.unfreezeTask(task.id,'2026-10-10');
  p.db.postponeTask(task.id,'2026-10-11');
  const q = page(p.storage); const result=q.db.tasks[0];
  assert.equal(result.plannedDate,'2026-10-11'); assert.equal(result.dueDate,result.plannedDate);
  assert.equal(result.deadlineAt,'2026-12-31'); assert.equal(result.frozen,false);
});

test('mixed pending batch postpones all unlocked overdue tasks and preserves original dates', () => {
  const p=legacyPage(); p.db.addTask({title:'新任务',dueDate:'2020-01-01'});
  const today=vm.runInContext('getTodayStr()',p.context);
  assert.equal(p.db.postponeAllOverdueToToday(),2);
  const q=page(p.storage);
  const moved=q.db.tasks.find(task=>task.id==='old2');
  assert.equal(moved.dueDate,today);
  assert.equal(moved.plannedDate,today);
  assert.equal(moved.legacyDueDate,'2026-09-21');
  assert.equal(moved.deadlineAt,null);
  assert.equal(moved.dateResolution,'pending');
  assert.equal(q.db.tasks.find(task=>task.id==='old').dueDate,'2026-09-20');
  assert.equal(q.db.tasks.find(task=>task.title==='新任务').dueDate,today);
  assert.equal(q.db.postponeAllOverdueToToday(),0);
});

test('confirming an old date later keeps an explicitly postponed plan', () => {
  for (const choice of ['planned','deadline','both']) {
    const p=legacyPage();
    p.db.postponeTask('old2','2026-10-01');
    p.db.confirmDateResolution(['old2'],choice,p.db._lastRaw);
    const task=page(p.storage).db.tasks.find(row=>row.id==='old2');
    assert.equal(task.plannedDate,'2026-10-01');
    assert.equal(task.dueDate,'2026-10-01');
    assert.equal(task.deadlineAt,choice==='planned'?null:'2026-09-21');
    assert.equal(task.legacyDueDate,'2026-09-21');
  }
});

test('daily review can remove a pending legacy task from the plan without losing its old date', () => {
  const p=legacyPage();
  p.db.reviewTask('old2','other','unschedule');
  let task=page(p.storage).db.tasks.find(row=>row.id==='old2');
  assert.equal(task.dueDate,null);
  assert.equal(task.plannedDate,null);
  assert.equal(task.legacyDueDate,'2026-09-21');
  p.db.confirmDateResolution(['old2'],'deadline',p.db._lastRaw);
  task=page(p.storage).db.tasks.find(row=>row.id==='old2');
  assert.equal(task.dueDate,null);
  assert.equal(task.deadlineAt,'2026-09-21');
});

test('concurrent plan and deadline changes merge independently', () => {
  const p=page(); const task=p.db.addTask({title:'合并',dueDate:'2026-10-01',deadlineAt:'2026-10-05'});
  const q=page(p.storage);
  p.db.postponeTask(task.id,'2026-10-02'); q.db.updateTask(task.id,{deadlineAt:'2026-10-06'});
  const result=page(p.storage).db.tasks[0];
  assert.equal(result.plannedDate,'2026-10-02'); assert.equal(result.deadlineAt,'2026-10-06');
});

test('inconsistent legacy page date writes are rejected without overwriting raw storage', () => {
  const p=page(); p.db.addTask({title:'保护',dueDate:'2026-10-01'});
  const data=JSON.parse(p.db._lastRaw); data.tasks[0].dueDate='2026-10-09';
  const raw=JSON.stringify(data); p.storage.set('flowtask_v2',raw);
  assert.throws(()=>p.db.syncFromStorage(),/旧页面改写日期/);
  assert.throws(()=>p.db.updateTask(p.db.tasks[0].id,{title:'不能覆盖'}),{name:'FlowTaskSaveError'});
  assert.equal(p.storage.get('flowtask_v2'),raw);
});

test('delete and restore retain completed state, dates and subtask checks across reload', () => {
  const p=page(); const task=p.db.addTask({title:'恢复',dueDate:'2026-10-01',deadlineAt:'2026-10-05',subtasks:[{id:'s',text:'步骤',done:true}]});
  p.db.completeTask(task.id); const before=JSON.stringify(p.db.tasks[0]); p.db.deleteTask(task.id);
  const q=page(p.storage); assert.equal(q.db.tasks.length,0); q.db.restoreTask(q.db._data.deletedTasks[0].id);
  assert.equal(JSON.stringify(q.db.tasks[0]),before); assert.equal(q.db._data.deletedTasks.length,0);
});

test('failed delete and restore never partially move a record', () => {
  const p=page(); const task=p.db.addTask({title:'配额保护'});
  const set=p.context.localStorage.setItem;
  p.context.localStorage.setItem=()=>{throw new Error('QuotaExceeded');};
  assert.throws(()=>p.db.deleteTask(task.id),{name:'FlowTaskSaveError'});
  assert.equal(p.db.tasks.length,1); assert.equal(p.db._data.deletedTasks.length,0);
  p.context.localStorage.setItem=set; p.db.deleteTask(task.id);
  p.context.localStorage.setItem=()=>{throw new Error('QuotaExceeded');};
  assert.throws(()=>p.db.restoreTask(p.db._data.deletedTasks[0].id),{name:'FlowTaskSaveError'});
  assert.equal(p.db.tasks.length,0); assert.equal(p.db._data.deletedTasks.length,1);
});

test('concurrent deletion of different tasks keeps both recovery records', () => {
  const p=page(); const a=p.db.addTask({title:'甲'}), b=p.db.addTask({title:'乙'}); const q=page(p.storage);
  p.db.deleteTask(a.id); q.db.deleteTask(b.id);
  const result=page(p.storage).db; assert.equal(result.tasks.length,0); assert.equal(result._data.deletedTasks.length,2);
});

test('snapshot replacement refuses stale data and quota failure without changing memory',()=>{
  const p=page(); p.db.addTask({title:'原任务'}); const raw=p.db._lastRaw;
  const candidate=p.db._defaultData();
  assert.throws(()=>p.db.replaceSnapshot(candidate,'stale'),/重新预览/);
  p.context.localStorage.setItem=()=>{throw new Error('QuotaExceeded');};
  assert.throws(()=>p.db.replaceSnapshot(candidate,raw),/QuotaExceeded/);
  assert.equal(p.db.tasks[0].title,'原任务'); assert.equal(p.storage.get('flowtask_v2'),raw);
});

test('snapshot replacement retains a pre-restore raw backup and recovery records',()=>{
  const p=page(); p.db.addTask({title:'恢复前'}); const raw=p.db._lastRaw;
  const candidate=p.db._defaultData(); candidate.recoveryRecords=[{kind:'tasks',original:{title:'需核对'}}];
  p.db.replaceSnapshot(candidate,raw);
  assert.equal(p.db.tasks.length,0); assert.equal(p.storage.get('flowtask_recovery_previous'),raw);
  assert.equal(page(p.storage).db._data.recoveryRecords[0].original.title,'需核对');
});
