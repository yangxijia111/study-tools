import type {Viewport2D} from '@/domain/scene';
type Point={x:number;y:number};
export function clipPolygon(input:Point[],v:Viewport2D):Point[] {
 if(input.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))return [];
 let points=input;
 for(const [axis,bound,sign] of [['x',v.xMin,1],['x',v.xMax,-1],['y',v.yMin,1],['y',v.yMax,-1]] as const){
  const out:Point[]=[];
  for(let i=0;i<points.length;i++){
   const a=points[i],b=points[(i+1)%points.length],insideA=(a[axis]-bound)*sign>=0,insideB=(b[axis]-bound)*sign>=0;
   if(insideA)out.push(a);
   if(insideA!==insideB){
    // Scale before subtraction to avoid overflow with extreme finite ordinates.
    const scale=Math.max(1,Math.abs(a[axis]),Math.abs(b[axis]),Math.abs(bound));
    const t=(bound/scale-a[axis]/scale)/(b[axis]/scale-a[axis]/scale);
    const other=axis==='x'?'y':'x';out.push({[axis]:bound,[other]:a[other]*(1-t)+b[other]*t} as Point);
   }
  }points=out;
 }
 return points.filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y));
}
