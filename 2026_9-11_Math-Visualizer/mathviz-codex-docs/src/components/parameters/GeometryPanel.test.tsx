import {fireEvent,render,screen} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {useStore} from 'zustand';
import {createLabStore} from '@/stores/lab-store';
import {GeometryPanel} from './GeometryPanel';
const store=createLabStore();
vi.mock('@/stores/LabProvider',()=>({useLab:<T,>(selector:(state:ReturnType<typeof store.getState>)=>T)=>useStore(store,selector)}));
it('坐标编辑校验、创建线和删除依赖',()=>{store.getState().geometryEnabled(true);render(<GeometryPanel/>);fireEvent.change(screen.getByLabelText('P1 x 坐标'),{target:{value:''}});fireEvent.click(screen.getByText('更新 P1 坐标'));expect(screen.getByText('请填写两个坐标。')).toBeVisible();fireEvent.change(screen.getByLabelText('P1 x 坐标'),{target:{value:'2'}});fireEvent.click(screen.getByText('更新 P1 坐标'));expect(screen.getByLabelText('线段 P1→P2 两点距离')).toHaveTextContent('2.000000');fireEvent.click(screen.getByText('创建线对象'));expect(store.getState().geometry.lines).toHaveLength(2);fireEvent.click(screen.getByText('删除 P1 及关联线'));expect(store.getState().geometry.lines).toHaveLength(0);});
