// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createEmptyScene, DEFAULT_VIEWPORT, isValidViewport } from "./scene";
describe("场景与视口", () => {
  it("场景可序列化，实例间无共享可变状态", () => {
    const first=createEmptyScene(), second=createEmptyScene();
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
    first.viewport2D.xMin=-50;
    expect(second.viewport2D).toEqual(DEFAULT_VIEWPORT);
  });
  it.each([null, {}, {...DEFAULT_VIEWPORT,xMin:NaN}, {...DEFAULT_VIEWPORT,yMax:Infinity},
    {...DEFAULT_VIEWPORT,xMin:10}, {...DEFAULT_VIEWPORT,xMin:11},
    {...DEFAULT_VIEWPORT,xMax:1e7}, {...DEFAULT_VIEWPORT,xMin:0,xMax:1e-12}])("拒绝无效视口 %j", value => {
    expect(isValidViewport(value)).toBe(false);
  });
  it("接受默认视口及边界内的有限范围", () => {
    expect(isValidViewport(DEFAULT_VIEWPORT)).toBe(true);
    expect(isValidViewport({xMin:-1e6,xMax:1e6,yMin:-1,yMax:1})).toBe(true);
  });
});

