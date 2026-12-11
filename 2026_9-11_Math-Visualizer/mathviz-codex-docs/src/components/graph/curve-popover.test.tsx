import { act,render,screen,waitFor } from "@testing-library/react";
import { beforeEach,expect,it,vi } from "vitest";
import { useStore } from "zustand";
import { createLabStore } from "@/stores/lab-store";
import type { RendererCallbacks } from "@/renderers/jsxgraph/board-adapter";
import { Graph2D } from "./Graph2D";

let store=createLabStore(),callbacks:RendererCallbacks;
vi.mock("@/stores/LabProvider",()=>({
  useLab:<T,>(selector:(state:ReturnType<typeof store.getState>)=>T)=>useStore(store,selector),
  useLabStore:()=>store,
}));
vi.mock("@/renderers/jsxgraph/board-adapter",()=>({BoardAdapter:class {
  constructor(_host:HTMLElement,next:RendererCallbacks){callbacks=next;}
  mount():void{}
  render():void{}
  destroy():void{}
}}));
beforeEach(()=>{
  store=createLabStore();
  vi.stubGlobal("ResizeObserver",class {observe():void{}disconnect():void{}});
});
async function graph():Promise<string>{
  const id=store.getState().activeId!;
  store.getState().draft(id,String.raw`\arccos(x)`);
  store.getState().commit(id,String.raw`\arccos(x)`);
  render(<Graph2D/>);
  await waitFor(()=>expect(screen.queryByText("正在加载坐标系…")).not.toBeInTheDocument());
  return id;
}
it("hover曲线坐标显示并独立隐藏，原全局坐标继续更新",async()=>{
  const id=await graph();
  act(()=>{
    callbacks.coordinate({x:0.52,y:1.1});
    callbacks.curveHover?.({id,x:0.5,y:Math.PI/3,screenX:100,screenY:120,pointerX:102,pointerY:118});
  });
  expect(screen.getByLabelText("曲线上的点坐标")).toHaveAttribute("data-expression-id",id);
  expect(screen.getByLabelText("曲线上的点坐标")).toHaveTextContent("x ≈ 0.5");
  expect(screen.getByLabelText("指针坐标")).toHaveTextContent("x = 0.520");
  act(()=>callbacks.curveHover?.(null));
  expect(screen.queryByLabelText("曲线上的点坐标")).not.toBeInTheDocument();
  expect(screen.getByLabelText("指针坐标")).toHaveTextContent("y = 1.100");
});
it("点击展示已编译表达式，非法草稿保持原表达式，取消后隐藏",async()=>{
  const id=await graph();
  act(()=>callbacks.curvePick?.({id,x:0.5,y:Math.PI/3,screenX:100,screenY:120,pointerX:102,pointerY:118}));
  expect(screen.getByLabelText("曲线表达式")).toHaveTextContent("arccos");
  act(()=>{
    store.getState().draft(id,"x+");
    store.getState().commit(id,"x+");
  });
  expect(screen.getByLabelText("曲线表达式")).toHaveTextContent("arccos");
  expect(screen.getByLabelText("曲线表达式")).not.toHaveTextContent("x+");
  act(()=>callbacks.curvePick?.(null));
  expect(screen.queryByLabelText("曲线表达式")).not.toBeInTheDocument();
});
