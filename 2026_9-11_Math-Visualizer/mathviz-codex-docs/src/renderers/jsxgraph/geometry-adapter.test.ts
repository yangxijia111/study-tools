import {expect,it,vi} from 'vitest';
import type {Board} from 'jsxgraph';
import {GeometryAdapter} from './geometry-adapter';
import {createGeometry} from '@/domain/geometry';
vi.mock('jsxgraph',()=>({default:{COORDS_BY_USER:0}}));
it('复用点、传播拖动、恢复退化线并清理事件',()=>{
 const elements:{x:number;y:number;X:()=>number;Y:()=>number;setPosition:ReturnType<typeof vi.fn>;setAttribute:ReturnType<typeof vi.fn>;on:ReturnType<typeof vi.fn>;off:ReturnType<typeof vi.fn>;rendNode:HTMLElement}[]=[];
 const create=vi.fn((_type:string,args:unknown[])=>{const e={x:Number(args[0]),y:Number(args[1]),X:()=>e.x,Y:()=>e.y,setPosition:vi.fn((_mode:number,xy:number[])=>{e.x=xy[0];e.y=xy[1];}),setAttribute:vi.fn(),on:vi.fn(),off:vi.fn(),rendNode:document.createElement('div')};elements.push(e);return e;});
 const removeObject=vi.fn(),move=vi.fn();
 // Minimal third-party Board boundary fixture: only the adapter-owned API is exercised.
 const adapter=new GeometryAdapter({create,removeObject} as unknown as Board,move),g=createGeometry();
 adapter.render([...g.points,...g.lines]);adapter.render([...g.points,...g.lines]);expect(create).toHaveBeenCalledTimes(3);expect(create.mock.calls[2][0]).toBe('line');
 elements[0].x=7;elements[0].y=8;elements[0].on.mock.calls[0][1]();expect(move).toHaveBeenCalledWith('geo-p1',7,8);
 g.points[0].x=2;g.points[0].y=3;expect(adapter.render([...g.points,...g.lines])).toHaveLength(1);expect(removeObject).toHaveBeenCalledTimes(1);
 g.points[0].x=0;adapter.render([...g.points,...g.lines]);expect(create).toHaveBeenCalledTimes(4);adapter.clear();expect(elements[0].off).toHaveBeenCalledWith('drag',expect.any(Function));expect(removeObject).toHaveBeenCalledTimes(4);
});
