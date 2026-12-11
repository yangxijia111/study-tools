import type { MathObjectId } from "./ids";
import type { MathObject } from "./math-object";
import type { ParameterState } from "./parameter";
import { LIMITS } from "@/lib/limits";
export type LabMode = "graph" | "derivative" | "integral" | "limit" | "taylor" | "newton" | "geometry" | "surface3d";
export interface Viewport2D { xMin: number; xMax: number; yMin: number; yMax: number }
export interface MathScene {
  objects: MathObject[]; parameters: Record<string, ParameterState>; viewport2D: Viewport2D;
  activeObjectId: MathObjectId | null; mode: LabMode; revision: number;
}
export const DEFAULT_VIEWPORT: Readonly<Viewport2D> = Object.freeze({ xMin: -10, xMax: 10, yMin: -6, yMax: 6 });
export function isValidViewport(value: unknown): value is Viewport2D {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<Viewport2D>;
  const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= LIMITS.viewportMagnitude;
  return finite(v.xMin) && finite(v.xMax) && finite(v.yMin) && finite(v.yMax)
    && v.xMax - v.xMin >= LIMITS.viewportMinSpan && v.yMax - v.yMin >= LIMITS.viewportMinSpan;
}
export function createEmptyScene(): MathScene {
  return { objects: [], parameters: {}, viewport2D: { ...DEFAULT_VIEWPORT }, activeObjectId: null, mode: "graph", revision: 0 };
}

