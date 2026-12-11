import { beforeEach,afterEach,it,expect,vi } from "vitest";
import { BoardAdapter } from "./board-adapter";
import { createEmptyScene } from "@/domain/scene";
import type { RenderFrame } from "@/math/scene-frame";
import { getInverseTrigGraphInfo } from "@/math/inverse-trig-graph";
const mock=vi.hoisted(()=>{
 const handlers=new Map<string,()=>void>();
 const board={on:vi.fn((name:string,handler:()=>void)=>handlers.set(name,handler)),getBoundingBox:vi.fn(()=>[-10,6,10,-6]),setBoundingBox:vi.fn(),resizeContainer:vi.fn(),suspendUpdate:vi.fn(),unsuspendUpdate:vi.fn(),removeObject:vi.fn(),create:vi.fn((_type:string,data:number[][])=>({dataX:data[0],dataY:data[1],setPosition:vi.fn(),setAttribute:vi.fn(),rendNode:document.createElementNS("http://www.w3.org/2000/svg","path"),on:vi.fn()}))};
 return {board,handlers,init:vi.fn(()=>board),free:vi.fn(),disconnect:vi.fn()};
});
vi.mock("jsxgraph",()=>({default:{JSXGraph:{initBoard:mock.init,freeBoard:mock.free}}}));
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal("ResizeObserver",class{observe():void{}disconnect():void{mock.disconnect();}});});
afterEach(()=>vi.unstubAllGlobals());
function frame():RenderFrame{return {scene:{...createEmptyScene(),objects:[{id:"f",type:"function2d",expressionId:"f",variable:"x",visible:true,styleToken:0}]},functions:new Map([["f",x=>x*x]]),parametrics:new Map(),issues:[]};}
it("复用 board/曲线，显隐删除释放对象，卸载释放资源",()=>{
 const host=document.createElement("div"),callbacks={viewport:vi.fn(),coordinate:vi.fn(),select:vi.fn(),issues:vi.fn()};
 const adapter=new BoardAdapter(host,callbacks);adapter.mount();adapter.mount();
 adapter.render(frame());const count=mock.board.create.mock.calls.length;expect(count).toBeGreaterThan(0);
 adapter.render(frame());expect(mock.board.create).toHaveBeenCalledTimes(count);expect(mock.init).toHaveBeenCalledTimes(1);
 const hidden=frame();hidden.scene.objects[0].visible=false;adapter.render(hidden);expect(mock.board.removeObject).toHaveBeenCalledTimes(count);
 adapter.destroy();adapter.destroy();expect(mock.free).toHaveBeenCalledTimes(1);expect(mock.disconnect).toHaveBeenCalled();
});
it("用户视口回写，外部视口更新不反馈成循环",()=>{
 const callback=vi.fn(),adapter=new BoardAdapter(document.createElement("div"),{viewport:callback,coordinate:vi.fn(),select:vi.fn(),issues:vi.fn()});adapter.mount();
 const external=frame();external.scene.viewport2D={xMin:-5,xMax:5,yMin:-3,yMax:3};adapter.render(external);expect(callback).not.toHaveBeenCalled();
 mock.board.getBoundingBox.mockReturnValue([-4,3,6,-3]);mock.handlers.get("boundingbox")!();expect(callback).toHaveBeenCalledWith({xMin:-4,xMax:6,yMin:-3,yMax:3});adapter.destroy();
});


it('单个曲线创建失败不会阻止其他曲线',()=>{
 const issues=vi.fn(),adapter=new BoardAdapter(document.createElement('div'),{viewport:vi.fn(),coordinate:vi.fn(),select:vi.fn(),issues});adapter.mount();
 mock.board.create.mockImplementationOnce(()=>{throw new Error('renderer failure');});
 const two=frame();two.scene.objects.push({id:'g',type:'function2d',expressionId:'g',variable:'x',visible:true,styleToken:0});two.functions=new Map([['f',x=>x],['g',x=>x*x]]);
 adapter.render(two);expect(issues).toHaveBeenCalledWith([expect.stringContaining('暂时无法绘制')]);expect(mock.board.create.mock.calls.length).toBeGreaterThan(1);adapter.destroy();
});
it('视口外或非有限教学点不创建图形',()=>{
 const adapter=new BoardAdapter(document.createElement('div'),{viewport:vi.fn(),coordinate:vi.fn(),select:vi.fn(),issues:vi.fn()});adapter.mount();
 const f:RenderFrame={scene:createEmptyScene(),functions:new Map(),parametrics:new Map(),issues:[],points:[{name:'A',x:1,y:1e308},{name:'B',x:Infinity,y:0}]};
 adapter.render(f);expect(mock.board.create).not.toHaveBeenCalled();adapter.destroy();
});
it('积分多边形复用并在关闭时释放',()=>{
 const adapter=new BoardAdapter(document.createElement('div'),{viewport:vi.fn(),coordinate:vi.fn(),select:vi.fn(),issues:vi.fn()});adapter.mount();
 const f:RenderFrame={scene:createEmptyScene(),functions:new Map(),parametrics:new Map(),issues:[],polygons:[{kind:'rectangle',negative:false,vertices:[{x:0,y:0},{x:0,y:2},{x:1,y:2},{x:1,y:0}]}]};
 adapter.render(f);expect(mock.board.create).toHaveBeenCalledTimes(1);
 adapter.render(f);expect(mock.board.create).toHaveBeenCalledTimes(1);
 adapter.render({...f,polygons:[]});expect(mock.board.removeObject).toHaveBeenCalledTimes(1);adapter.destroy();
});
it('Newton 路径裁剪、复用及关闭清理',()=>{
 const adapter=new BoardAdapter(document.createElement('div'),{viewport:vi.fn(),coordinate:vi.fn(),select:vi.fn(),issues:vi.fn()});adapter.mount();
 const f:RenderFrame={scene:createEmptyScene(),functions:new Map(),parametrics:new Map(),issues:[],segments:[{kind:'tangent',step:0,from:{x:0,y:1e308},to:{x:1,y:0}}]};
 adapter.render(f);expect(mock.board.create).toHaveBeenCalledTimes(1);
 const coordinates=mock.board.create.mock.calls[0][1];expect(coordinates.flat().every(Number.isFinite)).toBe(true);expect(Math.max(...coordinates[1])).toBeLessThanOrEqual(6);
 adapter.render(f);expect(mock.board.create).toHaveBeenCalledTimes(1);adapter.render({...f,segments:[]});expect(mock.board.removeObject).toHaveBeenCalledTimes(1);adapter.destroy();
});
it('参数曲线按 t 范围采样绘制，不可见时不绘制',()=>{
 const issues=vi.fn(),adapter=new BoardAdapter(document.createElement('div'),{viewport:vi.fn(),coordinate:vi.fn(),select:vi.fn(),issues});adapter.mount();
 const f:RenderFrame={scene:{...createEmptyScene(),objects:[{id:'p',type:'parametric2d',expressionId:'p',tMin:0,tMax:Math.PI/2,visible:true,styleToken:0}]},functions:new Map(),parametrics:new Map([['p',{fx:t=>Math.cos(t),fy:t=>Math.sin(t)}]]),issues:[]};
 adapter.render(f);expect(mock.board.create).toHaveBeenCalledTimes(1);
 const coordinates=mock.board.create.mock.calls[0][1];
 // t∈[0,π/2] 的单位圆弧：x 从 1 到 0，y 从 0 到 1。
 expect(coordinates[0][0]).toBeCloseTo(1,6);expect(coordinates[1][0]).toBeCloseTo(0,6);
 expect(coordinates[0].every(Number.isFinite)).toBe(true);expect(coordinates[1].every(Number.isFinite)).toBe(true);
 const hidden:RenderFrame={...f,scene:{...f.scene,objects:[{...f.scene.objects[0]!,visible:false} as typeof f.scene.objects[0]]}};
 adapter.render(hidden);expect(mock.board.removeObject).toHaveBeenCalled();adapter.destroy();
});

it('反三角函数曲线精确连接实心端点，标记复用并随选择移除',()=>{
 const adapter=new BoardAdapter(document.createElement('div'),{viewport:vi.fn(),coordinate:vi.fn(),select:vi.fn(),issues:vi.fn()});adapter.mount();
 const f=frame();f.scene.activeObjectId='f';f.functions=new Map([['f',x=>Math.abs(x)<=1?Math.asin(x):null]]);
 f.functionGuides=[{expressionId:'f',styleToken:0,info:getInverseTrigGraphInfo(['Arcsin','x'])!}];
 adapter.render(f);
 const coordinates=mock.board.create.mock.calls.find(([type])=>type==='curve')![1];
 expect([coordinates[0][0],coordinates[1][0]]).toEqual([-1,-Math.PI/2]);
 expect([coordinates[0].at(-1),coordinates[1].at(-1)]).toEqual([1,Math.PI/2]);
 expect(mock.board.create.mock.calls.filter(([type])=>type==='point').map(([,data])=>data)).toEqual([[-1,-Math.PI/2],[1,Math.PI/2]]);
 const markers=mock.board.create.mock.results.map(r=>r.value.rendNode).filter(node=>node.hasAttribute('data-function-endpoint'));
 expect(markers).toHaveLength(2);expect(markers.every(node=>!node.hasAttribute('data-lesson-point'))).toBe(true);
 adapter.render(f);expect(mock.board.create).toHaveBeenCalledTimes(3);
 const arccos={...f,functions:new Map([['f',(x:number)=>Math.abs(x)<=1?Math.acos(x):null]]),functionGuides:[{expressionId:'f',styleToken:0,info:getInverseTrigGraphInfo(['Arccos','x'])!}]};
 adapter.render(arccos);expect(mock.board.create).toHaveBeenCalledTimes(3);
 const left=mock.board.create.mock.results.map(r=>r.value).find(point=>point.rendNode.getAttribute('data-function-endpoint')==='f:endpoint:0')!;
 expect(left.setPosition).toHaveBeenLastCalledWith(undefined,[-1,Math.PI]);
 expect(left.setAttribute).toHaveBeenLastCalledWith(expect.objectContaining({name:'(−1, π)'}));
 adapter.render({...f,scene:{...f.scene,activeObjectId:null}});expect(mock.board.removeObject).toHaveBeenCalledTimes(2);
 adapter.destroy();
});

it('arctan 渐近线独立于函数曲线，平移时复用并随隐藏清理',()=>{
 const adapter=new BoardAdapter(document.createElement('div'),{viewport:vi.fn(),coordinate:vi.fn(),select:vi.fn(),issues:vi.fn()});adapter.mount();
 const f=frame();f.scene.activeObjectId='f';f.functions=new Map([['f',Math.atan]]);
 f.functionGuides=[{expressionId:'f',styleToken:0,info:getInverseTrigGraphInfo(['Arctan','x'])!}];
 adapter.render(f);
 const guides=mock.board.create.mock.results.map(r=>r.value).filter(curve=>curve.rendNode.hasAttribute('data-function-asymptote'));
 expect(guides.map(curve=>curve.dataY)).toEqual([[-Math.PI/2,-Math.PI/2],[Math.PI/2,Math.PI/2]]);
 expect(mock.board.create.mock.calls.some(([type])=>type==='point')).toBe(false);
 adapter.render({...f,scene:{...f.scene,viewport2D:{xMin:-3,xMax:5,yMin:-2,yMax:2}}});
 expect(mock.board.create).toHaveBeenCalledTimes(3);expect(guides.every(curve=>JSON.stringify(curve.dataX)==='[-3,5]')).toBe(true);
 adapter.render({...f,functionGuides:[],scene:{...f.scene,objects:[]}});expect(mock.board.removeObject).toHaveBeenCalledTimes(3);
 adapter.destroy();
});
