import { render,screen,fireEvent } from "@testing-library/react";
import { describe,it,expect,vi } from "vitest";
import { LabProvider } from "@/stores/LabProvider";
import { MathKeyboard } from "./MathKeyboard";
const field=vi.hoisted(()=>({focus:vi.fn(),insert:vi.fn(),executeCommand:vi.fn(),value:"x",getBoundingClientRect:()=>({left:20,bottom:100})}));
vi.mock("@/components/math-input/registry",()=>({useRegistry:()=>new Map([["expression-1",field]])}));
describe("专用数学键盘",()=>{
 it("插入模板到活动输入框，支持分类箭头与折叠",()=>{
  render(<LabProvider><MathKeyboard/></LabProvider>);
  expect(screen.queryByLabelText("数学键盘")).not.toBeInTheDocument();
  fireEvent(window,new CustomEvent("mathviz-keyboard-open",{detail:"expression-1"}));
  fireEvent.click(screen.getByRole("button",{name:"插入x"}));expect(field.insert).toHaveBeenCalledWith("x",{selectionMode:"placeholder"});
  const tab=screen.getByRole("tab",{name:"基础"});fireEvent.keyDown(tab,{key:"ArrowRight"});
  expect(screen.getByRole("tab",{name:"代数"})).toHaveAttribute("aria-selected","true");
  fireEvent.click(screen.getByRole("button",{name:"插入分数"}));expect(field.insert).toHaveBeenCalledWith(String.raw`\frac{#@}{#?}`,{selectionMode:"placeholder"});
  fireEvent.click(screen.getByRole("button",{name:"关闭数学键盘"}));expect(screen.queryByRole("tabpanel")).not.toBeInTheDocument();
 });
});

