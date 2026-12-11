import {measureGeometry} from './geometry-measure';
import type { LabData } from "@/stores/lab-store";
import {iterateNewton} from './newton';
import type {NewtonPathSegment} from '@/domain/newton';
import {prepareTaylor,evaluateTaylor,type TaylorModel} from './taylor';
import type {Result} from '@/lib/result';
import {observeLimit} from './limit';
import {calculateIntegral} from './integral';
import type {IntegralPolygon} from '@/domain/integral';
import {prepareDerivative,derivativeReadout,type DerivativeEvaluator} from './derivative';
import type { MathScene } from "@/domain/scene";
import { styleTokenForId } from "@/domain/style-token";
import { compileNumericFunction, compileParametricCurve,type NumericFunction1D,type ParametricFunctions } from "./compiler";
import { DEFAULT_PARAMETRIC_RANGE,isValidParametricRange } from "@/domain/expression";
import {getInverseTrigGraphInfo,type FunctionGraphGuide} from './inverse-trig-graph';
export interface RenderFrame {scene:MathScene;functions:ReadonlyMap<string,NumericFunction1D>;parametrics:ReadonlyMap<string,ParametricFunctions>;issues:string[];points?:{name:string;x:number;y:number;open?:boolean}[];polygons?:IntegralPolygon[];segments?:NewtonPathSegment[];functionGuides?:readonly FunctionGraphGuide[]}
export class SceneCompiler {
  private cache=new Map<string,{key:string;fn:NumericFunction1D;derivative:DerivativeEvaluator;taylor?:{order:number;result:Result<TaylorModel>}}>();
  private parametricCache=new Map<string,{key:string;fns:ParametricFunctions}>();
  build(state:LabData):RenderFrame {
    const functions=new Map<string,NumericFunction1D>(),parametrics=new Map<string,ParametricFunctions>(),issues:string[]=[];
    const existing=new Set(state.expressions.map(e=>e.id));
    for(const id of this.cache.keys())if(!existing.has(id))this.cache.delete(id);
    for(const id of this.parametricCache.keys())if(!existing.has(id))this.parametricCache.delete(id);
    const objects:MathScene["objects"]=[];
    const functionGuides:FunctionGraphGuide[]=[];
    for(const e of state.expressions){
      if(e.mathJson===null){this.cache.delete(e.id);this.parametricCache.delete(e.id);continue;}
      const key=JSON.stringify(e.mathJson);
      if(e.kind==="parametric-curve"){
        this.cache.delete(e.id);
        let parametric=this.parametricCache.get(e.id);
        if(parametric?.key!==key){
          const compiled=compileParametricCurve(e.mathJson);
          if(!compiled.ok){this.parametricCache.delete(e.id);issues.push("有一条参数曲线无法绘制，请检查表达式。");continue;}
          parametric={key,fns:compiled.value};this.parametricCache.set(e.id,parametric);
        }
        const tRange=isValidParametricRange(e.tRange)?e.tRange:DEFAULT_PARAMETRIC_RANGE;
        parametrics.set(e.id,{fx:parametric.fns.fx,fy:parametric.fns.fy});
        objects.push({id:e.id,type:"parametric2d",expressionId:e.id,tMin:tRange.min,tMax:tRange.max,visible:e.visible,styleToken:styleTokenForId(e.id)});
        continue;
      }
      this.parametricCache.delete(e.id);
      let cached=this.cache.get(e.id);
      if(cached?.key!==key){
        const compiled=compileNumericFunction(e.mathJson);
        if(!compiled.ok){this.cache.delete(e.id);issues.push("有一条公式无法绘制，请检查表达式。");continue;}
        cached={key,fn:compiled.value,derivative:prepareDerivative(e.mathJson,compiled.value)};this.cache.set(e.id,cached);
      }
      functions.set(e.id,cached.fn);
      const info=getInverseTrigGraphInfo(e.mathJson);
      if(info&&e.visible)functionGuides.push({expressionId:e.id,styleToken:styleTokenForId(e.id),info});
      objects.push({id:e.id,type:"function2d",expressionId:e.id,variable:"x",visible:e.visible,styleToken:styleTokenForId(e.id)});
    }
    const points:NonNullable<RenderFrame['points']>=[];
    const lesson=state.derivative,selected=state.expressions.find(e=>e.id===state.activeId&&e.visible),cached=selected?this.cache.get(selected.id):undefined;
    if(lesson.enabled&&cached){
      const p=Object.fromEntries(Object.values(state.parameters).map(p=>[p.name,p.value]));
      const r=derivativeReadout(cached.fn,cached.derivative,p,lesson.x0,lesson.dx);
      if(r.a!==null)points.push({name:'A',x:lesson.x0,y:r.a});
      if(r.b!==null)points.push({name:'B',x:lesson.x0+lesson.dx,y:r.b});
      const add=(name:string,fn:NumericFunction1D,styleToken:number):void=>{const id='lesson:'+name;functions.set(id,fn);objects.push({id,expressionId:id,type:'function2d',variable:'x',visible:true,styleToken});};
      if(lesson.secant&&r.a!==null&&r.secant!==null){const y=r.a,m=r.secant;add('secant',x=>y+m*(x-lesson.x0),1);}
      if(lesson.tangent&&r.a!==null&&r.tangent!==null){const y=r.a,m=r.tangent;add('tangent',x=>y+m*(x-lesson.x0),2);}
      if(lesson.curve)add('derivative',cached.derivative.fn,3);
    }
    const integral=state.integral.enabled&&cached?calculateIntegral(cached.fn,Object.fromEntries(Object.values(state.parameters).map(p=>[p.name,p.value])),state.integral):null;
    if(state.limit.enabled&&cached){
      const s=state.limit,r=observeLimit(cached.fn,Object.fromEntries(Object.values(state.parameters).map(p=>[p.name,p.value])),s);
      if(r.rows[0]?.left!==null&&r.rows[0]?.left!==undefined)points.push({name:'L',x:s.c-s.h,y:r.rows[0].left,open:false});
      if(r.rows[0]?.right!==null&&r.rows[0]?.right!==undefined)points.push({name:'R',x:s.c+s.h,y:r.rows[0].right,open:false});
      if(r.at!==null)points.push({name:'C',x:s.c,y:r.at,open:false});
      else if(r.candidate!==null)points.push({name:'O',x:s.c,y:r.candidate,open:true});
    }
    if(state.taylor.enabled&&cached&&selected){
      const s=state.taylor,p=Object.fromEntries(Object.values(state.parameters).map(p=>[p.name,p.value]));
      if(cached.taylor?.order!==s.order)cached.taylor={order:s.order,result:prepareTaylor(selected.mathJson,s.order)};
      const prepared=cached.taylor.result,polynomial=prepared.ok?evaluateTaylor(prepared.value,s.center,p):prepared;
      if(polynomial.ok){
        const fn=polynomial.value.fn,id='lesson:taylor';functions.set(id,fn);objects.push({id,expressionId:id,type:'function2d',variable:'x',visible:true,styleToken:1});
        points.push({name:'T',x:s.center,y:polynomial.value.coefficients[0],open:false});
        if(s.errorCurve){const id='lesson:taylor-error';functions.set(id,(x,bindings)=>{const a=cached.fn(x,bindings),b=fn(x,bindings);if(a===null||b===null)return null;const e=a-b;return Number.isFinite(e)?e:null;});objects.push({id,expressionId:id,type:'function2d',variable:'x',visible:true,styleToken:2});}
      }
    }
    const newton=state.newton.enabled&&cached?iterateNewton(cached.fn,cached.derivative,Object.fromEntries(Object.values(state.parameters).map(p=>[p.name,p.value])),state.newton):null;
    if(newton?.x!==null&&newton?.x!==undefined){points.push({name:'X',x:newton.x,y:0,open:false});if(newton.fx!==null)points.push({name:'N',x:newton.x,y:newton.fx,open:false});}
    if(state.geometry.enabled){const measured=measureGeometry(state.geometry,...state.geometrySelection);measured.points.forEach((p,i)=>points.push({name:measured.points.length===1?'I':`I${i+1}`,...p}));}
    if(state.geometry.enabled)objects.push(...state.geometry.points,...state.geometry.lines,...state.geometry.circles);
    return {scene:{objects,parameters:state.parameters,viewport2D:state.viewport,activeObjectId:state.activeId,mode:state.geometry.enabled?'geometry':state.newton.enabled?'newton':state.taylor.enabled?'taylor':state.limit.enabled?'limit':state.integral.enabled?'integral':lesson.enabled?'derivative':'graph',revision:state.revision},functions,parametrics,issues,points,polygons:integral?.polygons??[],segments:newton?.segments??[],functionGuides};
  }
  clear():void{this.cache.clear();this.parametricCache.clear();}
}

