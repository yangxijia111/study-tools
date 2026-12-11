// @vitest-environment node
import {expect,it} from 'vitest';
import {calculateIntegral} from './integral';
import {DEFAULT_INTEGRAL} from '@/domain/integral';
import {createLabStore} from '@/stores/lab-store';
import {SceneCompiler} from './scene-frame';
import {clipPolygon} from './clip-polygon';
const base={...DEFAULT_INTEGRAL,enabled:true,n:4};
it.each([['left',1.75],['right',3.75],['midpoint',2.625]] as const)('x² 的 %s 黎曼和及反向积分',(method,expected)=>{
 const result=calculateIntegral(x=>x*x,{}, {...base,method});expect(result.sum).toBe(expected);expect(result.numeric).toBeCloseTo(8/3,10);
 expect(calculateIntegral(x=>x*x,{}, {...base,method,a:2,b:0}).sum).toBe(-expected);
});
it('跨轴正负贡献抵消，几何阴影仍保留两侧',()=>{
 const result=calculateIntegral(x=>x,{}, {...base,a:-1,b:1,n:2});
 expect(result).toMatchObject({sum:0,positive:0.5,negative:-0.5,numeric:0});
 expect(result.polygons.filter(p=>p.kind==='area').map(p=>p.negative)).toEqual([true,false]);
 const reverse=calculateIntegral(x=>x,{}, {...base,a:1,b:-1,n:2});expect(reverse.sum).toBe(0);expect(reverse.positive).toBe(0.5);
});
it('负区间和负函数保留有向符号',()=>{
 expect(calculateIntegral(x=>x,{}, {...base,a:-2,b:-1}).numeric).toBeCloseTo(-1.5,10);
 expect(calculateIntegral(()=>-2,{},base).sum).toBe(-4);
});
it('退化区间为零，异常设置和过细分割被拒绝',()=>{
 expect(calculateIntegral(()=>null,{}, {...base,a:1,b:1})).toMatchObject({sum:0,numeric:0,polygons:[]});
 for(const patch of [{n:0},{n:201},{n:1.5},{a:NaN},{b:Infinity},{a:1,b:1+Number.EPSILON}])expect(calculateIntegral(x=>x,{}, {...base,...patch}).sum).toBeNull();
});
it('奇点、定义域、溢出和异常求值不产生伪数值积分',()=>{
 for(const f of [(x:number)=>x===0?null:1/x,(x:number)=>x<0?null:Math.sqrt(x),()=>Infinity,()=>{throw new Error('bad');}]){
  const result=calculateIntegral(f,{}, {...base,a:-1,b:1});expect(result.numeric).toBeNull();expect(result.warning).toBeTruthy();expect(result.polygons.filter(p=>p.kind==='area')).toHaveLength(0);
 }
 expect(calculateIntegral(()=>1e308,{},base).sum).toBeNull();
});
it('数值预算固定，更多中点矩形改善普通函数近似',()=>{
 let calls=0;const f=(x:number):number=>{calls++;return x*x;};
 const result=calculateIntegral(f,{}, {...base,n:200});expect(calls).toBe(713);expect(Math.abs(result.sum!-8/3)).toBeLessThan(0.0001);
});
it('积分与导数互斥，关闭恢复设置，删除清空阴影',()=>{
 const s=createLabStore(),id=s.getState().activeId!,c=new SceneCompiler();
 s.getState().draft(id,'x^2');s.getState().commit(id,'x^2');s.getState().integralTo({enabled:true,n:12});
 expect(c.build(s.getState()).polygons?.filter(p=>p.kind==='rectangle')).toHaveLength(12);
 s.getState().derivativeTo({enabled:true});expect(s.getState().integral.enabled).toBe(false);
 s.getState().integralTo({enabled:true});expect(s.getState().derivative.enabled).toBe(false);expect(s.getState().integral.n).toBe(12);
 s.getState().integralTo({n:201});expect(s.getState().integral.n).toBe(12);
 s.getState().remove(id);expect(c.build(s.getState()).polygons).toEqual([]);
});
it('多边形裁剪不把极大有限坐标送到 SVG',()=>{
 const view={xMin:-1,xMax:1,yMin:-1,yMax:1};
 const clipped=clipPolygon([{x:-2,y:0},{x:-2,y:1e308},{x:2,y:1e308},{x:2,y:0}],view);
 expect(clipped).toHaveLength(4);for(const p of clipped){expect(Math.abs(p.x)).toBeLessThanOrEqual(1);expect(Math.abs(p.y)).toBeLessThanOrEqual(1);}
 expect(clipPolygon([{x:0,y:Infinity}],view)).toEqual([]);
});
