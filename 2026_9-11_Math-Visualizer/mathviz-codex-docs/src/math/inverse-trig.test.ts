// @vitest-environment node
import { describe, expect, it } from "vitest";
import { DEFAULT_VIEWPORT } from "@/domain/scene";
import { LIMITS } from "@/lib/limits";
import { compileNumericFunction, compileParametricCurve } from "./compiler";
import { prepareDerivative } from "./derivative";
import { parseExpression } from "./parser";
import { sampleFunction } from "./sampling";
import { evaluateTaylor, prepareTaylor } from "./taylor";

const functions = [
  { name: "arcsin", operator: "Arcsin", forward: "sin", evaluate: Math.asin },
  { name: "arccos", operator: "Arccos", forward: "cos", evaluate: Math.acos },
  { name: "arctan", operator: "Arctan", forward: "tan", evaluate: Math.atan },
] as const;

function prepare(latex: string) {
  const parsed = parseExpression(latex);
  if (!parsed.ok) throw new Error(parsed.error.message);
  const compiled = compileNumericFunction(parsed.value.mathJson);
  if (!compiled.ok) throw new Error(compiled.error.message);
  return { parsed: parsed.value, fn: compiled.value };
}

describe("反三角函数", () => {
  it.each(functions)("解析键盘输入 $name，函数名不被识别成参数", ({ name, operator, evaluate }) => {
    const { parsed, fn } = prepare(`y=\\${name}(x)`);
    expect(parsed.mathJson).toEqual([operator, "x"]);
    expect(parsed.freeParameters).toEqual([]);
    expect(parsed.independentVariables).toEqual(["x"]);
    for (const x of [-1, -0.5, 0, 0.5, 1]) expect(fn(x, {})).toBeCloseTo(evaluate(x), 12);
  });

  it.each(functions)("支持 $forward 的负一次幂反函数记法", ({ forward, operator }) => {
    expect(prepare(`\\${forward}^{-1}(x)`).parsed.mathJson).toEqual([operator, "x"]);
  });

  it.each(functions.slice(0, 2))("$name 保留闭区间端点，拒绝定义域外输入", ({ name, evaluate }) => {
    const { fn } = prepare(`\\${name}(x)`);
    for (const x of [-1, 1, -1 + Number.EPSILON, 1 - Number.EPSILON]) {
      expect(fn(x, {})).toBeCloseTo(evaluate(x), 12);
    }
    for (const x of [-1 - Number.EPSILON, 1 + Number.EPSILON, -2, 2, -1e308, 1e308]) {
      expect(fn(x, {})).toBeNull();
    }
  });

  it("arctan 在极大、极小实数输入下返回有限弧度", () => {
    const { fn } = prepare(String.raw`\arctan(x)`);
    expect(fn(Number.MAX_VALUE, {})).toBe(Math.PI / 2);
    expect(fn(-Number.MAX_VALUE, {})).toBe(-Math.PI / 2);
    expect(fn(Number.MIN_VALUE, {})).toBe(Number.MIN_VALUE);
    for (const x of [NaN, Infinity, -Infinity]) expect(fn(x, {})).toBeNull();
  });

  it("嵌套与参数变化保留定义域限制", () => {
    const { parsed, fn } = prepare(String.raw`a\arcsin(b x+c)`);
    expect(parsed.freeParameters).toEqual(["a", "b", "c"]);
    expect(fn(0.5, { a: 2, b: 1, c: 0 })).toBeCloseTo(Math.PI / 3, 12);
    expect(fn(0.5, { a: -3, b: 1, c: 0 })).toBeCloseTo(-Math.PI / 2, 12);
    expect(fn(0.5, { a: 0, b: 3, c: 0 })).toBeNull();
    expect(fn(0.5, { a: 1e308, b: 1e308, c: 0 })).toBeNull();
    expect(fn(0.5, { a: 1, b: 1 })).toBeNull();
    expect(prepare(String.raw`\sin(\arcsin(x))`).fn(2, {})).toBeNull();
    expect(prepare(String.raw`\arctan(1/x)`).fn(0, {})).toBeNull();
  });

  it("参数曲线使用相同的反三角函数规则", () => {
    const parsed = parseExpression(String.raw`x=\arcsin(t),y=\arccos(t),-1\le t\le 1`);
    if (!parsed.ok) throw new Error(parsed.error.message);
    const compiled = compileParametricCurve(parsed.value.mathJson);
    if (!compiled.ok) throw new Error(compiled.error.message);
    expect(parsed.value.freeParameters).toEqual([]);
    expect(compiled.value.fx(1, {})).toBe(Math.PI / 2);
    expect(compiled.value.fy(-1, {})).toBe(Math.PI);
    expect(compiled.value.fx(2, {})).toBeNull();
    expect(compiled.value.fy(2, {})).toBeNull();
  });

  it.each(functions.slice(0, 2))("$name 仅在实数定义域内采样，保持连续和有限", ({ name, evaluate }) => {
    const { fn } = prepare(`\\${name}(x)`);
    const sampled = sampleFunction(fn, {}, DEFAULT_VIEWPORT);
    expect(sampled.segments).toHaveLength(1);
    expect(sampled.exhausted).toBe(false);
    expect(sampled.evaluations).toBeLessThanOrEqual(LIMITS.samples);
    const points = sampled.segments[0];
    expect(points[0].x).toBeCloseTo(-1, 3);
    expect(points.at(-1)!.x).toBeCloseTo(1, 3);
    for (const p of points) {
      expect(p.x).toBeGreaterThanOrEqual(-1);
      expect(p.x).toBeLessThanOrEqual(1);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(p.y).toBeCloseTo(evaluate(p.x), 12);
    }
  });

  it.each(functions)("$name 使用符号链式求导，端点奇异处不生成假切线", ({ name }) => {
    const { parsed, fn } = prepare(`\\${name}(2x)`);
    const derivative = prepareDerivative(parsed.mathJson, fn);
    expect(derivative.source).toBe("symbolic");
    const expected = name === "arctan" ? 2 / 1.25 : (name === "arccos" ? -2 : 2) / Math.sqrt(0.75);
    expect(derivative.fn(0.25, {})).toBeCloseTo(expected, 12);
    if (name !== "arctan") {
      for (const x of [-0.5, 0.5, -1, 1]) expect(derivative.fn(x, {})).toBeNull();
    }
  });

  it.each([
    ["Arcsin", [0, 1, 0, 1 / 6]],
    ["Arccos", [Math.PI / 2, -1, 0, -1 / 6]],
    ["Arctan", [0, 1, 0, -1 / 3]],
  ] as const)("%s 的三阶 Taylor 系数正确", (operator, coefficients) => {
    const model = prepareTaylor([operator, "x"], 3);
    if (!model.ok) throw new Error(model.error.message);
    const polynomial = evaluateTaylor(model.value, 0, {});
    if (!polynomial.ok) throw new Error(polynomial.error.message);
    coefficients.forEach((c, i) => expect(polynomial.value.coefficients[i]).toBeCloseTo(c, 12));
    if (operator !== "Arctan") expect(evaluateTaylor(model.value, 1, {}).ok).toBe(false);
  });

  it.each(["arcsin(x)", "arccos(x)", "arctan(x)", String.raw`\arcsin()`, String.raw`\arccos(x`, String.raw`\arctan(x,)`])("非法输入 %s 给出可恢复错误", latex => {
    expect(parseExpression(latex)).toMatchObject({ ok: false, error: { recoverable: true } });
  });

  it.each([
    ["Arcsin"], ["Arccos", "x", 1], ["Arctan", "x", 1],
    ["Apply", ["InverseFunction", "Sin"], "x", 1],
    ["Apply", ["InverseFunction", "Unknown"], "x"],
    ["Apply", ["InverseFunction", "Sin", "Cos"], "x"],
    ["Apply", ["InverseFunction", "Exp"], "x"],
    ["Apply", "alert", "x"],
  ].map(json => [json]))("不扩大任意函数调用权限，拒绝 %j", json => {
    expect(compileNumericFunction(json).ok).toBe(false);
  });
});
