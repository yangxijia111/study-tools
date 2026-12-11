import type { LabData } from "./lab-store";
export const selectVisibleFunctions = (state:LabData): LabData["expressions"] => state.expressions.filter(e=>e.visible && e.mathJson!==null);
export const selectActiveParameters = (state:LabData): LabData["parameters"] => state.parameters;
export const selectSceneRevision = (state:LabData): number => state.revision;
export const selectExpressionById = (state:LabData,id:string): LabData["expressions"][number]|undefined => state.expressions.find(e=>e.id===id);

