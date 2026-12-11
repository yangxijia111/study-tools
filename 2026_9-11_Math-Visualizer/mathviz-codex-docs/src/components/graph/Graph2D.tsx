"use client";
import { useEffect,useLayoutEffect,useMemo,useRef,useState } from "react";
import { convertLatexToAsciiMath } from "mathlive/ssr";
import { useLab,useLabStore } from "@/stores/LabProvider";
import { SceneCompiler } from "@/math/scene-frame";
import { DEFAULT_VIEWPORT,isValidViewport } from "@/domain/scene";
import { getInverseTrigGraphInfo } from "@/math/inverse-trig-graph";
import type { BoardAdapter } from "@/renderers/jsxgraph/board-adapter";
import type { CurveHit } from "@/renderers/jsxgraph/curve-hit";

function CurvePopover({hit,latex,coordinate}:{hit:CurveHit;latex:string|null;coordinate:boolean}):React.JSX.Element{
  const node=useRef<HTMLDivElement>(null);
  const [position,setPosition]=useState({left:hit.pointerX,top:hit.pointerY});
  useLayoutEffect(()=>{
    const popover=node.current,parent=popover?.parentElement;if(!popover||!parent)return;
    const place=():void=>{
      const width=popover.offsetWidth,height=popover.offsetHeight;
      const x=coordinate?hit.pointerX:hit.screenX,y=coordinate?hit.pointerY:hit.screenY;
      const next={left:Math.max(8,Math.min(parent.clientWidth-width-8,x-width/2)),top:Math.max(8,Math.min(parent.clientHeight-height-8,y-height-12))};
      setPosition(previous=>previous.left===next.left&&previous.top===next.top?previous:next);
    };
    place();const observer=new ResizeObserver(place);observer.observe(popover);observer.observe(parent);
    return ()=>observer.disconnect();
  },[hit,latex,coordinate]);
  const format=(value:number):string=>Number(value.toPrecision(6)).toString();
  return <div ref={node} className="graph-curve-popover" style={position} role="tooltip">
    {latex&&<div className="graph-curve-expression" data-expression-id={hit.id} aria-label="曲线表达式">{latex}</div>}
    {coordinate&&<div className="graph-curve-coordinate" data-expression-id={hit.id} data-x={hit.x} data-y={hit.y} aria-label="曲线上的点坐标">x ≈ {format(hit.x)}　y ≈ {format(hit.y)}</div>}
  </div>;
}

export function Graph2D():React.JSX.Element{
  const store=useLabStore(),host=useRef<HTMLDivElement>(null);
  const [point,setPoint]=useState<{x:number;y:number}|null>(null),[issues,setIssues]=useState<string[]>([]),[failed,setFailed]=useState(false),[ready,setReady]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [hover,setHover]=useState<CurveHit|null>(null),[picked,setPicked]=useState<CurveHit|null>(null);
  const viewport=useLab(s=>s.viewport),activeId=useLab(s=>s.activeId),draft=useLab(s=>s.draft);
  const hasGraph=useLab(s=>s.expressions.some(e=>e.mathJson!==null&&e.visible)||(s.geometry.enabled&&s.geometry.points.some(p=>p.visible)));
  const activeMathJson=useLab(s=>s.expressions.find(e=>e.id===s.activeId&&e.visible)?.mathJson??null);
  const graphInfo=getInverseTrigGraphInfo(activeMathJson);
  const expressions=useLab(s=>s.expressions);
  const shown=hover??picked;
  const clicked=shown&&picked?.id===shown.id?expressions.find(e=>e.id===shown.id&&e.visible):null;
  const selectedLatex=clicked?.normalizedLatex??clicked?.lastValidLatex??null,selectedKind=clicked?.kind;
  const selectedFormula=useMemo(()=>{
    if(selectedLatex===null)return null;
    const text=convertLatexToAsciiMath(selectedLatex);
    return selectedKind==="explicit-function"&&!text.includes("=")?"y = "+text:text;
  },[selectedLatex,selectedKind]);
  useEffect(()=>{
    let disposed=false,adapter:BoardAdapter|undefined,raf=0,unsubscribe=()=>{};
    const compiler=new SceneCompiler();
    const schedule=():void=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{if(!disposed)adapter?.render(compiler.build(store.getState()));});};
    import("@/renderers/jsxgraph/board-adapter").then(({BoardAdapter})=>{
      if(disposed||!host.current)return;
      adapter=new BoardAdapter(host.current,{viewport:v=>store.getState().viewportTo(v),coordinate:setPoint,select:id=>store.getState().activate(id),issues:setIssues,curveHover:setHover,curvePick:setPicked,geometryMove:(id,x,y)=>{store.getState().geometryMove(id,x,y);}});
      adapter.mount();setReady(true);setFailed(false);schedule();
      unsubscribe=store.subscribe((next,previous)=>{if(next.revision!==previous.revision||next.activeId!==previous.activeId)schedule();});
    }).catch(()=>{adapter?.destroy();if(!disposed){setFailed(true);setReady(false);}});
    return ()=>{disposed=true;unsubscribe();cancelAnimationFrame(raf);adapter?.destroy();compiler.clear();};
  },[store,attempt]);
  const zoom=(factor:number):void=>{
    const v=store.getState().viewport,cx=(v.xMin+v.xMax)/2,cy=(v.yMin+v.yMax)/2;
    const dx=(v.xMax-v.xMin)*factor/2,dy=(v.yMax-v.yMin)*factor/2;
    const next={xMin:cx-dx,xMax:cx+dx,yMin:cy-dy,yMax:cy+dy};if(isValidViewport(next))store.getState().viewportTo(next);
  };
  return <section className="graph-panel" aria-label="二维函数图像"><div className="graph-toolbar"><h2>二维函数图像</h2><div><button aria-label="放大图像" onClick={()=>zoom(0.8)}>＋</button><button aria-label="缩小图像" onClick={()=>zoom(1.25)}>−</button>{graphInfo&&<button aria-label="适合当前函数视图" title="切换到便于观察当前函数的范围" onClick={()=>store.getState().viewportTo({...graphInfo.viewport})}>适合函数</button>}<button onClick={()=>store.getState().viewportTo({...DEFAULT_VIEWPORT})}>重置视图</button></div></div>
    {graphInfo&&<p className="graph-function-note" role="note" aria-label="当前函数的端点与渐近线">{graphInfo.description}</p>}
    <div className="graph-stage"><div ref={host} className="graph-board" role="application" aria-label="函数坐标系，方向键平移，加减键缩放" tabIndex={0} onDoubleClick={()=>store.getState().viewportTo({...DEFAULT_VIEWPORT})} onKeyDown={e=>{
      const v=store.getState().viewport,dx=(v.xMax-v.xMin)*0.1,dy=(v.yMax-v.yMin)*0.1;
      if(e.key==="+"||e.key==="="){e.preventDefault();zoom(0.8);return;}
      if(e.key==="-"){e.preventDefault();zoom(1.25);return;}
      if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key))return;e.preventDefault();
      const x=e.key==="ArrowLeft"?-dx:e.key==="ArrowRight"?dx:0,y=e.key==="ArrowUp"?dy:e.key==="ArrowDown"?-dy:0;
      store.getState().viewportTo({xMin:v.xMin+x,xMax:v.xMax+x,yMin:v.yMin+y,yMax:v.yMax+y});
    }}/>
    {shown&&<CurvePopover hit={shown} latex={selectedFormula} coordinate={Boolean(hover)}/>}
    {!ready&&!failed&&<p className="graph-overlay" role="status">正在加载坐标系…</p>}
    {failed&&<div className="graph-overlay" role="alert">绘图组件加载失败。<button onClick={()=>setAttempt(attempt+1)}>重新加载</button></div>}
    {ready&&!hasGraph&&<div className="graph-empty"><span className="empty-symbol" aria-hidden="true">∿</span><p>输入函数，即刻看到图像</p><small>在左侧写下公式，或从一个经典函数开始</small><div className="examples">{[["x²","x^2"],["sin(x)",String.raw`\sin(x)`],["a sin(x)",String.raw`a\sin(x)`],["参数曲线",String.raw`x=t^2+1,y=4t-t^2`]].map(([label,latex])=><button key={label} disabled={!activeId} onClick={()=>{if(activeId)draft(activeId,latex);}}>{label}</button>)}</div></div>}
    </div><div className="graph-readout"><output aria-label="指针坐标">{point?`x = ${point.x.toFixed(3)}　y = ${point.y.toFixed(3)}`:"移动指针读取坐标"}</output><span>滚轮缩放 · 拖动平移 · 双击复位</span></div>
    <output className="viewport-readout" aria-label="当前视口" data-x-min={viewport.xMin} data-x-max={viewport.xMax}>x: [{viewport.xMin.toFixed(2)}, {viewport.xMax.toFixed(2)}]　y: [{viewport.yMin.toFixed(2)}, {viewport.yMax.toFixed(2)}]</output>
    {issues.map(message=><p className="graph-issue" role="status" key={message}>{message}</p>)}
  </section>;
}
