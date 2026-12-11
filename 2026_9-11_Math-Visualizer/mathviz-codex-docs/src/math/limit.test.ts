// @vitest-environment node
import {expect,it} from 'vitest';
import {observeLimit} from './limit';
import {DEFAULT_LIMIT} from '@/domain/limit';
import {createLabStore} from '@/stores/lab-store';
import {SceneCompiler} from './scene-frame';
const s={...DEFAULT_LIMIT,enabled:true};
it('可去缺口与函数值分离',()=>{const r=observeLimit(x=>x===0?null:1,{},s);expect(r.at).toBeNull();expect(r.candidate).toBe(1);expect(r.rows).toHaveLength(4);});
it('连续函数缩小距离后获得共同数值趋势',()=>{expect(observeLimit(x=>x*x,{}, {...s,h:1e-4}).candidate).toBeCloseTo(0,7);});
it.each([(x:number)=>x===0?null:1/x,(x:number)=>x===0?null:Math.abs(x)/x,(x:number)=>x===0?null:Math.sin(1/x)])('奇点、跳跃和振荡不判定共同趋势',(f)=>{expect(observeLimit(f,{},s).candidate).toBeNull();});
it('单侧定义域、非有限值和求值异常隔离',()=>{
 for(const f of [(x:number)=>x<0?null:Math.sqrt(x),()=>Infinity,()=>{throw new Error('bad');}])expect(observeLimit(f,{},s).candidate).toBeNull();
});
it('守卫、预算和极大参数',()=>{
 for(const patch of [{c:NaN},{h:0},{h:1e-9},{c:Infinity}])expect(observeLimit(x=>x,{}, {...s,...patch}).rows).toEqual([]);
 let calls=0;observeLimit(()=>{calls++;return 1e308;},{},s);expect(calls).toBe(9);
});
it('模式互斥、空心点与删除清理',()=>{
 const store=createLabStore(),id=store.getState().activeId!,compiler=new SceneCompiler();
 store.getState().draft(id,'x/x');store.getState().commit(id,'x/x');store.getState().limitTo({enabled:true});
 expect(compiler.build(store.getState()).points).toContainEqual({name:'O',x:0,y:1,open:true});
 store.getState().integralTo({enabled:true});expect(store.getState().limit.enabled).toBe(false);
 store.getState().limitTo({enabled:true,h:0.01});expect(store.getState().integral.enabled).toBe(false);
 store.getState().limitTo({h:0});expect(store.getState().limit.h).toBe(0.01);
 store.getState().remove(id);expect(compiler.build(store.getState()).points).toEqual([]);
});
