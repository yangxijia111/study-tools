import {fireEvent,render,screen} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {useStore} from 'zustand';
import {createLabStore} from '@/stores/lab-store';
import {GeometryMeasure} from './GeometryMeasure';
const store=createLabStore();
vi.mock('@/stores/LabProvider',()=>({useLab:<T,>(selector:(state:ReturnType<typeof store.getState>)=>T)=>useStore(store,selector)}));
it('测量选择与读数',()=>{store.getState().geometryAddLine('geo-p1','geo-p2','line');render(<GeometryMeasure/>);fireEvent.change(screen.getByLabelText('测量对象 1'),{target:{value:'geo-l1'}});fireEvent.change(screen.getByLabelText('测量对象 2'),{target:{value:store.getState().geometry.lines[1].id}});expect(screen.getByText('共线：可能重叠，本阶段不生成交点。')).toBeVisible();expect(screen.getByLabelText('方向夹角')).toHaveTextContent('0.000000°');});
