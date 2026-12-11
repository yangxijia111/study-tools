// @vitest-environment node
import { expect, it } from "vitest";
import { DEFAULT_VIEWPORT } from "@/domain/scene";
import { LIMITS } from "@/lib/limits";
import { sampleFunction } from "./sampling";

it.each([Math.asin, Math.acos])("已知的反三角函数闭区间边界应精确采样", evaluate => {
  const sampled = sampleFunction(x => Math.abs(x) <= 1 ? evaluate(x) : null, {}, DEFAULT_VIEWPORT, 800, 500, [-1, 1]);
  expect(sampled.segments).toHaveLength(1);
  const points = sampled.segments[0];
  expect(points[0]).toEqual({ x: -1, y: evaluate(-1) });
  expect(points.at(-1)).toEqual({ x: 1, y: evaluate(1) });
  expect(points.every(p => p.x >= -1 && p.x <= 1 && Number.isFinite(p.y))).toBe(true);
  expect(sampled.exhausted).toBe(false);
  expect(sampled.evaluations).toBeLessThanOrEqual(LIMITS.samples);
});

it("边界锚点不填补开区间或奇点，不接受非有限的锚点", () => {
  const sampled = sampleFunction(x => x === 0 ? null : 1 / x, {}, DEFAULT_VIEWPORT, 800, 500, [NaN, Infinity, -Infinity, 0, 1e308]);
  expect(sampled.segments.length).toBeGreaterThanOrEqual(2);
  for (const points of sampled.segments) {
    expect(points.every(p => p.x < 0) || points.every(p => p.x > 0)).toBe(true);
    expect(points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
  }
});
