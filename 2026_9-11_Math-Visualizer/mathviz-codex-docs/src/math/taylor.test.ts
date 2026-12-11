// @vitest-environment node
import {expect,it} from 'vitest';
import {prepareTaylor,evaluateTaylor} from './taylor';
import {createLabStore} from '@/stores/lab-store';
import {SceneCompiler} from './scene-frame';
function polynomial(json:unknown,n:number,a=0,p:Record<string,number>={}){const model=prepareTaylor(json,n);if(!model.ok)throw new Error(model.error.message);return evaluateTaylor(model.value,a,p);}
it('sin 的五阶系数与局部精度',()=>{
 const r=polynomial(['Sin','x'],5);expect(r.ok).toBe(true);if(!r.ok)return;
 expect(r.value.coefficients).toEqual([0,1,0,-1/6,0,1/120]);expect(r.value.fn(0.5,{})).toBeCloseTo(Math.sin(0.5),5);
});
it('移动中心并保持多项式一致，高阶零系数正确',()=>{
 const r=polynomial(['Power','x',2],6,2);if(!r.ok)throw new Error(r.error.message);
 expect(r.value.coefficients).toEqual([4,4,1,0,0,0,0]);expect(r.value.fn(3,{})).toBe(9);
});
it('exp 六阶和零阶常数',()=>{
 const r=polynomial(['Exp','x'],6);if(!r.ok)throw new Error(r.error.message);expect(r.value.coefficients[6]).toBe(1/720);
 const zero=polynomial(['Sin','x'],0,1);if(!zero.ok)throw new Error(zero.error.message);expect(zero.value.fn(100,{})).toBe(Math.sin(1));
});
it('参数更新只需重新求值',()=>{
 const model=prepareTaylor(['Multiply','a',['Sin','x']],3);if(!model.ok)throw new Error(model.error.message);
 for(const a of [2,-3]){const r=evaluateTaylor(model.value,0,{a});if(!r.ok)throw new Error(r.error.message);expect(r.value.coefficients[1]).toBe(a);}
});
it.each([[['Abs','x'],0],[['Sqrt','x'],0],[['Ln','x'],0],[['Divide',1,'x'],0],[['Exp','x'],1000]])('尖点、定义域边界及溢出拒绝展开 %j',(json,a)=>{
 const model=prepareTaylor(json,1);if(model.ok)expect(evaluateTaylor(model.value,a as number,{}).ok).toBe(false);
});
it('不支持的高阶规则和非法阶数受控失败',()=>{
 expect(prepareTaylor(['Root','x',3],3).ok).toBe(false);
 for(const n of [-1,7,2.5,Infinity])expect(prepareTaylor(['Sin','x'],n).ok).toBe(false);
 expect(prepareTaylor(['Unknown','x'],3).ok).toBe(false);
 expect(prepareTaylor(['Multiply',...Array<string>(70).fill('x')],1).ok).toBe(false);
});
it('奇点之外可展开，但不声称跨奇点收敛',()=>{
 const r=polynomial(['Divide',1,'x'],2,1);if(!r.ok)throw new Error(r.error.message);expect(r.value.coefficients).toEqual([1,-1,1]);
});
it('场景缓存、模式互斥、错误时移除多项式',()=>{
 const s=createLabStore(),id=s.getState().activeId!,c=new SceneCompiler();s.getState().draft(id,'x^2');s.getState().commit(id,'x^2');s.getState().taylorTo({enabled:true,errorCurve:true});
 expect(c.build(s.getState()).functions.has('lesson:taylor')).toBe(true);
 expect(c.build(s.getState()).functions.get('lesson:taylor-error')?.(2,{})).toBe(0);
 s.getState().limitTo({enabled:true});expect(s.getState().taylor.enabled).toBe(false);
 s.getState().taylorTo({enabled:true});expect(s.getState().limit.enabled).toBe(false);
 s.getState().taylorTo({order:7});expect(s.getState().taylor.order).toBe(3);
 s.getState().draft(id,'1/x');s.getState().commit(id,'1/x');expect(c.build(s.getState()).functions.has('lesson:taylor')).toBe(false);
 s.getState().remove(id);expect(c.build(s.getState()).points).toEqual([]);
});
