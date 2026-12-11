import type {NumericFunction1D} from './compiler';
import type {ParameterBindings} from '@/domain/parameter';
import {validLimit,type LimitLesson} from '@/domain/limit';
export interface LimitObservation {at:number|null;rows:{h:number;left:number|null;right:number|null}[];candidate:number|null;message:string}
export function observeLimit(f:NumericFunction1D,p:ParameterBindings,s:LimitLesson):LimitObservation {
 const empty:LimitObservation={at:null,rows:[],candidate:null,message:'极限设置无效。'};
 if(!validLimit(s))return empty;
 const evaluate=(x:number):number|null=>{try{const y=f(x,p);return y!==null&&Number.isFinite(y)?y:null;}catch{return null;}};
 const at=evaluate(s.c),rows=Array.from({length:4},(_,i)=>{const h=s.h/2**i;return {h,left:s.c-h===s.c?null:evaluate(s.c-h),right:s.c+h===s.c?null:evaluate(s.c+h)};});
 const values=rows.flatMap(r=>[r.left,r.right]);
 if(values.some(v=>v===null))return {at,rows,candidate:null,message:'至少一侧样本不可用；请检查定义域或数值范围。'};
 const finite=values as number[],last=rows[3],candidate=last.left!/2+last.right!/2;
 const stable=finite.every(v=>Math.abs(v-candidate)<=1e-4*Math.max(1,Math.abs(candidate)));
 return {at,rows,candidate:stable?candidate:null,message:stable?'两侧样本接近且较稳定，但这不证明极限存在。':'两侧样本尚未共同稳定，可能存在跳跃、发散或振荡；请继续观察。'};
}
