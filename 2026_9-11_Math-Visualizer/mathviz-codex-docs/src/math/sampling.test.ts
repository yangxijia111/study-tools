// @vitest-environment node
import { describe,it,expect } from "vitest";
import { sampleFunction } from "./sampling";
import { DEFAULT_VIEWPORT } from "@/domain/scene";
import { LIMITS } from "@/lib/limits";
describe("连续性采样",()=>{
 it.each([
  ['陡直线',(x:number)=>1e6*x],
  ['陡抛物线',(x:number)=>1e6*x*x],
  ['偏移陡抛物线',(x:number)=>1e6*(x-0.01)**2],
 ] as const)('视口外的 %s 不应耗尽可见部分的采样预算',(_name,fn)=>{
  const sample=sampleFunction(fn,{},DEFAULT_VIEWPORT);
  expect(sample.exhausted).toBe(false);
  expect(sample.segments.flat().some(p=>Math.abs(p.y)<1)).toBe(true);
 });
 it.each([0,0.137,-2.718])("倒数函数不跨越极点 %s",pole=>{
  const sample=sampleFunction(x=>x===pole?null:1/(x-pole),{},DEFAULT_VIEWPORT,791,500);
  expect(sample.segments.length).toBeGreaterThanOrEqual(2);
  for(const points of sample.segments)expect(points.every(p=>p.x<pole)||points.every(p=>p.x>pole)).toBe(true);
  expect(sample.evaluations).toBeLessThanOrEqual(LIMITS.samples);
 });
 it("tan 不跨越任何可见渐近线",()=>{
  const sample=sampleFunction(x=>Math.abs(Math.cos(x))<1e-14?null:Math.tan(x),{},DEFAULT_VIEWPORT,791,500);
  expect(sample.segments.length).toBeGreaterThan(3);
  for(const points of sample.segments)for(let k=-3;k<=3;k++){
    const pole=Math.PI/2+k*Math.PI;
    expect(points.every(p=>p.x<pole)||points.every(p=>p.x>pole)).toBe(true);
  }
 });
 it("sqrt 仅输出定义域内有限点，ln 不输出非正值",()=>{
  for(const fn of [(x:number)=>x<0?null:Math.sqrt(x),(x:number)=>x<=0?null:Math.log(x)]){
    const sample=sampleFunction(fn,{},DEFAULT_VIEWPORT);
    expect(sample.segments.length).toBeGreaterThan(0);
    for(const p of sample.segments.flat()){expect(p.x).toBeGreaterThanOrEqual(0);expect(Number.isFinite(p.y)).toBe(true);}
  }
 });
 it("普通抛物线保留连续曲线且中点误差受控",()=>{
  const sample=sampleFunction(x=>x*x,{}, {xMin:-2,xMax:2,yMin:-1,yMax:5});
  expect(sample.segments).toHaveLength(1);
  for(const p of sample.segments[0])expect(p.y).toBeCloseTo(p.x*p.x,8);
 });
 it("有限陡直线可显示，预算耗尽不产生错误跨线",()=>{
  const line=sampleFunction(x=>1000*x,{},DEFAULT_VIEWPORT);
  expect(line.segments.flat().some(p=>Math.abs(p.y)<1)).toBe(true);
  const noisy=sampleFunction(x=>Math.sin(4321*x),{},DEFAULT_VIEWPORT);
  expect(noisy.evaluations).toBeLessThanOrEqual(LIMITS.samples);
  expect(noisy.exhausted).toBe(true);
 });
 it("拒绝非法视口并隔离异常求值和非有限数据",()=>{
  expect(sampleFunction(()=>1,{}, {...DEFAULT_VIEWPORT,xMax:NaN}).evaluations).toBe(0);
  for(const fn of [()=>Infinity,()=>NaN,()=>{throw new Error("failure");}]){
    expect(sampleFunction(fn,{},DEFAULT_VIEWPORT).segments).toEqual([]);
  }
 });
});


it.each([
 ['simple',(x:number)=>Math.sin(x)],
 ['medium',(x:number)=>Math.sin(2*x)/(1+x*x)],
 ['discontinuous',(x:number)=>Math.abs(Math.cos(x))<1e-14||x===0.137?null:Math.tan(x)+1/(x-0.137)],
] as const)('预算基准 %s',(_name,fn)=>{
 const sampled=sampleFunction(fn,{},DEFAULT_VIEWPORT);expect(sampled.evaluations).toBeLessThanOrEqual(LIMITS.samples);expect(sampled.segments.length).toBeGreaterThan(0);
});
