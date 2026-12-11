import type { ParameterBindings } from "@/domain/parameter";
import type { Result } from "@/lib/result";
import { CONSTANTS } from "./symbols";
import { validateMathJson, validateParametricComponent, type NumericNode, type Operator } from "./validation";

export type NumericFunction1D = (x: number, parameters: ParameterBindings) => number | null;
type Evaluator = (x: number, parameters: ParameterBindings) => number;
function finite(value: number): number { return Number.isFinite(value) ? value : NaN; }
function operate(op: Operator, a: number[]): number {
  switch (op) {
    case "Add": return a.reduce((sum, n) => finite(sum + n), 0);
    case "Subtract": return a[0] - a[1];
    case "Multiply": return a.reduce((product, n) => finite(product * n), 1);
    case "Divide": return a[1] === 0 ? NaN : a[0] / a[1];
    case "Negate": return -a[0];
    case "Power": return a[0] === 0 && a[1] <= 0 ? NaN : a[0] ** a[1];
    case "Sqrt": return Math.sqrt(a[0]);
    case "Root": {
      const [value, degree] = a;
      if (degree === 0 || (value === 0 && degree < 0)) return NaN;
      if (value < 0) return Number.isSafeInteger(degree) && Math.abs(degree % 2) === 1 ? -((-value) ** (1 / degree)) : NaN;
      return value ** (1 / degree);
    }
    case "Abs": return Math.abs(a[0]);
    case "Sin": return Math.sin(a[0]);
    case "Cos": return Math.cos(a[0]);
    case "Tan": return Math.abs(Math.cos(a[0])) <= 1e-14 ? NaN : Math.tan(a[0]);
    case "Arcsin": return Math.asin(a[0]);
    case "Arccos": return Math.acos(a[0]);
    case "Arctan": return Math.atan(a[0]);
    case "Exp": return Math.exp(a[0]);
    case "Ln": return a[0] > 0 ? Math.log(a[0]) : NaN;
    case "Lb": return a[0] > 0 ? Math.log2(a[0]) : NaN;
    case "Lg": return a[0] > 0 ? Math.log10(a[0]) : NaN;
    case "Log": {
      const base = a[1] ?? 10;
      return a[0] > 0 && base > 0 && base !== 1 ? Math.log(a[0]) / Math.log(base) : NaN;
    }
  }
}
function compileNode(node: NumericNode, variable: string): Evaluator {
  if (typeof node === "number") return () => node;
  if (typeof node === "string") {
    if (node === variable) return x => x;
    if (Object.hasOwn(CONSTANTS, node)) return () => CONSTANTS[node];
    return (_x, parameters) => Object.hasOwn(parameters, node) ? finite(parameters[node]) : NaN;
  }
  const [op, ...args] = node;
  const children = args.map(child => compileNode(child, variable));
  return (x, parameters) => {
    const values: number[] = [];
    for (const child of children) {
      const value = child(x, parameters);
      if (!Number.isFinite(value)) return NaN;
      values.push(value);
    }
    return finite(operate(op, values));
  };
}
function evaluateGuarded(evaluate: Evaluator): NumericFunction1D {
  return (x, parameters) => {
    if (!Number.isFinite(x)) return null;
    try {
      const value = evaluate(x, parameters);
      return Number.isFinite(value) ? value : null;
    } catch { return null; }
  };
}
export function compileNumericFunction(mathJson: unknown): Result<NumericFunction1D> {
  const validated = validateMathJson(mathJson);
  if (!validated.ok) return validated;
  return { ok: true, value: evaluateGuarded(compileNode(validated.value, "x")) };
}

export interface ParametricFunctions { fx: NumericFunction1D; fy: NumericFunction1D }
/** 编译 ["ParametricCurve", x(t), y(t)] 结构为两个以 t 为自变量的数值函数。 */
export function compileParametricCurve(mathJson: unknown): Result<ParametricFunctions> {
  if (!Array.isArray(mathJson) || mathJson[0] !== "ParametricCurve" || mathJson.length !== 3)
    return { ok: false, error: { code: "COMPILE_ERROR", message: "参数曲线数据无效。", recoverable: true } };
  const xNode = validateParametricComponent(mathJson[1]);
  if (!xNode.ok) return xNode;
  const yNode = validateParametricComponent(mathJson[2]);
  if (!yNode.ok) return yNode;
  return { ok: true, value: { fx: evaluateGuarded(compileNode(xNode.value, "t")), fy: evaluateGuarded(compileNode(yNode.value, "t")) } };
}
