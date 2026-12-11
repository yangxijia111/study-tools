import { LIMITS } from "@/lib/limits";
import { failure, type Result } from "@/lib/result";

export const CONSTANTS: Readonly<Record<string, number>> = Object.freeze({ Pi: Math.PI, ExponentialE: Math.E, e: Math.E, pi: Math.PI, "π": Math.PI });
const RESERVED = new Set(["y", "z", "i", "I", "ImaginaryUnit", "Infinity", "PositiveInfinity", "NegativeInfinity", "ComplexInfinity", "NaN", "Nothing", "Undefined", "True", "False", "Error", "constructor", "prototype", "__proto__", "Sin", "Cos", "Tan", "Ln", "Log", "Exp", "Sqrt"]);
export function isParameterName(name: string): boolean {
  return name !== "x" && !Object.hasOwn(CONSTANTS, name) && !RESERVED.has(name)
    && /^[\p{L}][\p{L}\p{N}_]{0,31}$/u.test(name);
}
export function classifySymbols(symbols: Iterable<string>): Result<{ symbols: string[]; independentVariables: string[]; freeParameters: string[] }> {
  const names = [...new Set(symbols)].sort();
  const freeParameters: string[] = [];
  for (const name of names) {
    if (name === "x" || Object.hasOwn(CONSTANTS, name)) continue;
    if (!isParameterName(name)) return failure("UNSUPPORTED_SYMBOL", "存在不支持的符号；当前仅支持 x、自定义参数和实数常量。");
    freeParameters.push(name);
  }
  if (freeParameters.length > LIMITS.parameters) return failure("TOO_COMPLEX", "自由参数最多支持 12 个，请简化公式。");
  return { ok: true, value: { symbols: names, independentVariables: names.includes("x") ? ["x"] : [], freeParameters } };
}

/** 参数方程 x=x(t), y=y(t) 的符号分类：t 是自变量，右侧不允许再出现 x 或 y。 */
export function classifyParametricSymbols(symbols: Iterable<string>): Result<{ symbols: string[]; freeParameters: string[] }> {
  const names = [...new Set(symbols)].sort();
  const freeParameters: string[] = [];
  for (const name of names) {
    if (name === "t" || Object.hasOwn(CONSTANTS, name)) continue;
    if (name === "x" || name === "y" || !isParameterName(name))
      return failure("UNSUPPORTED_FORM", "参数方程右侧只能包含 t、数字、常量和自定义参数，例如 x=t^2+1, y=4t-t^2。");
    freeParameters.push(name);
  }
  return { ok: true, value: { symbols: names, freeParameters } };
}

