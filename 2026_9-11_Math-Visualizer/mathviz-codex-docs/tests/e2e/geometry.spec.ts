import {expect,test} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
test('几何：拖动、三种线、重合恢复与保存',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('/lab');await page.getByRole('button', { name: '平面几何', exact: true }).click();const points=page.locator('[data-geometry-point]'),lines=page.locator('[data-geometry-line]');await expect(points).toHaveCount(2);await expect(lines).toHaveCount(1);
 await points.first().scrollIntoViewIfNeeded();const box=(await points.first().boundingBox())!;await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+45,box.y+box.height/2-20,{steps:8});await page.mouse.up();await expect(page.getByLabel('P1 x 坐标')).not.toHaveValue('-2');
 await page.getByRole('button',{name:'创建线对象'}).click();await page.getByLabel('几何线类型').selectOption('ray');await page.getByRole('button',{name:'创建线对象'}).click();await expect(lines).toHaveCount(3);
 await page.getByLabel('P1 x 坐标').fill('2');await page.getByLabel('P1 y 坐标').fill('3');await page.getByRole('button',{name:'更新 P1 坐标'}).click();await expect(lines).toHaveCount(0);
 await page.getByLabel('P1 x 坐标').fill('-2');await page.getByRole('button',{name:'更新 P1 坐标'}).click();await expect(lines).toHaveCount(3);await expect(page.getByLabel('线段 P1→P2 两点距离')).toHaveText('4.000000');
 await page.getByLabel('显示 P1',{exact:true}).uncheck();await expect(lines).toHaveCount(0);await page.getByLabel('显示 P1',{exact:true}).check();await expect(lines).toHaveCount(3);
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('mathviz.snapshot.v1')||'{}').geometry?.points[0]?.x)).toBe(-2);await page.reload();await expect(page.getByRole('button', { name: '平面几何', exact: true })).toHaveAttribute('aria-pressed', 'true');await expect(lines).toHaveCount(3);await expect(page.getByLabel('P1 y 坐标')).toHaveValue('3');
 await page.screenshot({path:info.outputPath('geometry.png'),fullPage:true});expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations).toEqual([]);
 await page.getByRole('button',{name:'删除 P1 及关联线'}).click();await expect(points).toHaveCount(1);await expect(lines).toHaveCount(0);expect(errors).toEqual([]);
});
