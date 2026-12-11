import { expect, test } from '@playwright/test';
import { clickNext, seekToEnd, stepDescription } from './utils';

test.describe('首页', () => {
  test('首页把排序课程和对比练习放在同一条学习顺序中', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: '跳过' }).click();

    const main = page.getByRole('main');
    const guide = main.getByRole('region', { name: '排序学习顺序' });
    await expect(main.getByRole('link', { name: '开始第一课 · 冒泡排序' })).toBeInViewport();
    const courses = guide.locator('.sorting-course strong');
    await expect(courses).toHaveText(['冒泡排序', '选择排序', '插入排序', '归并排序', '快速排序', '堆排序']);
    await expect(main.getByRole('region', { name: '探索其他算法' }).getByRole('link', { name: /二分查找/ })).toBeVisible();

    const navigation = page.getByRole('navigation', { name: '站点导航' });
    const sorting = navigation.getByRole('button', { name: '排序', exact: true });
    await expect(sorting).toHaveAttribute('aria-expanded', 'false');
    await expect(navigation.getByRole('link', { name: '排序比较模式' })).toHaveCount(0);
    await sorting.click();
    await expect(navigation.getByRole('link', { name: '排序比较模式' })).toHaveCount(1);
    await navigation.getByRole('searchbox', { name: '搜索算法' }).fill('merge sort');
    await expect(navigation.getByRole('link', { name: /归并排序/ })).toBeVisible();
    await expect(navigation.getByRole('link', { name: /冒泡排序/ })).toHaveCount(0);
    await guide.getByRole('link', { name: '进入排序对比' }).click();
    await expect(main.getByRole('heading', { name: '排序比较模式' })).toBeVisible();
    await seekToEnd(page);
    await expect(main.locator('.compare-run-desc')).toContainText(['排序完成', '排序完成', '排序完成']);
    await main.getByRole('link', { name: '返回排序路线' }).click();
    await expect(main.getByRole('heading', { name: '排序学习顺序' })).toBeFocused();
  });

  test('从首次引导进入第一课，完成动画后可继续下一课', async ({ page }) => {
    await page.goto('/');
    const welcome = page.getByRole('dialog', { name: /欢迎使用/ });
    const start = welcome.getByRole('link', { name: '从冒泡排序开始' });
    await expect(start).toBeFocused();
    await start.click();

    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: '冒泡排序' })).toBeVisible();
    await expect(main.getByRole('region', { name: '算法可视化' })).toContainText('观察任务');
    await clickNext(page);
    await expect(stepDescription(page)).not.toContainText('初始状态');
    await main.getByLabel('自定义数组').fill('2,1');
    await main.getByRole('button', { name: '应用', exact: true }).click();
    await main.getByRole('button', { name: '速度 4x' }).click();
    await main.getByRole('button', { name: '播放', exact: true }).click();
    await expect(stepDescription(page)).toContainText('排序完成');

    await main.getByRole('link', { name: '下一课 · 选择排序' }).click();
    await expect(main.getByRole('heading', { level: 1, name: '选择排序' })).toBeFocused();
    await main.getByRole('link', { name: '排序路线', exact: true }).click();
    await expect(main.getByRole('heading', { name: '排序学习顺序' })).toBeFocused();
    await expect(main.getByText('已看完 1 / 6 节动画')).toBeVisible();
    await expect(main.getByRole('link', { name: '继续学习 · 选择排序' })).toHaveAttribute('href', '#/sorting/selection-sort');
  });

  test('窄窗口首页可以起步，导航可以直达排序对比', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: '跳过' }).click();
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: '开始第一课 · 冒泡排序' })).toBeInViewport();
    expect(await main.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole('combobox', { name: '快速导航' }).selectOption('/compare');
    await expect(main.getByRole('heading', { name: '排序比较模式' })).toBeInViewport();
  });
});
