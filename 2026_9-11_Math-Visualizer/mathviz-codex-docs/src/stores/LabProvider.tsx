"use client";
import { createContext,useContext,useEffect,useState } from "react";
import { useStore } from "zustand";
import { createLabStore,type LabStore } from "./lab-store";
import { connectPersistence } from "./persistence";
const Context=createContext<LabStore|null>(null);
export function LabProvider({children}:{children:React.ReactNode}):React.JSX.Element {
  const [store]=useState(createLabStore);
  const [notice,setNotice]=useState("");
  useEffect(()=>{let disposed=false;let disconnect:(()=>void)|undefined;queueMicrotask(()=>{if(disposed)return;try {disconnect=connectPersistence(store,window.localStorage,setNotice);}catch {setNotice("本地存储不可用，编辑仍然可用。");}});return ()=>{disposed=true;disconnect?.();};},[store]);
  return <Context.Provider value={store}>{notice && <p className="storage-notice" role="status">{notice}</p>}{children}</Context.Provider>;
}
export function useLab<T>(selector:(state:ReturnType<LabStore["getState"]>)=>T):T {
  const store=useLabStore();
  return useStore(store,selector);
}
export function useLabStore():LabStore {
  const store=useContext(Context);if(!store)throw new Error("LabProvider is required");return store;
}


