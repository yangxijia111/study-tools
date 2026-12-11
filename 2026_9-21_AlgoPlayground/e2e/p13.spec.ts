import { expect, test } from '@playwright/test';
import { gotoAlgo, seekToEnd, stepDescription, clickNext, readStepCounter } from './utils';
import { buildShareQuery } from '../src/core/share/url';
import { getAlgorithm, registerAll } from '../src/core/registry';
import { allEntries } from '../src/core/algorithms';

registerAll(allEntries);

function shareUrl(algoId: string, query: string): string {
  const entry = getAlgorithm(algoId)!;
  return `/#/${entry.meta.category}/${algoId}?${query}`;
}

test.describe('哈希表（P13）', () => {
  test('默认输入播放到终点：act 与 cat 冲突后尾接桶 0', async ({ page }) => {
    await gotoAlgo(page, 'hash', 'hash-table');
    await expect(stepDescription(page)).toContainText('初始哈希表');
    await clickNext(page); // 哈希计算
    await expect(stepDescription(page)).toContainText("h('act')");
    await expect(stepDescription(page)).toContainText('桶 0');
    await seekToEnd(page);
    await expect(stepDescription(page)).toContainText("接入桶 0 的链尾");
  });

  test('桶行与链节点渲染 + 分享 roundtrip', async ({ page }) => {
    await gotoAlgo(page, 'hash', 'hash-table');
    await expect(page.locator('.hash-row').first()).toBeVisible();
    await expect(page.locator('.hash-row .struct-box').first()).toBeVisible();
    const { total } = await readStepCounter(page);
    const q = buildShareQuery(getAlgorithm('hash-table')!.defaultInput, { algorithmId: 'hash-table' });
    await page.goto(shareUrl('hash-table', q));
    await expect(page.locator('.player-step')).toBeVisible();
    await expect(page.getByText('分享链接中的数据无效')).toHaveCount(0);
    await expect.poll(async () => (await readStepCounter(page)).total).toBe(total);
  });
});

test.describe('堆 / 优先队列（P13）', () => {
  test('建堆 → 插入 8 → 上滤完成：树与数组条带渲染', async ({ page }) => {
    await gotoAlgo(page, 'tree', 'heap-pq');
    await expect(stepDescription(page)).toContainText('还不是堆');
    await seekToEnd(page);
    await expect(stepDescription(page)).toContainText('插入完成');
    await expect(page.locator('.heap-svg')).toBeVisible();
    await expect(page.locator('.h-boxes--heap .struct-box').first()).toBeVisible();
  });

  test('取出堆顶（下滤）：编辑器切换操作后播放', async ({ page }) => {
    await gotoAlgo(page, 'tree', 'heap-pq');
    await page.getByRole('button', { name: '取出堆顶（下滤）' }).click();
    await expect(stepDescription(page)).toContainText('还不是堆');
    await seekToEnd(page);
    await expect(stepDescription(page)).toContainText('仍是大顶堆');
  });
});

test.describe('并查集（P13）', () => {
  test('默认序列播放到终点：三集合合并结果与路径压缩', async ({ page }) => {
    await gotoAlgo(page, 'disjoint', 'union-find');
    await expect(stepDescription(page)).toContainText('各自成单元素集合');
    await seekToEnd(page);
    await expect(stepDescription(page)).toContainText('操作序列完成');
  });

  test('操作序列编辑器：修改操作文本重新运行', async ({ page }) => {
    await gotoAlgo(page, 'disjoint', 'union-find');
    await page.getByLabel('操作序列').fill('u:1,2 f:2');
    await page.getByRole('button', { name: '运行' }).click();
    await seekToEnd(page);
    await expect(stepDescription(page)).toContainText('操作序列完成');
  });
});

test.describe('Kruskal 最小生成树（P13）', () => {
  test('默认图播放到终点：与 Prim 同图同总权重', async ({ page }) => {
    await gotoAlgo(page, 'graph', 'kruskal');
    await expect(page.getByText('Kruskal 不需要起点')).toBeVisible();
    await expect(stepDescription(page)).toContainText('升序排列');
    await seekToEnd(page);
    await expect(stepDescription(page)).toContainText('Kruskal 完成');
  });

  test('分享 roundtrip：同输入同步数', async ({ page }) => {
    await gotoAlgo(page, 'graph', 'kruskal');
    const { total } = await readStepCounter(page);
    const q = buildShareQuery(getAlgorithm('kruskal')!.defaultInput, { algorithmId: 'kruskal' });
    await page.goto(shareUrl('kruskal', q));
    await expect(page.locator('.player-step')).toBeVisible();
    await expect(page.getByText('分享链接中的数据无效')).toHaveCount(0);
    await expect.poll(async () => (await readStepCounter(page)).total).toBe(total);
  });
});

test.describe('LCS / 编辑距离（P13）', () => {
  test('LCS 默认输入：填表 + 回溯拼出公共子序列', async ({ page }) => {
    await gotoAlgo(page, 'dp', 'lcs');
    await expect(stepDescription(page)).toContainText('网格');
    await seekToEnd(page);
    await expect(stepDescription(page)).toContainText('最长公共子序列');
    // 回溯路径高亮格存在
    await expect(page.locator('.dp-cell.is-trace').first()).toBeVisible();
  });

  test('编辑距离默认输入：kitten→sitting 距离 3 与编辑脚本', async ({ page }) => {
    await gotoAlgo(page, 'dp', 'edit-distance');
    await seekToEnd(page);
    await expect(stepDescription(page)).toContainText('3 次编辑');
  });

  test('编辑器改串重跑：编辑距离 horse→ros = 3', async ({ page }) => {
    await gotoAlgo(page, 'dp', 'edit-distance');
    await page.getByLabel('串 a').fill('horse');
    await page.getByLabel('串 b').fill('ros');
    await page.getByRole('button', { name: '运行 编辑距离' }).click();
    await seekToEnd(page);
    await expect(stepDescription(page)).toContainText('3 次编辑');
  });
});

test.describe('P13 挑战与新导航', () => {
  test('新挑战出现在挑战列表（15 个）', async ({ page }) => {
    await page.goto('/#/challenges');
    await expect(page.getByText('哈希表操作序列')).toBeVisible();
    await expect(page.getByText('入堆上滤')).toBeVisible();
    await expect(page.getByText('并查集代表元')).toBeVisible();
    expect(await page.locator('.challenge-card').count()).toBe(15);
  });

  test('入堆上滤挑战可完成', async ({ page }) => {
    await page.goto('/#/challenges/heap-siftup');
    await expect(page.getByRole('heading', { name: '入堆上滤' })).toBeVisible();
    // 期望序列：compare(1,4) → swap(1,4) → compare(0,1)（机器对 indices 归一化，父子序皆可）
    // 格子按数组下标顺序渲染，用 nth 定位避免下标/值文本歧义
    const cell = (i: number) => page.locator('.challenge-cell').nth(i);
    await cell(1).click();
    await cell(4).click();
    await page.getByRole('button', { name: '比较', exact: true }).click();
    await expect(page.getByText('✓ 正确')).toBeVisible();
    await cell(1).click();
    await cell(4).click();
    await page.getByRole('button', { name: '交换', exact: true }).click();
    await expect(page.getByText('✓ 正确')).toBeVisible();
    await cell(0).click();
    await cell(1).click();
    await page.getByRole('button', { name: '比较', exact: true }).click();
    await expect(page.getByText(/完成！共 \d+ 次错误/)).toBeVisible();
  });

  test('侧栏新分类可见（哈希 / 并查集）', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('哈希', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('并查集', { exact: true }).first()).toBeVisible();
  });
});
