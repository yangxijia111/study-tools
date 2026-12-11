import { expect, test } from '@playwright/test';
import { seekToEnd, seekTo, readStepCounter } from './utils';

test.describe('比较模式', () => {
  test('三个排序算法同步播放，终态全部有序', async ({ page }) => {
    await page.goto('/#/compare');
    await expect(page.locator('.compare-run')).toHaveCount(3);
    await expect(page.locator('.compare-run-name', { hasText: '冒泡排序' })).toBeVisible();
    await expect(page.locator('.compare-run-name', { hasText: '选择排序' })).toBeVisible();
    await expect(page.locator('.compare-run-name', { hasText: '快速排序' })).toBeVisible();

    // 统计表存在且包含 Steps/比较/交换列
    await expect(page.locator('.compare-table')).toContainText('Steps');
    await expect(page.locator('.compare-table')).toContainText('比较');

    // 单一时间轴：三者同步推进到终点
    await seekToEnd(page);
    const descs = page.locator('.compare-run-desc');
    await expect(descs.nth(0)).toContainText('排序完成');
    await expect(descs.nth(1)).toContainText('排序完成');
    await expect(descs.nth(2)).toContainText('排序完成');

    // 三个视图的柱状图全部处于已排序（success）状态
    for (let i = 0; i < 3; i++) {
      const bars = page.locator('.compare-run').nth(i).locator('rect.viz-el--success');
      expect(await bars.count()).toBeGreaterThanOrEqual(10);
    }
  });

  test('算法选择限制：最多 3 个', async ({ page }) => {
    await page.goto('/#/compare');
    // 默认已选 3 个，追加第 4 个无效
    await page.getByRole('button', { name: '插入排序' }).click();
    await expect(page.getByRole('button', { name: '插入排序' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('键盘单步推进，先结束的算法保留各自完成进度', async ({ page }) => {
    await page.goto('/#/compare');
    await expect(page.locator('.compare-run')).toHaveCount(3);
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await readStepCounter(page)).index).toBe(2);

    const totals = await page.locator('.compare-run-progress').allTextContents();
    const firstFinish = Math.min(...totals.map(text => Number(text.match(/\/\s*(\d+)/)?.[1])));
    await seekTo(page, firstFinish);
    const finished = await page.locator('.compare-run-progress').filter({ hasText: '已完成' }).count();
    expect(finished).toBeGreaterThan(0);
    expect(finished).toBeLessThan(3);
  });

  test('比较视图与播放控制器不互相遮挡，并适应窗口宽度', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/compare');
    const runs = page.locator('.compare-run');
    const player = page.getByRole('toolbar', { name: '播放控制器' });
    await expect(runs).toHaveCount(3);
    await player.scrollIntoViewIfNeeded();
    const wide = await runs.evaluateAll((elements) => elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, bottom: rect.bottom };
    }));
    const playerBox = await player.boundingBox();
    expect(playerBox).not.toBeNull();
    expect(wide[0].top).toBeCloseTo(wide[2].top, 0);
    expect(wide[0].left).toBeLessThan(wide[1].left);
    expect(wide.every((rect) => rect.top >= 0 && rect.bottom <= playerBox!.y)).toBe(true);
    await seekToEnd(page);
    await expect(page.locator('.compare-run-desc')).toContainText(['排序完成', '排序完成', '排序完成']);

    await page.setViewportSize({ width: 600, height: 700 });
    await player.scrollIntoViewIfNeeded();
    expect(await player.evaluate((element) => getComputedStyle(element).position)).toBe('static');
    const narrow = await runs.evaluateAll((elements) => elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, bottom: rect.bottom };
    }));
    const narrowPlayer = await player.boundingBox();
    expect(narrow[2].top).toBeGreaterThan(narrow[0].top);
    expect(narrow.every((rect) => rect.bottom <= narrowPlayer!.y)).toBe(true);
  });

  test('普通算法页的播放器滚动时不覆盖图表', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.goto('/#/sorting/bubble-sort');
    const player = page.getByRole('toolbar', { name: '播放控制器' });
    await player.scrollIntoViewIfNeeded();
    expect(await player.evaluate((element) => getComputedStyle(element).position)).toBe('static');
    const chart = await page.getByRole('region', { name: '算法可视化' }).boundingBox();
    const playerBox = await player.boundingBox();
    expect(chart!.y + chart!.height).toBeLessThanOrEqual(playerBox!.y);
  });
});
