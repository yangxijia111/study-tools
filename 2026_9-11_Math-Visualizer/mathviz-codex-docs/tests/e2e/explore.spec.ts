import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('探索面板搜索、键盘关闭与焦点恢复，示例保留已有公式', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/lab');
  await page.getByRole('button', { name: '自由探索', exact: true }).click();
  await expect(page.locator('math-field').first()).toBeVisible();
  const trigger = page.getByRole('button', { name: /今天，想探索什么/ });
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await expect(page.getByRole('searchbox')).toBeFocused();
  await page.getByRole('searchbox').fill('不存在的示例');
  await expect(dialog.getByText(/没有找到匹配示例/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await page.getByRole('button', { name: /让波形随你变化/ }).click();
  await expect(page.getByRole('slider', { name: '参数 a', exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(dialog).toBeVisible();
  await page.getByRole('searchbox').fill('Taylor');
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: /用多项式描绘世界/ }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('math-field')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Taylor', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.locator('math-field').first().evaluate(el => (el as HTMLElement & { value: string }).value)).toContain('a');
  await page.getByRole('navigation', { name: '实验模式' }).getByRole('button', { name: '函数绘图', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Taylor', exact: true })).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
  await page.screenshot({ path: info.outputPath('workspace-redesign.png'), fullPage: true });
});

test('探索首页与三维导航在桌面和手机保持可访问', async ({ page }, info) => {
  await page.goto('/lab');
  await expect(page.locator('.graph-empty')).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  await page.screenshot({ path: info.outputPath('welcome-redesign.png'), fullPage: true });
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '三维空间' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '三维空间实验室' })).toBeVisible();
  await expect(page.getByText('三维视图已就绪', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  await page.screenshot({ path: info.outputPath('space-redesign.png'), fullPage: true });
});
