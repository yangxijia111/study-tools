export interface LimitLesson {enabled:boolean;c:number;h:number}
export const DEFAULT_LIMIT:LimitLesson={enabled:false,c:0,h:0.1};
export function validLimit(s:LimitLesson):boolean{return typeof s.enabled==='boolean'&&Number.isFinite(s.c)&&Math.abs(s.c)<=10000&&Number.isFinite(s.h)&&s.h>=1e-6&&s.h<=1;}
