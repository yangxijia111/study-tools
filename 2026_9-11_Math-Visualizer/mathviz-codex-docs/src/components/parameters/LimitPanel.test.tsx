import {fireEvent,render,screen} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {useStore} from 'zustand';
import {createLabStore} from '@/stores/lab-store';
import {LimitPanel} from './LimitPanel';
let store:ReturnType<typeof createLabStore>;
vi.mock('@/stores/LabProvider',()=>({useLab:<T,>(selector:(state:ReturnType<typeof store.getState>)=>T)=>useStore(store,selector)}));
beforeEach(()=>{store=createLabStore();});
it('直接输入实际距离 h 与目标 c，保持对数滑块的旧数学含义',()=>{
 const s=store.getState();s.draft('expression-1','x^2');s.commit('expression-1','x^2');s.limitTo({enabled:true});
 render(<LimitPanel/>);
 fireEvent.change(screen.getByRole('spinbutton',{name:'极限目标 c数值'}),{target:{value:'1.25'}});
 fireEvent.change(screen.getByRole('spinbutton',{name:'极限接近程度数值'}),{target:{value:'0.003'}});
 expect(store.getState().limit).toMatchObject({c:1.25,h:0.003});
 expect(screen.getByLabelText('目标函数值')).toHaveTextContent('1.5625');
 fireEvent.change(screen.getByRole('slider',{name:'极限接近程度'}),{target:{value:'6'}});
 expect(store.getState().limit.h).toBeCloseTo(0.000001,12);
 expect(screen.getByRole('spinbutton',{name:'极限接近程度数值'})).toHaveValue(0.000001);
});
it('空点候选和接近程度可操作',()=>{
 const s=store.getState();s.draft('expression-1','x/x');s.commit('expression-1','x/x');s.limitTo({enabled:true});render(<LimitPanel/>);
 expect(screen.getByLabelText('目标函数值')).toHaveTextContent('不可用');expect(screen.getByLabelText('极限数值候选')).toHaveTextContent('1');
 fireEvent.change(screen.getByLabelText('极限接近程度'),{target:{value:'4'}});expect(store.getState().limit.h).toBe(0.0001);
});
