"use client";
import {useMemo} from 'react';
import {useLab} from '@/stores/LabProvider';
import {NumericRangeControl} from './NumericRangeControl';
import {compileNumericFunction} from '@/math/compiler';
import {prepareDerivative} from '@/math/derivative';
import {iterateNewton} from '@/math/newton';
import {newtonViewport} from '@/math/newton-view';
import {MAX_NEWTON_STEPS} from '@/domain/newton';
const format=(n:number|null):string=>n===null?'不可用':Number(n.toPrecision(9)).toString();
export function NewtonPanel():React.JSX.Element {
 const viewportTo=useLab(s=>s.viewportTo);
 const lesson=useLab(s=>s.newton),update=useLab(s=>s.newtonTo),parameters=useLab(s=>s.parameters),selected=useLab(s=>s.expressions.find(e=>e.id===s.activeId));
 const json=selected?.mathJson;
 const prepared=useMemo(()=>{if(!json)return null;const f=compileNumericFunction(json);return f.ok?{f:f.value,d:prepareDerivative(json,f.value)}:null;},[json]);
 const result=useMemo(()=>lesson.enabled&&prepared?iterateNewton(prepared.f,prepared.d,Object.fromEntries(Object.values(parameters).map(p=>[p.name,p.value])),lesson):null,[prepared,parameters,lesson]);
 return <section className="derivative-panel" aria-label="Newton 实验"><h2>Newton 迭代</h2>
 {lesson.enabled&&<>
  <p className="helper">沿当前点的切线找到 x 轴交点，作为下一次迭代位置：xₖ₊₁ = xₖ − f(xₖ)/f′(xₖ)。</p>
  <NumericRangeControl label="初始值 x₀" ariaLabel="Newton 初始值" min={-10} max={10} step={0.1} value={lesson.initial} onChange={initial=>update({initial})} formatValue={format}/>
  <NumericRangeControl label="最多迭代" ariaLabel="Newton 迭代步数" min={1} max={MAX_NEWTON_STEPS} step={1} integer value={lesson.iterations} onChange={iterations=>update({iterations})} formatValue={iterations=>`${iterations} 步`}/>
  <button disabled={lesson.iterations>=MAX_NEWTON_STEPS} onClick={()=>update({iterations:lesson.iterations+1})}>增加一步</button>
  {!result||!selected?.visible?<p role="status">请选择一条可见的有效函数。</p>:<>
   {selected.status==='invalid'&&<p role="status">当前使用上次合法公式进行 Newton 实验。</p>}
   <p className="helper">{prepared?.d.source==='symbolic'?'切线斜率来自符号求导规则的数值求值。':'当前使用有限差分近似导数，迭代路径也属于数值近似。'}</p>
   <p role="status" aria-label="Newton 停止原因" className={result.status==='residual'||result.status==='budget'?'helper':'formula-error'}>{result.message}</p>
   <dl className="lesson-readouts"><dt>已执行步数</dt><dd aria-label="Newton 已执行步数">{result.steps.length}</dd><dt>最后迭代位置</dt><dd aria-label="Newton 迭代结果">{format(result.x)}</dd><dt>残差 |f(x)|</dt><dd aria-label="Newton 残差">{format(result.fx===null?null:Math.abs(result.fx))}</dd></dl>
   <label className="lesson-toggle"><input type="checkbox" checked={lesson.path} onChange={e=>update({path:e.target.checked})}/>显示迭代路径</label>
   <button disabled={!result.steps.length} onClick={()=>{const view=newtonViewport(result);if(view)viewportTo(view);}}>聚焦迭代路径</button>
   {result.steps.length>0&&<table className="limit-table"><caption>各步数值记录</caption><thead><tr><th scope="col">k</th><th scope="col">xₖ</th><th scope="col">f(xₖ)</th><th scope="col">xₖ₊₁</th></tr></thead><tbody>{result.steps.map(row=><tr key={row.index}><th scope="row">{row.index}</th><td>{format(row.x)}</td><td>{format(row.fx)}</td><td>{format(row.next)}</td></tr>)}</tbody></table>}
  </>}
  <p className="helper">实线段为切线求交，竖直虚线回到函数；X、N 标记最后位置。最多 20 步，残差阈值 10⁻⁸、斜率保护阈值 10⁻¹⁰；坐标超过 10⁶ 时停止。</p>
  <p className="helper">这是数值求根实验，不保证收敛或找到所有根。残差小不等于位置误差小；改变函数的数值尺度会影响停止判据。</p>
 </>}
 </section>;
}
