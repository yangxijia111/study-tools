// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseExpression } from "./parser";
import { compileNumericFunction } from "./compiler";
import { LIMITS } from "@/lib/limits";
import { validateMathJson } from "./validation";

function evaluator(latex: string) {
  const parsed = parseExpression(latex);
  expect(parsed.ok, JSON.stringify(parsed)).toBe(true);
  if (!parsed.ok) throw new Error(parsed.error.message);
  const compiled = compileNumericFunction(parsed.value.mathJson);
  if (!compiled.ok) throw new Error(compiled.error.message);
  return compiled.value;
}
describe("LaTeX → MathJSON → 有限实数", () => {
  it.each([
    ["x^2", 3, 9], ["x^3", -2, -8], ["2x+1", 3, 7],
    ["(x+1)^2", 2, 9], ["-x", 3, -3], ["1/x", 2, 0.5],
    [String.raw`\sqrt{x}`, 9, 3], [String.raw`\sqrt[3]{x}`, -8, -2],
    [String.raw`\sin(x)`, Math.PI / 2, 1], [String.raw`\cos(x)`, Math.PI, -1],
    [String.raw`\tan(x)`, 0, 0], [String.raw`\ln(x)`, Math.E, 1],
    [String.raw`\log(x)`, 100, 2], [String.raw`\log_2(x)`, 8, 3],
    [String.raw`\log_3(x)`, 27, 3], [String.raw`\exp(x)`, 1, Math.E],
    ["e^x", 1, Math.E], ["|x|", -3, 3], [String.raw`\pi`, 0, Math.PI],
    ["2.5", 0, 2.5], ["1e100", 0, 1e100], ["y=x^2", 3, 9],
  ])("%s 在 %s 求值得到 %s", (latex, x, expected) => {
    expect(evaluator(latex)(x, {})).toBeCloseTo(expected, 10);
  });
  it.each([
    ["1/x", 0], [String.raw`\sqrt{x}`, -1], [String.raw`\ln(x)`, 0],
    [String.raw`\log(x)`, -1], [String.raw`\tan(x)`, Math.PI / 2],
    [String.raw`\tan(x)`, -Math.PI / 2], ["x^2", 1e308],
    [String.raw`\exp(x)`, 1000], ["x^0", 0], ["0/x", 0],
    ["x/x", 0], [String.raw`\frac{x^2-1}{x-1}`, 1],
    [String.raw`\sqrt{x}^2`, -2],
  ])("%s 在 %s 的不可绘制点返回 null", (latex, x) => {
    expect(evaluator(latex)(x, {})).toBeNull();
  });
  it("不会跨求值调用保留旧参数，也不重新解析", () => {
    const fn = evaluator("a x^2+b");
    expect(fn(2, {a:2,b:3})).toBe(11);
    expect(fn(2, {a:-1,b:0})).toBe(-4);
    expect(fn(2, {a:2})).toBeNull();
    expect(fn(2, {a:Infinity,b:0})).toBeNull();
    expect(fn(2, {a:1e308,b:0})).toBeNull();
    expect(fn(1e-150, {a:1,b:0})).toBe(1e-300);
    expect(fn(NaN, {a:1,b:0})).toBeNull();
    expect(fn(Infinity, {a:1,b:0})).toBeNull();
  });
  it("保留渐近线两侧的符号与数值，并拒绝奇点", () => {
    const reciprocal = evaluator("1/x");
    expect(reciprocal(-1e-6, {})).toBeLessThan(0);
    expect(reciprocal(1e-6, {})).toBeGreaterThan(0);
    const tan = evaluator(String.raw`\tan(x)`);
    expect(tan(Math.PI/2 - 1e-6, {})).toBeGreaterThan(0);
    expect(tan(Math.PI/2 + 1e-6, {})).toBeLessThan(0);
  });
});
describe("解析与参数分类", () => {
  it("给出规范 LaTeX 与可序列化 MathJSON", () => {
    const parsed = parseExpression("a x^2+b");
    expect(parsed).toMatchObject({ok:true,value:{rawLatex:"a x^2+b",freeParameters:["a","b"],independentVariables:["x"],mathJson:["Add",["Multiply","a",["Power","x",2]],"b"]}});
    if (parsed.ok) {
      expect(parsed.value.normalizedLatex).toBeTruthy();
      expect(JSON.parse(JSON.stringify(parsed.value))).toEqual(parsed.value);
    }
  });
  it("区分希腊参数与常量", () => {
    expect(parseExpression(String.raw`A\sin(k x+\phi)+\pi+e`)).toMatchObject({ok:true,value:{freeParameters:["A","k","phi"]}});
    expect(parseExpression("5")).toMatchObject({ok:true,value:{freeParameters:[],independentVariables:[]}});
  });
  it.each(["", "(x+1", "x+", String.raw`\frac{1}{}`, String.raw`\unknown{x}`, "sin(x)", "sqrt(x)"])("拒绝非法或非 LaTeX 输入 %s", latex => {
    expect(parseExpression(latex)).toMatchObject({ok:false,error:{code:"PARSE_ERROR",recoverable:true}});
  });
  it.each(["x=2", "y=x=2", "x^2+y^2=1", String.raw`\int x\,dx`])("拒绝未支持形式 %s", latex => {
    expect(parseExpression(latex)).toMatchObject({ok:false});
  });
  it("限制输入长度及预解析括号深度", () => {
    expect(parseExpression("x".repeat(LIMITS.latexLength+1))).toMatchObject({ok:false,error:{code:"TOO_COMPLEX"}});
    expect(parseExpression("(".repeat(65)+"x"+")".repeat(65))).toMatchObject({ok:false,error:{code:"TOO_COMPLEX"}});
  });
});
describe("不可信 MathJSON 的受控编译", () => {
  it.each([null, {}, ["Unknown","x"], ["Sin"], ["Divide",1], ["Equal","x",1], ["Apply","alert","x"], ["Add","constructor",1], ["Add","__proto__",1], "ImaginaryUnit", Infinity, {num:"NaN"}, {num:"1;alert(1)"}])("拒绝 %j", json => {
    expect(compileNumericFunction(json).ok).toBe(false);
  });
  it("验证所有参数数量，限制节点、深度和循环输入", () => {
    expect(validateMathJson(["Add", ...Array.from({length:13},(_,i)=>"p"+i)])).toMatchObject({ok:false,error:{code:"TOO_COMPLEX"}});
    expect(validateMathJson(["Add", ...Array(1001).fill(1)])).toMatchObject({ok:false,error:{code:"TOO_COMPLEX"}});
    let deep: unknown = "x";
    for(let i=0;i<66;i++) deep=["Sin",deep];
    expect(validateMathJson(deep)).toMatchObject({ok:false,error:{code:"TOO_COMPLEX"}});
    const cyclic: unknown[] = ["Sin"]; cyclic.push(cyclic);
    expect(validateMathJson(cyclic)).toMatchObject({ok:false,error:{code:"TOO_COMPLEX"}});
  });
  it("不读取继承的参数，编译结果不依赖原始 AST 的后续修改", () => {
    const ast: unknown[] = ["Multiply", "a", "x"];
    const result = compileNumericFunction(ast);
    if(!result.ok) throw new Error("compile failed");
    ast[1]=500;
    expect(result.value(2,{a:3})).toBe(6);
    expect(result.value(2,Object.create({a:3}))).toBeNull();
  });
  it("动态对数底数必须为正且不为 1", () => {
    const result=compileNumericFunction(["Log","x","a"]);
    if(!result.ok) throw new Error("compile failed");
    expect(result.value(8,{a:2})).toBeCloseTo(3);
    expect(result.value(8,{a:1})).toBeNull();
    expect(result.value(8,{a:-2})).toBeNull();
  });
});

