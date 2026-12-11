import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const source = fs.readFileSync(new URL('../src/storage/checkpoints.js', import.meta.url), 'utf8');
// Controlled IDB boundary: these tests verify commit/abort handling, not the
// browser's IndexedDB engine. Real-browser verification is tracked separately.
function setup() {
  let pending;
  const stores = { snapshots: new Map(), index: new Map() };
  let number = 0;
  const db = { close() {}, transaction(names) {
    const writes = [];
    const tx = { objectStore(name) { return {
      add(row) { writes.push([name,row]); },
      getAll() { return { result: [...stores[name].values()] }; },
      get(id) { return { result: stores[name].get(id) }; }
    }; } };
    pending = { tx, writes, commit() { writes.forEach(([name,row])=>stores[name].set(row.id,row)); tx.oncomplete(); },
      abort() { tx.error=new Error('QuotaExceeded'); tx.onabort(); } };
    return tx;
  } };
  const context = vm.createContext({ console, crypto: { randomUUID:()=>`test-${++number}` },
    indexedDB: { open() { const request={ result:db }; queueMicrotask(()=>request.onsuccess()); return request; } } });
  vm.runInContext(source+'\nglobalThis.api=Checkpoints;',context);
  return { api:context.api, stores, pending:()=>pending };
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test('checkpoint is not reported successful until the transaction commits', async()=>{
  const p=setup(); let settled=false;
  const raw=JSON.stringify({tasks:[{id:'one',status:'completed'}]});
  const saving=p.api.create(raw).then(value=>{settled=true; return value;});
  await flush(); assert.equal(settled,false); assert.equal(p.stores.snapshots.size,0);
  p.pending().commit(); const result=await saving;
  assert.equal(result.completedCount,1); assert.equal(p.stores.snapshots.get(result.id).raw,raw);
  const reading=p.api.read(result.id); await flush(); p.pending().commit(); assert.equal(await reading,raw);
});

test('aborted checkpoint exposes neither a body nor a list entry',async()=>{
  const p=setup(); const saving=p.api.create('{"tasks":[]}');
  const rejection=assert.rejects(saving,/QuotaExceeded/);
  await flush(); p.pending().abort(); await rejection;
  assert.equal(p.stores.snapshots.size,0); assert.equal(p.stores.index.size,0);
});

test('pre-restore backup preserves corrupt raw bytes without pretending they are valid',async()=>{
  const p=setup(); const raw='{broken original'; const saving=p.api.create(raw,'before-restore');
  await flush(); p.pending().commit(); const result=await saving;
  assert.equal(result.valid,false); assert.equal(p.stores.snapshots.get(result.id).raw,raw);
});

test('missing checkpoint fails instead of restoring an empty database',async()=>{
  const p=setup(); const reading=p.api.read('missing'); const rejection=assert.rejects(reading,/备份不存在/);
  await flush(); p.pending().commit(); await rejection;
});

test('unsupported browser returns an actionable failure',async()=>{
  const ctx=vm.createContext({}); vm.runInContext(source+'\nglobalThis.api=Checkpoints;',ctx);
  await assert.rejects(ctx.api.list(),/JSON 导出/);
});
