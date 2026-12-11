"use client";
import {useMemo} from 'react';
import {useLab} from '@/stores/LabProvider';
import {NumericRangeControl} from './NumericRangeControl';
import {compileNumericFunction} from '@/math/compiler';
import {calculateIntegral} from '@/math/integral';
import {MAX_RIEMANN_PARTITIONS,type RiemannMethod} from '@/domain/integral';
const format=(n:number|null):string=>n===null?'不可用':Number(n.toPrecision(8)).toString();
export function IntegralPanel():React.JSX.Element {
 const lesson=useLab(s=>s.integral),update=useLab(s=>s.integralTo),parameters=useLab(s=>s.parameters);
 const selected=useLab(s=>s.expressions.find(e=>e.id===s.activeId)),json=selected?.mathJson;
 const compiled=useMemo(()=>json?compileNumericFunction(json):null,[json]);
 const result=useMemo(()=>lesson.enabled&&compiled?.ok?calculateIntegral(compiled.value,Object.fromEntries(Object.values(parameters).map(p=>[p.name,p.value])),lesson):null,[compiled,parameters,lesson]);
 return <section className="derivative-panel integral-panel" aria-label="积分实验"><h2>定积分与黎曼和</h2>
  {lesson.enabled&&<>
   <p className="helper">用矩形的有向贡献之和近似定积分。增加分割数，比较不同取样方式。</p>
   {!result||!selected?.visible?<p role="status">请选择一条可见的有效函数。</p>:<>
    {selected.status==='invalid'&&<p role="status">当前使用上次合法公式进行积分实验。</p>}
    <NumericRangeControl label="起点 a" ariaLabel="积分起点 a" min={-10} max={10} step={0.1} value={lesson.a} onChange={a=>update({a})} formatValue={format}/>
    <NumericRangeControl label="终点 b" ariaLabel="积分终点 b" min={-10} max={10} step={0.1} value={lesson.b} onChange={b=>update({b})} formatValue={format}/>
    <button onClick={()=>update({a:lesson.b,b:lesson.a})}>交换积分方向</button>
    <NumericRangeControl label="分割数 n" ariaLabel="积分分割数 n" min={1} max={MAX_RIEMANN_PARTITIONS} step={1} integer value={lesson.n} onChange={n=>update({n})}/>
    <label>取样方式<select aria-label="积分取样方式" value={lesson.method} onChange={e=>update({method:e.target.value as RiemannMethod})}><option value="left">左端点</option><option value="right">右端点</option><option value="midpoint">中点</option></select></label>
    <div className="lesson-options"><label><input type="checkbox" checked={lesson.rectangles} onChange={e=>update({rectangles:e.target.checked})}/>显示黎曼矩形</label><label><input type="checkbox" checked={lesson.area} onChange={e=>update({area:e.target.checked})}/>显示曲线与 x 轴之间的区域</label></div>
    <dl className="lesson-readouts"><dt>有向黎曼和（数值近似）</dt><dd aria-label="黎曼和">{format(result.sum)}</dd>
     <dt>正贡献 / 负贡献（含积分方向）</dt><dd>{format(result.positive)} / {format(result.negative)}</dd>
     <dt>数值积分参考值（非精确值）</dt><dd aria-label="数值积分参考值">{format(result.numeric)}</dd>
     <dt>两级积分估计之差（非误差上界）</dt><dd>{format(result.difference)}</dd>
    </dl>
    {result.warning&&<p className="formula-error" role="status">{result.warning}</p>}
    <p className="helper">{lesson.a>lesson.b?'当前为反向积分，和的符号已反转。':'当前沿 a → b 积分。'}左右端点均按数轴从小到大定义。阴影表示几何位置，x 轴下方矩形使用虚线；它不等同于无符号面积。</p>
    <p className="helper">参考值使用两级复合 Simpson 数值计算，未提供符号精确值。有限取样可能遗漏奇点或快速振荡，不能证明积分存在；本模块不计算反常积分。</p>
   </>}
  </>}
 </section>;
}
