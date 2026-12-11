"use client";
import { useEffect,type CSSProperties } from "react";
import { styleTokenForId } from "@/domain/style-token";
import { GRAPH_COLORS } from "@/lib/graph-theme";
import { useLab } from "@/stores/LabProvider";
import { LIMITS } from "@/lib/limits";
import { MathField } from "./MathField";
export function ExpressionRow({id,index}:{id:string;index:number}):React.JSX.Element|null {
  const expression=useLab(s=>s.expressions.find(e=>e.id===id)),active=useLab(s=>s.activeId===id);
  const commit=useLab(s=>s.commit),remove=useLab(s=>s.remove),toggle=useLab(s=>s.toggle);
  const raw=expression?.rawLatex;
  useEffect(()=>{if(raw===undefined) return;const timer=setTimeout(()=>commit(id,raw),LIMITS.inputDebounceMs);return ()=>clearTimeout(timer);},[raw,id,commit]);
  if(!expression) return null;
  const errorId="error-"+id;
  const parametric=expression.kind==="parametric-curve";
  return <div className={"formula-card"+(active?" active":"")} data-testid="expression-row" data-expression-kind={expression.kind} style={{"--curve-color":GRAPH_COLORS[styleTokenForId(id)]} as CSSProperties}>
    <div className="formula-top"><button aria-label={`${expression.visible?"隐藏":"显示"}表达式 ${index+1}`} aria-pressed={expression.visible} onClick={()=>toggle(id)}>{expression.visible?"●":"○"}</button><span>函数 {index+1}</span><button aria-label={`删除表达式 ${index+1}`} onClick={()=>remove(id)}>×</button></div>
    <div className="formula-input"><i>{parametric?"x, y =":"y ="}</i><MathField id={id} value={expression.rawLatex} label={`表达式 ${index+1}`} errorId={errorId} invalid={expression.status==="invalid"}/></div>
    <p id={errorId} className={expression.error?"formula-error":"formula-status"} aria-live="polite">{expression.error?expression.error.message:expression.status==="valid"?(parametric?"✓ 参数曲线（以 t 为参数）":"✓ 公式有效"):expression.rawLatex?"正在解析…":"输入 y=f(x)，或参数方程 x=x(t), y=y(t)"}{expression.error && expression.mathJson!==null?" 已保留上次合法结果。":""}</p>
  </div>;
}

