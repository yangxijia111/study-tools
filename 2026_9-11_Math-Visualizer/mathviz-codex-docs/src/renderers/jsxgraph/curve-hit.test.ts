import { expect,it,vi } from "vitest";
import { hitCurve,type HitCurve } from "./curve-hit";
import { sampleFunction } from "@/math/sampling";

const view={xMin:-2,xMax:2,yMin:-2,yMax:2};
const at=(curves:HitCurve[],x:number,y:number)=>hitCurve(curves,view,400,400,(x+2)*100,(2-y)*100);

it("按像素最近曲线命中并用函数计算真实 y，离开线条不命中",()=>{
  const curves=[
    {id:"f",segments:[[{x:-2,y:0},{x:2,y:0}]],evaluate:()=>0},
    {id:"g",segments:[[{x:-2,y:1},{x:2,y:1}]],evaluate:()=>1},
  ];
  expect(at(curves,0.5,1.03)).toMatchObject({id:"g",x:0.5,y:1});
  expect(at(curves,0.5,0.2)).toBeNull();
  const quadratic={id:"q",segments:sampleFunction(x=>x*x,{},view,400,400).segments,evaluate:(x:number)=>x*x};
  const found=at([quadratic],0.7,0.49)!;
  expect(found.id).toBe("q");expect(found.y).toBe(found.x**2);
});

it("分段间隙、定义域之外与tan奇点不会形成可命中的假线",()=>{
  const gap={id:"gap",segments:[[{x:-2,y:0},{x:-1,y:0}],[{x:1,y:0},{x:2,y:0}]]};
  expect(at([gap],0,0)).toBeNull();
  const inverse={id:"inverse",segments:sampleFunction(x=>Math.abs(x)<=1?Math.acos(x):null,{},view,400,400,[-1,1]).segments,evaluate:(x:number)=>Math.abs(x)<=1?Math.acos(x):null};
  expect(at([inverse],1.15,0)).toBeNull();
  expect(at([inverse],1,0)).toMatchObject({x:1,y:0});
  const tangent={id:"tan",segments:sampleFunction(Math.tan,{},view,400,400).segments,evaluate:Math.tan};
  expect(at([tangent],Math.PI/2,0)).toBeNull();
});

it("非有限函数值、空采样和不可见范围排除",()=>{
  const segment=[[{x:-2,y:0},{x:2,y:0}]];
  expect(at([{id:"bad",segments:segment,evaluate:()=>Infinity}],0,0)).toBeNull();
  expect(at([{id:"null",segments:segment,evaluate:()=>null}],0,0)).toBeNull();
  expect(at([{id:"empty",segments:[]}],0,0)).toBeNull();
  expect(hitCurve([],view,0,0,0,0)).toBeNull();
});

it("仅对鼠标附近线段求函数值，隔离单条函数求值异常",()=>{
  const evaluate=vi.fn(()=>0);
  const curve={id:"sampled",segments:[Array.from({length:401},(_,i)=>({x:-2+i/100,y:0}))],evaluate};
  expect(at([curve],0,0)).toMatchObject({id:"sampled",x:0,y:0});
  expect(evaluate.mock.calls.length).toBeLessThan(25);
  evaluate.mockClear();
  expect(at([curve],0,1)).toBeNull();
  expect(evaluate).not.toHaveBeenCalled();
  expect(at([{...curve,evaluate:()=>{throw new Error("invalid");}}],0,0)).toBeNull();
});
