// @vitest-environment node
import { describe, expect, it } from "vitest";
import { sampleParametricCurve } from "./sampling";
import { DEFAULT_VIEWPORT } from "@/domain/scene";
import { LIMITS } from "@/lib/limits";

const points = (sample: ReturnType<typeof sampleParametricCurve>) => sample.segments.flat();
describe("参数曲线采样", () => {
  it("圆曲线闭合为一段连续折线，中点偏差受像素容差控制", () => {
    const sample = sampleParametricCurve({ fx: t => Math.cos(t), fy: t => Math.sin(t) }, {}, -Math.PI, Math.PI, DEFAULT_VIEWPORT, 791, 500);
    expect(sample.segments).toHaveLength(1);
    expect(sample.exhausted).toBe(false);
    const all = points(sample);
    // 半径 1 的圆：所有点都在视口内且距原点为 1。
    for (const p of all) {
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(1, 2);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(10);
    }
    expect(sample.evaluations).toBeLessThan(1000);
  });
  it("教材曲线 x=t²+1, y=4t−t² 的顶点被保留且形状正确", () => {
    const sample = sampleParametricCurve({ fx: t => t * t + 1, fy: t => 4 * t - t * t }, {}, -3, 3, DEFAULT_VIEWPORT, 791, 500);
    expect(sample.segments.length).toBeGreaterThan(0);
    const all = points(sample);
    const top = all.reduce((a, b) => (b.y > a.y ? b : a));
    expect(top.y).toBeCloseTo(4, 1);
    expect(top.x).toBeCloseTo(5, 1);
    // 消参恒等式 (y+x-1)² = 16(x-1)：同时覆盖 t≥0 与 t<0 两个分支。
    for (const p of all) {
      expect(p.x).toBeGreaterThanOrEqual(1);
      expect((p.y + p.x - 1) ** 2).toBeCloseTo(16 * (p.x - 1), 1);
    }
  });
  it("直线不触发过度细分，预算保持低位", () => {
    const sample = sampleParametricCurve({ fx: t => 2 * t, fy: t => 3 * t - 1 }, {}, -5, 5, DEFAULT_VIEWPORT);
    // 800px 宽 → 267 个初始区间：仅端点与中点各求值一次，无细分。
    expect(sample.evaluations).toBeLessThanOrEqual(267 + 268);
    expect(sample.segments).toHaveLength(1);
  });
  it("尖点保持连续（深度用尽仍连接中点）", () => {
    // x=t³, y=|t| 在原点有尖点；曲线不应在原点断开。
    const sample = sampleParametricCurve({ fx: t => t * t * t, fy: t => Math.abs(t) }, {}, -2, 2, DEFAULT_VIEWPORT, 791, 500);
    const all = points(sample);
    const near = all.filter(p => Math.abs(p.y) < 0.2).sort((a, b) => a.x - b.x);
    expect(near.length).toBeGreaterThan(2);
    expect(near.some(p => p.x < 0)).toBe(true);
    expect(near.some(p => p.x > 0)).toBe(true);
  });
  it("NaN 分量断段且不跨过空洞", () => {
    const sample = sampleParametricCurve({ fx: t => (Math.abs(t) < 1 ? NaN : Math.cos(t)), fy: t => Math.sin(t) }, {}, -Math.PI, Math.PI, DEFAULT_VIEWPORT);
    expect(sample.segments.length).toBeGreaterThanOrEqual(2);
    for (const segment of sample.segments)
      for (const p of segment) expect(Math.abs(Math.atan2(p.y, p.x))).toBeGreaterThan(1);
  });
  it("null 分量（定义域外）产生断段", () => {
    const sample = sampleParametricCurve({ fx: t => (t < 0 ? null : t), fy: t => t * t }, {}, -5, 5, DEFAULT_VIEWPORT);
    for (const p of points(sample)) expect(p.x).toBeGreaterThanOrEqual(0);
    expect(sample.segments.length).toBeGreaterThanOrEqual(1);
  });
  it("高频曲线触发布算上限且不产生错误报告", () => {
    const sample = sampleParametricCurve({ fx: t => Math.sin(4321 * t), fy: t => Math.cos(4321 * t) }, {}, -10, 10, DEFAULT_VIEWPORT);
    expect(sample.evaluations).toBeLessThanOrEqual(LIMITS.samples);
    expect(sample.exhausted).toBe(true);
  });
  it("离屏远端不画超长穿屏线", () => {
    // t→0 时 x→∞：输出点只会落在扩展视口 [xMin-span, xMax+span] 内（与显函数的裁剪余量一致）。
    const sample = sampleParametricCurve({ fx: t => 1 / t, fy: t => t }, {}, -1, 1, DEFAULT_VIEWPORT);
    for (const p of points(sample)) {
      expect(p.x).toBeGreaterThanOrEqual(-30);
      expect(p.x).toBeLessThanOrEqual(30);
      expect(Number.isFinite(p.x)).toBe(true);
    }
  });
  it("非法参数直接返回空结果", () => {
    const fns = { fx: () => 1, fy: () => 1 };
    for (const [tMin, tMax] of [[NaN, 1], [0, NaN], [Infinity, 2], [2, 2], [5, 1], [0, 1e8]] as const) {
      const sample = sampleParametricCurve(fns, {}, tMin, tMax, DEFAULT_VIEWPORT);
      expect(sample.segments).toEqual([]);
      expect(sample.evaluations).toBe(0);
    }
    expect(sampleParametricCurve(fns, {}, 0, 1, { ...DEFAULT_VIEWPORT, xMax: NaN }).evaluations).toBe(0);
  });
  it("自由参数参与求值", () => {
    const sample = sampleParametricCurve({ fx: (t, p) => p["a"] * t, fy: t => t }, { a: 2 }, -1, 1, DEFAULT_VIEWPORT);
    for (const p of points(sample)) expect(p.x).toBeCloseTo(2 * p.y, 8);
  });
});
