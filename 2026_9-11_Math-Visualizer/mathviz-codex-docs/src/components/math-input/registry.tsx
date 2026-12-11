"use client";
import { createContext,useContext,useState } from "react";
import type { MathfieldElement } from "mathlive";
const Context=createContext<Map<string,MathfieldElement>|null>(null);
export function MathFieldRegistry({children}:{children:React.ReactNode}):React.JSX.Element {
  const [registry]=useState(()=>new Map<string,MathfieldElement>());
  return <Context.Provider value={registry}>{children}</Context.Provider>;
}
export function useRegistry():Map<string,MathfieldElement> {
  const value=useContext(Context);if(!value) throw new Error("MathFieldRegistry is required");return value;
}

