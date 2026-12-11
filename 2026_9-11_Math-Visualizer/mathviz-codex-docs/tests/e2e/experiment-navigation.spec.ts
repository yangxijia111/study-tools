import { expect, test } from '@playwright/test';

test('标签切换实验，侧栏仅保留当前参数并支持键盘定位', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/lab');
  await page.getByRole('button', { name: '自由探索', exact: true }).click();
  await page.getByRole('button', { name: /看见函数的形状/ }).click();
  const nav = page.getByRole('navigation', { name: '实验模式' });
  const sidebar = page.getByRole('complementary', { name: '表达式与参数' });
  await expect(sidebar.locator('.experiment-controls')).toHaveCount(0);

  await nav.getByRole('button', { name: '积分', exact: true }).click();
  await expect(sidebar.getByRole('region', { name: '积分实验' })).toBeVisible();
  await page.getByLabel('积分起点 a').fill('-1');
  await page.getByLabel('积分分割数').fill('20');
  for (const [label, id] of [['导数', 'derivative'], ['极限', 'limit'], ['Taylor', 'taylor'], ['Newton', 'newton'], ['平面几何', 'geometry'], ['积分', 'integral']]) {
    const button = nav.getByRole('button', { name: label, exact: true });
    await button.focus();
    await button.press('Enter');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(sidebar.locator('.experiment-control')).toHaveCount(1);
    await expect(page.locator(`#panel-${id}`)).toBeFocused();
    await expect(sidebar.getByRole('checkbox', { name: /开启.*实验|开启平面几何/ })).toHaveCount(0);
  }
  await expect(page.getByLabel('积分起点 a')).toHaveValue('-1');
  await expect(page.getByLabel('积分分割数')).toHaveValue('20');
  await expect(page.locator('math-field')).toHaveCount(1);
  await expect(page.getByLabel('黎曼和', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('single-experiment-sidebar.png'), fullPage: true });

  await nav.getByRole('button', { name: '函数绘图', exact: true }).click();
  await expect(sidebar.locator('.experiment-controls')).toHaveCount(0);
  await expect(page.locator('#panel-graph')).toBeFocused();
  await expect(page.locator('[data-integral-shape]')).toHaveCount(0);
  await expect(sidebar.getByText('实验参数', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
