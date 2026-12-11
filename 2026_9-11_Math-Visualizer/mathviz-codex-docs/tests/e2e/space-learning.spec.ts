import { test, expect } from '@playwright/test';

test('课表曲面链接与观察任务帮助开始三维学习', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/space?shape=paraboloid');
  await expect(page.getByLabel('三维曲面')).toHaveValue('paraboloid');
  await expect(page.getByRole('heading', { name: '旋转抛物面：观察任务' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '第一次使用？按这三步观察' })).toBeVisible();
  await expect(page.getByText(/原点处的最小值/)).toBeVisible();
  await expect(page.getByText('三维视图已就绪', { exact: true })).toBeVisible();
  await page.getByLabel('三维曲面').selectOption('saddle');
  await expect(page.getByRole('heading', { name: '马鞍面：观察任务' })).toBeVisible();
  await expect(page.getByText(/原点处并不是极值点/)).toBeVisible();
  await page.getByRole('button', { name: '沿 y 轴观察' }).click();
  await page.getByRole('button', { name: '沿 x 轴观察' }).click();
  await page.getByLabel('三维曲面').selectOption('plane');
  await expect(page.getByRole('heading', { name: '水平平面：观察任务' })).toBeVisible();
  await expect(page.getByLabel('曲面方程')).toHaveText('z = 2');
  await expect(page.getByText(/P 是独立的空间点，不会自动落在曲面上/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('未知曲面查询仍可从默认球面开始学习', async ({ page }) => {
  await page.goto('/space?shape=__proto__');
  await expect(page.getByLabel('三维曲面')).toHaveValue('sphere');
  await expect(page.getByRole('heading', { name: '球面：观察任务' })).toBeVisible();
  await expect(page.getByText(/球心始终在原点/)).toBeVisible();
  await expect(page.getByLabel('曲面方程')).toHaveText('x² + y² + z² = 4.00');
});
