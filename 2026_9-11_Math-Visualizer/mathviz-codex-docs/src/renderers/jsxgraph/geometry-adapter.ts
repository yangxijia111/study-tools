import JXG from 'jsxgraph';
import type {Board,Point,Line,Circle} from 'jsxgraph';
import type {MathObject} from '@/domain/math-object';
import {pointDistance,GEOMETRY_LIMITS} from '@/domain/geometry';
import {GRAPH_COLORS} from '@/lib/graph-theme';
export class GeometryAdapter {
 private points=new Map<string,{point:Point;drag:()=>void}>();
 private lines=new Map<string,{line:Line;key:string}>();
 private circles=new Map<string,Circle>();
 private syncing=false;
 constructor(private board:Board,private move:(id:string,x:number,y:number)=>void){}
 render(objects:MathObject[]):string[]{
  const issues:string[]=[],points=objects.filter(o=>o.type==='point2d'),byId=new Map(points.map(p=>[p.id,p]));
  const lines=objects.filter(o=>o.type==='line2d').filter(l=>{
   const a=byId.get(l.startId),b=byId.get(l.endId);if(!l.visible||!a?.visible||!b?.visible)return false;
   if(pointDistance(a,b)<1e-8){issues.push('有一条线的端点重合或距离过近，暂时隐藏该线。');return false;}return true;
  });
  const circles=objects.filter(o=>o.type==='circle2d').filter(c=>{const a=byId.get(c.centerId),b=byId.get(c.throughId);if(!c.visible||!a?.visible||!b?.visible)return false;if(pointDistance(a,b)<1e-8){issues.push('圆的半径过小，暂时隐藏该圆。');return false;}return true;});
  this.syncing=true;
  try{
   for(const [id,circle] of this.circles)if(!circles.some(c=>c.id===id)){this.board.removeObject(circle);this.circles.delete(id);}
   for(const [id,entry] of this.lines)if(!lines.some(l=>l.id===id)){this.board.removeObject(entry.line);this.lines.delete(id);}
   for(const [id,entry] of this.points)if(!byId.has(id)){entry.point.off('drag',entry.drag);this.board.removeObject(entry.point);this.points.delete(id);}
   for(const p of points)try{
    let entry=this.points.get(p.id);
    if(!entry){
     const point=this.board.create('point',[p.x,p.y],{name:p.name,fixed:false,size:5,strokeColor:GRAPH_COLORS[p.styleToken],fillColor:'#fff',snapToGrid:false});
     const drag=():void=>{if(this.syncing)return;const x=point.X(),y=point.Y();if(!Number.isFinite(x)||!Number.isFinite(y))return;const bound=(n:number):number=>Number(Math.max(-GEOMETRY_LIMITS.coordinate,Math.min(GEOMETRY_LIMITS.coordinate,n)).toFixed(6));this.move(p.id,bound(x),bound(y));};
     point.on('drag',drag);entry={point,drag};this.points.set(p.id,entry);
    }
    if(entry.point.X()!==p.x||entry.point.Y()!==p.y)entry.point.setPosition(JXG.COORDS_BY_USER,[p.x,p.y]);
    entry.point.setAttribute({visible:p.visible});entry.point.rendNode?.setAttribute('data-geometry-point',p.id);
   }catch{issues.push('有一个几何点暂时无法绘制。');}
   for(const l of lines)try{
    const a=this.points.get(l.startId)?.point,b=this.points.get(l.endId)?.point;if(!a||!b)continue;
    const key=[l.startId,l.endId,l.kind].join(':');let entry=this.lines.get(l.id);
    if(entry&&entry.key!==key){this.board.removeObject(entry.line);this.lines.delete(l.id);entry=undefined;}
    if(!entry){const line=this.board.create('line',[a,b],{straightFirst:l.kind==='line',straightLast:l.kind==='line'||l.kind==='ray',lastArrow:l.kind==='ray'||l.kind==='vector',fixed:true,strokeColor:GRAPH_COLORS[l.styleToken],strokeWidth:2.5,highlight:false});entry={line,key};this.lines.set(l.id,entry);}
    entry.line.rendNode?.setAttribute('data-geometry-line',l.id);entry.line.rendNode?.setAttribute('data-geometry-kind',l.kind);
   }catch{issues.push('有一个线对象暂时无法绘制。');}
   for(const c of circles)try{let circle=this.circles.get(c.id);const a=this.points.get(c.centerId)?.point,b=this.points.get(c.throughId)?.point;if(!a||!b)continue;if(!circle){circle=this.board.create('circle',[a,b],{fixed:true,strokeColor:GRAPH_COLORS[c.styleToken],strokeWidth:2,fillOpacity:0,highlight:false});this.circles.set(c.id,circle);}circle.rendNode?.setAttribute('data-geometry-circle',c.id);}catch{issues.push('有一个圆暂时无法绘制。');}
  }finally{this.syncing=false;}
  return issues;
 }
 clear():void{
  for(const circle of this.circles.values())this.board.removeObject(circle);this.circles.clear();
  for(const entry of this.lines.values())this.board.removeObject(entry.line);this.lines.clear();
  for(const entry of this.points.values()){entry.point.off('drag',entry.drag);this.board.removeObject(entry.point);}this.points.clear();
 }
}
