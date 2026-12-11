// @vitest-environment node
import {expect,it} from 'vitest';
import {parseExpression} from './parser';
import {compileNumericFunction} from './compiler';
import {sampleFunction} from './sampling';
import {DEFAULT_VIEWPORT} from '@/domain/scene';
it.each([
 ['simple',String.raw`\sin(x)`],
 ['medium',String.raw`\frac{\sin(a x)}{1+x^2}`],
 ['discontinuous',String.raw`\tan(x)+\frac{1}{x-b}`],
])('编译后采样性能冒烟 %s',(name,latex)=>{
 const parsed=parseExpression(latex);if(!parsed.ok)throw new Error(parsed.error.message);
 const compiled=compileNumericFunction(parsed.value.mathJson);if(!compiled.ok)throw new Error(compiled.error.message);
 const times:number[]=[];
 for(let i=0;i<60;i++){
  const start=performance.now();const result=sampleFunction(compiled.value,{a:2+i/100,b:0.137},DEFAULT_VIEWPORT);
  if(i>=10)times.push(performance.now()-start);
  expect(result.evaluations).toBeLessThanOrEqual(5000);expect(result.segments.length).toBeGreaterThan(0);
 }
 times.sort((a,b)=>a-b);const p95=times[Math.ceil(times.length*0.95)-1];
 console.info(`Sampling ${name}: P95 ${p95.toFixed(2)} ms (50 measured, 10 warmup)`);
 // A generous smoke limit detects a major regression; this excludes browser paint and input debounce.
 expect(p95).toBeLessThan(300);
});
