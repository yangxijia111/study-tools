import { empty, MAX_EXPRESSIONS, type LabData, type LabStore } from "./lab-store";
import { isValidViewport, type Viewport2D } from "@/domain/scene";
import { isValidParameter } from "@/math/parameters";
import type { ParameterState } from "@/domain/parameter";
import { LIMITS } from "@/lib/limits";
import {parseGeometry,type GeometryState} from '@/domain/geometry';
export const STORAGE_KEY="mathviz.snapshot.v1";
export interface LabSnapshotV1 {version:1; expressions:{id:string;rawLatex:string;lastValidLatex:string|null;visible:boolean}[];parameters:Record<string,ParameterState>;viewport:Viewport2D;mode:"graph";geometry?:GeometryState}
function object(v:unknown):v is Record<string,unknown> {return !!v && typeof v==="object" && !Array.isArray(v);}
export function migrateSnapshot(input:unknown):LabSnapshotV1|null {
  if(!object(input) || input.version!==1 || input.mode!=="graph" || !Array.isArray(input.expressions) || input.expressions.length>MAX_EXPRESSIONS || !isValidViewport(input.viewport) || !object(input.parameters)) return null;
  const expressions:LabSnapshotV1["expressions"]=[];
  const ids=new Set<string>();
  for(const row of input.expressions) {
    if(!object(row) || typeof row.id!=="string" || row.id.length>64 || !row.id || ids.has(row.id)
      || typeof row.rawLatex!=="string" || row.rawLatex.length>LIMITS.latexLength
      || (row.lastValidLatex!==null && (typeof row.lastValidLatex!=="string" || row.lastValidLatex.length>LIMITS.latexLength))
      || typeof row.visible!=="boolean") return null;
    ids.add(row.id); expressions.push({id:row.id,rawLatex:row.rawLatex,lastValidLatex:row.lastValidLatex,visible:row.visible});
  }
  const parameters:Record<string,ParameterState>={};
  if(Object.keys(input.parameters).length>LIMITS.parameters) return null;
  for(const [name,p] of Object.entries(input.parameters)) {
    if(!object(p) || p.name!==name || typeof p.value!=="number" || typeof p.min!=="number" || typeof p.max!=="number" || typeof p.step!=="number" || (p.source!=="auto" && p.source!=="user")) return null;
    const parameter:ParameterState={name,value:p.value,min:p.min,max:p.max,step:p.step,source:p.source};
    if(!isValidParameter(parameter)) return null;
    parameters[name]=parameter;
  }
  const geometry=input.geometry===undefined?undefined:parseGeometry(input.geometry);if(geometry===null)return null;
  return {version:1,expressions,parameters,viewport:{...input.viewport},mode:"graph",...(geometry?{geometry}:{})};
}
export function snapshot(state:LabData):LabSnapshotV1 {
  return {version:1,expressions:state.expressions.map(({id,rawLatex,lastValidLatex,visible})=>({id,rawLatex,lastValidLatex,visible})),parameters:state.parameters,viewport:state.viewport,mode:"graph",geometry:state.geometry};
}
export function restore(store:LabStore,saved:LabSnapshotV1):void {
  const template=empty("template");
  store.setState({expressions:saved.expressions.map(e=>({...template,...e,rawLatex:"",lastValidLatex:null,mathJson:null,freeParameters:[],independentVariables:[],normalizedLatex:null,status:"empty",error:null})),activeId:saved.expressions[0]?.id??null,parameters:{}});
  for(const e of saved.expressions) {
    if(e.lastValidLatex!==null) {store.getState().draft(e.id,e.lastValidLatex);store.getState().commit(e.id,e.lastValidLatex);}
  }
  // Restore the complete parameter context before retrying any invalid draft.
  for(const e of saved.expressions) {
    store.getState().draft(e.id,e.rawLatex);store.getState().commit(e.id,e.rawLatex);
  }
  for(const [name,p] of Object.entries(saved.parameters)) {
    if(Object.hasOwn(store.getState().parameters,name)) store.setState(s=>({parameters:{...s.parameters,[name]:p}}));
  }
  store.getState().viewportTo(saved.viewport);
  if(saved.geometry){store.setState({geometry:saved.geometry});store.getState().geometryEnabled(saved.geometry.enabled);}
}
export function connectPersistence(store:LabStore,storage:Pick<Storage,"getItem"|"setItem">,report:(message:string)=>void):()=>void {
  try {const text=storage.getItem(STORAGE_KEY); if(text) {
    const saved=text.length<=100000?migrateSnapshot(JSON.parse(text)):null;
    if(saved) restore(store,saved); else report("本地记录版本或内容无效，已打开空白工作区。");
  }} catch {report("无法读取本地记录，当前仍可编辑。");}
  let timer:ReturnType<typeof setTimeout>|undefined;
  let saveFailed=false;
  const reportSaveFailure=(message:string):void=>{saveFailed=true;report(message);};
  const save=():void=>{try {
    const saved=snapshot(store.getState());
    if(saved.expressions.some(e=>e.rawLatex.length>LIMITS.latexLength)){
      reportSaveFailure("公式草稿过长，暂未保存；已保留上次本地记录，请缩短公式后继续。");return;
    }
    const text=JSON.stringify(saved);
    if(text.length>100000||!migrateSnapshot(saved)){
      reportSaveFailure("当前工作区超出本地保存限制，已保留上次本地记录。");return;
    }
    storage.setItem(STORAGE_KEY,text);
    if(saveFailed){saveFailed=false;report("");}
  }catch {reportSaveFailure("无法保存到本机，请保留页面避免丢失编辑。");}};
  const unsubscribe=store.subscribe(()=>{clearTimeout(timer);timer=setTimeout(save,200);});
  if(typeof window!=="undefined") window.addEventListener("pagehide",save);
  return ()=>{unsubscribe(); if(typeof window!=="undefined") window.removeEventListener("pagehide",save); if(timer){clearTimeout(timer);save();}};
}

