"use client";
import { useLab } from "@/stores/LabProvider";
import { MAX_EXPRESSIONS } from "@/stores/lab-store";
import { ExpressionRow } from "./ExpressionRow";
export function ExpressionPanel():React.JSX.Element {
  const expressions=useLab(s=>s.expressions),add=useLab(s=>s.add);
  return <><div className="section-heading"><h2>表达式</h2><span>{expressions.length} / {MAX_EXPRESSIONS}</span></div>
    <div className="expression-list">{expressions.map((e,i)=><ExpressionRow key={e.id} id={e.id} index={i}/>)}</div>
    <button className="add-expression" disabled={expressions.length>=MAX_EXPRESSIONS} onClick={add}>＋ 添加表达式</button>
    <p className="helper">ln 为自然对数，log 默认以 10 为底。三角函数使用弧度。</p>
    <p className="helper">支持 arcsin、arccos、arctan，结果为弧度。arcsin、arccos 的输入须在 [−1, 1] 内。</p></>;
}

