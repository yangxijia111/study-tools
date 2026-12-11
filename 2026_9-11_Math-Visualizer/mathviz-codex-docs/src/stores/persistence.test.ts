import { afterEach,describe,it,expect,vi } from "vitest";
import { createLabStore } from "./lab-store";
import { snapshot,migrateSnapshot,restore,connectPersistence,STORAGE_KEY } from "./persistence";
afterEach(()=>vi.useRealTimers());
describe("版本化本地快照",()=>{
 it('先恢复所有合法公式，再校验因全局参数数量超限的草稿',()=>{
  const s=createLabStore(),first=s.getState().activeId!;
  s.getState().draft(first,'a x');s.getState().commit(first,'a x');
  s.getState().add();const second=s.getState().activeId!;
  s.getState().draft(second,'b x');s.getState().commit(second,'b x');
  const draft='a+c+d+f+g+h+j+k+l+m+n+p';
  s.getState().draft(first,draft);s.getState().commit(first,draft);
  expect(s.getState().expressions[0].status).toBe('invalid');
  const saved=snapshot(s.getState()),restored=createLabStore();restore(restored,saved);
  expect(snapshot(restored.getState())).toEqual(saved);
  expect(restored.getState().expressions.map(e=>e.status)).toEqual(['invalid','valid']);
  expect(Object.keys(restored.getState().parameters)).toEqual(['a','b']);
 });
 it('超长草稿不覆盖可恢复的本地记录，修正后恢复保存',()=>{
  vi.useFakeTimers();const s=createLabStore(),id=s.getState().activeId!,report=vi.fn();
  s.getState().draft(id,'x');s.getState().commit(id,'x');
  let text=JSON.stringify(snapshot(s.getState()));
  const storage={getItem:()=>text,setItem:vi.fn((_key:string,value:string)=>{text=value;})};
  const disconnect=connectPersistence(s,storage,report);
  s.getState().draft(id,'x'.repeat(3000));vi.advanceTimersByTime(200);
  expect(migrateSnapshot(JSON.parse(text))).not.toBeNull();
  expect(storage.setItem).not.toHaveBeenCalled();expect(report).toHaveBeenCalledWith(expect.stringContaining('过长'));
  s.getState().draft(id,'x+1');s.getState().commit(id,'x+1');vi.advanceTimersByTime(200);
  expect(JSON.parse(text).expressions[0].rawLatex).toBe('x+1');
  expect(report).toHaveBeenLastCalledWith('');
  disconnect();
 });
 it("恢复非法草稿和之前合法数学语义，保留参数值",()=>{
  const s=createLabStore(),id=s.getState().activeId!;
  s.getState().draft(id,"a x");s.getState().commit(id,"a x");s.getState().parameter("a",3);
  s.getState().draft(id,"x+");s.getState().commit(id,"x+");
  const saved=migrateSnapshot(JSON.parse(JSON.stringify(snapshot(s.getState()))));expect(saved).not.toBeNull();
  const restored=createLabStore();restore(restored,saved!);
  expect(restored.getState().expressions[0]).toMatchObject({rawLatex:"x+",lastValidLatex:"a x",status:"invalid"});
  expect(restored.getState().parameters.a.value).toBe(3);
  expect(snapshot(restored.getState())).toEqual(snapshot(s.getState()));
 });
 it("拒绝未知版本、重复 ID、不可信参数、超长数据",()=>{
  const saved=snapshot(createLabStore().getState());
  expect(migrateSnapshot({...saved,version:9})).toBeNull();
  expect(migrateSnapshot({...saved,expressions:[saved.expressions[0],saved.expressions[0]]})).toBeNull();
  expect(migrateSnapshot({...saved,parameters:JSON.parse('{"__proto__":{"name":"__proto__","value":1,"min":-5,"max":5,"step":1,"source":"auto"}}')})).toBeNull();
  expect(migrateSnapshot({...saved,expressions:[{...saved.expressions[0],rawLatex:"x".repeat(3000)}]})).toBeNull();
 });
 it("支持空列表恢复，重新解析时不信任持久化 AST",()=>{
  const s=createLabStore();s.getState().remove(s.getState().activeId!);const saved=snapshot(s.getState());restore(s,saved);expect(s.getState().expressions).toEqual([]);
  const normal=snapshot(createLabStore().getState());restore(s,normal);expect(s.getState().expressions[0].kind).toBe("explicit-function");
 });
 it("防抖保存、退出刷新、清理订阅",()=>{
  vi.useFakeTimers();const s=createLabStore(),report=vi.fn(),storage={getItem:vi.fn(()=>null),setItem:vi.fn()};
  const disconnect=connectPersistence(s,storage,report);
  s.getState().draft(s.getState().activeId!,"x");expect(storage.setItem).not.toHaveBeenCalled();
  vi.advanceTimersByTime(200);expect(storage.setItem).toHaveBeenCalledWith(STORAGE_KEY,expect.any(String));
  window.dispatchEvent(new Event("pagehide"));expect(storage.setItem).toHaveBeenCalledTimes(2);
  disconnect();const count=storage.setItem.mock.calls.length;s.getState().add();vi.advanceTimersByTime(200);expect(storage.setItem).toHaveBeenCalledTimes(count);
 });
 it("读取损坏/被阻止及写入配额错误不会崩溃",()=>{
  vi.useFakeTimers();const report=vi.fn(),s=createLabStore();
  const disconnect=connectPersistence(s,{getItem:()=>"{",setItem:()=>{throw new Error("quota");}},report);
  expect(report).toHaveBeenCalled();s.getState().add();vi.advanceTimersByTime(200);expect(report).toHaveBeenCalledWith(expect.stringContaining("无法保存"));disconnect();
 });
});

