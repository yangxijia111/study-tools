import {expect,test} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
test('极限实验：缺口、跳跃、定义域、恢复与模式切换',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/lab');const field=page.locator('math-field').first();await expect(field).toBeVisible();
 const latex=async(value:string):Promise<void>=>{await field.evaluate((e,v)=>{(e as HTMLElement&{value:string}).value=v;e.dispatchEvent(new Event('input',{bubbles:true}));},value);};
 await latex('x/x');await page.getByRole('button', { name: '极限', exact: true }).click();await expect(page.getByLabel('极限数值候选')).toHaveText('1');await expect(page.locator('[data-lesson-point="O"]')).toHaveCount(1);
 await page.getByLabel('极限接近程度').fill('4');await latex(String.raw`\frac{|x|}{x}`);await expect(page.getByLabel('极限数值候选')).toHaveText('不可用');await expect(page.locator('[data-lesson-point="O"]')).toHaveCount(0);
 await latex(String.raw`\sqrt{x}`);await expect(page.getByText('至少一侧样本不可用；请检查定义域或数值范围。')).toBeVisible();
 await latex('x/x');await expect(page.getByLabel('极限数值候选')).toHaveText('1');await latex('x+');await expect(page.getByText('当前使用上次合法公式进行极限实验。')).toBeVisible();
 await page.getByRole('button', { name: '导数', exact: true }).click();await expect(page.getByRole('button', { name: '极限', exact: true })).toHaveAttribute('aria-pressed', 'false');await expect(page.locator('[data-lesson-point="O"]')).toHaveCount(0);
 await page.getByRole('button', { name: '极限', exact: true }).click();await expect(page.getByLabel('极限接近程度')).toHaveValue('4');await latex('x/x');
 expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations).toEqual([]);expect(errors).toEqual([]);
 await page.screenshot({path:info.outputPath('limit.png'),fullPage:true});
});
