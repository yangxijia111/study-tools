import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (path: string): never => { throw new Error(`redirect:${path}`); },
}));

import Home from "./page";

describe("首页入口", () => {
  it("直接进入实验室", () => {
    expect(() => Home()).toThrow("redirect:/lab");
  });
});
