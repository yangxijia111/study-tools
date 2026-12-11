// @vitest-environment node
import { describe,it,expect } from "vitest";
import { createLabStore,MAX_EXPRESSIONS } from "./lab-store";
import { selectVisibleFunctions } from "./selectors";
function edit(store:ReturnType<typeof createLabStore>,id:string,text:string):void {store.getState().draft(id,text);store.getState().commit(id,text);}
describe("实验室状态",()=>{
 it("保留最后合法结果、参数和 revision，直到合法编辑或清空",()=>{
  const s=createLabStore(),id=s.getState().expressions[0].id;
  edit(s,id,"a x^2");s.getState().parameter("a",2);
  const json=s.getState().expressions[0].mathJson,revision=s.getState().revision;
  edit(s,id,"x+");expect(s.getState().expressions[0]).toMatchObject({status:"invalid",mathJson:json,lastValidLatex:"a x^2"});expect(s.getState().parameters.a.value).toBe(2);expect(s.getState().revision).toBe(revision);
  expect(selectVisibleFunctions(s.getState())).toHaveLength(1);
  edit(s,id,"x^3");expect(s.getState().parameters).toEqual({});
  edit(s,id,"");expect(selectVisibleFunctions(s.getState())).toHaveLength(0);
 });
 it("忽略已过期结果，删除表达式移除共享引用中的最后一个参数",()=>{
  const s=createLabStore(),id=s.getState().expressions[0].id;edit(s,id,"a x");s.getState().add();
  const second=s.getState().activeId!;edit(s,second,"a+x");s.getState().remove(id);expect(s.getState().parameters.a).toBeDefined();
  s.getState().draft(second,"x^3");s.getState().commit(second,"a+x");expect(s.getState().expressions[0].rawLatex).toBe("x^3");
  s.getState().toggle(second);expect(selectVisibleFunctions(s.getState())).toHaveLength(0);
  s.getState().remove(second);expect(s.getState().parameters).toEqual({});expect(s.getState().activeId).toBeNull();
 });
 it("限制行数、参数非法值和无效视口",()=>{
  const s=createLabStore();for(let i=0;i<MAX_EXPRESSIONS+5;i++)s.getState().add();expect(s.getState().expressions).toHaveLength(MAX_EXPRESSIONS);
  const id=s.getState().expressions[0].id;edit(s,id,"a x");s.getState().parameter("a",Infinity);s.getState().parameter("a",99);expect(s.getState().parameters.a.value).toBe(1);
  const before=s.getState().viewport;s.getState().viewportTo({...before,xMax:NaN});expect(s.getState().viewport).toEqual(before);
 });
});

