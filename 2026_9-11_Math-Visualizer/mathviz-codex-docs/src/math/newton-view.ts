import {isValidViewport,type Viewport2D} from '@/domain/scene';
import type {NewtonResult} from './newton';
export function newtonViewport(result:NewtonResult):Viewport2D|null {
 const points=result.steps.flatMap(s=>[{x:s.x,y:0},{x:s.x,y:s.fx},{x:s.next,y:0}]).filter(p=>[p.x,p.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e6));
 if(!points.length)return null;
 const xs=points.map(p=>p.x),ys=points.map(p=>p.y),left=Math.min(...xs),right=Math.max(...xs),bottom=Math.min(...ys),top=Math.max(...ys);
 const dx=Math.max(0.2,right-left)*0.2,dy=Math.max(0.2,top-bottom)*0.2;
 const view={xMin:Math.max(-1e6,left-dx),xMax:Math.min(1e6,right+dx),yMin:Math.max(-1e6,bottom-dy),yMax:Math.min(1e6,top+dy)};
 return isValidViewport(view)?view:null;
}
