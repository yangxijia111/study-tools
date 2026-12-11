import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(match => match[1]);
async function page(factory = new IDBFactory(), storage = new Map()) {
  const context = vm.createContext({ indexedDB: factory, console,
    document: { addEventListener() {} },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) } });
  for (const script of scripts) vm.runInContext(fs.readFileSync(new URL(`../${script}`, import.meta.url), 'utf8'), context, { filename: script });
  vm.runInContext('globalThis.db = DB; showToast = () => {};', context);
  await context.db.loadPrimary();
  assert.equal(context.db._loadFailed, false);
  return { db: context.db, context, factory, storage };
}
async function fixture() {
  const p = await page();
  const goal = await p.db.write('addDeadline', {title:'论文', targetDate:'2026-11-30', milestones:[{id:'draft',text:'初稿',date:'2026-11-10',done:false}]});
  const task = await p.db.write('addGoalTask', goal.id, 'draft');
  return {...p, goal, task};
}

test('HTML loads production scripts once, in executable order', async () => {
  assert.equal(new Set(scripts).size, scripts.length);
  const p = await page();
  assert.equal(p.db._revision, 1);
});

test('goal and milestone links survive rename, reload, completion and task recovery', async () => {
  const p = await fixture();
  assert.equal(p.task.dueDate, null);
  assert.equal(p.task.deadlineAt, '2026-11-10');
  await p.db.write('updateDeadline',p.goal.id,{title:'新论文'});
  await p.db.write('completeTask',p.task.id);
  const q = await page(p.factory,p.storage);
  assert.equal(q.db.goalProgress(p.goal.id,'draft').percent,100);
  assert.equal(q.db.deadlines[0].status,'active');
  assert.equal(q.db.deadlines[0].milestones[0].done,false);
  await q.db.write('deleteTask',p.task.id);
  assert.equal(q.db.goalProgress(p.goal.id).percent,null);
  await q.db.write('restoreTask',q.db._data.deletedTasks[0].id);
  assert.equal(q.db.goalProgress(p.goal.id).done,1);
});

test('invalid target links reject without creating tasks and notes are never inferred as links', async () => {
  const p = await fixture();
  await assert.rejects(p.db.write('addGoalTask',p.goal.id,'missing'),/里程碑/);
  await assert.rejects(p.db.write('addGoalTask','missing'),/目标/);
  await p.db.write('addTask',{title:'旧任务',notes:'关联 DDL: 论文'});
  assert.equal(p.db.goalProgress(p.goal.id).total,1);
  await assert.rejects(p.db.write('updateTask',p.task.id,{goalId:null}),/先选择/);
  assert.equal(p.db.tasks[0].goalId,p.goal.id);
});

test('preview is read-only; only explicitly chosen plan and deadline dates move', async () => {
  const p = await fixture();
  await p.db.write('updateTask',p.task.id,{dueDate:'2026-11-01',frozen:true});
  const independent = await p.db.write('addGoalTask',p.goal.id);
  await p.db.write('updateTask',independent.id,{deadlineAt:'2026-12-20',dueDate:'2026-10-15'});
  const before = p.db._lastRaw;
  const preview = p.db.previewGoalChange(p.goal.id,{...p.db.deadlines[0],targetDate:'2026-11-05'});
  assert.equal(preview.lateMilestones.length,1);
  assert.equal(p.db._lastRaw,before);
  await assert.rejects(p.db.write('updateDeadline',p.goal.id,{targetDate:'2026-11-05'}),/先预览/);
  await p.db.write('updateDeadline',p.goal.id,{targetDate:'2026-11-05'}, {expectedRaw:before,confirmImpact:true,deadlineTaskIds:[p.task.id],planTaskIds:[p.task.id]});
  assert.equal(p.db.tasks[0].dueDate,'2026-11-05');
  assert.equal(p.db.tasks[0].deadlineAt,'2026-11-05');
  assert.equal(p.db.tasks[0].frozen,true);
  assert.equal(p.db.tasks[0].lastDueDate,'2026-11-01');
  assert.equal(p.db.tasks[1].dueDate,'2026-10-15');
  assert.equal(p.db.tasks[1].deadlineAt,'2026-12-20');
});

test('completed tasks stay protected while pending legacy dates can be edited without confirmation', async () => {
  const p = await fixture();
  await p.db.write('completeTask',p.task.id);
  const before=p.db._lastRaw;
  await assert.rejects(p.db.write('updateDeadline',p.goal.id,{targetDate:'2026-12-01'}, {confirmImpact:true,planTaskIds:[p.task.id]}),/不可调整/);
  assert.equal(p.db._lastRaw,before);
  await p.db.write(draft => {draft.tasks[0].status='active';draft.tasks[0].dateResolution='pending';draft.tasks[0].dueDate='2026-10-01';});
  await p.db.write('updateDeadline',p.goal.id,{targetDate:'2026-12-01'}, {confirmImpact:true,deadlineTaskIds:[p.task.id]});
  assert.equal(p.db.deadlines[0].targetDate,'2026-12-01');
  assert.equal(p.db.tasks[0].dueDate,'2026-10-01');
  assert.equal(p.db.tasks[0].deadlineAt,'2026-12-01');
  await p.db.write('confirmDateResolution',[p.task.id],'planned',p.db._lastRaw);
  assert.equal(p.db.tasks[0].deadlineAt,'2026-12-01');
});

test('deleting a goal requires keeping its tasks; completion and dates remain intact', async () => {
  const p = await fixture();
  await p.db.write('completeTask',p.task.id);
  await assert.rejects(p.db.write('deleteDeadline',p.goal.id),/保留关联任务/);
  await p.db.write('deleteDeadline',p.goal.id,{keepTasks:true,expectedRaw:p.db._lastRaw});
  const q=await page(p.factory,p.storage);
  assert.equal(q.db.deadlines.length,0);
  assert.equal(q.db.tasks[0].status,'completed');
  assert.equal(q.db.tasks[0].deadlineAt,'2026-11-10');
  assert.equal(q.db.tasks[0].goalId,null);
  assert.equal(q.db.tasks[0].formerGoalId,p.goal.id);
});

test('removed milestones detach only stage links; restored tasks do not regain missing targets', async () => {
  const p = await fixture();
  const deleted = await p.db.write('addGoalTask',p.goal.id,'draft');
  await p.db.write('deleteTask',deleted.id);
  await assert.rejects(p.db.write('deleteDeadlineMilestone',p.goal.id,'draft'),/解除阶段关联/);
  await p.db.write('deleteDeadlineMilestone',p.goal.id,'draft',{detachMilestones:true});
  assert.equal(p.db.tasks[0].goalId,p.goal.id);
  assert.equal(p.db.tasks[0].milestoneId,null);
  await p.db.write('deleteDeadline',p.goal.id,{keepTasks:true});
  await p.db.write('restoreTask',p.db._data.deletedTasks[0].id);
  assert.equal(p.db.tasks[1].goalId,null);
  assert.equal(p.db.tasks[1].milestoneId,null);
  assert.equal(p.db.tasks[1].deadlineAt,'2026-11-10');
});

test('aborted goal changes and deletion roll back both target and task records', async () => {
  const p=await fixture(); const before=p.db._lastRaw;
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){const request=put.apply(this,args);if(this.name==='state')this.transaction.abort();return request;};
  try {
    await assert.rejects(p.db.write('updateDeadline',p.goal.id,{targetDate:'2026-12-01'}, {confirmImpact:true,deadlineTaskIds:[p.task.id]}));
    await assert.rejects(p.db.write('deleteDeadline',p.goal.id,{keepTasks:true}));
  } finally { IDBObjectStore.prototype.put=put; }
  assert.equal(p.db._lastRaw,before);
  assert.equal((await page(p.factory,p.storage)).db._lastRaw,before);
});

test('concurrent completion after preview rejects all date changes', async () => {
  const p=await fixture(); const q=await page(p.factory,p.storage);
  await q.db.write('completeTask',p.task.id);
  await assert.rejects(p.db.write('updateDeadline',p.goal.id,{targetDate:'2026-12-01'}, {expectedRaw:p.db._lastRaw,confirmImpact:true,planTaskIds:[p.task.id]}),/重新预览/);
  const r=await page(p.factory,p.storage);
  assert.equal(r.db.deadlines[0].targetDate,'2026-11-30');
  assert.equal(r.db.tasks[0].status,'completed');
  assert.equal(r.db.tasks[0].dueDate,null);
});

test('concurrent linking invalidates deletion preview; deleted targets reject stale new tasks', async () => {
  const p=await fixture(); const q=await page(p.factory,p.storage);
  await q.db.write('addGoalTask',p.goal.id);
  await assert.rejects(p.db.write('deleteDeadline',p.goal.id,{keepTasks:true}),/重新预览/);
  await q.db.write('deleteDeadline',p.goal.id,{keepTasks:true});
  await assert.rejects(p.db.write('addGoalTask',p.goal.id),/重新预览/);
  const r=await page(p.factory,p.storage);
  assert.equal(r.db.tasks.length,2);
  assert.equal(r.db.tasks.every(t=>t.goalId===null),true);
});

test('linking an existing task preserves its independent dates and validates imported link types', async () => {
  const p=await fixture();
  const task=await p.db.write('addTask',{title:'已有安排',dueDate:'2026-10-01',deadlineAt:'2026-10-08'});
  await p.db.write('updateTask',task.id,{goalId:p.goal.id,milestoneId:'draft'});
  assert.equal(p.db.goalProgress(p.goal.id,'draft').total,2);
  assert.equal(p.db.tasks[1].dueDate,'2026-10-01');
  assert.equal(p.db.tasks[1].deadlineAt,'2026-10-08');
  await p.db.write('updateTask',task.id,{goalId:null,milestoneId:null});
  assert.equal(p.db.goalProgress(p.goal.id).total,1);
  assert.throws(()=>p.db.validateData({tasks:[{id:'bad',title:'坏关联',goalId:42}]}),/goalId 必须为文本/);
});
