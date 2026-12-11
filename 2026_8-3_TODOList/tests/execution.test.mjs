import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
process.env.TZ='Asia/Shanghai';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const scripts=[...html.matchAll(/<script src="([^"]+)"/g)].map(m=>fs.readFileSync(new URL('../'+m[1],import.meta.url),'utf8'));
async function page(factory=new IDBFactory(),storage=new Map()) {
  class Clock extends Date { constructor(...args){super(...(args.length?args:['2026-09-23T12:00:00+08:00']));} static now(){return new Clock().getTime();} }
  const ctx=vm.createContext({Date:Clock,console,indexedDB:factory,document:{addEventListener(){}},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)}});
  for(const source of scripts)vm.runInContext(source,ctx);
  vm.runInContext('globalThis.api={DB,ExecutionPlan,RoutineSchedule};showToast=()=>{};',ctx);
  await ctx.api.DB.loadPrimary();
  return {...ctx.api,ctx,factory,storage};
}
async function fixture(){const p=await page();const goal=await p.DB.write('addDeadline',{title:'计划目标',targetDate:'2026-09-25'});return {...p,goal};}
const steps=()=>['收集','制作','交付'].map(title=>({title,minutes:40,date:null}));

test('backward draft respects ordered steps and is read-only until explicitly applied',async()=>{
  const p=await fixture();const before=p.DB._lastRaw;
  const plan=p.ExecutionPlan.build(p.goal,steps(),p.DB.tasks,'2026-09-23',60);
  assert.deepEqual(Array.from(plan.rows,r=>r.date),['2026-09-23','2026-09-24','2026-09-25']);
  assert.equal(p.DB._lastRaw,before);
  await p.DB.write('applyExecutionPlan',p.goal.id,plan.rows,'2026-09-23',60,before);
  assert.equal(p.DB.tasks.length,3);assert.equal(p.DB.tasks.every(t=>t.deadlineAt==='2026-09-25'&&t.goalId===p.goal.id),true);
  await assert.rejects(p.DB.write('applyExecutionPlan',p.goal.id,plan.rows,'2026-09-23',60,before),/预览/);
  assert.equal(p.DB.tasks.length,3);
});

test('unknown estimates and occupied unknown time prevent false precision',async()=>{
  const p=await fixture();
  assert.throws(()=>p.ExecutionPlan.build(p.goal,[{title:'未知',minutes:0}],[],'2026-09-23',60),/预估/);
  await p.DB.write('addTask',{title:'已有未估时',dueDate:'2026-09-24'});
  assert.throws(()=>p.ExecutionPlan.build(p.goal,steps(),p.DB.tasks,'2026-09-23',60),/已有未估时/);
});

test('insufficient capacity leaves steps unplanned and requires explicit acknowledgement',async()=>{
  const p=await fixture();await p.DB.write('addTask',{title:'已有安排',dueDate:'2026-09-25',estimatedMinutes:30});
  const plan=p.ExecutionPlan.build(p.goal,steps(),p.DB.tasks,'2026-09-23',60);
  assert.equal(plan.rows.filter(r=>!r.date).length,1);
  await assert.rejects(p.DB.write('applyExecutionPlan',p.goal.id,plan.rows,'2026-09-23',60,p.DB._lastRaw),/未排入/);
  await p.DB.write('applyExecutionPlan',p.goal.id,plan.rows,'2026-09-23',60,p.DB._lastRaw,true);
  assert.equal(p.DB.tasks.filter(t=>!t.dueDate).length,1);
});

test('manual draft edits reject capacity overflow, wrong order and dates after real deadlines',async()=>{
  const p=await fixture();const task=await p.DB.write('addTask',{title:'早期限',goalId:p.goal.id,deadlineAt:'2026-09-24',estimatedMinutes:40});
  const rows=[{taskId:task.id,title:task.title,minutes:40,date:'2026-09-25'}];
  assert.throws(()=>p.ExecutionPlan.validate(p.goal,rows,p.DB.tasks,'2026-09-23',60),/真实期限/);
  const plain=steps().slice(0,2);plain[0].date='2026-09-24';plain[1].date='2026-09-23';
  assert.throws(()=>p.ExecutionPlan.validate(p.goal,plain,[],'2026-09-23',60),/顺序/);
  plain[1].date='2026-09-24';assert.throws(()=>p.ExecutionPlan.validate(p.goal,plain,[],'2026-09-23',60),/超出/);
});

test('locked arrangements consume capacity and survive planner, review and batch actions',async()=>{
  const p=await fixture();const task=await p.DB.write('addTask',{title:'固定安排',goalId:p.goal.id,dueDate:'2026-09-24',estimatedMinutes:40,planLocked:true});
  const rows=[{taskId:task.id,title:task.title,minutes:40},...steps().slice(0,1)];
  const plan=p.ExecutionPlan.build(p.goal,rows,p.DB.tasks,'2026-09-23',60);
  assert.equal(plan.rows[0].date,'2026-09-24');assert.equal(plan.rows[1].date,'2026-09-25');
  plan.rows[0].date='2026-09-23';assert.throws(()=>p.ExecutionPlan.validate(p.goal,plan.rows,p.DB.tasks,'2026-09-23',60),/锁定/);
  await assert.rejects(p.DB.write('reviewTask',task.id,'overload','unschedule'),/锁定/);
  await assert.rejects(p.DB.write('updateDeadline',p.goal.id,{targetDate:'2026-09-26'},{confirmImpact:true,planTaskIds:[task.id]}),/锁定/);
  const overdue=await p.DB.write('addTask',{title:'锁定逾期',dueDate:'2026-09-22',planLocked:true});
  await p.DB.write('postponeAllOverdueToToday');await p.DB.write('freezeAllOverdue');
  assert.equal(p.DB.tasks.find(t=>t.id===overdue.id).dueDate,'2026-09-22');assert.equal(p.DB.tasks.find(t=>t.id===overdue.id).frozen,false);
  await p.DB.write('updateTask',task.id,{planLocked:false,dueDate:'2026-09-23'});assert.equal(p.DB.tasks[0].dueDate,'2026-09-23');
});

test('planner uses local calendar dates across a leap day and rejects excessive horizons',async()=>{
  const p=await page();assert.deepEqual(Array.from(p.ExecutionPlan.days('2028-02-28','2028-03-01')),['2028-02-28','2028-02-29','2028-03-01']);
  assert.throws(()=>p.ExecutionPlan.days('2026-09-23','2028-09-23'),/366/);
  assert.throws(()=>p.ExecutionPlan.build({targetDate:'2026-09-23',targetTime:'10:00',milestones:[]},steps(),[],'2026-09-23',60),/已过/);
});

test('plan preview is invalidated by concurrent task completion or newly occupied capacity',async()=>{
  const p=await fixture();const plan=p.ExecutionPlan.build(p.goal,steps(),[],'2026-09-23',60);const q=await page(p.factory,p.storage);
  await q.DB.write('addTask',{title:'另一页安排',dueDate:'2026-09-25',estimatedMinutes:40});
  await assert.rejects(p.DB.write('applyExecutionPlan',p.goal.id,plan.rows,'2026-09-23',60,p.DB._lastRaw),/预览/);
  assert.equal((await page(p.factory,p.storage)).DB.tasks.length,1);
});

test('aborted plan creates no partial steps and preserves the failed draft',async()=>{
  const p=await fixture();const plan=p.ExecutionPlan.build(p.goal,steps(),[],'2026-09-23',60);const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){const request=put.apply(this,args);if(this.name==='state')this.transaction.abort();return request;};
  try{await assert.rejects(p.DB.write('applyExecutionPlan',p.goal.id,plan.rows,'2026-09-23',60,p.DB._lastRaw));}finally{IDBObjectStore.prototype.put=put;}
  assert.equal(p.DB.tasks.length,0);assert.equal(p.DB._pendingFailed.tasks.length,3);
  assert.equal((await page(p.factory,p.storage)).DB.tasks.length,0);
});

test('daily, weekdays and selected weekdays respect inclusive date ranges',async()=>{
  const p=await page();const rule={isActive:true,type:'range',startDate:'2026-09-01',endDate:'2026-09-30'};
  assert.equal(p.DB.isReminderActiveOn({...rule,frequency:'weekdays'},'2026-09-26'),false);
  assert.equal(p.DB.isReminderActiveOn({...rule,frequency:'weekdays'},'2026-09-23'),true);
  assert.equal(p.DB.isReminderActiveOn({...rule,frequency:'weekly',weekdays:[3]},'2026-09-30'),true);
  assert.equal(p.DB.isReminderActiveOn({...rule,frequency:'daily'},'2026-10-01'),false);
  await assert.rejects(p.DB.write('addReminder',{title:'没选星期',frequency:'weekly',weekdays:[]}),/星期/);
});

test('legacy completion dates migrate losslessly and incompatible old-page writes are detected',async()=>{
  const raw=JSON.stringify({tasks:[],reminders:[{id:'old',title:'旧周期',isActive:true,completedDates:['2026-09-20']} ]});
  const p=await page(new IDBFactory(),new Map([['flowtask_v2',raw]]));
  assert.equal(p.DB.reminders[0].records['2026-09-20'].status,'done');assert.equal(p.storage.get('flowtask_v2'),raw);
  assert.equal((await page(p.factory,p.storage)).DB.reminders[0].completedDates[0],'2026-09-20');
  assert.throws(()=>p.RoutineSchedule.validate({...p.DB.reminders[0],completedDates:[]}),/不一致/);
});

async function routine(p){return p.DB.write('addReminder',{title:'练习',type:'range',startDate:'2026-09-01',endDate:'2026-09-30',frequency:'weekdays'});}

test('each occurrence has one explicit status; skip is not completion and retry does not duplicate',async()=>{
  const p=await page();const r=await routine(p);
  await p.DB.write('setReminderRecord',r.id,'2026-09-23','done');await p.DB.write('setReminderRecord',r.id,'2026-09-23','done');
  assert.equal(p.DB.reminders[0].completedDates.length,1);
  await p.DB.write('setReminderRecord',r.id,'2026-09-23','skipped');
  assert.equal(p.DB.reminders[0].completedDates.length,0);assert.equal(p.DB.getTodayReminders()[0].skippedToday,true);assert.equal(p.DB.getUnfinishedTodayReminders().length,0);
  await p.DB.write('setReminderRecord',r.id,'2026-09-23','pending');assert.equal(p.DB.getUnfinishedTodayReminders().length,1);
});

test('backfill accepts eligible past dates and rejects future, out-of-range and non-scheduled dates',async()=>{
  const p=await page();const r=await routine(p);
  await p.DB.write('setReminderRecord',r.id,'2026-09-22','done');assert.equal(p.DB.reminders[0].records['2026-09-22'].source,'backfill');
  for(const date of ['2026-09-24','2026-08-31','2026-09-20','bad'])await assert.rejects(p.DB.write('setReminderRecord',r.id,date,'done'));
  assert.equal(p.DB.reminders[0].completedDates.length,1);
});

test('pause and rule changes retain history; paused records can be cleared, then backfilled after resume',async()=>{
  const p=await page();const r=await routine(p);
  await p.DB.write('setReminderRecord',r.id,'2026-09-22','done');await p.DB.write('updateReminder',r.id,{isActive:false});
  assert.equal(p.DB.getTodayReminders().length,0);assert.equal(p.DB.reminders[0].completedDates.length,1);
  await assert.rejects(p.DB.write('setReminderRecord',r.id,'2026-09-23','done'));
  await p.DB.write('setReminderRecord',r.id,'2026-09-22','pending');
  await p.DB.write('updateReminder',r.id,{isActive:true,frequency:'weekly',weekdays:[2]});
  await p.DB.write('setReminderRecord',r.id,'2026-09-22','done');
  assert.equal((await page(p.factory,p.storage)).DB.reminders[0].records['2026-09-22'].status,'done');
});

test('concurrent pause prevents stale completion and same-day status conflicts never overwrite',async()=>{
  const p=await page();const r=await routine(p);const q=await page(p.factory,p.storage);
  await p.DB.write('updateReminder',r.id,{isActive:false});
  await assert.rejects(q.DB.write('setReminderRecord',r.id,'2026-09-23','done'),/预览/);
  assert.equal((await page(p.factory,p.storage)).DB.reminders[0].completedDates.length,0);
});

test('failed occurrence write preserves both status and compatibility dates',async()=>{
  const p=await page();const r=await routine(p);const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){const request=put.apply(this,args);if(this.name==='state')this.transaction.abort();return request;};
  try{await assert.rejects(p.DB.write('setReminderRecord',r.id,'2026-09-23','done'));}finally{IDBObjectStore.prototype.put=put;}
  assert.equal(p.DB.reminders[0].completedDates.length,0);assert.equal(Object.keys(p.DB.reminders[0].records).length,0);
});

test('review requires an explicit reason and preserves deadlines for plan changes and de-prioritizing',async()=>{
  const p=await page();const t=await p.DB.write('addTask',{title:'可调整任务',dueDate:'2026-09-23',deadlineAt:'2026-09-30',priority:1});
  await assert.rejects(p.DB.write('reviewTask',t.id,'','unschedule'),/原因/);
  await p.DB.write('reviewTask',t.id,'overload','unschedule');assert.equal(p.DB.tasks[0].dueDate,null);
  await p.DB.write('reviewTask',t.id,'blocked','reschedule',{date:'2026-09-25'});
  await p.DB.write('reviewTask',t.id,'other','lower');
  assert.equal(p.DB.tasks[0].priority,3);assert.equal(p.DB.tasks[0].deadlineAt,'2026-09-30');assert.equal(p.DB.tasks[0].reviewHistory.length,3);
});

test('review splits only user-edited steps, preserving existing checks and avoiding duplicates',async()=>{
  const p=await page();const t=await p.DB.write('addTask',{title:'大任务',subtasks:[{id:'s',text:'已有步骤',done:true}]});
  await assert.rejects(p.DB.write('reviewTask',t.id,'large','split',{steps:'单一步骤'}),/两个/);
  await p.DB.write('reviewTask',t.id,'large','split',{steps:'已有步骤\n小步骤一\n小步骤二\n小步骤一'});
  assert.equal(p.DB.tasks[0].subtasks.length,3);assert.equal(p.DB.tasks[0].subtasks[0].done,true);
});
