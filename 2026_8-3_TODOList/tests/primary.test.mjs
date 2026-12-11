import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';

import { readAppSource } from './helpers/app-source.mjs';
const source = ['../src/storage/primary.js','../src/storage/checkpoints.js']
  .map(path => fs.readFileSync(new URL(path,import.meta.url),'utf8')).join('\n') + '\n' + readAppSource();
async function page(factory = new IDBFactory(), storage = new Map()) {
  const ctx=vm.createContext({ indexedDB:factory, crypto:webcrypto, structuredClone, console,
    document:{addEventListener(){}},
    localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)} });
  vm.runInContext(source+'\nglobalThis.api={db:DB,store:PrimaryStore,checkpoints:Checkpoints}; showToast=()=>{};',ctx);
  await ctx.api.db.loadPrimary();
  return {...ctx.api,ctx,factory,storage};
}
function legacy() {
  return JSON.stringify({tasks:[{id:'legacy',title:'旧任务',dueDate:'2026-09-20',status:'completed',subtasks:[{id:'sub',text:'步骤',done:true}]}],
    projects:[],reminders:[],deadlines:[{id:'ddl',title:'目标',targetDate:'2026-12-01',status:'completed',milestones:[{id:'m',text:'阶段',done:true}]}],
    recoveryRecords:[{kind:'tasks',original:'坏记录'}],meta:{version:2}});
}
test('migration commits original bytes, schema and data together without writing the legacy key',async()=>{
  const raw=legacy(); const storage=new Map([['flowtask_v2',raw]]); const p=await page(new IDBFactory(),storage);
  assert.equal(p.db._loadFailed,false); assert.equal(storage.get('flowtask_v2'),raw);
  assert.equal((await p.store.recovery()).find(r=>r.id==='original').raw,raw);
  assert.equal((await p.store.read()).schemaVersion,3);
  const q=await page(p.factory,storage);
  assert.equal(q.db.tasks[0].status,'completed'); assert.equal(q.db.tasks[0].subtasks[0].done,true);
  assert.equal(q.db.deadlines[0].milestones[0].done,true); assert.equal(q.db._data.recoveryRecords[0].original,'坏记录');
  assert.equal(q.db._revision,1);
});
test('aborted migration leaves no committed pointer and retries safely',async()=>{
  const original=IDBObjectStore.prototype.add;
  const storage=new Map([['flowtask_v2',legacy()]]); const factory=new IDBFactory();
  IDBObjectStore.prototype.add=function(...args){ const req=original.apply(this,args); if(this.name==='state') this.transaction.abort(); return req; };
  let p;
  try { p=await page(factory,storage); } finally { IDBObjectStore.prototype.add=original; }
  assert.equal(p.db._loadFailed,true); assert.equal(await p.store.read(),null); assert.equal((await p.store.recovery()).length,0);
  assert.equal(storage.get('flowtask_v2'),legacy());
  const q=await page(factory,storage); assert.equal(q.db.tasks.length,1); assert.equal(q.db._revision,1);
});
test('committed UI memory changes only after the transaction completes',async()=>{
  const p=await page(); const commit=p.store.commit;
  let release; const gate=new Promise(resolve=>release=resolve);
  p.store.commit=async(...args)=>{await gate; return commit(...args);};
  const saving=p.db.write('addTask',{title:'等待提交'});
  await new Promise(setImmediate); assert.equal(p.db.tasks.length,0); assert.equal(p.db._inFlight,1);
  release(); const task=await saving;
  assert.equal(p.db.tasks[0].id,task.id); assert.equal((await page(p.factory,p.storage)).db.tasks[0].title,'等待提交');
});
test('aborted compound conversion changes neither tasks nor routines nor revision',async()=>{
  const p=await page(); const task=await p.db.write('addTask',{title:'原始任务'}); const revision=p.db._revision;
  const original=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){const req=original.apply(this,args);if(this.name==='state')this.transaction.abort();return req;};
  try { await assert.rejects(p.db.write('convertTaskToReminder',task.id),{name:'FlowTaskSaveError'}); }
  finally { IDBObjectStore.prototype.put=original; }
  assert.equal(p.db.tasks.length,1); assert.equal(p.db.reminders.length,0); assert.equal(p.db._revision,revision);
  const q=await page(p.factory,p.storage); assert.equal(q.db.tasks.length,1); assert.equal(q.db.reminders.length,0);
  assert.equal((await q.store.read()).revision,revision);
});
test('independent pages merge completion and another new task under serialized transactions',async()=>{
  const p=await page(); const task=await p.db.write('addTask',{title:'先完成'}); const q=await page(p.factory,p.storage);
  await Promise.all([p.db.write('completeTask',task.id),q.db.write('addTask',{title:'另一页新增'})]);
  const r=await page(p.factory,p.storage);
  assert.equal(r.db.tasks.length,2); assert.equal(r.db.tasks.find(t=>t.id===task.id).status,'completed');
});
test('same-field conflict rejects and retains the failed draft without overwriting the winner',async()=>{
  const p=await page(); const task=await p.db.write('addTask',{title:'原文'}); const q=await page(p.factory,p.storage);
  await p.db.write('updateTask',task.id,{title:'甲'});
  await assert.rejects(q.db.write('updateTask',task.id,{title:'乙'}),/同一内容/);
  assert.equal(q.db._pendingFailed.tasks[0].title,'乙');
  assert.equal((await page(p.factory,p.storage)).db.tasks[0].title,'甲');
});
test('old-page writes cannot overwrite migrated tasks and are reported for review',async()=>{
  const storage=new Map([['flowtask_v2',legacy()]]); const p=await page(new IDBFactory(),storage);
  await p.db.write('addTask',{title:'新版新增'}); storage.set('flowtask_v2','{"tasks":[]}');
  await p.db.refresh(); assert.equal(p.db._legacyChanged,true); assert.equal(p.db.tasks.length,2);
  const q=await page(p.factory,storage); assert.equal(q.db.tasks.length,2);
});
test('restore and date confirmation reject revisions changed after preview',async()=>{
  const p=await page(new IDBFactory(),new Map([['flowtask_v2',legacy()]])); const raw=p.db._lastRaw;
  const q=await page(p.factory,p.storage); await q.db.write('addTask',{title:'预览后新增'});
  await assert.rejects(p.db.write('confirmDateResolution',['legacy'],'both',raw),/重新预览/);
  await assert.rejects(p.db.replace(p.db._defaultData(),raw),/重新预览/);
  assert.equal((await page(p.factory,p.storage)).db.tasks.length,2);
});
test('snapshot recovery stores the previous committed main snapshot in the same transaction',async()=>{
  const p=await page(); await p.db.write('addTask',{title:'恢复前'}); const raw=p.db._lastRaw;
  const checkpoint=await p.checkpoints.create(raw); assert.equal((await p.checkpoints.list()).length,1);
  const other=await page(p.factory,p.storage); assert.equal(await other.checkpoints.read(checkpoint.id),raw);
  await p.db.replace(p.db._defaultData(),raw);
  assert.equal(p.db.tasks.length,0); assert.equal((await p.store.recovery()).find(r=>r.id==='previous').raw,raw);
});
test('storage unavailable never silently falls back to writing an old empty snapshot',async()=>{
  const storage=new Map([['flowtask_v2',legacy()]]); const p=await page({open(){throw new Error('Unavailable');}},storage);
  assert.equal(p.db._loadFailed,true); await assert.rejects(p.db.write('addTask',{title:'不能写'}));
  assert.equal(storage.get('flowtask_v2'),legacy());
});

test('missing upgraded main never resurrects legacy records; explicit import preserves recovery history',async()=>{
  const p=await page(new IDBFactory(),new Map([['flowtask_v2',legacy()]]));
  await p.db.write('deleteTask','legacy');
  await new Promise((resolve,reject)=>{
    const request=p.factory.open('flowtask-primary',1);
    request.onsuccess=()=>{
      const connection=request.result;
      const tx=connection.transaction('state','readwrite'); tx.objectStore('state').delete('current');
      tx.oncomplete=()=>{connection.close();resolve();}; tx.onabort=()=>reject(tx.error);
    };
    request.onerror=()=>reject(request.error);
  });
  const q=await page(p.factory,p.storage);
  assert.equal(q.db._loadFailed,true); assert.equal(q.db._primaryMissing,true); assert.equal(await q.store.read(),null);
  assert.match(q.db._saveError,/未自动导入旧库/);
  await q.db.replace(q.db._defaultData(),q.db._lastRaw);
  assert.equal(q.db._loadFailed,false); assert.equal(q.db.tasks.length,0);
  const recovery=await q.store.recovery();
  assert.equal(recovery.find(r=>r.id==='original').raw,legacy());
  assert.ok(recovery.find(r=>r.id==='previous'));
  assert.ok(recovery.find(r=>r.id==='manual-import'));
  assert.equal((await page(p.factory,p.storage)).db.tasks.length,0);
});

test('missing upgraded main offers the newest server snapshot for one-click recovery',async()=>{
  const p=await page(new IDBFactory(),new Map([['flowtask_v2',legacy()]]));
  await p.db.write('deleteTask','legacy');
  await new Promise((resolve,reject)=>{
    const request=p.factory.open('flowtask-primary',1);
    request.onsuccess=()=>{
      const connection=request.result;
      const tx=connection.transaction('state','readwrite'); tx.objectStore('state').delete('current');
      tx.oncomplete=()=>{connection.close();resolve();}; tx.onabort=()=>reject(tx.error);
    };
    request.onerror=()=>reject(request.error);
  });
  const q=await page(p.factory,p.storage);
  const backupRaw=JSON.stringify({tasks:[{id:'backup-task',title:'备份任务',status:'active'}],projects:[],reminders:[],deadlines:[],meta:{version:3}});
  q.ctx.fetch=async url=>({
    ok:true,
    json:async()=>url.endsWith('/location')?{ok:true,directory:'backup',relativeDirectory:'backup'}
      :url.endsWith('/backups')?{ok:true,backups:[{filename:'latest.json',mtime:'2026-10-22T02:01:46.662Z',size:backupRaw.length}]}:null,
    text:async()=>backupRaw
  });
  const snapshot=await q.db.findRecoverySnapshot();
  assert.equal(snapshot.data.tasks[0].id,'backup-task');
  assert.match(q.db._saveError,/已找到/);
  await q.db.replace(snapshot.data,q.db._lastRaw);
  assert.equal(q.db._loadFailed,false); assert.equal(q.db.tasks[0].id,'backup-task');
  assert.equal((await q.store.read()).revision,1);
});

test('concurrent deletion and completion fail atomically without resurrecting the deleted task',async()=>{
  const p=await page(); const task=await p.db.write('addTask',{title:'并发删除'});
  const q=await page(p.factory,p.storage);
  await p.db.write('deleteTask',task.id);
  await assert.rejects(q.db.write('completeTask',task.id),{name:'FlowTaskSaveError'});
  const r=await page(p.factory,p.storage);
  assert.equal(r.db.tasks.length,0); assert.equal(r.db._data.deletedTasks.length,1);
});

test('future legacy schema is protected before migration',async()=>{
  const raw=JSON.stringify({tasks:[],meta:{version:4}});
  const p=await page(new IDBFactory(),new Map([['flowtask_v2',raw]]));
  assert.equal(p.db._loadFailed,true); assert.equal(await p.store.read(),null);
  assert.equal(p.storage.get('flowtask_v2'),raw);
});

test('automatic backup reads committed primary data and skips an unopened main',async()=>{
  const p=await page(); const q=await page(p.factory,p.storage);
  await q.db.write('addTask',{title:'另一页提交'});
  vm.runInContext('globalThis.backups=DailyBackupManager; DailyBackupManager.updateUI=()=>{}; DailyBackupManager._reportSuccess=()=>{};',p.ctx);
  const writes=[];
  p.ctx.backups._writeToServer=async(date,data)=>{writes.push(data);return {ok:true};};
  assert.equal((await p.ctx.backups.performBackup({quiet:true})).ok,true);
  assert.equal(p.db.tasks.length,0);
  assert.equal(writes[0].tasks[0].title,'另一页提交');
  p.db._loadFailed=true;
  assert.equal((await p.ctx.backups.performBackup({quiet:true})).ok,false);
  p.storage.delete('flowtask_first_login_backup_date');
  await p.ctx.backups.checkFirstLoginBackup();
  assert.equal(p.storage.has('flowtask_first_login_backup_date'),false);
  assert.equal(writes.length,1);
});
