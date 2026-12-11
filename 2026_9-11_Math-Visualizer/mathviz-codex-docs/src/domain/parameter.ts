import type { ParameterName } from "./ids";
export interface ParameterState {
  name: ParameterName; value: number; min: number; max: number; step: number; source: "auto" | "user";
}
export type ParameterBindings = Readonly<Record<ParameterName, number>>;

