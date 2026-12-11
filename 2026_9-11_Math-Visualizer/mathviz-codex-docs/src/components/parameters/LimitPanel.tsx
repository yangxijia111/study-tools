"use client";
import {useMemo} from 'react';
import {useLab} from '@/stores/LabProvider';
import {NumericRangeControl} from './NumericRangeControl';
import {compileNumericFunction} from '@/math/compiler';
import {observeLimit} from '@/math/limit';
const format=(n:number|null):string=>n===null?'不可用':Number(n.toPrecision(8)).toString();
export function LimitPanel():React.JSX.Element {
 const lesson=useLab(s=>s.limit),update=useLab(s=>s.limitTo),parameters=useLab(s=>s.parameters),selected=useLab(s=>s.expressions.find(e=>e.id===s.activeId));
 const json=selected?.mathJson,compiled=useMemo(()=>json?compileNumericFunction(json):null,[json]);
 const result=useMemo(()=>lesson.enabled&&compiled?.ok?observeLimit(compiled.value,Object.fromEntries(Object.values(parameters).map(p=>[p.name,p.value])),lesson):null,[compiled,parameters,lesson]);
 return <section className="derivative-panel" aria-label="极限实验"><h2>左右逼近与极限</h2>
 {lesson.enabled&&<>{!result||!selected?.visible?<p role="status">请选择一条可见的有效函数。</p>:<>
  {selected.status==='invalid'&&<p role="status">当前使用上次合法公式进行极限实验。</p>}
  <p className="helper">L、R 从左右靠近目标 c；C 表示 f(c)。函数在该点的值与附近的趋势是两个不同的问题。</p>
  <NumericRangeControl label="目标 c" ariaLabel="极限目标 c" min={-10} max={10} step={0.1} value={lesson.c} onChange={c=>update({c})} formatValue={format}/>
  <NumericRangeControl label="距离 h" ariaLabel="极限接近程度" min={1e-6} max={1} step="any" value={lesson.h} onChange={h=>update({h})} formatValue={format} sliderScale={{min:0,max:6,step:0.1,toSlider:h=>-Math.log10(h),fromSlider:position=>10**(-position)}}/>
  <dl className="lesson-readouts"><dt>f(c)，该点函数值</dt><dd aria-label="目标函数值">{format(result.at)}</dd><dt>两侧共同趋势（数值候选）</dt><dd aria-label="极限数值候选">{format(result.candidate)}</dd></dl>
  <table className="limit-table"><caption>逐次减半的数值样本</caption><thead><tr><th scope="col">距离</th><th scope="col">左 f(c−h)</th><th scope="col">右 f(c+h)</th></tr></thead><tbody>{result.rows.map((r,i)=><tr key={i}><th scope="row">h/{2**i}</th><td>{format(r.left)}</td><td>{format(r.right)}</td></tr>)}</tbody></table>
  <p role="status" className="helper">{result.message}</p>
  {result.at===null&&result.candidate!==null&&<p className="helper">空心点 O 标记可能的缺口位置（数值估计），不代表已证明是可去间断点。</p>}
  <p className="helper">有限取样不能证明极限存在，也不能排除振荡或发散；“不可用”不等于严格判定极限不存在。本模块不提供符号极限。</p>
 </>}</>}
 </section>;
}
