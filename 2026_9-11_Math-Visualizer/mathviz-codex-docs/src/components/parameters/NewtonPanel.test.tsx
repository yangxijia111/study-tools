import {fireEvent,render,screen} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {useStore} from 'zustand';
import {createLabStore} from '@/stores/lab-store';
import {NewtonPanel} from './NewtonPanel';
let store:ReturnType<typeof createLabStore>;
vi.mock('@/stores/LabProvider',()=>({useLab:<T,>(selector:(state:ReturnType<typeof store.getState>)=>T)=>useStore(store,selector)}));
beforeEach(()=>{store=createLabStore();});
it('数值框输入初始值与整数迭代步数，增加一步同步输入',()=>{
 const s=store.getState();s.draft('expression-1','x^2-2');s.commit('expression-1','x^2-2');s.newtonTo({enabled:true});
 render(<NewtonPanel/>);
 fireEvent.change(screen.getByRole('spinbutton',{name:'Newton 初始值数值'}),{target:{value:'2.25'}});
 const iterations=screen.getByRole('spinbutton',{name:'Newton 迭代步数数值'});
 fireEvent.change(iterations,{target:{value:'2.2'}});fireEvent.keyDown(iterations,{key:'Enter'});
 expect(store.getState().newton).toMatchObject({initial:2.25,iterations:2});
 expect(screen.getByLabelText('Newton 已执行步数')).toHaveTextContent('2');
 fireEvent.click(screen.getByText('增加一步'));
 expect(iterations).toHaveValue(3);
});
it('初始值、步数和停止原因可交互',()=>{
 const s=store.getState();s.draft('expression-1','x^2-2');s.commit('expression-1','x^2-2');s.newtonTo({enabled:true});render(<NewtonPanel/>);
 expect(screen.getByLabelText('Newton 迭代结果')).toHaveTextContent('1.41421356');
 fireEvent.click(screen.getByText('聚焦迭代路径'));expect(store.getState().viewport.xMin).toBeGreaterThan(1);
 fireEvent.change(screen.getByLabelText('Newton 迭代步数'),{target:{value:'1'}});expect(screen.getByLabelText('Newton 已执行步数')).toHaveTextContent('1');
 fireEvent.click(screen.getByText('增加一步'));expect(store.getState().newton.iterations).toBe(2);
 fireEvent.change(screen.getByLabelText('Newton 初始值'),{target:{value:'0'}});expect(screen.getByLabelText('Newton 停止原因')).toHaveTextContent('导数接近零');
});
