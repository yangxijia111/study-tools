import type { NumericFunction1D, ParametricFunctions } from "./compiler";
import type { ParameterBindings } from "@/domain/parameter";
import { isValidViewport,type Viewport2D } from "@/domain/scene";
import { LIMITS } from "@/lib/limits";
export interface SamplePoint {x:number;y:number}
export interface SampledCurve {segments:SamplePoint[][];evaluations:number;exhausted:boolean}
export function sampleFunction(fn:NumericFunction1D,parameters:ParameterBindings,view:Viewport2D,width=800,height=500,anchors:readonly number[]=[]):SampledCurve {
  const result:SampledCurve={segments:[],evaluations:0,exhausted:false};
  if(!isValidViewport(view)) return result;
  const cache=new Map<number,number|null>();
  const evaluate=(x:number):number|null=>{
    if(cache.has(x))return cache.get(x)!;
    if(result.evaluations>=LIMITS.samples){result.exhausted=true;return null;}
    result.evaluations++;
    let y:number|null;try{y=fn(x,parameters);}catch{y=null;}
    if(y!==null && !Number.isFinite(y))y=null;cache.set(x,y);return y;
  };
  const span=view.yMax-view.yMin,low=view.yMin-span,high=view.yMax+span;
  const tolerance=span/Math.max(100,Number.isFinite(height)?height:500)*0.7;
  const intervals=Math.max(64,Math.min(400,Math.ceil((Number.isFinite(width)?width:800)/3)));
  let segment:SamplePoint[]=[];
  const gap=():void=>{if(segment.length>1)result.segments.push(segment);segment=[];};
  const edge=(x0:number,y0:number,x1:number,y1:number):void=>{
    if((y0<low&&y1<low)||(y0>high&&y1>high)){gap();return;}
    const dy=y1-y0;
    if(!Number.isFinite(dy)){gap();return;}
    const clip=(x:number,y:number):SamplePoint=>{
      const cy=Math.max(low,Math.min(high,y));
      return {x:cy===y?x:x0+(x1-x0)*(cy-y0)/dy,y:cy};
    };
    const a=clip(x0,y0),b=clip(x1,y1),last=segment.at(-1);
    if(!Number.isFinite(a.x)||!Number.isFinite(b.x)){gap();return;}
    if(last && (last.x!==a.x||last.y!==a.y))gap();
    if(!segment.length)segment.push(a);segment.push(b);
  };
  const visit=(a:number,ya:number|null,b:number,yb:number|null,depth:number):void=>{
    if(result.exhausted){gap();return;}
    const m=a+(b-a)/2,ym=evaluate(m);
    if(ya===null && ym===null && yb===null){gap();return;}
    const deviation=ya===null||ym===null||yb===null?Infinity:Math.abs(ym-(ya/2+yb/2));
    // Cull offscreen intervals only with clearance for observed curvature, so a
    // narrow turn towards the viewport still receives adaptive refinement.
    if(ya!==null && ym!==null && yb!==null
      && (Math.max(ya,ym,yb)<low-2*deviation||Math.min(ya,ym,yb)>high+2*deviation)){gap();return;}
    const uncertain=ya===null||ym===null||yb===null
      ||deviation>tolerance;
    if(uncertain){
      if(depth>=12||m===a||m===b){gap();return;}
      visit(a,ya,m,ym,depth+1);visit(m,ym,b,yb,depth+1);return;
    }
    edge(a,ya!,m,ym!);edge(m,ym!,b,yb!);
  };
  // Split at known semantic boundaries so a closed-domain endpoint is sampled exactly.
  // Anchors only seed evaluation; null values still create gaps, including at open boundaries.
  const breaks=[...new Set([
    ...Array.from({length:intervals+1},(_,i)=>view.xMin+(view.xMax-view.xMin)*i/intervals),
    ...anchors.slice(0,64).filter(x=>Number.isFinite(x)&&x>=view.xMin&&x<=view.xMax),
  ])].sort((a,b)=>a-b);
  for(let i=0;i<breaks.length-1 && !result.exhausted;i++){
    const a=breaks[i],b=breaks[i+1];
    visit(a,evaluate(a),b,evaluate(b),0);
  }
  gap();return result;
}


// 参数曲线按弦长误差细分：与显函数不同，曲线可能在平面内任意方向折返，
// 因此细分为中点到两端点连线的双向偏差，深度用尽时仍连接中点以保留尖点。
export function sampleParametricCurve(fns:ParametricFunctions,parameters:ParameterBindings,tMin:number,tMax:number,view:Viewport2D,width=800,height=500):SampledCurve {
  const result:SampledCurve={segments:[],evaluations:0,exhausted:false};
  if(!isValidViewport(view)||!Number.isFinite(tMin)||!Number.isFinite(tMax)||tMax<=tMin||tMax-tMin>1e7) return result;
  const cache=new Map<number,SamplePoint|null>();
  const evaluate=(t:number):SamplePoint|null=>{
    if(cache.has(t))return cache.get(t)!;
    if(result.evaluations>=LIMITS.samples){result.exhausted=true;return null;}
    result.evaluations++;
    let point:SamplePoint|null=null;
    try{
      const x=fns.fx(t,parameters),y=fns.fy(t,parameters);
      if(x!==null&&y!==null&&Number.isFinite(x)&&Number.isFinite(y))point={x,y};
    }catch{point=null;}
    cache.set(t,point);return point;
  };
  const spanX=view.xMax-view.xMin,spanY=view.yMax-view.yMin;
  const box={xMin:view.xMin-spanX,xMax:view.xMax+spanX,yMin:view.yMin-spanY,yMax:view.yMax+spanY};
  const toleranceX=spanX/Math.max(100,Number.isFinite(width)?width:800)*0.7;
  const toleranceY=spanY/Math.max(100,Number.isFinite(height)?height:500)*0.7;
  let segment:SamplePoint[]=[];
  const gap=():void=>{if(segment.length>1)result.segments.push(segment);segment=[];};
  // Liang-Barsky 参数化裁剪：线段与扩展视口无交集时返回 null。
  const clipToBox=(a:SamplePoint,b:SamplePoint):[SamplePoint,SamplePoint]|null=>{
    let t0=0,t1=1;
    const dx=b.x-a.x,dy=b.y-a.y;
    for(const [p,q] of [[-dx,a.x-box.xMin],[dx,box.xMax-a.x],[-dy,a.y-box.yMin],[dy,box.yMax-a.y]] as const){
      if(p===0){if(q<0)return null;continue;}
      const r=q/p;
      if(p<0){if(r>t1)return null;if(r>t0)t0=r;}
      else{if(r<t0)return null;if(r<t1)t1=r;}
    }
    return [{x:a.x+t0*dx,y:a.y+t0*dy},{x:a.x+t1*dx,y:a.y+t1*dy}];
  };
  const edge=(a:SamplePoint|null,b:SamplePoint|null):void=>{
    if(!a||!b){gap();return;}
    const clipped=clipToBox(a,b);
    if(!clipped){gap();return;}
    const [start,end]=clipped,last=segment.at(-1);
    const close=spanX*1e-9+spanY*1e-9;
    if(last&&Math.abs(last.x-start.x)+Math.abs(last.y-start.y)>close)gap();
    if(!segment.length)segment.push(start);
    segment.push(end);
  };
  const visit=(a:number,pa:SamplePoint|null,b:number,pb:SamplePoint|null,depth:number):void=>{
    if(result.exhausted){gap();return;}
    const m=a+(b-a)/2,pm=evaluate(m);
    if(pa===null&&pm===null&&pb===null){gap();return;}
    const deviation=pa===null||pm===null||pb===null?Infinity
      :Math.max(Math.abs(pm.x-(pa.x+pb.x)/2),Math.abs(pm.y-(pa.y+pb.y)/2));
    const uncertain=pa===null||pm===null||pb===null
      ||deviation>toleranceX||deviation>toleranceY;
    if(uncertain){
      if(depth>=12||m===a||m===b){edge(pa,pm);edge(pm,pb);return;}
      visit(a,pa,m,pm,depth+1);visit(m,pm,b,pb,depth+1);return;
    }
    edge(pa!,pm!);edge(pm!,pb!);
  };
  const intervals=Math.max(64,Math.min(400,Math.ceil((Number.isFinite(width)?width:800)/3)));
  for(let i=0;i<intervals&&!result.exhausted;i++){
    const a=tMin+(tMax-tMin)*i/intervals,b=tMin+(tMax-tMin)*(i+1)/intervals;
    visit(a,evaluate(a),b,evaluate(b),0);
  }
  gap();return result;
}
