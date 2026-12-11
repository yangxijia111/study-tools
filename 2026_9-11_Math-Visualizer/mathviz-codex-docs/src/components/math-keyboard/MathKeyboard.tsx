"use client";
import { useState,useEffect,useRef } from "react";
import { useLab } from "@/stores/LabProvider";
import { useRegistry } from "@/components/math-input/registry";
import { GROUPS,KEYS,type KeyboardGroup } from "./key-definitions";
export function MathKeyboard():React.JSX.Element|null {
  const [group,setGroup]=useState<KeyboardGroup>("基础"),[open,setOpen]=useState(false);
  const panel=useRef<HTMLElement>(null),anchor=useRef<string|null>(null),moved=useRef(false),drag=useRef<{x:number;y:number;left:number;top:number}|null>(null);
  const [position,setPosition]=useState({left:8,top:8});
  const activeId=useLab(s=>s.activeId),draft=useLab(s=>s.draft),registry=useRegistry();
  useEffect(()=>{
    const place=():void=>{if(moved.current)return;const field=anchor.current?registry.get(anchor.current):null;if(!field)return;const r=field.getBoundingClientRect();setPosition({left:Math.max(8,Math.min(r.left,window.innerWidth-Math.min(520,window.innerWidth-16)-8)),top:Math.max(8,Math.min(r.bottom+8,window.innerHeight-120))});};
    const show=(e:Event):void=>{
      anchor.current=(e as CustomEvent<string>).detail;
      // Keep room below the focused formula for the keyboard, including on short screens.
      const field=anchor.current?registry.get(anchor.current):null;
      if(field&&field.getBoundingClientRect().bottom>window.innerHeight-340)field.scrollIntoView({block:'center',behavior:'instant'});
      moved.current=false;setOpen(true);place();
    };
    const resize=():void=>{moved.current=false;place();};
    window.addEventListener('mathviz-keyboard-open',show);window.addEventListener('resize',resize);window.addEventListener('scroll',place,true);
    return ()=>{window.removeEventListener('mathviz-keyboard-open',show);window.removeEventListener('resize',resize);window.removeEventListener('scroll',place,true);};
  },[registry]);
  const insert=(latex:string):void=>{if(!activeId)return;const mf=registry.get(activeId);if(!mf)return;mf.focus();mf.insert(latex,{selectionMode:"placeholder"});draft(activeId,mf.value);};
  if(!open||!activeId)return null;
  return <section ref={panel} style={{left:position.left,top:position.top,maxHeight:`calc(100dvh - ${position.top+8}px)`}} className="math-keyboard floating-keyboard" aria-label="数学键盘"><div className="keyboard-heading"><button className="keyboard-drag" aria-label="拖动数学键盘" onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);moved.current=true;drag.current={x:e.clientX,y:e.clientY,...position};}} onPointerMove={e=>{const d=drag.current;if(!d)return;setPosition({left:Math.max(8,Math.min(window.innerWidth-(panel.current?.offsetWidth??300)-8,d.left+e.clientX-d.x)),top:Math.max(8,Math.min(window.innerHeight-60,d.top+e.clientY-d.y))});}} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>⠿ 专用数学键盘</button><button aria-label="关闭数学键盘" onPointerDown={e=>e.preventDefault()} onClick={()=>setOpen(false)}>关闭</button></div>
    {open && <div id="keyboard-body"><div className="keyboard-tabs" role="tablist" aria-label="数学符号分类">{GROUPS.map((g,i)=><button key={g} id={"tab-"+g} role="tab" aria-selected={group===g} aria-controls="key-panel" tabIndex={group===g?0:-1} onPointerDown={e=>e.preventDefault()} onClick={()=>setGroup(g)} onKeyDown={e=>{if(e.key!=="ArrowRight" && e.key!=="ArrowLeft")return;e.preventDefault();const next=GROUPS[(i+(e.key==="ArrowRight"?1:GROUPS.length-1))%GROUPS.length];setGroup(next);document.getElementById("tab-"+next)?.focus();}}>{g}</button>)}</div>
    <div className="key-grid" id="key-panel" role="tabpanel" aria-labelledby={"tab-"+group}>{KEYS.filter(k=>k.group===group).map(k=><button key={k.id} aria-label={k.ariaLabel} disabled={!activeId} onPointerDown={e=>e.preventDefault()} onClick={()=>insert(k.latex)}>{k.label}</button>)}<button aria-label="退格" disabled={!activeId} onPointerDown={e=>e.preventDefault()} onClick={()=>{if(!activeId)return;const mf=registry.get(activeId);mf?.focus();mf?.executeCommand("deleteBackward");if(mf)draft(activeId,mf.value);}}>⌫</button></div>
    <p className="helper">可直接使用物理键盘输入，拖动标题可移动面板。关闭后点击公式框可重新打开。</p></div>}
  </section>;
}

