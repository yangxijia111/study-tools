"use client";
import {useMemo} from 'react';
import {useLab} from '@/stores/LabProvider';
import {NumericRangeControl} from './NumericRangeControl';
import {prepareTaylor,evaluateTaylor} from '@/math/taylor';
import {MAX_TAYLOR_ORDER} from '@/domain/taylor';
const format=(n:number|null):string=>n===null||!Number.isFinite(n)?'不可用':Number(n.toPrecision(8)).toString();
export function TaylorPanel():React.JSX.Element {
 const lesson=useLab(s=>s.taylor),update=useLab(s=>s.taylorTo),parameters=useLab(s=>s.parameters),selected=useLab(s=>s.expressions.find(e=>e.id===s.activeId));
 const json=selected?.mathJson;
 const model=useMemo(()=>lesson.enabled&&json?prepareTaylor(json,lesson.order):null,[json,lesson.enabled,lesson.order]);
 const bindings=useMemo(()=>Object.fromEntries(Object.values(parameters).map(p=>[p.name,p.value])),[parameters]);
 const result=useMemo(()=>model?.ok?evaluateTaylor(model.value,lesson.center,bindings):model,[model,lesson.center,bindings]);
 const x=lesson.center+lesson.offset,actual=model?.ok?model.value.derivatives[0](x,bindings):null,approx=result?.ok?result.value.fn(x,bindings):null;
 const error=actual===null||approx===null?null:actual-approx;
 return <section className="derivative-panel" aria-label="Taylor 实验"><h2>Taylor 多项式</h2>
 {lesson.enabled&&<>
  <p className="helper">在展开中心附近，用多项式近似原函数。虚线表示 Taylor 多项式，实线保留原函数。</p>
  <NumericRangeControl label="展开中心 a" ariaLabel="Taylor 展开中心" min={-5} max={5} step={0.1} value={lesson.center} onChange={center=>update({center})} formatValue={format}/>
  <NumericRangeControl label="阶数 n" ariaLabel="Taylor 阶数" min={0} max={MAX_TAYLOR_ORDER} step={1} integer value={lesson.order} onChange={order=>update({order})}/>
  {!result||!selected?.visible?<p role="status">请选择一条可见的有效函数。</p>:<>
   {selected.status==='invalid'&&<p role="status">当前使用上次合法公式进行 Taylor 实验。</p>}
   {!result.ok?<p className="formula-error" role="status">{result.error.message} 已隐藏近似曲线。</p>:<>
    <p className="helper">Pₙ(x) = Σ cₖ(x−a)ᵏ，cₖ = f⁽ᵏ⁾(a)/k!。系数由符号求导规则计算后浮点求值，以下显示值保留约 8 位有效数字。</p>
    <p className="taylor-polynomial" aria-label="Taylor 多项式">P{lesson.order}(x) = {result.value.coefficients.map((c,k)=>`(${format(c)})${k===0?'':`·(x−(${format(lesson.center)}))^${k}`}`).join(' + ')}</p>
    <table className="limit-table"><caption>各阶系数</caption><thead><tr><th scope="col">k</th><th scope="col">cₖ（数值）</th></tr></thead><tbody>{result.value.coefficients.map((c,k)=><tr key={k}><th scope="row">{k}</th><td>{format(c)}</td></tr>)}</tbody></table>
    <NumericRangeControl label="检查点偏移" ariaLabel="Taylor 检查点偏移" min={-3} max={3} step={0.1} value={lesson.offset} onChange={offset=>update({offset})} formatValue={format}/>
    <dl className="lesson-readouts"><dt>检查点 x = a + 偏移</dt><dd>{format(x)}</dd><dt>f(x)</dt><dd>{format(actual)}</dd><dt>Pₙ(x)</dt><dd aria-label="Taylor 近似值">{format(approx)}</dd><dt>f(x) − Pₙ(x)（点误差）</dt><dd aria-label="Taylor 点误差">{format(error)}</dd></dl>
    <label className="lesson-toggle"><input type="checkbox" checked={lesson.errorCurve} onChange={e=>update({errorCurve:e.target.checked})}/>显示点线误差曲线</label>
   </>}
  </>}
  <p className="helper">局部近似不保证在整个视口内有效；增加阶数也不保证所有位置误差更小。这里不计算收敛半径或严格余项界，定义域检查不构成光滑性证明。</p>
 </>}
 </section>;
}
