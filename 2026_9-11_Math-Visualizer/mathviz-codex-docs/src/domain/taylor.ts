export const MAX_TAYLOR_ORDER=6;
export interface TaylorLesson {enabled:boolean;center:number;order:number;offset:number;errorCurve:boolean}
export const DEFAULT_TAYLOR:TaylorLesson={enabled:false,center:0,order:3,offset:0.5,errorCurve:false};
export function validTaylor(s:TaylorLesson):boolean {
 return typeof s.enabled==='boolean'&&typeof s.errorCurve==='boolean'&&Number.isFinite(s.center)&&Math.abs(s.center)<=10000&&Number.isFinite(s.offset)&&Math.abs(s.offset)<=10&&Number.isInteger(s.order)&&s.order>=0&&s.order<=MAX_TAYLOR_ORDER;
}
