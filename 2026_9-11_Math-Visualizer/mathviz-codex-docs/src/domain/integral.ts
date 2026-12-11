export type RiemannMethod='left'|'right'|'midpoint';
export interface IntegralLesson {enabled:boolean;a:number;b:number;n:number;method:RiemannMethod;rectangles:boolean;area:boolean}
export const MAX_RIEMANN_PARTITIONS=200;
export const DEFAULT_INTEGRAL:IntegralLesson={enabled:false,a:0,b:2,n:8,method:'midpoint',rectangles:true,area:true};
export function validIntegral(s:IntegralLesson):boolean {
 return [s.a,s.b].every(v=>Number.isFinite(v)&&Math.abs(v)<=10000)&&Number.isInteger(s.n)&&s.n>=1&&s.n<=MAX_RIEMANN_PARTITIONS&&['left','right','midpoint'].includes(s.method)&&[s.enabled,s.rectangles,s.area].every(v=>typeof v==='boolean');
}
export interface IntegralPolygon {kind:'area'|'rectangle';negative:boolean;vertices:{x:number;y:number}[]}
