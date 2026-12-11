import {test,expect} from '@playwright/test';
test('浮动键盘定位、拖动、关闭和物理键盘连续输入',async({page})=>{
 await page.goto('/lab');const field=page.locator('math-field').first(),panel=page.getByRole('region',{name:'数学键盘',exact:true});await expect(field).toBeVisible();await expect(panel).toHaveCount(0);await field.click();await expect(panel).toBeVisible();await expect(field).toBeFocused();const f=(await field.boundingBox())!,p=(await panel.boundingBox())!;expect(p.y).toBeGreaterThanOrEqual(f.y+f.height);
 await page.keyboard.type('x+1');await expect.poll(()=>field.evaluate(e=>(e as HTMLElement&{value:string}).value)).toContain('x+1');await page.getByRole('button',{name:'插入2',exact:true}).click();await page.keyboard.type('+3');await expect.poll(()=>field.evaluate(e=>(e as HTMLElement&{value:string}).value)).toContain('+3');
 const handle=page.getByRole('button',{name:'拖动数学键盘'}),box=(await handle.boundingBox())!;await page.mouse.move(box.x+20,box.y+20);await page.mouse.down();await page.mouse.move(box.x+35,box.y+80,{steps:6});await page.mouse.up();expect((await panel.boundingBox())!.y).toBeGreaterThan(p.y+30);
 await page.getByRole('button',{name:'关闭数学键盘'}).click();await expect(panel).toHaveCount(0);await page.keyboard.type('+4');await expect.poll(()=>field.evaluate(e=>(e as HTMLElement&{value:string}).value)).toContain('+4');await field.click();await expect(panel).toBeVisible();
});
