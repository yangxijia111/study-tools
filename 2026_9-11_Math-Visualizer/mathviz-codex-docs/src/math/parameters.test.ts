// @vitest-environment node
import { describe, expect, it } from "vitest";
import { configureParameter, reconcileParameters } from "./parameters";
describe("参数范围设置",()=>{
 const old={name:"a",value:1,min:-5,max:5,step:0.1,source:"auto" as const};
 it('大偏移范围内保留可表示的步长和值',()=>{
  expect(configureParameter({...old,value:1e15+5},1e15,1e15+10,1)).toMatchObject({ok:true,value:{value:1e15+5}});
 });
 it("夹取并对齐步长，保留原始对象",()=>{
  expect(configureParameter(old,2,5,0.5)).toMatchObject({ok:true,value:{value:2,min:2,max:5,step:0.5,source:"user"}});
  expect(configureParameter({...old,value:2.3},0,5,0.5)).toMatchObject({ok:true,value:{value:2.5}});
  expect(old.value).toBe(1);
 });
 it("小数上界不因浮点误差少一格",()=>{
  expect(configureParameter(old,0,0.3,0.1)).toMatchObject({ok:true,value:{value:0.3}});
  expect(configureParameter(old,0,0.000003,0.000001)).toMatchObject({ok:true,value:{value:0.000003}});
 });
 it.each([[1,1,0.1],[5,-5,1],[0,1,0],[0,1,-1],[0,1,2],[0,1,1e-9],[0,Infinity,1],[-1e308,1e308,1],[1e16,1e16+100,0.1]])("拒绝不可用范围 %j",(min,max,step)=>{
  expect(configureParameter(old,min,max,step).ok).toBe(false);
 });
});
describe("工作区参数合并", () => {
  it("合并同名参数、保留范围和值并移除未引用参数", () => {
    const old={a:{name:"a",value:2,min:-10,max:10,step:0.5,source:"user" as const},c:{name:"c",value:1,min:-5,max:5,step:0.1,source:"auto" as const}};
    const result=reconcileParameters([{freeParameters:["b","a"]},{freeParameters:["a"]}],old);
    expect(result).toEqual({ok:true,value:{a:old.a,b:{name:"b",value:1,min:-5,max:5,step:0.1,source:"auto"}}});
    if(result.ok) {result.value.a.value=4; expect(old.a.value).toBe(2);}
  });
  it("替换无效旧值且空表达式集产生空参数集", () => {
    expect(reconcileParameters([{freeParameters:["a"]}],{a:{name:"a",value:NaN,min:5,max:-5,step:0,source:"auto"}})).toMatchObject({ok:true,value:{a:{value:1,min:-5,max:5,step:0.1}}});
    expect(reconcileParameters([],{})).toEqual({ok:true,value:{}});
  });
  it.each(["constructor","__proto__","x","e","a.b","a()"])("拒绝非法参数 %s", name => {
    expect(reconcileParameters([{freeParameters:[name]}],{})).toMatchObject({ok:false,error:{code:"UNSUPPORTED_SYMBOL"}});
  });
  it("对跨表达式总参数数也执行限制", () => {
    expect(reconcileParameters(Array.from({length:13},(_,i)=>({freeParameters:["p"+i]})),{})).toMatchObject({ok:false,error:{code:"TOO_COMPLEX"}});
  });
});

