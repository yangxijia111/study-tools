"use client";
import {useMemo} from 'react';
import {useLab} from '@/stores/LabProvider';
import {NumericRangeControl} from './NumericRangeControl';
import {compileNumericFunction} from '@/math/compiler';
import {prepareDerivative,derivativeReadout} from '@/math/derivative';
const number=(n:number|null):string=>n===null?'不可用':Number(n.toPrecision(8)).toString();
export function DerivativePanel():React.JSX.Element {
 const lesson=useLab(s=>s.derivative),update=useLab(s=>s.derivativeTo),parameters=useLab(s=>s.parameters);
 const selected=useLab(s=>s.expressions.find(e=>e.id===s.activeId));
 const json=selected?.mathJson;
 const prepared=useMemo(()=>{
  if(!json)return null;const f=compileNumericFunction(json);return f.ok?{f:f.value,d:prepareDerivative(json,f.value)}:null;
 },[json]);
 const bindings=Object.fromEntries(Object.values(parameters).map(p=>[p.name,p.value]));
 const r=prepared?derivativeReadout(prepared.f,prepared.d,bindings,lesson.x0,lesson.dx):null;
 return <section className="derivative-panel" aria-label="导数实验"><h2>导数实验</h2>
  {lesson.enabled&&<>
   <p className="helper">选择上方表达式，观察 Δx 接近 0 时割线斜率的变化。有限数值实验不能证明可导性。</p>
   {!prepared||!selected?.visible?<p role="status">请选择一条可见的有效函数。</p>:<>
    {selected.status==='invalid'&&<p role="status">当前使用上次合法公式进行导数实验。</p>}
    <NumericRangeControl label="观察点 x₀" ariaLabel="观察点 x0" min={-10} max={10} step={0.01} value={lesson.x0} onChange={x0=>update({x0})} formatValue={number}/>
    <NumericRangeControl label="步长 |Δx|" ariaLabel="减小 Delta x" min={1e-6} max={10} step="any" value={Math.abs(lesson.dx)} onChange={dx=>update({dx:Math.sign(lesson.dx)*dx})} formatValue={number} sliderScale={{min:-1,max:6,step:0.1,toSlider:dx=>-Math.log10(dx),fromSlider:position=>10**(-position)}}/>
    <button onClick={()=>update({dx:-lesson.dx})}>切换到{lesson.dx>0?'左':'右'}侧</button>
    <div className="lesson-options">{([['secant','显示割线（虚线）'],['tangent','显示切线（实线）'],['curve','显示导函数（点线）']] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={lesson[key]} onChange={e=>update({[key]:e.target.checked})}/>{label}</label>)}</div>
    <dl className="lesson-readouts">
     <dt>A = (x₀, f(x₀))</dt><dd>{number(lesson.x0)}, {number(r!.a)}</dd>
     <dt>B = (x₀+Δx, f(x₀+Δx))</dt><dd>{number(lesson.x0+lesson.dx)}, {number(r!.b)}</dd>
     <dt>割线斜率（数值近似）</dt><dd aria-label="割线斜率">{number(r!.secant)}</dd>
     <dt>{prepared.d.source==='symbolic'?'符号导数在 x₀ 的数值':'导数数值近似'}</dt><dd aria-label="切线斜率">{number(r!.tangent)}</dd>
    </dl>
    <p className="helper">割线斜率 = [f(x₀+Δx) − f(x₀)] / Δx。{prepared.d.source==='numerical'?'当前公式暂不支持符号求导；切线和导函数均使用有限差分近似。':'切线和导函数来自符号求导规则，读数为浮点求值。'}</p>
    {r!.tangent===null&&<p className="formula-error" role="status">此处导数不可用或数值不稳定，已隐藏切线；可能位于定义域边界、尖点或奇点。</p>}
    {r!.secant===null&&<p className="formula-error" role="status">A 或 B 不在定义域内，无法绘制割线。</p>}
   </>}
  </>}
 </section>;
}
