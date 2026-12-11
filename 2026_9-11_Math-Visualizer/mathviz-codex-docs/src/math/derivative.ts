import {compileNumericFunction,type NumericFunction1D} from './compiler';
import {validateMathJson,type NumericNode as N} from './validation';
import type {ParameterBindings} from '@/domain/parameter';
import {failure,type Result} from '@/lib/result';
// Rules operate on validated semantic nodes; unsupported rules use an explicitly numerical fallback.
function differentiate(n:N,budget:{left:number}):N {
 if(--budget.left<0)throw new Error('Derivative budget');
 if(typeof n==='number')return 0;
 if(typeof n==='string')return n==='x'?1:0;
 const [op,...a]=n,u=a[0],v=a[1];const d=(n:N):N=>differentiate(n,budget);
 if(op==='Multiply'&&a.length*a.length>4000)throw new Error('Derivative output budget');
 switch(op){
  case 'Add':return ['Add',...a.map(d)];
  case 'Subtract':return ['Subtract',d(u),d(v)];
  case 'Negate':return ['Negate',d(u)];
  case 'Multiply':return ['Add',...a.map((_,i)=>['Multiply',...a.map((n,j)=>i===j?d(n):n)] as N)];
  case 'Divide':return ['Divide',['Subtract',['Multiply',d(u),v],['Multiply',u,d(v)]],['Power',v,2]];
  case 'Power':if(typeof v==='number'){
   if(v===0)return 0;if(v===1)return d(u);
   return ['Multiply',v,['Power',u,v-1],d(u)];
  }break;
  case 'Sin':return ['Multiply',['Cos',u],d(u)];
  case 'Cos':return ['Negate',['Multiply',['Sin',u],d(u)]];
  case 'Tan':return ['Divide',d(u),['Power',['Cos',u],2]];
  case 'Arcsin':return ['Divide',d(u),['Sqrt',['Subtract',1,['Power',u,2]]]];
  case 'Arccos':return ['Negate',['Divide',d(u),['Sqrt',['Subtract',1,['Power',u,2]]]]];
  case 'Arctan':return ['Divide',d(u),['Add',1,['Power',u,2]]];
  case 'Exp':return ['Multiply',['Exp',u],d(u)];
  case 'Ln':return ['Divide',d(u),u];
  case 'Sqrt':return ['Divide',d(u),['Multiply',2,['Sqrt',u]]];
  case 'Abs':return ['Multiply',['Divide',u,['Abs',u]],d(u)];
 }
 throw new Error('Unsupported symbolic rule');
}
export interface DerivativeEvaluator {source:'symbolic'|'numerical';fn:NumericFunction1D}
// Compact only algebraic identities needed to keep repeated symbolic differentiation bounded.
function compact(n:N,budget:{left:number}):N {
 if(--budget.left<0)throw new Error('Derivative budget');
 if(!Array.isArray(n))return n;
 const [op,...children]=n,a=children.map(v=>compact(v,budget));
 if(op==='Add'||op==='Multiply'){
  const identity=op==='Add'?0:1;
  if(op==='Multiply'&&a.includes(0))return 0;
  const numbers=a.filter((v):v is number=>typeof v==='number');const others:N[]=a.filter(v=>typeof v!=='number');
  const value=numbers.reduce((x,y)=>op==='Add'?x+y:x*y,identity);
  if(!Number.isFinite(value))throw new Error('Nonfinite symbolic constant');
  if(value!==identity)others.unshift(value);
  return others.length===0?identity:others.length===1?others[0]:[op,...others];
 }
 if(op==='Negate'&&typeof a[0]==='number')return -a[0];
 if(op==='Negate'&&Array.isArray(a[0])&&a[0][0]==='Negate')return a[0][1];
 if(op==='Subtract'&&a[1]===0)return a[0];
 if(op==='Divide'&&a[1]===1)return a[0];
 if(op==='Power'&&a[1]===1)return a[0];
 return [op,...a];
}
export function symbolicDerivative(mathJson:unknown):Result<N> {
 const input=validateMathJson(mathJson);if(!input.ok)return input;
 try{return validateMathJson(compact(differentiate(input.value,{left:1000}),{left:4000}));}
 catch{return failure('TOO_COMPLEX','该阶符号求导不受支持或超过计算预算，请降低阶数或简化公式。');}
}
export function numericalDerivative(f:NumericFunction1D,x:number,p:ParameterBindings):number|null {
 const y=f(x,p);if(y===null)return null;
 const h=1e-5*Math.max(1,Math.abs(x));
 const samples=[f(x-h,p),f(x+h,p),f(x-h/2,p),f(x+h/2,p)];
 if(samples.some(v=>v===null))return null;
 const [l,r,l2,r2]=samples as number[];
 const left=(y-l2)/(h/2),right=(r2-y)/(h/2),coarse=(r-l)/(2*h),fine=(r2-l2)/h;
 if(![left,right,coarse,fine].every(Number.isFinite))return null;
 const tolerance=1e-3*Math.max(1,Math.abs(fine));
 if(Math.abs(left-right)>tolerance||Math.abs(fine-coarse)>tolerance)return null;
 return fine;
}
export function prepareDerivative(mathJson:unknown,f:NumericFunction1D):DerivativeEvaluator {
 const validated=validateMathJson(mathJson);
 if(validated.ok)try{
  const compiled=compileNumericFunction(differentiate(validated.value,{left:1000}));
  if(compiled.ok)return {source:'symbolic',fn:(x,p)=>f(x,p)===null?null:compiled.value(x,p)};
 }catch{/* Budget or unsupported rule: numerical approximation remains available. */}
 return {source:'numerical',fn:(x,p)=>numericalDerivative(f,x,p)};
}
export function derivativeReadout(f:NumericFunction1D,d:DerivativeEvaluator,p:ParameterBindings,x:number,dx:number):{a:number|null;b:number|null;secant:number|null;tangent:number|null} {
 const a=f(x,p),b=f(x+dx,p),s=a===null||b===null||dx===0||x+dx===x?NaN:(b-a)/dx;
 return {a,b,secant:Number.isFinite(s)?s:null,tangent:d.fn(x,p)};
}
