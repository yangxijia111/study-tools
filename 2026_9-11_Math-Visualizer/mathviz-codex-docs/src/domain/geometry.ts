export const GEOMETRY_LIMITS={points:20,lines:40,circles:20,coordinate:10000} as const;
export type LineKind='line'|'segment'|'ray'|'vector';
export interface Point2DObject {id:string;type:'point2d';name:string;x:number;y:number;visible:boolean;styleToken:number}
export interface Line2DObject {id:string;type:'line2d';kind:LineKind;startId:string;endId:string;visible:boolean;styleToken:number}
export interface Circle2DObject {id:string;type:'circle2d';centerId:string;throughId:string;visible:boolean;styleToken:number}
export interface GeometryState {enabled:boolean;points:Point2DObject[];lines:Line2DObject[];circles:Circle2DObject[]}
export function createGeometry():GeometryState {return {enabled:false,circles:[],points:[{id:'geo-p1',type:'point2d',name:'P1',x:-2,y:1,visible:true,styleToken:0},{id:'geo-p2',type:'point2d',name:'P2',x:2,y:3,visible:true,styleToken:1}],lines:[{id:'geo-l1',type:'line2d',kind:'segment',startId:'geo-p1',endId:'geo-p2',visible:true,styleToken:2}]};}
export function validCoordinate(n:unknown):n is number{return typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=GEOMETRY_LIMITS.coordinate;}
export function pointDistance(a:Pick<Point2DObject,'x'|'y'>,b:Pick<Point2DObject,'x'|'y'>):number{return Math.hypot(a.x-b.x,a.y-b.y);}
export function parseGeometry(value:unknown):GeometryState|null {
 if(!value||typeof value!=='object')return null;
 const s=value as Partial<GeometryState>;
 if(typeof s.enabled!=='boolean'||!Array.isArray(s.points)||!Array.isArray(s.lines)||s.points.length>GEOMETRY_LIMITS.points||s.lines.length>GEOMETRY_LIMITS.lines)return null;
 if(s.circles!==undefined&&(!Array.isArray(s.circles)||s.circles.length>GEOMETRY_LIMITS.circles))return null;
 const ids=new Set<string>(),names=new Set<string>();
 const base=(o:{id?:unknown;visible?:unknown;styleToken?:unknown}):boolean=>typeof o.id==='string'&&/^geo-[a-zA-Z0-9-]{1,60}$/.test(o.id)&&!ids.has(o.id)&&typeof o.visible==='boolean'&&Number.isInteger(o.styleToken)&&Number(o.styleToken)>=0&&Number(o.styleToken)<6;
 const points:Point2DObject[]=[],lines:Line2DObject[]=[];
 for(const p of s.points){if(!p||!base(p)||p.type!=='point2d'||!/^P([1-9]|1[0-9]|20)$/.test(p.name)||names.has(p.name)||!validCoordinate(p.x)||!validCoordinate(p.y))return null;ids.add(p.id);names.add(p.name);points.push({id:p.id,type:'point2d',name:p.name,x:p.x,y:p.y,visible:p.visible,styleToken:p.styleToken});}
 const pointIds=new Set(points.map(p=>p.id));
 for(const l of s.lines){if(!l||!base(l)||l.type!=='line2d'||!['line','segment','ray','vector'].includes(l.kind)||l.startId===l.endId||!pointIds.has(l.startId)||!pointIds.has(l.endId))return null;ids.add(l.id);lines.push({id:l.id,type:'line2d',kind:l.kind,startId:l.startId,endId:l.endId,visible:l.visible,styleToken:l.styleToken});}
 const circles:Circle2DObject[]=[];
 for(const c of s.circles??[]){if(!c||!base(c)||c.type!=='circle2d'||c.centerId===c.throughId||!pointIds.has(c.centerId)||!pointIds.has(c.throughId))return null;ids.add(c.id);circles.push({id:c.id,type:'circle2d',centerId:c.centerId,throughId:c.throughId,visible:c.visible,styleToken:c.styleToken});}
 return {enabled:s.enabled,points,lines,circles};
}
