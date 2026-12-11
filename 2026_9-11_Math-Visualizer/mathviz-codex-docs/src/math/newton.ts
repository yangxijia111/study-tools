import type {NumericFunction1D} from './compiler';
import type {DerivativeEvaluator} from './derivative';
import type {ParameterBindings} from '@/domain/parameter';
import {validNewton,type NewtonLesson,type NewtonPathSegment} from '@/domain/newton';
export type NewtonStatus='residual'|'budget'|'domain'|'derivative'|'small-slope'|'diverging'|'cycle'|'stagnant'|'invalid';
export interface NewtonStep {index:number;x:number;fx:number;slope:number;next:number}
export interface NewtonResult {status:NewtonStatus;message:string;steps:NewtonStep[];x:number|null;fx:number|null;segments:NewtonPathSegment[]}
const MESSAGES:Record<NewtonStatus,string>={residual:'残差已达到数值停止阈值，得到一个近似候选值。',budget:'已达到指定迭代步数，可增加步数继续观察。',domain:'迭代点不在定义域内或函数值溢出，已停止。',derivative:'此处导数不可用或数值近似不稳定，已停止。','small-slope':'导数接近零，无法可靠计算下一步，已停止。',diverging:'下一步超出数值范围，可能发散，已停止。',cycle:'检测到迭代点重复，可能进入循环，已停止。',stagnant:'迭代步长低于浮点分辨率，但残差未达标，已停止。',invalid:'初始值或迭代步数无效。'};
export function iterateNewton(f:NumericFunction1D,d:DerivativeEvaluator,p:ParameterBindings,s:NewtonLesson):NewtonResult {
 const result:NewtonResult={status:'invalid',message:MESSAGES.invalid,steps:[],x:null,fx:null,segments:[]};
 const finish=(status:NewtonStatus):NewtonResult=>({...result,status,message:MESSAGES[status]});
 if(!validNewton(s))return result;
 const evaluate=(fn:NumericFunction1D,x:number):number|null=>{try{const y=fn(x,p);return y!==null&&Number.isFinite(y)?y:null;}catch{return null;}};
 let x=s.initial;const visited:number[]=[];
 for(let index=0;index<=s.iterations;index++){
  const y=evaluate(f,x);result.x=x;result.fx=y;
  if(y===null)return finish('domain');
  // Absolute residual is a stopping criterion, never a proof of a root or an x-error bound.
  if(Math.abs(y)<=1e-8)return finish('residual');
  if(visited.some(old=>Math.abs(x-old)<=1e-12*Math.max(1,Math.abs(x),Math.abs(old))))return finish('cycle');
  if(index===s.iterations)return finish('budget');
  const slope=evaluate(d.fn,x);if(slope===null)return finish('derivative');
  if(Math.abs(slope)<=1e-10)return finish('small-slope');
  const next=x-y/slope;
  if(!Number.isFinite(next)||Math.abs(next)>1e6)return finish('diverging');
  if(Math.abs(next-x)<=Number.EPSILON*Math.max(1,Math.abs(x)))return finish('stagnant');
  result.steps.push({index,x,fx:y,slope,next});
  if(s.path){result.segments.push({kind:'projection',step:index,from:{x,y:0},to:{x,y}},{kind:'tangent',step:index,from:{x,y},to:{x:next,y:0}});}
  visited.push(x);x=next;
 }
 return finish('budget');
}
