import type { ParseResult, ParametricRange } from "@/domain/expression";
import { DEFAULT_PARAMETRIC_RANGE } from "@/domain/expression";
import { LIMITS } from "@/lib/limits";
import { failure, type Result } from "@/lib/result";
import { parseWithEngine } from "./engine";
import { classifySymbols, classifyParametricSymbols } from "./symbols";
import { discoverSymbols, validateMathJson, validateParametricComponent, type NumericNode } from "./validation";

export function parseExpression(rawLatex: string): Result<ParseResult> {
  const parsed = parseWithEngine(rawLatex);
  if (!parsed.ok) return parsed;
  let json: unknown = parsed.value.mathJson;
  // 逗号分隔的元素列表（可能包在 Delimiter 中）：两个等式时按参数方程解析。
  const list = unwrapCommaList(json);
  if (list && list.length >= 2) return parseParametricList(rawLatex, parsed.value.normalizedLatex, list);
  if (list && list.length === 1) json = list[0];
  if (Array.isArray(json) && json[0] === "Equal") {
    if (json.length !== 3 || json[1] !== "y")
      return failure("UNSUPPORTED_FORM", "只支持 y = f(x)、直接输入右侧函数，或参数方程 x=x(t), y=y(t)（用逗号分隔）。");
    json = json[2];
  }
  const validated = validateMathJson(json);
  if (!validated.ok) return validated;
  const symbols = classifySymbols(discoverSymbols(validated.value));
  if (!symbols.ok) return symbols;
  return { ok: true, value: { rawLatex, normalizedLatex: parsed.value.normalizedLatex, mathJson: validated.value, ...symbols.value, kind: "explicit-function", tRange: null } };
}

/** 展开 compute-engine 对逗号列表的 raw 形式：Delimiter(Sequence(...), ',') → 元素数组。 */
function unwrapCommaList(input: unknown): unknown[] | null {
  if (!Array.isArray(input)) return null;
  if (input[0] === "Delimiter" && input.length === 3 && input[2] === "','") return unwrapCommaList(input[1]);
  if (input[0] === "Sequence") return input.slice(1);
  return null;
}

function parseParametricList(rawLatex: string, normalizedLatex: string, list: unknown[]): Result<ParseResult> {
  if (list.length > 3)
    return failure("UNSUPPORTED_FORM", "参数方程请输入 x=x(t), y=y(t)，用逗号分隔；可附加 t 范围，例如 x=t+1, y=t^2, 0\\le t\\le 4。");
  const components = new Map<string, unknown>();
  for (let index = 0; index < 2; index++) {
    const item = list[index];
    if (!Array.isArray(item) || item[0] !== "Equal" || item.length !== 3 || typeof item[1] !== "string" || components.has(item[1]))
      return failure("UNSUPPORTED_FORM", "参数方程需要 x=x(t) 与 y=y(t) 两个等式，用逗号分隔。");
    components.set(item[1], item[2]);
  }
  const xJson = components.get("x"), yJson = components.get("y");
  if (xJson === undefined || yJson === undefined)
    return failure("UNSUPPORTED_FORM", "参数方程的左侧必须是 x 和 y，例如 x=t^2+1, y=4t-t^2。");
  let tRange: ParametricRange | null = null;
  if (list.length === 3) {
    const range = parseTRange(list[2]);
    if (!range.ok) return range;
    tRange = range.value;
  }
  const xNode = validateParametricComponent(xJson);
  if (!xNode.ok) return xNode;
  const yNode = validateParametricComponent(yJson);
  if (!yNode.ok) return yNode;
  const merged = classifyParametricSymbols([...discoverSymbols(xNode.value), ...discoverSymbols(yNode.value)]);
  if (!merged.ok) return merged;
  if (merged.value.freeParameters.length > LIMITS.parameters) return failure("TOO_COMPLEX", "自由参数最多支持 12 个，请简化公式。");
  return {
    ok: true,
    value: {
      rawLatex,
      normalizedLatex,
      mathJson: ["ParametricCurve", xNode.value, yNode.value] satisfies [string, NumericNode, NumericNode],
      symbols: merged.value.symbols,
      independentVariables: ["t"],
      freeParameters: merged.value.freeParameters,
      kind: "parametric-curve",
      tRange,
    },
  };
}

/** 读取 MathJSON raw 形式的数字字面量（number、{num:"…"} 或 ["Negate", n]），非有限值返回 null。 */
function numberNode(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (Array.isArray(input) && input[0] === "Negate" && input.length === 2) {
    const inner = numberNode(input[1]);
    return inner === null ? null : -inner;
  }
  if (input && typeof input === "object" && !Array.isArray(input) && "num" in input) {
    const value = Number((input as { num: unknown }).num);
    return Number.isFinite(value) ? value : null;
  }
  return null;
}

function finishRange(min: number | null, max: number | null): Result<ParametricRange> {
  const low = min ?? DEFAULT_PARAMETRIC_RANGE.min, high = max ?? DEFAULT_PARAMETRIC_RANGE.max;
  if (Math.abs(low) > 1e6 || Math.abs(high) > 1e6) return failure("UNSUPPORTED_FORM", "t 范围必须是绝对值不超过 1000000 的有限数值。");
  if (high <= low) return failure("UNSUPPORTED_FORM", "t 范围的上界必须大于下界，例如 0\\le t\\le 4。");
  return { ok: true, value: { min: low, max: high } };
}

/** 解析可选的第三元素 t 范围：a\le t\le b、单边 a\le t / t\ge a，或 t\in[a,b]。缺省一侧用默认范围。 */
function parseTRange(input: unknown): Result<ParametricRange> {
  if (Array.isArray(input) && input[0] === "Element" && input.length === 3 && input[1] === "t") {
    const interval = input[2];
    // 闭区间 [a,b] 的 raw 形式是 ["Interval", a, b]；两端都必须是数字，缺失即非法。
    if (Array.isArray(interval) && interval[0] === "Interval" && interval.length === 3) {
      const min = numberNode(interval[1]), max = numberNode(interval[2]);
      if (min === null || max === null) return failure("UNSUPPORTED_FORM", "t 范围的上下界必须是数字，例如 0\\le t\\le 4。");
      return finishRange(min, max);
    }
  }
  if (Array.isArray(input) && (input[0] === "LessEqual" || input[0] === "Less")) {
    if (input.length === 4 && input[2] === "t") return finishRange(numberNode(input[1]), numberNode(input[3]));
    if (input.length === 3 && input[1] === "t") return finishRange(null, numberNode(input[2]));
    if (input.length === 3 && input[2] === "t") return finishRange(numberNode(input[1]), null);
  }
  if (Array.isArray(input) && (input[0] === "GreaterEqual" || input[0] === "Greater")) {
    if (input.length === 3 && input[1] === "t") return finishRange(numberNode(input[2]), null);
    if (input.length === 3 && input[2] === "t") return finishRange(null, numberNode(input[1]));
  }
  return failure("UNSUPPORTED_FORM", "t 范围请写成 a\\le t\\le b 或 t\\in[a,b]，例如 0\\le t\\le 4。");
}
