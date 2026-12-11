// @vitest-environment node
import { expect, it } from "vitest";
import { isValidViewport } from "@/domain/scene";
import { createLabStore } from "@/stores/lab-store";
import { getInverseTrigGraphInfo } from "./inverse-trig-graph";
import { parseExpression } from "./parser";
import { SceneCompiler } from "./scene-frame";

it.each(["Arcsin", "Arccos"])("%s 有真实端点，没有渐近线", operator => {
  const info = getInverseTrigGraphInfo([operator, "x"]);
  expect(info).not.toBeNull();
  expect(info!.endpoints.map(p => p.x)).toEqual([-1, 1]);
  expect(info!.asymptotes).toEqual([]);
  expect(isValidViewport(info!.viewport)).toBe(true);
  for (const p of info!.endpoints) {
    expect(p.y).toBe(operator === "Arcsin" ? Math.asin(p.x) : Math.acos(p.x));
    expect(p.x).toBeGreaterThan(info!.viewport.xMin);
    expect(p.x).toBeLessThan(info!.viewport.xMax);
    expect(p.y).toBeGreaterThan(info!.viewport.yMin);
    expect(p.y).toBeLessThan(info!.viewport.yMax);
  }
});

it("arctan 的渐近线与实际函数值保持数学区别", () => {
  const info = getInverseTrigGraphInfo(["Arctan", "x"])!;
  expect(info.endpoints).toEqual([]);
  expect(info.asymptotes.map(p => p.y)).toEqual([-Math.PI / 2, Math.PI / 2]);
  for (const x of [-8, 0, 8]) {
    expect(Math.atan(x)).toBeGreaterThan(info.asymptotes[0].y);
    expect(Math.atan(x)).toBeLessThan(info.asymptotes[1].y);
  }
  expect(isValidViewport(info.viewport)).toBe(true);
});

it.each([null, "Arcsin", ["constructor", "x"], ["Arcsin", "a"], ["Arcsin", ["Multiply", 2, "x"]], ["Add", 1, ["Arctan", "x"]], ["Arccos", "x", 1]].map(json => [json]))("不为未知或变换后的函数 %j 添加错误标注", json => {
  expect(getInverseTrigGraphInfo(json)).toBeNull();
});

it("反函数记法归一化后使用相同标注", () => {
  const parsed = parseExpression(String.raw`\sin^{-1}(x)`);
  if (!parsed.ok) throw new Error(parsed.error.message);
  expect(getInverseTrigGraphInfo(parsed.value.mathJson)).toBe(getInverseTrigGraphInfo(["Arcsin", "x"]));
});

it("场景标注随公式、显隐和删除更新，不影响教学点", () => {
  const store = createLabStore(), compiler = new SceneCompiler(), id = store.getState().activeId!;
  const set = (latex: string): void => { store.getState().draft(id, latex); store.getState().commit(id, latex); };
  set(String.raw`\arcsin(x)`);
  expect(compiler.build(store.getState()).functionGuides).toHaveLength(1);
  expect(compiler.build(store.getState()).points).toEqual([]);
  set("x+");
  expect(compiler.build(store.getState()).functionGuides).toHaveLength(1);
  store.getState().toggle(id);
  expect(compiler.build(store.getState()).functionGuides).toEqual([]);
  store.getState().toggle(id);
  set(String.raw`\arctan(x)`);
  expect(compiler.build(store.getState()).functionGuides![0].info.asymptotes).toHaveLength(2);
  set("x^2");
  expect(compiler.build(store.getState()).functionGuides).toEqual([]);
  store.getState().remove(id);
  expect(compiler.build(store.getState()).functionGuides).toEqual([]);
});
