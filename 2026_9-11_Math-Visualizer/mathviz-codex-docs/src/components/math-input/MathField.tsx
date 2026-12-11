"use client";
import { useEffect,useRef,useState } from "react";
import type { MathfieldElement } from "mathlive";
import { useRegistry } from "./registry";
import { useLab } from "@/stores/LabProvider";
export function MathField({id,value,label,errorId,invalid}:{id:string;value:string;label:string;errorId:string;invalid:boolean}):React.JSX.Element {
  const host=useRef<HTMLDivElement>(null), field=useRef<MathfieldElement|null>(null);
  const [ready,setReady]=useState(false),[failed,setFailed]=useState(false);
  const registry=useRegistry(),draft=useLab(s=>s.draft),activate=useLab(s=>s.activate);
  useEffect(()=>{
    let disposed=false;let cleanup=()=>{};
    import("mathlive").then(({MathfieldElement})=>{
      if(disposed || !host.current) return;
      MathfieldElement.fontsDirectory="/mathlive/fonts";
      MathfieldElement.soundsDirectory=null;
      const mf=new MathfieldElement();
      mf.mathVirtualKeyboardPolicy="manual";
      // The editable textbox lives inside MathLive's shadow root. The host groups it.
      mf.setAttribute("role","group");



      const input=():void=>draft(id,mf.value);
      const open=():void=>{activate(id);window.dispatchEvent(new CustomEvent('mathviz-keyboard-open',{detail:id}));};
      const focus=open;
      mf.addEventListener("pointerdown",open);mf.addEventListener("input",input);mf.addEventListener("focus",focus);
      host.current.append(mf);field.current=mf;registry.set(id,mf);setReady(true);
      cleanup=()=>{mf.removeEventListener("pointerdown",open);mf.removeEventListener("input",input);mf.removeEventListener("focus",focus);registry.delete(id);mf.remove();field.current=null;};
    }).catch((error:unknown)=>{console.error("MathField initialization failed",error);if(!disposed) setFailed(true);});
    return ()=>{disposed=true;cleanup();};
    // Labels and values are updated separately to preserve the live cursor.

  },[id,registry,draft,activate]);
  useEffect(()=>{if(field.current && field.current.value!==value) field.current.setValue(value,{silenceNotifications:true});},[value,ready]);
  useEffect(()=>{
    const mf=field.current;if(!mf)return;
    mf.setAttribute("aria-describedby",errorId);mf.setAttribute("aria-label",label);mf.setAttribute("aria-invalid",String(invalid));
    // Version 0.110 exposes keyboard-sink as a shadow part but does not forward labels.
    const sink=mf.shadowRoot?.querySelector('[part="keyboard-sink"]');
    sink?.setAttribute("aria-label",label);sink?.setAttribute("aria-invalid",String(invalid));
    sink?.setAttribute("aria-description",invalid?"公式无效。详细原因见表达式下方提示。":"输入数学表达式");
  },[label,errorId,invalid,ready]);
  return <div className="mathfield-host" ref={host}>{!ready && <span role="status">{failed?"公式编辑器加载失败，请刷新重试。":"正在加载公式编辑器…"}</span>}</div>;
}





