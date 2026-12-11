import type {NumericFunction1D} from './compiler';
import type {ParameterBindings} from '@/domain/parameter';
import {validIntegral,type IntegralLesson,type IntegralPolygon} from '@/domain/integral';
export interface IntegralResult {sum:number|null;positive:number|null;negative:number|null;numeric:number|null;difference:number|null;polygons:IntegralPolygon[];warning:string|null}
export function calculateIntegral(f:NumericFunction1D,p:ParameterBindings,s:IntegralLesson):IntegralResult {
 const result:IntegralResult={sum:null,positive:null,negative:null,numeric:null,difference:null,polygons:[],warning:null};
 if(!validIntegral(s))return {...result,warning:'积分设置无效。'};
 if(s.a===s.b)return {...result,sum:0,positive:0,negative:0,numeric:0,difference:0};
 const lo=Math.min(s.a,s.b),hi=Math.max(s.a,s.b),direction=s.b>s.a?1:-1,width=(hi-lo)/s.n;
 if(lo+width===lo||hi-width===hi||width===0)return {...result,warning:'区间分割超出浮点精度，请扩大区间或减少分割数。'};
 const evaluate=(x:number):number|null=>{try{const y=f(x,p);return y!==null&&Number.isFinite(y)?y:null;}catch{return null;}};
 let positive=0,negative=0,invalid=false;
 for(let i=0;i<s.n;i++){
  const left=lo+i*width,right=i===s.n-1?hi:lo+(i+1)*width;
  const x=s.method==='left'?left:s.method==='right'?right:(left+right)/2,y=evaluate(x);
  if(y===null){invalid=true;continue;}
  const contribution=y*width*direction;
  if(contribution>=0)positive+=contribution;else negative+=contribution;
  if(s.rectangles)result.polygons.push({kind:'rectangle',negative:y<0,vertices:[{x:left,y:0},{x:left,y},{x:right,y},{x:right,y:0}]});
 }
 if(!invalid&&[positive,negative,positive+negative].every(Number.isFinite)){result.positive=positive;result.negative=negative;result.sum=positive+negative;}
 else result.warning='部分取样点不在定义域内或数值溢出，黎曼和不可用。';
 // Nested composite Simpson estimates; fixed budget, no claim of improper-integral convergence.
 const count=512,h=(hi-lo)/count,ys=Array.from({length:count+1},(_,i)=>evaluate(i===count?hi:lo+i*h));
 if(ys.some(y=>y===null))return {...result,warning:'区间内检测到无效值，数值积分不可用；不支持反常积分。'};
 const values=ys as number[];
 const simpson=(stride:number):number=>{
  let total=values[0]+values[count];
  for(let i=stride;i<count;i+=stride)total+=(i/stride%2===0?2:4)*values[i];
  return total*h*stride/3*direction;
 };
 const coarse=simpson(2),fine=simpson(1),difference=Math.abs(fine-coarse);
 if(!Number.isFinite(fine)||!Number.isFinite(difference)||difference>1e-6*Math.max(1,Math.abs(fine)))return {...result,warning:'数值积分未稳定，可能存在奇点或快速振荡；不支持反常积分。'};
 result.numeric=fine;result.difference=difference;
 if(s.area){
  let run=[{x:lo,y:values[0]}];
  const flush=():void=>{if(run.length<2)return;const first=run[0],last=run[run.length-1];result.polygons.push({kind:'area',negative:run.some(v=>v.y<0),vertices:[{x:first.x,y:0},...run,{x:last.x,y:0}]});};
  for(let i=1;i<=count;i++){
   const prev=run[run.length-1],next={x:i===count?hi:lo+i*h,y:values[i]};
   if((prev.y<0&&next.y>0)||(prev.y>0&&next.y<0)){
    const ratio=Math.abs(prev.y)/(Math.abs(prev.y)+Math.abs(next.y));
    const zero={x:prev.x+(next.x-prev.x)*ratio,y:0};run.push(zero);flush();run=[zero,next];
   }else if(prev.y===0&&run.length>1&&run.some(v=>v.y*next.y<0)){flush();run=[prev,next];}
   else run.push(next);
  }flush();
 }
 return result;
}
