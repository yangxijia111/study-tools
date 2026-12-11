import { render,screen } from "@testing-library/react";
import { describe,expect,it,vi } from "vitest";
import { LabShell } from "./LabShell";
vi.mock("@/app/lab/MathLabClient",()=>({default:()=> <section aria-label="数学工作区"/>}));
describe("实验室外壳",()=>{
 it("提供工作区与中文标题",()=>{render(<LabShell/>);expect(screen.getByRole("main")).toHaveAttribute("id","workspace");expect(screen.getByRole("heading",{level:1})).toHaveTextContent("从课本知识，到看得见的理解。");});
 it("提供键盘跳转入口",()=>{render(<LabShell/>);expect(screen.getByRole("link",{name:"跳转到工作区"})).toHaveAttribute("href","#workspace");});
});

