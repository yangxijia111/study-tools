import { createStore } from "zustand/vanilla";
import {createGeometry,GEOMETRY_LIMITS,validCoordinate,pointDistance,type GeometryState,type LineKind} from '@/domain/geometry';
import {DEFAULT_NEWTON,validNewton,type NewtonLesson} from '@/domain/newton';
import {DEFAULT_TAYLOR,validTaylor,type TaylorLesson} from '@/domain/taylor';
import {DEFAULT_LIMIT,validLimit,type LimitLesson} from '@/domain/limit';
import {DEFAULT_INTEGRAL,validIntegral,type IntegralLesson} from '@/domain/integral';
import {DEFAULT_DERIVATIVE,validDerivative,type DerivativeLesson} from '@/domain/derivative';
import type { MathExpression } from "@/domain/expression";
import type { ParameterState } from "@/domain/parameter";
import { createEmptyScene, isValidViewport, type Viewport2D } from "@/domain/scene";
import { parseExpression } from "@/math/parser";
import { reconcileParameters, isValidParameter,configureParameter } from "@/math/parameters";

export const MAX_EXPRESSIONS = 20;
export interface LabData {
  geometry:GeometryState;
  geometrySelection:[string,string];
  newton:NewtonLesson;
  taylor:TaylorLesson;
  limit:LimitLesson;
  integral:IntegralLesson;
  derivative:DerivativeLesson;
  expressions: (MathExpression & { lastValidLatex: string | null })[];
  parameters: Record<string, ParameterState>;
  viewport: Viewport2D;
  activeId: string | null;
  revision: number;
}
interface LabActions {
  geometrySelect(index:number,id:string):void;
  geometryEnabled(enabled:boolean):void;
  geometryAddPoint():void;
  geometryMove(id:string,x:number,y:number):string|null;
  geometryAddLine(startId:string,endId:string,kind:LineKind):string|null;
  geometryAddCircle(centerId:string,throughId:string):string|null;
  geometryRemove(id:string):void;
  geometryToggle(id:string):void;
  newtonTo(patch:Partial<NewtonLesson>):void;
  taylorTo(patch:Partial<TaylorLesson>):void;
  limitTo(patch:Partial<LimitLesson>):void;
  integralTo(patch:Partial<IntegralLesson>):void;
  derivativeTo(patch:Partial<DerivativeLesson>):void;
  add(): void; remove(id:string): void; activate(id:string): void;
  draft(id:string,latex:string): void; commit(id:string,latex:string): void;
  toggle(id:string): void; parameter(name:string,value:number): void;
  parameterRange(name:string,min:number,max:number,step:number):string|null;
  viewportTo(viewport:Viewport2D): void;
}
export function empty(id:string): LabData["expressions"][number] {
  return {id,kind:"explicit-function",rawLatex:"",normalizedLatex:null,mathJson:null,independentVariables:[],freeParameters:[],tRange:null,status:"empty",error:null,visible:true,lastValidLatex:null};
}
export function createLabStore() {
  return createStore<LabData & LabActions>()((set,get)=>({
    geometry:createGeometry(),geometrySelection:['',''],
    geometrySelect(index,id){if(index!==0&&index!==1)return;if(id&&![...get().geometry.lines,...get().geometry.circles].some(l=>l.id===id))return;set(s=>({geometrySelection:index===0?[id,s.geometrySelection[1]]:[s.geometrySelection[0],id],revision:s.revision+1}));},
    geometryEnabled(enabled){if(typeof enabled!=='boolean')return;set(s=>({geometry:{...s.geometry,enabled},newton:enabled?{...s.newton,enabled:false}:s.newton,taylor:enabled?{...s.taylor,enabled:false}:s.taylor,limit:enabled?{...s.limit,enabled:false}:s.limit,integral:enabled?{...s.integral,enabled:false}:s.integral,derivative:enabled?{...s.derivative,enabled:false}:s.derivative,revision:s.revision+1}));},
    geometryAddPoint(){const g=get().geometry;if(g.points.length>=GEOMETRY_LIMITS.points)return;const n=Array.from({length:20},(_,i)=>i+1).find(n=>!g.points.some(p=>p.name==='P'+n))!;set(s=>({geometry:{...g,points:[...g.points,{id:'geo-'+crypto.randomUUID(),type:'point2d',name:'P'+n,x:g.points.length-2,y:0,visible:true,styleToken:n%6}]},revision:s.revision+1}));},
    geometryMove(id,x,y){if(!validCoordinate(x)||!validCoordinate(y))return '坐标必须是 -10000～10000 内的有限数值。';if(!get().geometry.points.some(p=>p.id===id))return '该点已不存在。';set(s=>({geometry:{...s.geometry,points:s.geometry.points.map(p=>p.id===id?{...p,x,y}:p)},revision:s.revision+1}));return null;},
    geometryAddLine(startId,endId,kind){const g=get().geometry,a=g.points.find(p=>p.id===startId),b=g.points.find(p=>p.id===endId);if(!a||!b||a.id===b.id||pointDistance(a,b)<1e-8)return '请选择两个位置不同的点。';if(!['line','segment','ray','vector'].includes(kind))return '图形类型无效。';if(g.lines.length>=GEOMETRY_LIMITS.lines)return '最多支持 40 个线对象。';if(g.lines.some(l=>l.startId===startId&&l.endId===endId&&l.kind===kind))return '相同图形已存在。';set(s=>({geometry:{...g,lines:[...g.lines,{id:'geo-'+crypto.randomUUID(),type:'line2d',kind,startId,endId,visible:true,styleToken:g.lines.length%6}]},revision:s.revision+1}));return null;},
    geometryAddCircle(centerId,throughId){const g=get().geometry,a=g.points.find(p=>p.id===centerId),b=g.points.find(p=>p.id===throughId);if(!a||!b||a.id===b.id||pointDistance(a,b)<1e-8)return '请选择两个位置不同的点。';if(g.circles.length>=GEOMETRY_LIMITS.circles)return '最多支持 20 个圆。';if(g.circles.some(c=>c.centerId===centerId&&c.throughId===throughId))return '相同圆已存在。';set(s=>({geometry:{...g,circles:[...g.circles,{id:'geo-'+crypto.randomUUID(),type:'circle2d',centerId,throughId,visible:true,styleToken:g.circles.length%6}]},revision:s.revision+1}));return null;},
    geometryRemove(id){set(s=>({geometry:{...s.geometry,points:s.geometry.points.filter(p=>p.id!==id),circles:s.geometry.circles.filter(c=>c.id!==id&&c.centerId!==id&&c.throughId!==id),lines:s.geometry.lines.filter(l=>l.id!==id&&l.startId!==id&&l.endId!==id)},revision:s.revision+1}));},
    geometryToggle(id){set(s=>({geometry:{...s.geometry,points:s.geometry.points.map(p=>p.id===id?{...p,visible:!p.visible}:p),circles:s.geometry.circles.map(c=>c.id===id?{...c,visible:!c.visible}:c),lines:s.geometry.lines.map(l=>l.id===id?{...l,visible:!l.visible}:l)},revision:s.revision+1}));},
    newton:{...DEFAULT_NEWTON},
    newtonTo(patch){const next={...get().newton,...patch};if(validNewton(next))set(s=>({newton:next,geometry:next.enabled?{...s.geometry,enabled:false}:s.geometry,taylor:next.enabled?{...s.taylor,enabled:false}:s.taylor,limit:next.enabled?{...s.limit,enabled:false}:s.limit,integral:next.enabled?{...s.integral,enabled:false}:s.integral,derivative:next.enabled?{...s.derivative,enabled:false}:s.derivative,revision:s.revision+1}));},
    taylor:{...DEFAULT_TAYLOR},
    taylorTo(patch){const next={...get().taylor,...patch};if(validTaylor(next))set(s=>({taylor:next,geometry:next.enabled?{...s.geometry,enabled:false}:s.geometry,newton:next.enabled?{...s.newton,enabled:false}:s.newton,limit:next.enabled?{...s.limit,enabled:false}:s.limit,integral:next.enabled?{...s.integral,enabled:false}:s.integral,derivative:next.enabled?{...s.derivative,enabled:false}:s.derivative,revision:s.revision+1}));},
    limit:{...DEFAULT_LIMIT},
    limitTo(patch){const next={...get().limit,...patch};if(validLimit(next))set(s=>({limit:next,geometry:next.enabled?{...s.geometry,enabled:false}:s.geometry,newton:next.enabled?{...s.newton,enabled:false}:s.newton,taylor:next.enabled?{...s.taylor,enabled:false}:s.taylor,integral:next.enabled?{...s.integral,enabled:false}:s.integral,derivative:next.enabled?{...s.derivative,enabled:false}:s.derivative,revision:s.revision+1}));},
    integral:{...DEFAULT_INTEGRAL},
    integralTo(patch){const next={...get().integral,...patch};if(validIntegral(next))set(s=>({integral:next,geometry:next.enabled?{...s.geometry,enabled:false}:s.geometry,newton:next.enabled?{...s.newton,enabled:false}:s.newton,taylor:next.enabled?{...s.taylor,enabled:false}:s.taylor,limit:next.enabled?{...s.limit,enabled:false}:s.limit,derivative:next.enabled?{...s.derivative,enabled:false}:s.derivative,revision:s.revision+1}));},
    derivative:{...DEFAULT_DERIVATIVE},
    derivativeTo(patch){const next={...get().derivative,...patch};if(validDerivative(next))set(s=>({derivative:next,geometry:next.enabled?{...s.geometry,enabled:false}:s.geometry,newton:next.enabled?{...s.newton,enabled:false}:s.newton,taylor:next.enabled?{...s.taylor,enabled:false}:s.taylor,limit:next.enabled?{...s.limit,enabled:false}:s.limit,integral:next.enabled?{...s.integral,enabled:false}:s.integral,revision:s.revision+1}));},
    expressions:[empty("expression-1")],parameters:{},viewport:createEmptyScene().viewport2D,activeId:"expression-1",revision:0,
    add() { if(get().expressions.length>=MAX_EXPRESSIONS) return; const id=crypto.randomUUID(); set(s=>({expressions:[...s.expressions,empty(id)],activeId:id})); },
    activate(id) {if(get().expressions.some(e=>e.id===id)) set({activeId:id});},
    draft(id,latex) {set(s=>({expressions:s.expressions.map(e=>e.id===id?{...e,rawLatex:latex}:e)}));},
    commit(id,latex) {
      const old=get().expressions.find(e=>e.id===id);
      if(!old || old.rawLatex!==latex) return;
      const result=latex.trim()?parseExpression(latex):null;
      if(result && !result.ok) {
        set(s=>({expressions:s.expressions.map(e=>e.id===id?{...e,status:"invalid",error:result.error}:e)})); return;
      }
      const next=result?.ok
        ? {...old,...result.value,lastValidLatex:latex,status:"valid" as const,error:null}
        : {...empty(id),visible:old.visible};
      const expressions=get().expressions.map(e=>e.id===id?next:e);
      const params=reconcileParameters(expressions,get().parameters);
      if(!params.ok) {set(s=>({expressions:s.expressions.map(e=>e.id===id?{...e,status:"invalid",error:params.error}:e)})); return;}
      set(s=>({expressions,parameters:params.value,revision:s.revision+1}));
    },
    remove(id) {
      const remaining=get().expressions.filter(e=>e.id!==id);
      const params=reconcileParameters(remaining,get().parameters);
      set(s=>({expressions:remaining,parameters:params.ok?params.value:{},activeId:s.activeId===id?(remaining[0]?.id??null):s.activeId,revision:s.revision+1}));
    },
    toggle(id) {set(s=>({expressions:s.expressions.map(e=>e.id===id?{...e,visible:!e.visible}:e),revision:s.revision+1}));},
    parameter(name,value) {
      const old=get().parameters[name];
      if(!old || !isValidParameter({...old,value})) return;
      set(s=>({parameters:{...s.parameters,[name]:{...old,value}},revision:s.revision+1}));
    },
    parameterRange(name,min,max,step) {
      const old=get().parameters[name];if(!old)return "参数已不存在。";
      const configured=configureParameter(old,min,max,step);if(!configured.ok)return configured.error.message;
      set(s=>({parameters:{...s.parameters,[name]:configured.value},revision:s.revision+1}));return null;
    },
    viewportTo(viewport) {if(isValidViewport(viewport)) set(s=>({viewport:{...viewport},revision:s.revision+1}));},
  }));
}
export type LabStore = ReturnType<typeof createLabStore>;

