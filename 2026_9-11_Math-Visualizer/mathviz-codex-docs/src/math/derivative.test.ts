// @vitest-environment node
import {expect,it} from 'vitest';
import {compileNumericFunction} from './compiler';
import {prepareDerivative,derivativeReadout,numericalDerivative} from './derivative';
import {createLabStore} from '@/stores/lab-store';
import {SceneCompiler} from './scene-frame';
function prepare(json:unknown){const f=compileNumericFunction(json);if(!f.ok)throw new Error(f.error.message);return {f:f.value,d:prepareDerivative(json,f.value)};}
it.each([
 [['Power','x',2],2,4], [['Sin','x'],0,1], [['Cos','x'],0,0], [['Ln','x'],1,1],
 [['Divide',1,'x'],2,-0.25], [['Multiply','a',['Power','x',2]],2,12],
 [['Exp','x'],0,1], [['Sqrt','x'],4,0.25], [['Tan','x'],0,1],
])('符号导数正常求值 %j',(json,x,expected)=>{const {d}=prepare(json);expect(d.source).toBe('symbolic');expect(d.fn(x as number,{a:3})).toBeCloseTo(expected as number,7);});
it('割线趋近切线，支持左右两侧',()=>{
 const {f,d}=prepare(['Power','x',2]);
 expect(derivativeReadout(f,d,{},1,1).secant).toBe(3);
 for(const dx of [1e-6,-1e-6])expect(derivativeReadout(f,d,{},1,dx).secant).toBeCloseTo(2,4);
 expect(derivativeReadout(f,d,{},1,0).secant).toBeNull();
});
it.each([[['Abs','x'],0],[['Sqrt','x'],0],[['Ln','x'],0],[['Divide',1,'x'],0],[['Power','x',0],0],[['Exp','x'],1000]])('边界或非有限值不生成假切线 %j',(json,x)=>{expect(prepare(json).d.fn(x as number,{})).toBeNull();});
it('不支持的符号规则明确回退数值，拒绝尖点和非法求值',()=>{
 const {d}=prepare(['Lg','x']);expect(d.source).toBe('numerical');expect(d.fn(1,{})).toBeCloseTo(1/Math.LN10,6);
 expect(numericalDerivative(x=>Math.abs(x),0,{})).toBeNull();
 expect(numericalDerivative(()=>null,0,{})).toBeNull();
 expect(prepare(['Multiply','a','x']).d.fn(1,{a:Infinity})).toBeNull();
});
it('教学状态守卫、场景叠加和关闭恢复',()=>{
 const s=createLabStore(),c=new SceneCompiler(),id=s.getState().activeId!;
 s.getState().draft(id,'x^2');s.getState().commit(id,'x^2');s.getState().derivativeTo({enabled:true,curve:true});
 const frame=c.build(s.getState());expect(frame.points).toEqual([{name:'A',x:1,y:1},{name:'B',x:2,y:4}]);expect(frame.scene.objects).toHaveLength(4);
 s.getState().derivativeTo({dx:0});expect(s.getState().derivative.dx).toBe(1);
 s.getState().derivativeTo({x0:NaN});expect(s.getState().derivative.x0).toBe(1);
 s.getState().derivativeTo({enabled:false});expect(c.build(s.getState()).scene.objects).toHaveLength(1);
 s.getState().derivativeTo({enabled:true});expect(s.getState().derivative.curve).toBe(true);
 s.getState().remove(id);expect(c.build(s.getState()).points).toEqual([]);
});
