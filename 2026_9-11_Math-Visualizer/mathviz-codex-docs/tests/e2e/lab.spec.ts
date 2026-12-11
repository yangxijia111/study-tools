import { expect,test,type Locator } from '@playwright/test';
async function latex(field:Locator,value:string):Promise<void> {
  await field.evaluate((element,value)=>{(element as HTMLElement & {value:string}).value=value;element.dispatchEvent(new Event('input',{bubbles:true}));},value);
}
test('数学输入、参数、错误恢复和本地保存',async({page},info)=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('/');await expect(page).toHaveURL(/\/lab$/);
  const field=page.locator('math-field').first();await expect(field).toBeVisible();
  await latex(field,'a x^2');await expect(page.getByText('✓ 公式有效')).toBeVisible();
  const slider=page.getByRole('slider',{name:'参数 a'});await expect(slider).toBeVisible();await slider.fill('2');
  await page.getByRole('button',{name:'添加表达式'}).click();await expect(page.locator('math-field')).toHaveCount(2);
  await latex(page.locator('math-field').nth(1),'a+x');await expect(page.getByText('✓ 公式有效')).toHaveCount(2);
  await page.getByRole('button',{name:'隐藏表达式 1'}).click();await expect(page.getByRole('button',{name:'显示表达式 1'})).toBeVisible();
  await latex(field,'x+');await expect(page.getByText(/已保留上次合法结果/)).toBeVisible();
  await expect(slider).toHaveValue('2');
  await page.waitForTimeout(350);await page.reload();await expect(page.locator('math-field')).toHaveCount(2);
  await expect(page.getByText(/已保留上次合法结果/)).toBeVisible();await expect(page.getByRole('slider',{name:'参数 a'})).toHaveValue('2');
  await page.getByRole('button',{name:'删除表达式 2'}).click();await expect(page.locator('math-field')).toHaveCount(1);
  await latex(page.locator('math-field').first(),'x^3');await expect(page.getByText('✓ 公式有效')).toBeVisible();await expect(page.getByRole('slider')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(errors).toEqual([]);await page.screenshot({path:info.outputPath('lab.png'),fullPage:true});
});
test('实际 MathLive 键盘插入平方和分数，切换和折叠',async({page})=>{
  await page.goto('/lab');const field=page.locator('math-field').first();await expect(field).toBeVisible();await field.click();
  await page.getByRole('button',{name:'插入x',exact:true}).click();
  await page.getByRole('tab',{name:'代数',exact:true}).click();await page.getByRole('button',{name:'插入平方',exact:true}).click();
  await expect(page.getByText('✓ 公式有效')).toBeVisible();
  await expect.poll(()=>field.evaluate(e=>(e as HTMLElement & {value:string}).value)).toContain('\\left(x\\right)^2');
  await page.getByRole('button',{name:'插入分数',exact:true}).click();
  await page.getByRole('tab',{name:'基础',exact:true}).click();await page.getByRole('button',{name:'插入2',exact:true}).click();
  await expect.poll(()=>field.evaluate(e=>(e as HTMLElement & {value:string}).value)).toContain('\\frac');
  await expect(page.getByText('✓ 公式有效')).toBeVisible();
  await page.getByRole('button',{name:'关闭数学键盘'}).click();await expect(page.getByRole('tabpanel')).toHaveCount(0);
  await field.click();await expect(page.getByRole('tabpanel')).toBeVisible();
});

test('选区平方作用于整个表达式',async({page})=>{
  await page.goto('/lab');const field=page.locator('math-field').first();await expect(field).toBeVisible();
  await latex(field,'x+1');await field.click();await expect(field).toBeFocused();await page.keyboard.press('ControlOrMeta+A');
  await page.getByRole('tab',{name:'代数',exact:true}).click();await page.getByRole('button',{name:'插入平方',exact:true}).click();
  await expect.poll(()=>field.evaluate(e=>(e as HTMLElement & {value:string}).value)).toContain('\\left(x+1\\right)^2');
  await expect(page.getByText('✓ 公式有效')).toBeVisible();
});


