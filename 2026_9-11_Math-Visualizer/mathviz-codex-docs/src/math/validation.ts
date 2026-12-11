import { LIMITS } from "@/lib/limits";
import { failure, type Result } from "@/lib/result";
import { classifySymbols, classifyParametricSymbols } from "./symbols";

export const ARITY = Object.freeze({
  Add: [2, 1000], Subtract: [2, 2], Multiply: [2, 1000], Divide: [2, 2],
  Negate: [1, 1], Power: [2, 2], Sqrt: [1, 1], Root: [2, 2],
  Abs: [1, 1], Sin: [1, 1], Cos: [1, 1], Tan: [1, 1],
  Arcsin: [1, 1], Arccos: [1, 1], Arctan: [1, 1],
  Exp: [1, 1], Ln: [1, 1], Log: [1, 2], Lb: [1, 1], Lg: [1, 1],
} satisfies Record<string, readonly [number, number]>);
export type Operator = keyof typeof ARITY;
export type NumericNode = number | string | [Operator, ...NumericNode[]];
const INVERSE_TRIG = Object.freeze({ Sin: "Arcsin", Cos: "Arccos", Tan: "Arctan" } as const);

export function checkLatexBudget(latex: string): Result<string> {
  if (!latex.trim()) return failure("PARSE_ERROR", "请输入一个函数表达式。");
  if (latex.length > LIMITS.latexLength) return failure("TOO_COMPLEX", "公式不能超过 2048 个字符。");
  // Lexical guard before the third-party parser, not a mathematical parser.
  let depth = 0;
  for (const ch of latex) {
    if (ch === "{" || ch === "(" || ch === "[") depth++;
    if (depth > LIMITS.expressionDepth) return failure("TOO_COMPLEX", "公式嵌套过深，请拆分表达式。");
    if (ch === "}" || ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
  }
  if (/(^|[^\\\p{L}])(sqrt|sin|cos|tan|arcsin|arccos|arctan|ln|log|exp|abs)\s*\(/u.test(latex)) {
    return failure("PARSE_ERROR", "请使用数学键盘输入函数，或使用 LaTeX，例如 \\sin(x)、\\sqrt{x}。");
  }
  return { ok: true, value: latex };
}

export function checkMathJsonBudget(input: unknown): Result<unknown> {
  const stack: { value: unknown; depth: number }[] = [{ value: input, depth: 0 }];
  let count = 0;
  while (stack.length) {
    const { value, depth } = stack.pop()!;
    if (++count > LIMITS.mathJsonNodes || depth > LIMITS.expressionDepth) return failure("TOO_COMPLEX", "公式节点或嵌套超过限制。");
    if (typeof value === "string" && value.length > LIMITS.latexLength) return failure("TOO_COMPLEX", "数学数据过长。");
    if (Array.isArray(value)) {
      if (value.length > LIMITS.mathJsonNodes) return failure("TOO_COMPLEX", "公式节点过多。");
      for (const item of value) stack.push({ value: item, depth: depth + 1 });
    } else if (value && typeof value === "object") {
      const keys = Object.keys(value);
      if (keys.length > LIMITS.mathJsonNodes) return failure("TOO_COMPLEX", "数学数据字段过多。");
      for (const item of Object.values(value)) stack.push({ value: item, depth: depth + 1 });
    }
  }
  return { ok: true, value: input };
}

function normalize(input: unknown): Result<NumericNode> {
  if (typeof input === "number") return Number.isFinite(input)
    ? { ok: true, value: input } : failure("NON_NUMERIC_RESULT", "仅支持有限实数常量。");
  if (typeof input === "string") {
    const classification = classifySymbols([input]);
    return classification.ok ? { ok: true, value: input } : classification;
  }
  if (input && typeof input === "object" && !Array.isArray(input)) {
    if (Object.keys(input).length === 1 && "num" in input && typeof input.num === "string"
      && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input.num)) {
      return normalize(Number(input.num));
    }
    return failure("UNSUPPORTED_FORM", "不支持此数学数据格式。");
  }
  if (!Array.isArray(input) || typeof input[0] !== "string") return failure("UNSUPPORTED_FORM", "需要可求值的单变量函数。");
  const [head, ...args]: unknown[] = input;
  if (head === "Error") return failure("PARSE_ERROR", "公式不完整，请检查括号和运算符。");
  if (head === "Delimiter" && args.length === 1) return normalize(args[0]);
  // Raw Compute Engine represents sin^{-1}(x) as Apply(InverseFunction(Sin), x).
  // Normalize only the three supported inverse trig functions; arbitrary Apply stays rejected.
  if (head === "Apply" && args.length === 2 && Array.isArray(args[0])
    && args[0].length === 2 && args[0][0] === "InverseFunction"
    && typeof args[0][1] === "string" && Object.hasOwn(INVERSE_TRIG, args[0][1])) {
    return normalize([INVERSE_TRIG[args[0][1] as keyof typeof INVERSE_TRIG], args[1]]);
  }
  const operator = head === "InvisibleOperator" ? "Multiply" : head;
  if (typeof operator !== "string" || !Object.hasOwn(ARITY, operator)) return failure("UNSUPPORTED_FORM", "当前不支持此运算或方程形式。");
  const op = operator as Operator;
  const [min, max] = ARITY[op];
  if (args.length < min || args.length > max) return failure("UNSUPPORTED_FORM", "函数参数数量不正确。");
  const children: NumericNode[] = [];
  for (const arg of args) {
    const child = normalize(arg);
    if (!child.ok) return child;
    children.push(child.value);
  }
  return { ok: true, value: [op, ...children] };
}

export function discoverSymbols(node: NumericNode): string[] {
  if (typeof node === "number") return [];
  if (typeof node === "string") return [node];
  return node.slice(1).flatMap(child => discoverSymbols(child));
}

export function validateMathJson(input: unknown): Result<NumericNode> {
  const budget = checkMathJsonBudget(input);
  if (!budget.ok) return budget;
  const result = normalize(input);
  if (!result.ok) return result;
  const classification = classifySymbols(discoverSymbols(result.value));
  return classification.ok ? result : classification;
}

/** 参数方程单个分量（x(t) 或 y(t)）的验证：与显函数同一运算白名单，但符号按参数方程规则分类。 */
export function validateParametricComponent(input: unknown): Result<NumericNode> {
  const budget = checkMathJsonBudget(input);
  if (!budget.ok) return budget;
  const result = normalize(input);
  if (!result.ok) return result;
  const classification = classifyParametricSymbols(discoverSymbols(result.value));
  return classification.ok ? result : classification;
}
