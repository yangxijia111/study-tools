import type {GeometryState,Line2DObject} from '@/domain/geometry';
export interface XY {x:number;y:number}
export interface LineMeasurement {status:string;points:XY[];angle:number|null;slopeA:number|null;slopeB:number|null}
const cross=(a:XY,b:XY):number=>a.x*b.y-a.y*b.x;
const sub=(a:XY,b:XY):XY=>({x:a.x-b.x,y:a.y-b.y});
const contains=(l:Line2DObject,t:number):boolean=>l.kind==='line'||(t>=-1e-10&&(l.kind==='ray'||t<=1+1e-10));
export function measureLines(g:GeometryState,aId:string,bId:string):LineMeasurement {
 const empty=(status:string):LineMeasurement=>({status,points:[],angle:null,slopeA:null,slopeB:null});
 const a=g.lines.find(l=>l.id===aId),b=g.lines.find(l=>l.id===bId);if(!a||!b||a.id===b.id)return empty('请选择两个不同的线类对象。');
 const p=g.points.find(p=>p.id===a.startId),q=g.points.find(p=>p.id===a.endId),r=g.points.find(p=>p.id===b.startId),s=g.points.find(p=>p.id===b.endId);
 if(!a.visible||!b.visible||!p?.visible||!q?.visible||!r?.visible||!s?.visible)return empty('对象或端点已隐藏。');
 const u=sub(q,p),v=sub(s,r),lu=Math.hypot(u.x,u.y),lv=Math.hypot(v.x,v.y);if(lu<1e-8||lv<1e-8)return empty('端点重合，方向不可定义。');
 const result:LineMeasurement={status:'',points:[],angle:Math.atan2(Math.abs(cross(u,v)),u.x*v.x+u.y*v.y)*180/Math.PI,slopeA:u.x===0?null:u.y/u.x,slopeB:v.x===0?null:v.y/v.x};
 const d=cross(u,v),w=sub(r,p);
 if(Math.abs(d)<=1e-12*lu*lv){result.status=Math.abs(cross(w,u))<=1e-10*lu*Math.max(1,Math.hypot(w.x,w.y))?'共线：可能重叠，本阶段不生成交点。':'平行或近似平行，无可靠的唯一交点。';return result;}
 const t=cross(w,v)/d,k=cross(w,u)/d;
 if(!contains(a,t)||!contains(b,k)){result.status='延长线相交，但交点不在所选对象范围内。';return result;}
 const point={x:p.x+t*u.x,y:p.y+t*u.y};if(!Number.isFinite(point.x)||!Number.isFinite(point.y)||Math.max(Math.abs(point.x),Math.abs(point.y))>1e6){result.status='交点超出可显示数值范围。';return result;}
 result.points=[point];result.status='找到 1 个数值交点。';return result;
}

/** Intersections are derived, finite readouts; circle cases do not define a global slope or angle. */
export function measureGeometry(g:GeometryState,aId:string,bId:string):LineMeasurement {
 const result=(status:string,points:XY[]=[]):LineMeasurement=>({status,points,angle:null,slopeA:null,slopeB:null});
 const a=[...g.lines,...g.circles].find(o=>o.id===aId),b=[...g.lines,...g.circles].find(o=>o.id===bId);
 if(!a||!b||a.id===b.id)return result('请选择两个不同的几何对象。');
 if(a.type==='line2d'&&b.type==='line2d')return measureLines(g,aId,bId);
 const endpoints=(o:typeof a):[XY,XY]|null=>{const p=g.points.find(p=>p.id===(o.type==='line2d'?o.startId:o.centerId)),q=g.points.find(p=>p.id===(o.type==='line2d'?o.endId:o.throughId));return o.visible&&p?.visible&&q?.visible?[p,q]:null;};
 const aa=endpoints(a),bb=endpoints(b);if(!aa||!bb)return result('对象或端点已隐藏。');
 const length=(p:XY,q:XY):number=>Math.hypot(p.x-q.x,p.y-q.y);
 const ra=length(...aa),rb=length(...bb);if(ra<1e-8||rb<1e-8)return result('端点重合或半径过小，无法计算交点。');
 const finish=(points:XY[]):LineMeasurement=>{const valid=points.filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.max(Math.abs(p.x),Math.abs(p.y))<=1e6);return result(valid.length?`找到 ${valid.length} 个数值交点。`:'所选对象范围内无交点。',valid);};
 if(a.type==='circle2d'&&b.type==='circle2d'){
  const p=aa[0],q=bb[0],d=length(p,q),tol=1e-10*Math.max(ra,rb,d);
  if(d<=tol)return result(Math.abs(ra-rb)<=tol?'两圆重合，交点不唯一。':'同心圆无交点。');
  if(d>ra+rb+tol||d<Math.abs(ra-rb)-tol)return result('两圆相离或内含，无交点。');
  const x=(d*d+(ra-rb)*(ra+rb))/(2*d),h2=ra*ra-x*x,threshold=1e-10*Math.max(ra*ra,rb*rb,d*d);
  if(h2 < -threshold)return result('两圆无交点。');
  const ux=(q.x-p.x)/d,uy=(q.y-p.y)/d,center={x:p.x+x*ux,y:p.y+x*uy};
  if(Math.abs(h2)<=threshold)return finish([center]);
  const h=Math.sqrt(h2);return finish([{x:center.x-h*uy,y:center.y+h*ux},{x:center.x+h*uy,y:center.y-h*ux}]);
 }
 const line=a.type==='line2d'?a:b as Line2DObject,ends=a.type==='line2d'?aa:bb,circle=a.type==='circle2d'?aa:bb,radius=a.type==='circle2d'?ra:rb;
 const [p,q]=ends,c=circle[0],len=length(p,q),ux=(q.x-p.x)/len,uy=(q.y-p.y)/len,projection=(c.x-p.x)*ux+(c.y-p.y)*uy;
 const perpendicular=(c.x-p.x)*uy-(c.y-p.y)*ux,h2=radius*radius-perpendicular*perpendicular,tol=1e-10*radius*radius;
 if(h2 < -tol)return result('线与圆相离，无交点。');
 const h=Math.abs(h2)<=tol?0:Math.sqrt(h2),distances=h===0?[projection]:[projection-h,projection+h];
 return finish(distances.filter(t=>contains(line,t/len)).map(t=>({x:p.x+t*ux,y:p.y+t*uy})));
}
