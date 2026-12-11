import {useState} from 'react';
import {fireEvent,render,screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe,expect,it,vi} from 'vitest';
import {NumericRangeControl} from './NumericRangeControl';

const base={label:'起点 a',ariaLabel:'积分起点 a',value:1,min:-10,max:10,step:0.1};
function Controlled({onChange=()=>{},...overrides}:Partial<typeof base>&{integer?:boolean;onChange?:(value:number)=>void}):React.JSX.Element {
 const props={...base,...overrides};
 const [value,setValue]=useState(props.value);
 return <NumericRangeControl {...props} value={value} onChange={next=>{setValue(next);onChange(next);}}/>;
}
const numberInput=()=>screen.getByRole('spinbutton',{name:'积分起点 a数值'});
const slider=()=>screen.getByRole('slider',{name:'积分起点 a'});

describe('NumericRangeControl',()=>{
 it('保留滑块名称并为数值框提供独立名称与相同边界',()=>{
  render(<Controlled/>);
  for(const input of [slider(),numberInput()]){
   expect(input).toHaveAttribute('min','-10');
   expect(input).toHaveAttribute('max','10');
  }
  expect(slider()).toHaveAttribute('step','0.1');
  expect(slider()).toHaveValue('1');
  expect(numberInput()).toHaveValue(1);
 });

 it('拖动滑块与合法数值输入均即时更新另一种控件',()=>{
  const update=vi.fn<(value:number)=>void>();render(<Controlled onChange={update}/>);
  fireEvent.change(slider(),{target:{value:'2.3'}});
  expect(update).toHaveBeenLastCalledWith(2.3);
  expect(numberInput()).toHaveValue(2.3);
  fireEvent.change(numberInput(),{target:{value:'-1.2'}});
  expect(update).toHaveBeenLastCalledWith(-1.2);
  expect(slider()).toHaveValue('-1.2');
 });

 it('非刻度小数保持数值框与真实 DOM 滑块精确同步',()=>{
  render(<Controlled/>);
  fireEvent.change(numberInput(),{target:{value:'2.35'}});
  expect(numberInput()).toHaveValue(2.35);
  expect(slider()).toHaveValue('2.35');
  fireEvent.blur(numberInput());
  expect(slider()).toHaveValue('2.35');
 });

 it('对数刻度数值框显示实际距离且不吸附任意距离的滑块位置',()=>{
  function Distance():React.JSX.Element {
   const [value,setValue]=useState(0.01);
   return <NumericRangeControl {...base} value={value} min={0.000001} max={1} step="any" onChange={setValue}
    sliderScale={{min:0,max:6,step:0.1,toSlider:distance=>-Math.log10(distance),fromSlider:exponent=>10**-exponent}}/>;
  }
  render(<Distance/>);
  fireEvent.change(numberInput(),{target:{value:'0.003'}});
  expect(numberInput()).toHaveValue(0.003);
  expect(Number((slider() as HTMLInputElement).value)).toBeCloseTo(-Math.log10(0.003),12);
  fireEvent.change(slider(),{target:{value:'4'}});
  expect(numberInput()).toHaveValue(0.0001);
 });

 it('允许临时清空并在失焦恢复最近合法值',()=>{
  const update=vi.fn<(value:number)=>void>();render(<Controlled onChange={update}/>);
  fireEvent.focus(numberInput());
  fireEvent.change(numberInput(),{target:{value:'2.4'}});
  update.mockClear();
  fireEvent.change(numberInput(),{target:{value:''}});
  expect(numberInput()).toHaveValue(null);
  expect(slider()).toHaveValue('2.4');
  expect(update).not.toHaveBeenCalled();
  fireEvent.blur(numberInput());
  expect(numberInput()).toHaveValue(2.4);
  expect(slider()).toHaveValue('2.4');
 });

 it.each(['not-a-number','1e309'])('非法或非有限输入 %s 不向调用方传递非法值',draft=>{
  const update=vi.fn<(value:number)=>void>();render(<Controlled onChange={update}/>);
  fireEvent.focus(numberInput());
  fireEvent.change(numberInput(),{target:{value:draft}});
  fireEvent.keyDown(numberInput(),{key:'Enter'});
  expect(numberInput()).toHaveValue(1);
  expect(update.mock.calls.every(([value]:[number])=>Number.isFinite(value))).toBe(true);
  expect(slider()).toHaveValue('1');
 });

 it.each([{draft:'12',expected:10},{draft:'-12',expected:-10}])('失焦将越界草稿 $draft 钳制至 $expected',({draft,expected})=>{
  const update=vi.fn<(value:number)=>void>();render(<Controlled onChange={update}/>);
  fireEvent.focus(numberInput());
  fireEvent.change(numberInput(),{target:{value:draft}});
  fireEvent.blur(numberInput());
  expect(numberInput()).toHaveValue(expected);
  expect(slider()).toHaveValue(String(expected));
  expect(update).toHaveBeenLastCalledWith(expected);
  expect(update.mock.calls.every(([value]:[number])=>value>=-10&&value<=10)).toBe(true);
 });

 it('浮点手输保留目标精度，滑块仍按最小值锚定步长去掉尾数',()=>{
  const update=vi.fn<(value:number)=>void>();render(<Controlled value={0.05} min={-0.25} max={0.85} step={0.1} onChange={update}/>);
  fireEvent.focus(numberInput());
  fireEvent.change(numberInput(),{target:{value:'0.08'}});
  fireEvent.keyDown(numberInput(),{key:'Enter'});
  expect(numberInput()).toHaveValue(0.08);
  expect(update).toHaveBeenLastCalledWith(0.08);
  fireEvent.change(slider(),{target:{value:'0.35000000000000003'}});
  expect(numberInput()).toHaveValue(0.35);
  expect((numberInput() as HTMLInputElement).value).toBe('0.35');
  expect(update).toHaveBeenLastCalledWith(0.35);
 });

 it('默认整数步长与偏移最小值不限制用户手输小数',()=>{
  const update=vi.fn<(value:number)=>void>();
  render(<Controlled value={1.5} min={0.5} max={5.5} step={1} onChange={update}/>);
  fireEvent.change(numberInput(),{target:{value:'2.35'}});
  fireEvent.blur(numberInput());
  expect(numberInput()).toHaveValue(2.35);
  expect(slider()).toHaveValue('2.35');
  expect(update).toHaveBeenLastCalledWith(2.35);
  fireEvent.change(slider(),{target:{value:'2.5'}});
  expect(numberInput()).toHaveValue(2.5);
 });

 it('显式整数控件不会把非整数或超出预算的值交给调用方',()=>{
  const update=vi.fn<(value:number)=>void>();render(<Controlled value={8} min={1} max={128} step={1} integer onChange={update}/>);
  fireEvent.change(numberInput(),{target:{value:'3.7'}});
  fireEvent.keyDown(numberInput(),{key:'Enter'});
  expect(numberInput()).toHaveValue(4);
  fireEvent.change(numberInput(),{target:{value:'100000000000000000000'}});
  fireEvent.blur(numberInput());
  expect(numberInput()).toHaveValue(128);
  expect(update.mock.calls.every(([value]:[number])=>Number.isInteger(value)&&value>=1&&value<=128)).toBe(true);
 });

 it('Escape 取消尚未接受的草稿，随后的失焦不提交草稿',()=>{
  const update=vi.fn<(value:number)=>void>();render(<Controlled value={3} onChange={update}/>);
  fireEvent.focus(numberInput());
  fireEvent.change(numberInput(),{target:{value:'42'}});
  fireEvent.keyDown(numberInput(),{key:'Escape'});
  fireEvent.blur(numberInput());
  expect(numberInput()).toHaveValue(3);
  expect(slider()).toHaveValue('3');
  expect(update.mock.calls.every(([value]:[number])=>value===3)).toBe(true);
 });

 it('编辑中收到外部值或范围更新时同步并丢弃旧草稿',()=>{
  const update=vi.fn<(value:number)=>void>();const {rerender}=render(<NumericRangeControl {...base} onChange={update}/>);
  fireEvent.focus(numberInput());
  fireEvent.change(numberInput(),{target:{value:''}});
  rerender(<NumericRangeControl {...base} value={7} onChange={update}/>);
  expect(numberInput()).toHaveValue(7);
  expect(slider()).toHaveValue('7');
  fireEvent.change(numberInput(),{target:{value:'9.9'}});
  rerender(<NumericRangeControl {...base} value={2} min={0} max={4} step={1} onChange={update}/>);
  fireEvent.blur(numberInput());
  expect(numberInput()).toHaveValue(2);
  expect(slider()).toHaveValue('2');
  expect(numberInput()).toHaveAttribute('max','4');
 });

 it('百万分之一步长和大整数保留实际可编辑精度',()=>{
  const update=vi.fn<(value:number)=>void>();const {unmount}=render(<Controlled value={0} min={0} max={0.000003} step={0.000001} onChange={update}/>);
  fireEvent.change(numberInput(),{target:{value:'0.000002'}});
  fireEvent.blur(numberInput());
  expect(numberInput()).toHaveValue(0.000002);
  expect(slider()).toHaveValue('0.000002');
  unmount();
  render(<Controlled value={1e15+5} min={1e15} max={1e15+10} step={1} onChange={update}/>);
  expect(numberInput()).toHaveValue(1e15+5);
  fireEvent.change(numberInput(),{target:{value:String(1e15+6)}});
  expect(update).toHaveBeenLastCalledWith(1e15+6);
  expect(slider()).toHaveValue(String(1e15+6));
 });

 it('禁用时两类控件均不可编辑',async()=>{
  const user=userEvent.setup();const update=vi.fn<(value:number)=>void>();
  render(<NumericRangeControl {...base} disabled onChange={update}/>);
  expect(numberInput()).toBeDisabled();expect(slider()).toBeDisabled();
  await user.type(numberInput(),'2');
  await user.click(slider());
  expect(update).not.toHaveBeenCalled();
 });

 it('自定义读数格式不会改变输入框内的可编辑数值',()=>{
  render(<NumericRangeControl {...base} value={1.2} formatValue={value=>`${value.toFixed(2)} 单位`} onChange={()=>{}}/>);
  expect(screen.getByText(/1\.20 单位/)).toBeVisible();
  expect(numberInput()).toHaveValue(1.2);
 });
});
