export const MAX_NEWTON_STEPS=20;
export interface NewtonLesson {enabled:boolean;initial:number;iterations:number;path:boolean}
export const DEFAULT_NEWTON:NewtonLesson={enabled:false,initial:1.5,iterations:6,path:true};
export function validNewton(s:NewtonLesson):boolean{return typeof s.enabled==='boolean'&&typeof s.path==='boolean'&&Number.isFinite(s.initial)&&Math.abs(s.initial)<=10000&&Number.isInteger(s.iterations)&&s.iterations>=1&&s.iterations<=MAX_NEWTON_STEPS;}
export interface NewtonPathSegment {kind:'tangent'|'projection';step:number;from:{x:number;y:number};to:{x:number;y:number}}
