import JXG from "jsxgraph";
import type { Board,Curve,BoardAttributes,Point } from "jsxgraph";
import type { RenderFrame } from "@/math/scene-frame";
import { sampleFunction,sampleParametricCurve,type SampledCurve } from "@/math/sampling";
import { DEFAULT_VIEWPORT,isValidViewport,type Viewport2D } from "@/domain/scene";
import { GRAPH_COLORS } from "@/lib/graph-theme";
import {clipPolygon} from '@/math/clip-polygon';
import {GeometryAdapter} from './geometry-adapter';
import {hitCurve,type CurveHit,type HitCurve} from './curve-hit';
export interface RendererCallbacks {viewport(view:Viewport2D):void;coordinate(point:{x:number;y:number}|null):void;select(id:string):void;issues(messages:string[]):void;geometryMove?(id:string,x:number,y:number):void;curveHover?(hit:CurveHit|null):void;curvePick?(hit:CurveHit|null):void}
export function sameViewport(a:Viewport2D,b:Viewport2D):boolean {return (["xMin","xMax","yMin","yMax"] as const).every(k=>Math.abs(a[k]-b[k])<=1e-10*Math.max(1,Math.abs(a[k]),Math.abs(b[k])));}
export class BoardAdapter {
  private board:Board|null=null;
  private geometry:GeometryAdapter|null=null;
  private curves=new Map<string,Curve[]>();
  private points=new Map<string,Point>();
  private endpointPoints=new Map<string,Point>();
  private asymptoteCurves=new Map<string,Curve>();
  private polygons:Curve[]=[];
  private segments:Curve[]=[];
  private view:Viewport2D={...DEFAULT_VIEWPORT};
  private frame:RenderFrame|null=null;
  private syncing=false;
  private observer:ResizeObserver|null=null;
  private coordinateFrame=0;
  private resizeFrame=0;
  private hitCurves=new Map<string,HitCurve>();
  private pointerDownAt:{x:number;y:number;id:number;dragged:boolean}|null=null;
  constructor(private host:HTMLElement,private callbacks:RendererCallbacks){}
  mount():void{
    if(this.board)return;
    // keyboard exists in 1.13.3 options.js but is missing from BoardAttributes.
    const options:Partial<BoardAttributes>&{keyboard:{enabled:boolean}}={boundingbox:[-10,6,10,-6],axis:true,grid:true,showCopyright:false,showNavigation:false,keepaspectratio:false,
      pan:{enabled:true,needShift:false,needTwoFingers:false},zoom:{wheel:true,needShift:false},resize:{enabled:false,throttle:100},keyboard:{enabled:false}};
    this.board=JXG.JSXGraph.initBoard(this.host,options);
    this.geometry=new GeometryAdapter(this.board,(id,x,y)=>this.callbacks.geometryMove?.(id,x,y));
    this.board.on("boundingbox",this.boundingBoxChanged);
    this.host.addEventListener("pointermove",this.pointerMove);
    this.host.addEventListener("pointerleave",this.pointerLeave);
    this.host.addEventListener("pointerdown",this.pointerDown);
    this.host.addEventListener("pointerup",this.pointerUp);
    this.host.addEventListener("pointercancel",this.pointerCancel);
    this.host.addEventListener("keydown",this.keyDown);
    this.observer=new ResizeObserver(()=>{cancelAnimationFrame(this.resizeFrame);this.resizeFrame=requestAnimationFrame(()=>this.resize());});
    this.observer.observe(this.host);
  }
  private boundingBoxChanged=():void=>{
    if(!this.board||this.syncing)return;
    const [xMin,yMax,xMax,yMin]=this.board.getBoundingBox(),next={xMin,xMax,yMin,yMax};
    if(!isValidViewport(next)){this.setView(this.view);return;}
    if(sameViewport(next,this.view))return;
    this.clearPopovers();
    this.view=next;this.callbacks.viewport(next);
  };
  private pointerMove=(event:PointerEvent):void=>{
    cancelAnimationFrame(this.coordinateFrame);
    const {clientX,clientY,buttons}=event;
    const down=this.pointerDownAt;
    if(down&&Math.hypot(clientX-down.x,clientY-down.y)>5)down.dragged=true;
    this.coordinateFrame=requestAnimationFrame(()=>{
      const r=this.host.getBoundingClientRect();if(!r.width||!r.height)return;
      this.callbacks.coordinate({x:this.view.xMin+(clientX-r.left)/r.width*(this.view.xMax-this.view.xMin),y:this.view.yMax-(clientY-r.top)/r.height*(this.view.yMax-this.view.yMin)});
      this.callbacks.curveHover?.(buttons||this.pointerDownAt?.dragged?null:this.findCurve(clientX,clientY));
    });
  };
  private pointerLeave=():void=>{cancelAnimationFrame(this.coordinateFrame);this.pointerDownAt=null;this.callbacks.coordinate(null);this.callbacks.curveHover?.(null);};
  private findCurve(clientX:number,clientY:number):CurveHit|null{
    const rect=this.host.getBoundingClientRect();
    return hitCurve(this.hitCurves.values(),this.view,rect.width,rect.height,clientX-rect.left,clientY-rect.top);
  }
  private pointerDown=(event:PointerEvent):void=>{
    if(event.button!==0)return;
    this.pointerDownAt={x:event.clientX,y:event.clientY,id:event.pointerId,dragged:false};
    this.callbacks.curveHover?.(null);
  };
  private pointerUp=(event:PointerEvent):void=>{
    const down=this.pointerDownAt;this.pointerDownAt=null;
    if(!down||down.id!==event.pointerId||down.dragged||Math.hypot(event.clientX-down.x,event.clientY-down.y)>5)return;
    const hit=this.findCurve(event.clientX,event.clientY);
    if(hit)this.callbacks.select(hit.id);
    this.callbacks.curvePick?.(hit);
  };
  private pointerCancel=():void=>{this.pointerDownAt=null;this.callbacks.curveHover?.(null);};
  private keyDown=(event:KeyboardEvent):void=>{if(event.key==='Escape')this.clearPopovers();};
  private clearPopovers():void{this.callbacks.curveHover?.(null);this.callbacks.curvePick?.(null);}
  private setView(view:Viewport2D):void{
    this.syncing=true;
    try{this.board?.setBoundingBox([view.xMin,view.yMax,view.xMax,view.yMin],false);this.view={...view};}
    finally{this.syncing=false;}
  }
  render(frame:RenderFrame):void{
    if(!this.board)return;
    if(this.frame&&frame.scene.revision!==this.frame.scene.revision)this.clearPopovers();
    this.frame=frame;
    if(!sameViewport(frame.scene.viewport2D,this.view))this.setView(frame.scene.viewport2D);
    const board=this.board,visible=new Set<string>(),issues=[...frame.issues];
    const bindings=Object.fromEntries(Object.values(frame.scene.parameters).map(p=>[p.name,p.value]));
    this.hitCurves.clear();
    board.suspendUpdate();
    try{
      for(const object of frame.scene.objects){
        if(!object.visible)continue;
        let curves=this.curves.get(object.id)??[];
        try{
          let sample:SampledCurve;
          if(object.type==='function2d'){
            const fn=frame.functions.get(object.expressionId);
            if(!fn)continue;
            const guide=frame.functionGuides?.find(g=>g.expressionId===object.expressionId);
            sample=sampleFunction(fn,bindings,this.view,this.host.clientWidth,this.host.clientHeight,guide?.info.endpoints.map(p=>p.x));
          }else if(object.type==='parametric2d'){
            const fns=frame.parametrics.get(object.expressionId);
            if(!fns)continue;
            sample=sampleParametricCurve(fns,bindings,object.tMin,object.tMax,this.view,this.host.clientWidth,this.host.clientHeight);
          }else continue;
          visible.add(object.id);
          if(sample.exhausted)issues.push("部分曲线已达到采样上限，请缩小范围或简化公式。");
          while(curves.length>sample.segments.length){board.removeObject(curves.pop()!);}
          sample.segments.forEach((segment,index)=>{
            const xs=segment.map(p=>p.x),ys=segment.map(p=>p.y);
            let curve=curves[index];
            if(!curve){curve=board.create("curve",[xs,ys],{strokeColor:GRAPH_COLORS[object.styleToken%GRAPH_COLORS.length],strokeWidth:2.5,highlightStrokeWidth:4,withLabel:false,fixed:true,doAdvancedPlot:false});curves.push(curve);}
            else{curve.dataX=xs;curve.dataY=ys;}
            curve.setAttribute({strokeWidth:object.id===frame.scene.activeObjectId?3:2.5,dash:['lesson:secant','lesson:taylor'].includes(object.id)?2:['lesson:derivative','lesson:taylor-error'].includes(object.id)?3:0});
            curve.rendNode?.setAttribute("data-expression-id",object.id);
          });
          this.curves.set(object.id,curves);
          if(!object.id.startsWith('lesson:')){
            const fn=object.type==='function2d'?frame.functions.get(object.expressionId):undefined;
            this.hitCurves.set(object.id,{id:object.id,segments:sample.segments,evaluate:fn?(x=>fn(x,bindings)):undefined});
          }
        }catch{
          for(const curve of curves)board.removeObject(curve);curves=[];this.curves.delete(object.id);
          issues.push("有一条曲线暂时无法绘制，请检查公式。");
        }
      }
      for(const [id,curves] of this.curves){if(!visible.has(id)){for(const curve of curves)board.removeObject(curve);this.curves.delete(id);}}
      this.renderFunctionGuides(frame);
      const names=new Set<string>();
      for(const p of frame.points??[]){
        if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<this.view.xMin||p.x>this.view.xMax||p.y<this.view.yMin||p.y>this.view.yMax)continue;names.add(p.name);
        let point=this.points.get(p.name);
        if(!point){point=board.create('point',[p.x,p.y],{name:p.name,fixed:true,size:4,strokeColor:'#203632',fillColor:'#fff',highlight:false});this.points.set(p.name,point);}
        else point.setPosition(JXG.COORDS_BY_USER,[p.x,p.y]);
        point.setAttribute({fillColor:p.open===false?'#203632':'#fff',size:p.open?5:4});
        point.rendNode?.setAttribute('data-lesson-point',p.name);
      }
      for(const [name,point] of this.points)if(!names.has(name)){board.removeObject(point);this.points.delete(name);}
      let polygonCount=0;
      for(const polygon of frame.polygons??[]){
        const vertices=clipPolygon(polygon.vertices,this.view);if(vertices.length<3)continue;
        const closed=[...vertices,vertices[0]],xs=closed.map(p=>p.x),ys=closed.map(p=>p.y);
        const color=polygon.negative?'#b54739':'#25795c';
        const attributes={strokeColor:color,strokeWidth:polygon.kind==='rectangle'?1:0,fillColor:color,fillOpacity:polygon.kind==='rectangle'?0.14:0.10,dash:polygon.negative?2:0};
        let shape=this.polygons[polygonCount];
        if(!shape){shape=board.create('curve',[xs,ys],{...attributes,fixed:true,highlight:false,withLabel:false,doAdvancedPlot:false,layer:2});this.polygons.push(shape);}
        else{shape.dataX=xs;shape.dataY=ys;shape.setAttribute(attributes);}
        shape.rendNode?.setAttribute('data-integral-shape',polygon.kind);polygonCount++;
      }
      while(this.polygons.length>polygonCount)board.removeObject(this.polygons.pop()!);
      let segmentCount=0;
      for(const segment of frame.segments??[]){
        // A two-vertex polygon clips a segment; discard duplicate intersections.
        const vertices=clipPolygon([segment.from,segment.to],this.view),a=vertices[0],b=vertices.find(p=>a&&(p.x!==a.x||p.y!==a.y));
        if(!a||!b)continue;
        const xs=[a.x,b.x],ys=[a.y,b.y],attributes={strokeColor:segment.kind==='tangent'?'#bb4c53':'#586dc5',strokeWidth:2,dash:segment.kind==='projection'?2:0};
        let line=this.segments[segmentCount];
        if(!line){line=board.create('curve',[xs,ys],{...attributes,fixed:true,highlight:false,withLabel:false,doAdvancedPlot:false});this.segments.push(line);}
        else{line.dataX=xs;line.dataY=ys;line.setAttribute(attributes);}
        line.rendNode?.setAttribute('data-newton-segment',segment.kind);line.rendNode?.setAttribute('data-newton-step',String(segment.step));segmentCount++;
      }
      while(this.segments.length>segmentCount)board.removeObject(this.segments.pop()!);
      issues.push(...this.geometry?.render(frame.scene.objects)??[]);
    }finally{board.unsuspendUpdate();}
    this.callbacks.issues([...new Set(issues)]);
  }
  private renderFunctionGuides(frame:RenderFrame):void{
    const board=this.board;if(!board)return;
    const guide=frame.functionGuides?.find(g=>g.expressionId===frame.scene.activeObjectId);
    const endpoints=new Set<string>(),asymptotes=new Set<string>();
    if(guide){
      const color=GRAPH_COLORS[guide.styleToken%GRAPH_COLORS.length];
      guide.info.endpoints.forEach((p,index)=>{
        if(p.x<this.view.xMin||p.x>this.view.xMax||p.y<this.view.yMin||p.y>this.view.yMax)return;
        const id=`${guide.expressionId}:endpoint:${index}`;endpoints.add(id);
        let point=this.endpointPoints.get(id);
        if(!point){
          point=board.create('point',[p.x,p.y],{name:p.label,withLabel:true,fixed:true,size:4,strokeColor:color,fillColor:color,highlight:false,layer:8,label:{offset:[8,-12],fontSize:11}});
          this.endpointPoints.set(id,point);
        }else point.setPosition(JXG.COORDS_BY_USER,[p.x,p.y]);
        point.setAttribute({name:p.label,strokeColor:color,fillColor:color});
        point.rendNode?.setAttribute('data-function-endpoint',id);
        point.rendNode?.setAttribute('aria-label',`实际端点 ${p.label}`);
        point.rendNode?.setAttribute('role','img');
      });
      guide.info.asymptotes.forEach((p,index)=>{
        if(p.y<this.view.yMin||p.y>this.view.yMax)return;
        const id=`${guide.expressionId}:asymptote:${index}`;asymptotes.add(id);
        const xs=[this.view.xMin,this.view.xMax],ys=[p.y,p.y];
        let curve=this.asymptoteCurves.get(id);
        if(!curve){
          curve=board.create('curve',[xs,ys],{strokeColor:'#6b7395',strokeWidth:1.25,dash:2,highlight:false,fixed:true,withLabel:false,curveType:'plot',layer:3});
          this.asymptoteCurves.set(id,curve);
        }else{curve.dataX=xs;curve.dataY=ys;}
        curve.rendNode?.setAttribute('data-function-asymptote',id);
        curve.rendNode?.setAttribute('aria-label',`水平渐近线 ${p.label}`);
        curve.rendNode?.setAttribute('role','img');
      });
    }
    for(const [id,point] of this.endpointPoints)if(!endpoints.has(id)){board.removeObject(point);this.endpointPoints.delete(id);}
    for(const [id,curve] of this.asymptoteCurves)if(!asymptotes.has(id)){board.removeObject(curve);this.asymptoteCurves.delete(id);}
  }
  resize():void{
    if(!this.board||!this.host.clientWidth||!this.host.clientHeight)return;
    this.clearPopovers();
    this.syncing=true;
    try{this.board.resizeContainer(this.host.clientWidth,this.host.clientHeight,true,true);}finally{this.syncing=false;}
    this.setView(this.view);if(this.frame)this.render(this.frame);
  }
  resetView():void{this.callbacks.viewport({...DEFAULT_VIEWPORT});}
  destroy():void{
    cancelAnimationFrame(this.coordinateFrame);cancelAnimationFrame(this.resizeFrame);this.observer?.disconnect();
    this.host.removeEventListener("pointermove",this.pointerMove);this.host.removeEventListener("pointerleave",this.pointerLeave);
    this.host.removeEventListener("pointerdown",this.pointerDown);this.host.removeEventListener("pointerup",this.pointerUp);
    this.host.removeEventListener("pointercancel",this.pointerCancel);this.host.removeEventListener("keydown",this.keyDown);
    this.hitCurves.clear();this.pointerDownAt=null;
    this.geometry?.clear();this.geometry=null;
    if(this.board)JXG.JSXGraph.freeBoard(this.board);
    this.board=null;this.frame=null;this.curves.clear();this.points.clear();this.endpointPoints.clear();this.asymptoteCurves.clear();this.polygons=[];this.segments=[];
  }
}
