import { beforeEach,expect,it,vi } from "vitest";
import { BoardAdapter } from "./board-adapter";
import { createEmptyScene } from "@/domain/scene";
import type { RenderFrame } from "@/math/scene-frame";

const mock=vi.hoisted(()=>({
  board:{on:vi.fn(),setBoundingBox:vi.fn(),suspendUpdate:vi.fn(),unsuspendUpdate:vi.fn(),removeObject:vi.fn(),create:vi.fn((_type:string,data:number[][])=>({dataX:data[0],dataY:data[1],setAttribute:vi.fn(),rendNode:document.createElementNS("http://www.w3.org/2000/svg","path")}))},
}));
vi.mock("jsxgraph",()=>({default:{JSXGraph:{initBoard:()=>mock.board,freeBoard:vi.fn()}}}));
beforeEach(()=>{
  vi.stubGlobal("ResizeObserver",class{observe():void{}disconnect():void{}});
  vi.stubGlobal("requestAnimationFrame",(fn:FrameRequestCallback)=>{fn(0);return 1;});
  vi.stubGlobal("cancelAnimationFrame",vi.fn());
});
function graph(){
  const host=document.createElement("div");
  vi.spyOn(host,"getBoundingClientRect").mockReturnValue({left:0,top:0,right:400,bottom:400,width:400,height:400,x:0,y:0,toJSON:()=>({})});
  const callbacks={viewport:vi.fn(),coordinate:vi.fn(),select:vi.fn(),issues:vi.fn(),curveHover:vi.fn(),curvePick:vi.fn()};
  const adapter=new BoardAdapter(host,callbacks);
  adapter.mount();
  const frame:RenderFrame={
    scene:{...createEmptyScene(),viewport2D:{xMin:-2,xMax:2,yMin:-2,yMax:2},objects:[{id:"f",type:"function2d",expressionId:"f",variable:"x",visible:true,styleToken:0}]},
    functions:new Map([["f",()=>0]]),parametrics:new Map(),issues:[],
  };
  adapter.render(frame);
  const pointer=(type:string,x:number,y:number,buttons=0):void=>{
    const event=new Event(type);
    Object.assign(event,{clientX:x,clientY:y,pointerId:1,button:0,buttons});
    host.dispatchEvent(event);
  };
  return {adapter,callbacks,pointer,frame};
}
it("点击只在抬起时选曲线，平移拖拽和空白点击不会误选",()=>{
  const {adapter,callbacks,pointer}=graph();
  pointer("pointerdown",200,200,1);
  expect(callbacks.select).not.toHaveBeenCalled();
  pointer("pointerup",200,200);
  expect(callbacks.select).toHaveBeenCalledExactlyOnceWith("f");
  expect(callbacks.curvePick).toHaveBeenLastCalledWith(expect.objectContaining({id:"f",x:0,y:0}));
  callbacks.select.mockClear();
  pointer("pointerdown",200,200,1);pointer("pointermove",240,200,1);pointer("pointerup",240,200);
  expect(callbacks.select).not.toHaveBeenCalled();
  pointer("pointerdown",200,100,1);pointer("pointerup",200,100);
  expect(callbacks.curvePick).toHaveBeenLastCalledWith(null);
  adapter.destroy();
});
it("拖到图外释放后重入可以继续hover，视口内容更新清理旧浮窗",()=>{
  const {adapter,callbacks,pointer,frame}=graph();
  pointer("pointerdown",200,200,1);pointer("pointermove",240,200,1);pointer("pointerleave",410,200,1);
  expect(callbacks.curveHover).toHaveBeenLastCalledWith(null);
  pointer("pointermove",200,200);
  expect(callbacks.curveHover).toHaveBeenLastCalledWith(expect.objectContaining({id:"f"}));
  adapter.render({...frame,scene:{...frame.scene,revision:frame.scene.revision+1}});
  expect(callbacks.curveHover).toHaveBeenLastCalledWith(null);
  expect(callbacks.curvePick).toHaveBeenLastCalledWith(null);
  adapter.destroy();
  callbacks.curveHover.mockClear();
  pointer("pointermove",200,200);
  expect(callbacks.curveHover).not.toHaveBeenCalled();
});
