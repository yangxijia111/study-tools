
import { expect,test,type Locator } from "@playwright/test";
async function latex(field:Locator,value:string):Promise<void>{
 await field.evaluate((element,value)=>{(element as HTMLElement&{value:string}).value=value;element.dispatchEvent(new Event("input",{bubbles:true}));},value);
}
test('陡峭函数保留可见曲线且不耗尽采样预算',async({page})=>{
 await page.goto('/lab');const field=page.locator('math-field').first();await expect(field).toBeVisible();
 for(const formula of ['1000000x','1000000(x-0.01)^2']){
  await latex(field,formula);
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('mathviz.snapshot.v1')??'null')?.expressions[0]?.lastValidLatex)).toBe(formula);
  const paths=page.locator('[data-expression-id]');await expect(paths).toHaveCount(1);
  expect(await paths.first().getAttribute('d')).not.toMatch(/NaN|Infinity/);
  await expect(page.getByText('部分曲线已达到采样上限，请缩小范围或简化公式。')).toHaveCount(0);
 }
});
test("真实曲线、多函数、参数更新和错误保留",async({page},info)=>{
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
 await page.goto("/lab");await expect(page.locator(".graph-board svg")).toBeVisible();
 const field=page.locator("math-field").first();await expect(field).toBeVisible();await latex(field,"a x^2");
 const paths=page.locator("[data-expression-id]");await expect(paths).toHaveCount(1);
 const old=await paths.first().getAttribute("d");expect(old).toBeTruthy();
 await page.getByRole("slider",{name:"参数 a"}).fill("2");await expect.poll(()=>paths.first().getAttribute("d")).not.toBe(old);
 const valid=await paths.first().getAttribute("d");await latex(field,"x+");await expect(page.getByText(/已保留上次合法结果/)).toBeVisible();
 expect(await paths.first().getAttribute("d")).toBe(valid);
 await page.getByRole("button",{name:"添加表达式"}).click();await expect(page.locator("math-field")).toHaveCount(2);
 await latex(page.locator("math-field").nth(1),String.raw`\sin(x)`);await expect(paths).toHaveCount(2);
 await page.getByRole("button",{name:"隐藏表达式 1"}).click();await expect(paths).toHaveCount(1);
 await page.getByRole("button",{name:"删除表达式 2"}).click();await expect(paths).toHaveCount(0);
 await page.getByRole("button",{name:"显示表达式 1"}).click();await expect(paths).toHaveCount(1);
 expect(await page.locator(".graph-board svg").count()).toBe(1);
 expect(errors).toEqual([]);await page.screenshot({path:info.outputPath("graph.png"),fullPage:true});
});
test("视口缩放、键盘平移、指针坐标与重置",async({page})=>{
 await page.goto("/lab");const board=page.locator(".graph-board");await expect(board.locator("svg")).toBeVisible();
 const viewport=page.getByLabel("当前视口");await expect(viewport).toHaveAttribute("data-x-min","-10");
 await page.getByRole("button",{name:"放大图像"}).click();await expect(viewport).toHaveAttribute("data-x-min","-8");
 await board.focus();await page.keyboard.press("ArrowRight");await expect.poll(()=>viewport.getAttribute("data-x-min")).not.toBe("-8");
 await board.hover();await expect(page.getByLabel("指针坐标")).toContainText("x =");
 await page.getByRole("button",{name:"重置视图"}).click();await expect(viewport).toHaveAttribute("data-x-min","-10");
 await board.hover();await page.mouse.wheel(0,-300);await expect.poll(()=>viewport.getAttribute("data-x-min")).not.toBe("-10");
 await page.getByRole("button",{name:"重置视图"}).click();
 // Drag a visible blank corner; the centered empty-state examples are clickable.
 await board.hover({position:{x:30,y:30}});
 const box=await board.boundingBox();if(!box)throw new Error("No board");
 await page.mouse.move(box.x+30,box.y+30);await page.mouse.down();await page.mouse.move(box.x+box.width*0.3,box.y+30,{steps:8});await page.mouse.up();
 await expect.poll(()=>viewport.getAttribute("data-x-min")).not.toBe("-10");
 await page.getByRole("button",{name:"重置视图"}).click();await expect(viewport).toHaveAttribute("data-x-min","-10");
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test("倒数函数分段绘制，SVG 不包含非有限坐标",async({page})=>{
 await page.goto("/lab");const field=page.locator("math-field");await expect(field).toBeVisible();await latex(field,"1/x");
 const paths=page.locator("[data-expression-id]");await expect.poll(()=>paths.count()).toBeGreaterThanOrEqual(2);
 for(const d of await paths.evaluateAll(elements=>elements.map(e=>e.getAttribute("d")))){expect(d).toBeTruthy();expect(d).not.toMatch(/NaN|Infinity/);}
});
test("参数方程 x=t²+1, y=4t−t² 绘制参数曲线，范围与显式 t 范围生效",async({page})=>{
 await page.goto("/lab");const field=page.locator("math-field");await expect(field).toBeVisible();
 await latex(field,"x=t^2+1,y=4t-t^2");
 await expect(page.getByText("✓ 参数曲线（以 t 为参数）")).toBeVisible();
 await expect(page.locator(".formula-input i").first()).toHaveText("x, y =");
 const paths=page.locator("[data-expression-id]");await expect(paths).toHaveCount(1);
 expect(await paths.first().getAttribute("d")).not.toMatch(/NaN|Infinity/);
 // t 范围作为第三个元素输入后曲线被裁短（顶点仍保留，采样点数明显减少）。
 const full=await paths.first().getAttribute("d");
 await latex(field,"x=t^2+1,y=4t-t^2,0\\le t\\le 2");
 await expect.poll(async()=>await paths.first().getAttribute("d")).not.toBe(full);
 await expect(paths).toHaveCount(1);
 await latex(field,"x=x+t,y=t^2");
 await expect(page.getByText(/参数方程右侧只能包含 t/)).toBeVisible();
});
