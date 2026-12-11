import {fireEvent,render,screen} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {useStore} from 'zustand';
import {createLabStore} from '@/stores/lab-store';
import {TaylorPanel} from './TaylorPanel';
let store:ReturnType<typeof createLabStore>;
vi.mock('@/stores/LabProvider',()=>({useLab:<T,>(selector:(state:ReturnType<typeof store.getState>)=>T)=>useStore(store,selector)}));
beforeEach(()=>{store=createLabStore();});
it('数值框输入展开中心、整数阶数与检查点偏移',()=>{
 const s=store.getState();s.draft('expression-1','x^2');s.commit('expression-1','x^2');s.taylorTo({enabled:true});
 render(<TaylorPanel/>);
 fireEvent.change(screen.getByRole('spinbutton',{name:'Taylor 展开中心数值'}),{target:{value:'1.25'}});
 const order=screen.getByRole('spinbutton',{name:'Taylor 阶数数值'});
 fireEvent.change(order,{target:{value:'2.2'}});fireEvent.keyDown(order,{key:'Enter'});
 fireEvent.change(screen.getByRole('spinbutton',{name:'Taylor 检查点偏移数值'}),{target:{value:'0.25'}});
 expect(store.getState().taylor).toMatchObject({center:1.25,order:2,offset:0.25});
 expect(screen.getByLabelText('Taylor 近似值')).toHaveTextContent('2.25');
 expect(screen.getByLabelText('Taylor 点误差')).toHaveTextContent('0');
});
it('阶数与中心控制更新多项式和点误差',()=>{
 const s=store.getState();s.draft('expression-1','x^2');s.commit('expression-1','x^2');s.taylorTo({enabled:true});render(<TaylorPanel/>);
 expect(screen.getByLabelText('Taylor 点误差')).toHaveTextContent('0');
 fireEvent.change(screen.getByLabelText('Taylor 阶数'),{target:{value:'1'}});expect(screen.getByLabelText('Taylor 点误差')).toHaveTextContent('0.25');
 fireEvent.change(screen.getByLabelText('Taylor 展开中心'),{target:{value:'1'}});expect(screen.getByLabelText('Taylor 近似值')).toHaveTextContent('2');
});
