export interface DerivativeLesson {enabled:boolean;x0:number;dx:number;secant:boolean;tangent:boolean;curve:boolean}
export const DEFAULT_DERIVATIVE:DerivativeLesson={enabled:false,x0:1,dx:1,secant:true,tangent:true,curve:false};
export function validDerivative(s:DerivativeLesson):boolean {
 return ['enabled','secant','tangent','curve'].every(k=>typeof s[k as keyof DerivativeLesson]==='boolean')&&Number.isFinite(s.x0)&&Math.abs(s.x0)<=10000&&Number.isFinite(s.dx)&&Math.abs(s.dx)>=1e-6&&Math.abs(s.dx)<=10;
}
