import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useStore } from "zustand";
import { createLabStore } from "@/stores/lab-store";
import { getInverseTrigGraphInfo } from "@/math/inverse-trig-graph";
import { Graph2D } from "./Graph2D";

let store = createLabStore();
vi.mock("@/stores/LabProvider", () => ({
  useLab: <T,>(selector: (state: ReturnType<typeof store.getState>) => T) => useStore(store, selector),
  useLabStore: () => store,
}));
vi.mock("@/renderers/jsxgraph/board-adapter", () => ({ BoardAdapter: class {
  mount(): void {}
  render(): void {}
  destroy(): void {}
} }));

beforeEach(() => { store = createLabStore(); });
function setFormula(latex: string): void {
  const id = store.getState().activeId!;
  store.getState().draft(id, latex);
  store.getState().commit(id, latex);
}
async function openGraph(): Promise<void> {
  render(<Graph2D />);
  await waitFor(() => expect(screen.queryByText("正在加载坐标系…")).not.toBeInTheDocument());
}

it("闭区间端点说明与适合函数操作能恢复扭曲视口，不修改公式", async () => {
  setFormula(String.raw`\arcsin(x)`);
  store.getState().viewportTo({ xMin: 0.99, xMax: 1.01, yMin: -50, yMax: 50 });
  await openGraph();
  expect(screen.getByRole("note", { name: "当前函数的端点与渐近线" })).toHaveTextContent("曲线会到达它们");
  fireEvent.click(screen.getByRole("button", { name: "适合当前函数视图" }));
  expect(store.getState().viewport).toEqual(getInverseTrigGraphInfo(["Arcsin", "x"])!.viewport);
  expect(store.getState().expressions[0].rawLatex).toBe(String.raw`\arcsin(x)`);
});

it("切换到 arctan 显示渐近线说明，切换到其他公式或隐藏时撤下说明", async () => {
  setFormula(String.raw`\arctan(x)`);
  await openGraph();
  expect(screen.getByRole("note")).toHaveTextContent("水平渐近线");
  act(() => store.getState().toggle(store.getState().activeId!));
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "适合当前函数视图" })).not.toBeInTheDocument();
  act(() => { store.getState().toggle(store.getState().activeId!); setFormula("x^2"); });
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "适合当前函数视图" })).not.toBeInTheDocument();
});
