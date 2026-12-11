// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseExpression } from "./parser";
import { compileParametricCurve, compileNumericFunction } from "./compiler";
import { DEFAULT_PARAMETRIC_RANGE } from "@/domain/expression";

function curve(latex: string) {
  const parsed = parseExpression(latex);
  expect(parsed.ok, JSON.stringify(parsed)).toBe(true);
  if (!parsed.ok) throw new Error(parsed.error.message);
  const compiled = compileParametricCurve(parsed.value.mathJson);
  if (!compiled.ok) throw new Error(compiled.error.message);
  return { parsed: parsed.value, compiled: compiled.value };
}
describe("参数方程解析 x=x(t), y=y(t)", () => {
  it("解析教材例子 x=t^2+1, y=4t-t^2 并按 t 求值", () => {
    const { parsed, compiled } = curve("x=t^2+1,y=4t-t^2");
    expect(parsed.kind).toBe("parametric-curve");
    expect(parsed.independentVariables).toEqual(["t"]);
    expect(parsed.freeParameters).toEqual([]);
    expect(parsed.tRange).toBeNull();
    expect(compiled.fx(2, {})).toBeCloseTo(5, 10);
    expect(compiled.fy(2, {})).toBeCloseTo(4, 10);
    expect(compiled.fx(0, {})).toBeCloseTo(1, 10);
    expect(compiled.fy(0, {})).toBeCloseTo(0, 10);
    // 顶点 t=2：y 的最大值 4，与消参后的抛物线一致。
    expect(compiled.fy(2.0001, {})).toBeLessThan(4);
  });
  it.each([
    ["x=\\cos t,y=\\sin t", Math.PI / 2, 0, 1],
    ["x=\\cos t, y=\\sin t", Math.PI, -1, 0],
    ["x=\\frac{t}{2},y=t^2", 4, 2, 16],
  ])("解析 %s 并在 t=%s 得到 (%s, %s)", (latex, t, x, y) => {
    const { compiled } = curve(latex);
    expect(compiled.fx(t, {})).toBeCloseTo(x, 10);
    expect(compiled.fy(t, {})).toBeCloseTo(y, 10);
  });
  it("自由参数与常量正确分类，未绑定参数时求值为 null", () => {
    const { parsed, compiled } = curve("x=a t+1,y=t^2+b");
    expect(parsed.freeParameters).toEqual(["a", "b"]);
    expect(parsed.independentVariables).toEqual(["t"]);
    expect(compiled.fx(2, { a: 3 })).toBeCloseTo(7, 10);
    expect(compiled.fy(2, { b: -1 })).toBeCloseTo(3, 10);
    expect(compiled.fx(2, {})).toBeNull();
  });
  it.each([
    ["x=t+1,y=t^2,0\\le t\\le 4", 0, 4],
    ["x=t+1,y=t^2,t\\in[-2,3]", -2, 3],
    ["x=t+1,y=t^2,-1\\le t", -1, DEFAULT_PARAMETRIC_RANGE.max],
    ["x=t+1,y=t^2,t\\le 5", DEFAULT_PARAMETRIC_RANGE.min, 5],
    ["x=t+1,y=t^2,t\\ge -1", -1, DEFAULT_PARAMETRIC_RANGE.max],
  ])("解析 t 范围 %s", (latex, min, max) => {
    const parsed = parseExpression(latex);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.kind).toBe("parametric-curve");
      expect(parsed.value.tRange).toEqual({ min, max });
    }
  });
  it("未指定范围时渲染层可回退到默认范围", () => {
    expect(DEFAULT_PARAMETRIC_RANGE.min).toBeCloseTo(-2 * Math.PI, 10);
    expect(DEFAULT_PARAMETRIC_RANGE.max).toBeCloseTo(2 * Math.PI, 10);
  });
  it.each([
    "x=t+1",
    "x=t+1,y=t^2,x=1",
    "t=1,y=t^2",
    "y=t^2,x=t+1,y=t^3",
    "x=t+1,y=t^2,0\\le x\\le 4",
    "x=t+1,y=t^2,4\\le t\\le 0",
    "x=t+1,y=t^2,t\\in[a,b]",
    String.raw`\begin{cases}x=t+1\\y=t^2\end{cases}`,
  ])("拒绝非法参数方程 %s", latex => {
    expect(parseExpression(latex)).toMatchObject({ ok: false, error: { code: "UNSUPPORTED_FORM" } });
  });
  it("右侧出现 x 或 y 时给出指引性错误", () => {
    expect(parseExpression("x=x+t,y=t^2")).toMatchObject({ ok: false, error: { code: "UNSUPPORTED_FORM", recoverable: true } });
    expect(parseExpression("x=t+1,y=y")).toMatchObject({ ok: false });
  });
  it("显函数路径不受影响，kind 与 tRange 正确", () => {
    for (const latex of ["x^2", "y=x^2", "a\\sin(x)"]) {
      const parsed = parseExpression(latex);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.value.kind).toBe("explicit-function");
        expect(parsed.value.tRange).toBeNull();
      }
    }
  });
});
describe("受控编译与安全边界", () => {
  it("拒绝非 ParametricCurve 结构与保留符号", () => {
    expect(compileParametricCurve(null).ok).toBe(false);
    expect(compileParametricCurve(["ParametricCurve", "t"]).ok).toBe(false);
    expect(compileParametricCurve(["ParametricCurve", "t", "y"]).ok).toBe(false);
    expect(compileParametricCurve(["ParametricCurve", ["Sin"], "t"]).ok).toBe(false);
    expect(compileParametricCurve(["ParametricCurve", ["Apply", "alert", "t"], "t"]).ok).toBe(false);
  });
  it("分量求值遵守有限实数与奇点约定：非有限值返回 null", () => {
    const compiled = compileParametricCurve(["ParametricCurve", ["Divide", 1, "t"], ["Sqrt", "t"]]);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.value.fx(0, {})).toBeNull();
    expect(compiled.value.fy(-1, {})).toBeNull();
    expect(compiled.value.fx(2, {})).toBeCloseTo(0.5, 10);
    expect(compiled.value.fy(4, {})).toBeCloseTo(2, 10);
    expect(compiled.value.fx(NaN, {})).toBeNull();
    expect(compiled.value.fx(Infinity, {})).toBeNull();
  });
  it("参数方程的 mathJson 不被显函数编译器接受", () => {
    const parsed = parseExpression("x=t,y=t^2");
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(compileNumericFunction(parsed.value.mathJson).ok).toBe(false);
  });
  it("输入预算仍然生效", () => {
    expect(parseExpression(`x=${"t+".repeat(1200)}1,y=t^2`).ok).toBe(false);
    expect(parseExpression("x=" + "(".repeat(40) + "t" + ")".repeat(40) + ",y=t").ok).toBe(true);
    expect(parseExpression("x=" + "(".repeat(65) + "t" + ")".repeat(65) + ",y=t").ok).toBe(false);
  });
});
