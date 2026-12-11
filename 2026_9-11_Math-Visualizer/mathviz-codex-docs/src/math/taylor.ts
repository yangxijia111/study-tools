import {compileNumericFunction,type NumericFunction1D} from './compiler';
import {symbolicDerivative} from './derivative';
import {MAX_TAYLOR_ORDER} from '@/domain/taylor';
import {failure,type Result} from '@/lib/result';
import type {ParameterBindings} from '@/domain/parameter';
export interface TaylorModel {derivatives:NumericFunction1D[]}
export interface TaylorPolynomial {coefficients:number[];fn:NumericFunction1D}
export function prepareTaylor(json:unknown,order:number):Result<TaylorModel> {
 if(!Number.isInteger(order)||order<0||order>MAX_TAYLOR_ORDER)return failure('TOO_COMPLEX','Taylor 阶数必须为 0～6 的整数。');
 const derivatives:NumericFunction1D[]=[];let node=json;
 for(let k=0;k<=order;k++){
  const fn=compileNumericFunction(node);if(!fn.ok)return fn;derivatives.push(fn.value);
  if(k<order){const next=symbolicDerivative(node);if(!next.ok)return failure(next.error.code,`第 ${k+1} 阶：${next.error.message}`);node=next.value;}
 }
 return {ok:true,value:{derivatives}};
}
export function evaluateTaylor(model:TaylorModel,center:number,p:ParameterBindings):Result<TaylorPolynomial> {
 if(!Number.isFinite(center)||Math.abs(center)>10000||model.derivatives.length===0||model.derivatives.length>MAX_TAYLOR_ORDER+1)return failure('DOMAIN_ERROR','展开中心或阶数无效。');
 const f=model.derivatives[0],h=1e-6*Math.max(1,Math.abs(center));
 if(f(center-h,p)===null||f(center+h,p)===null)return failure('DOMAIN_ERROR','展开中心附近不在函数定义域内，请移动展开中心。');
 let factorial=1;const coefficients:number[]=[];
 for(let k=0;k<model.derivatives.length;k++){
  const value=model.derivatives[k](center,p);if(k>0)factorial*=k;
  if(value===null||!Number.isFinite(value/factorial))return failure('DOMAIN_ERROR',`第 ${k} 阶在展开中心不可用，可能是尖点、奇点或数值溢出。`);
  coefficients.push(value===0?0:value/factorial);
 }
 return {ok:true,value:{coefficients,fn:(x)=>{
  if(!Number.isFinite(x))return null;let y=0;
  for(let k=coefficients.length-1;k>=0;k--){y=y*(x-center)+coefficients[k];if(!Number.isFinite(y))return null;}
  return y;
 }}};
}
