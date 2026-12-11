// @vitest-environment node
import {expect,it} from 'vitest';
import {iterateNewton} from './newton';
import {compileNumericFunction} from './compiler';
import {prepareDerivative} from './derivative';
import {DEFAULT_NEWTON} from '@/domain/newton';
import {createLabStore} from '@/stores/lab-store';
import {SceneCompiler} from './scene-frame';
import {newtonViewport} from './newton-view';
const base={...DEFAULT_NEWTON,enabled:true};
function evaluator(json:unknown){const f=compileNumericFunction(json);if(!f.ok)throw new Error(f.error.message);return {f:f.value,d:prepareDerivative(json,f.value)};}
it('x²−2 收敛到近似根并记录切线求交',()=>{
 const {f,d}=evaluator(['Subtract',['Power','x',2],2]);const r=iterateNewton(f,d,{},base);
 expect(r.status).toBe('residual');expect(r.x).toBeCloseTo(Math.SQRT2,8);expect(r.steps).toHaveLength(3);expect(r.segments).toHaveLength(6);
 expect(r.steps[0]).toMatchObject({x:1.5,fx:0.25,slope:3});expect(r.steps[0].next).toBeCloseTo(1.4166666667,9);
 const view=newtonViewport(r)!;expect(view.xMin).toBeLessThan(Math.SQRT2);expect(view.xMax).toBeGreaterThan(1.5);expect(view.xMax-view.xMin).toBeLessThan(1);
});
it('已在根上时不除以零，非根的零斜率停止',()=>{
 const {f,d}=evaluator(['Power','x',2]);expect(iterateNewton(f,d,{}, {...base,initial:0}).status).toBe('residual');
 const shifted=evaluator(['Add',['Power','x',2],1]);expect(iterateNewton(shifted.f,shifted.d,{}, {...base,initial:0}).status).toBe('small-slope');
});
it('检测二周期，不反复运行到上限',()=>{
 const {f,d}=evaluator(['Add',['Power','x',3],['Multiply',-2,'x'],2]);const r=iterateNewton(f,d,{}, {...base,initial:0});
 expect(r.status).toBe('cycle');expect(r.steps.map(s=>s.next)).toEqual([1,0]);
});
it('定义域、无效导数、异常和极大值安全停止',()=>{
 const {f,d}=evaluator(['Sqrt','x']);expect(iterateNewton(f,d,{}, {...base,initial:1}).status).toBe('domain');
 expect(iterateNewton(()=>1,{source:'numerical',fn:()=>null},{},base).status).toBe('derivative');
 expect(iterateNewton(()=>{throw new Error('bad');},d,{},base).status).toBe('domain');
 expect(iterateNewton(()=>1e308,{source:'symbolic',fn:()=>1},{},base).status).toBe('diverging');
 expect(iterateNewton(()=>1,{source:'symbolic',fn:()=>1e300},{},base).status).toBe('stagnant');
});
it('数值导数回退明确保留来源',()=>{
 const {f,d}=evaluator(['Subtract',['Lg','x'],1]);expect(d.source).toBe('numerical');
 const r=iterateNewton(f,d,{}, {...base,initial:2,iterations:20});expect(r.status).toBe('residual');expect(r.x).toBeCloseTo(10,5);
});
it('参数更新、步数限制和关闭路径',()=>{
 const {f,d}=evaluator(['Subtract',['Power','x',2],'a']);expect(iterateNewton(f,d,{a:4},base).x).toBeCloseTo(2,6);
 const r=iterateNewton(f,d,{a:2},{...base,iterations:1,path:false});expect(r.status).toBe('budget');expect(r.steps).toHaveLength(1);expect(r.segments).toEqual([]);
 for(const patch of [{iterations:0},{iterations:21},{iterations:1.5},{initial:NaN}])expect(iterateNewton(f,d,{a:2},{...base,...patch}).status).toBe('invalid');
});
it('求值次数随迭代预算有界',()=>{
 let calls=0;const f=():number=>{calls++;return 1;};const r=iterateNewton(f,{source:'symbolic',fn:()=>1},{},{...base,iterations:20});
 expect(r.steps).toHaveLength(20);expect(calls).toBe(21);
});
it('状态互斥、非法草稿保留、删除清理',()=>{
 const s=createLabStore(),id=s.getState().activeId!,c=new SceneCompiler();s.getState().draft(id,'x^2-2');s.getState().commit(id,'x^2-2');s.getState().newtonTo({enabled:true});
 const first=c.build(s.getState());expect(first.scene.mode).toBe('newton');expect(first.segments).toHaveLength(6);
 s.getState().draft(id,'x+');s.getState().commit(id,'x+');expect(c.build(s.getState()).segments).toEqual(first.segments);
 s.getState().taylorTo({enabled:true});expect(s.getState().newton.enabled).toBe(false);
 s.getState().newtonTo({enabled:true});expect(s.getState().taylor.enabled).toBe(false);s.getState().newtonTo({iterations:99});expect(s.getState().newton.iterations).toBe(6);
 s.getState().remove(id);expect(c.build(s.getState()).segments).toEqual([]);
});
