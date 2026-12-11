import type { ExpressionId, ParameterName } from "./ids";

export type ExpressionErrorCode = "PARSE_ERROR" | "UNSUPPORTED_FORM" | "UNSUPPORTED_SYMBOL" | "TOO_COMPLEX" | "NON_NUMERIC_RESULT" | "DOMAIN_ERROR" | "COMPILE_ERROR";
export interface ExpressionError { code: ExpressionErrorCode; message: string; detail?: string; recoverable: boolean }

/** 参数曲线 t 的默认取值范围：覆盖 x=cos t, y=sin t 一整圈以上。 */
export const DEFAULT_PARAMETRIC_RANGE: Readonly<{ min: number; max: number }> = Object.freeze({ min: -2 * Math.PI, max: 2 * Math.PI });
export interface ParametricRange { min: number; max: number }
export function isValidParametricRange(value: unknown): value is ParametricRange {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<ParametricRange>;
  return typeof v.min === "number" && typeof v.max === "number"
    && Number.isFinite(v.min) && Number.isFinite(v.max)
    && Math.abs(v.min) <= 1e6 && Math.abs(v.max) <= 1e6 && v.max > v.min;
}

export interface ParseResult {
  rawLatex: string;
  normalizedLatex: string;
  mathJson: unknown;
  symbols: string[];
  independentVariables: string[];
  freeParameters: ParameterName[];
  /** 曲线形式：显函数 y=f(x) 或参数方程 x=x(t), y=y(t)。 */
  kind: "explicit-function" | "parametric-curve";
  /** 参数方程解析出的 t 范围；未指定时为 null（渲染时回退到 DEFAULT_PARAMETRIC_RANGE）。 */
  tRange: ParametricRange | null;
}
export interface MathExpression {
  id: ExpressionId;
  kind: "explicit-function" | "parametric-curve";
  rawLatex: string;
  normalizedLatex: string | null;
  mathJson: unknown | null;
  independentVariables: string[];
  freeParameters: ParameterName[];
  tRange: ParametricRange | null;
  status: "empty" | "valid" | "invalid";
  error: ExpressionError | null;
  visible: boolean;
}
