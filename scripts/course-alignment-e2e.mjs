import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, modules, benchDir, inside, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const electronRequire = createRequire(path.join(benchDir, 'package.json'));
const packaged = process.argv.includes('--packaged');
const output = inside('artifacts/course-alignment-20261023', packaged ? 'packaged' : 'source');
fs.mkdirSync(output, { recursive: true });
const results = [];
const errors = [];
const profile = packaged ? `.course-check-${Date.now()}` : `artifacts/course-alignment-20261023/profile-${Date.now()}`;
const app = await _electron.launch({ executablePath: packaged ? inside('release/StudyTools-win-x64/StudyTools.exe') : electronRequire('electron'), args: packaged ? [`--study-data=${profile}`] : [root, `--study-data=${profile}`], cwd: root, env: localEnv(), timeout: 30000 });
app.context().on('page', (page) => page.on('pageerror', (error) => errors.push({ url: page.url(), error: error.message })));
app.process().stderr?.on('data', (chunk) => fs.appendFileSync(path.join(output, 'electron.log'), chunk));
let page;
let hub;
async function open(route) {
  const result = await hub.evaluate((route) => window.studyTools.open('structures', route), route);
  assert.equal(result.ok, true);
  await expect.poll(() => app.context().pages().some((page) => page.url().startsWith('study://structures/'))).toBe(true);
  page = app.context().pages().find((page) => page.url().startsWith('study://structures/'));
  await page.waitForSelector('#root > *');
  return page;
}
async function check(name, fn) {
  const start = Date.now();
  try { const detail = await fn(); results.push({ name, ok: true, detail, durationMs: Date.now() - start }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, ok: false, error: error.stack }); throw error; }
}
async function jump(count) {
  const slider = page.getByLabel('跳转到指定步', { exact: true });
  await slider.focus(); await slider.press('Home');
  for (let index = 0; index < count; index++) await slider.press('ArrowRight');
  await expect(page.locator('.pb-count strong')).toHaveText(String(count));
}
async function finish() { const slider = page.getByLabel('跳转到指定步', { exact: true }); await slider.focus(); await slider.press('End'); }
async function cells() { return page.locator('.sequence-row').first().locator('.array-cell').evaluateAll((cells) => cells.map((cell) => cell.getAttribute('data-value'))); }
const edge = (from, field, to, change) => page.locator(`.pointer-edge[data-from="${from}"][data-field="${field}"][data-to="${to}"]${change ? `[data-change="${change}"]` : ':not([data-change="removed"])'}`);
async function capture(name, selector) {
  const focus = selector === '.lecture-demo' && await page.getByRole('button', { name: '专注演示', exact: true }).isVisible();
  if (focus) await page.getByRole('button', { name: '专注演示', exact: true }).click();
  const target = selector && !focus ? page.locator(selector) : page;
  await target.screenshot({ path: path.join(output, `${name}.png`) });
  if (focus) await page.getByRole('button', { name: '退出专注演示', exact: true }).click();
}
try {
  hub = await waitForBoot(app);
  await app.evaluate(({ BrowserWindow }) => { const main = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().startsWith('study://hub/')); main?.setSize(1480, 1080); });
  await open('/course');
  await check('日期学习指引：12 份 / 86 页，保留 14 章', async () => {
    await expect(page.locator('.lecture-timeline > li')).toHaveCount(12);
    await expect(page.locator('.lecture-count')).toHaveText('12 份 · 86 页');
    await expect(page.locator('.chapter-card')).toHaveCount(14);
    assert.deepEqual(await page.locator('.lecture-date').allTextContents(), ['10.08','10.09','10.10','10.13','10.14','10.15','10.16','10.19','10.20','10.21','10.22','10.23']);
    await capture('01-course-roadmap');
  });
  await open('/course/2?section=animation');
  await check('顺序表插入：单行复制方向、源值保留、伪代码同步', async () => {
    await expect(page.getByRole('region', { name: '课堂逐行演示' })).toBeVisible();
    await jump(2);
    await expect(page.locator('.code-line.active .code-src')).toContainText('data[j+1]');
    assert.deepEqual((await cells()).slice(0, 5), ['10','20','30','40','40']);
    await expect(page.locator('.sequence-meta')).toContainText('n = 4');
    await expect(page.locator('.sequence-motion')).toHaveAttribute('aria-label', '复制 40：3 → 4');
    await page.getByRole('button', { name: '对应 C 代码', exact: true }).click();
    await expect(page.locator('.code-line.active .code-src')).toContainText('L->data[i + 1] = L->data[i]');
    await page.getByRole('button', { name: '伪代码步骤', exact: true }).click();
    await page.waitForTimeout(750);
    await capture('02-sequential-copy', '.lecture-demo');
    await finish();
    assert.deepEqual((await cells()).slice(0, 5), ['10','15','20','30','40']);
    await expect(page.locator('.sequence-meta')).toContainText('n = 5');
  });
  await check('顺序表删除：向左补位，长度最后更新，旧尾格无效', async () => {
    await page.getByRole('tab', { name: '顺序表删除 · 后续元素左移', exact: true }).click();
    await jump(2);
    await expect(page.locator('.sequence-motion')).toHaveAttribute('aria-label', '复制 30：2 → 1');
    await expect(page.locator('.sequence-meta')).toContainText('n = 4');
    await finish();
    assert.deepEqual((await cells()).slice(0, 4), ['10','30','40','40']);
    await expect(page.locator('.sequence-meta')).toContainText('n = 3');
    await expect(page.locator('.sequence-row .array-cell').nth(3)).toHaveClass(/unused/);
  });
  await check('自定义、表头与空表：参数生成后生效，错误不修改元素', async () => {
    await page.getByRole('tab', { name: '顺序表插入 · 从后向前搬移', exact: true }).click();
    await page.getByLabel('课堂演示初始元素', { exact: true }).fill('10 20');
    await page.getByLabel('课堂演示 pos', { exact: true }).fill('0');
    await page.getByLabel('课堂演示 value', { exact: true }).fill('99');
    await expect(page.locator('.lecture-draft-hint')).toBeVisible();
    await page.getByRole('button', { name: '生成演示', exact: true }).click();
    await finish(); assert.deepEqual((await cells()).slice(0, 3), ['99','10','20']);
    await page.getByLabel('课堂演示 pos', { exact: true }).fill('-1');
    await page.getByRole('button', { name: '生成演示', exact: true }).click();
    await finish(); await expect(page.locator('.viz-outcome.fail')).toBeVisible();
    assert.deepEqual((await cells()).slice(0, 2), ['10','20']);
    await page.getByLabel('课堂演示初始元素', { exact: true }).fill('');
    await page.getByLabel('课堂演示 pos', { exact: true }).fill('0');
    await page.getByRole('button', { name: '生成演示', exact: true }).click();
    await finish(); await expect(page.locator('.sequence-meta')).toContainText('n = 1');
  });
  await check('课程到实验室：实际操作与预置数据完全保留', async () => {
    await page.getByRole('link', { name: '在完整实验室打开 ↗', exact: true }).click();
    await expect(page.locator('#lab-kind')).toHaveValue('seqlist');
    await expect(page.locator('.pb-count')).toHaveText(/^0 \//);
    assert(page.url().includes('op=seqlist-insert'));
    await finish(); await expect(page.locator('.sequence-meta')).toContainText('n = 1');
  });
  const growth = new URLSearchParams({ chapter: '2', op: 'seqlist-insert', preset: JSON.stringify({ values: [10,20,30], capacity: 3, pos: 1, value: 15 }) });
  await open(`/lab?${growth}`);
  await check('满容量：新数组逐格复制，释放和改接分开', async () => {
    await jump(3);
    await expect(page.locator('.sequence-row')).toHaveCount(2);
    assert.deepEqual(await page.locator('.sequence-row').nth(1).locator('.array-cell').evaluateAll((items) => items.slice(0,3).map((el) => el.getAttribute('data-value'))), ['10','','']);
    await expect(page.locator('.sequence-meta')).toContainText('capacity = 3');
    await page.waitForTimeout(750);
    await capture('03-growth-copy');
    await jump(6); await expect(page.locator('.old-block-freed')).toHaveCount(1);
    await jump(7); await expect(page.locator('.sequence-row')).toHaveCount(1);
    await finish(); assert.deepEqual((await cells()).slice(0,4), ['10','15','20','30']);
  });
  await open('/course/3?section=animation');
  await check('单链表插入①：新结点接后继，前驱旧线保留', async () => {
    await jump(5);
    await expect(edge('n4','next','n2','added')).toHaveCount(1);
    await expect(edge('n1','next','n2','existing')).toHaveCount(1);
    await expect(page.locator('.list-floating-row [data-id="n4"]')).toHaveCount(1);
    await expect(page.locator('.code-line.active .code-src')).toContainText('s.next');
    await page.waitForTimeout(750); await capture('04-list-insert-save-successor', '.lecture-demo');
  });
  await check('单链表插入②：旧线实时淡出、新线绘制，最终拓扑正确', async () => {
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    const removed = edge('n1','next','n2','removed');
    const added = edge('n1','next','n4','added');
    await expect(removed).toHaveCount(1); await expect(added).toHaveCount(1);
    const before = await removed.evaluate((el) => ({ opacity: Number(getComputedStyle(el).opacity), animations: el.getAnimations().length }));
    assert(before.animations > 0);
    await page.waitForTimeout(180);
    await capture('05-list-reconnect-in-motion', '.lecture-demo');
    await page.waitForTimeout(600);
    const after = await removed.evaluate((el) => Number(getComputedStyle(el).opacity));
    assert(after < .05); assert(before.opacity > after);
    assert(Math.abs(parseFloat(await added.evaluate((el) => getComputedStyle(el).strokeDashoffset))) < .01);
    await expect(page.locator('.pointer-logical-order')).toContainText('head → 10 → 15 → 20 → 30 → NULL');
    await capture('06-list-insert-complete', '.lecture-demo');
    return { removedOpacityBefore: before.opacity, removedOpacityAfter: after };
  });
  await check('回退、重播、拖动跳转：指针不会残留在下一步', async () => {
    await page.getByRole('button', { name: '上一步', exact: true }).click();
    await expect(edge('n1','next','n2')).toHaveCount(1); await expect(edge('n1','next','n4')).toHaveCount(0);
    await page.getByRole('button', { name: '重新开始', exact: true }).click();
    await expect(page.locator('.pb-count')).toHaveText(/^0 \//);
    await expect(page.locator('[data-id="n4"]')).toHaveCount(0);
    await page.getByRole('button', { name: '4x', exact: true }).click();
    await page.getByRole('button', { name: '播放', exact: true }).click();
    await expect(page.locator('.pb-status')).toHaveText('已完成', { timeout: 6000 });
    await expect(edge('n1','next','n4')).toHaveCount(1);
  });
  await check('单链表删除：绕过时目标仍在，free 后才消失', async () => {
    await page.getByRole('tab', { name: '单链表删除 · 绕过与释放', exact: true }).click();
    await jump(4);
    await expect(edge('n1','next','n3','added')).toHaveCount(1);
    await expect(edge('n2','next','n3')).toHaveCount(1);
    await expect(page.locator('[data-id="n2"]')).toHaveCount(1);
    await page.waitForTimeout(750); await capture('07-list-delete-before-free', '.lecture-demo');
    await finish(); await expect(page.locator('.list-chain [data-id="n2"]')).toHaveCount(0);
    await expect(page.locator('.pointer-logical-order')).toContainText('head → 10 → 30 → NULL');
  });
  await check('专注演示：键盘单步与 Esc 返回保留进度', async () => {
    await page.getByRole('tab', { name: '单链表插入 · 先接后再接前', exact: true }).click();
    await jump(5);
    await page.getByRole('button', { name: '专注演示', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '课堂逐行演示' })).toBeVisible();
    await page.getByRole('button', { name: '退出专注演示', exact: true }).press('ArrowRight');
    await expect(page.locator('.pb-count')).toHaveText(/^6 \//);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: '课堂逐行演示' })).toHaveCount(0);
    await expect(page.locator('.pb-count')).toHaveText(/^6 \//);
  });
  await open('/course/4?section=animation');
  await check('双链表插入：四条赋值分别修改对应方向', async () => {
    await jump(3); await expect(edge('n4','next','n1','added')).toHaveCount(1); await expect(edge('n0','next','n1')).toHaveCount(1);
    await jump(4); await expect(edge('n1','prev','n4','added')).toHaveCount(1); await expect(edge('n0','next','n1')).toHaveCount(1);
    await expect(edge('n4','prev','n0')).toHaveCount(0);
    await page.waitForTimeout(750); await capture('08-double-insert-reverse-only', '.lecture-demo');
    await jump(5); await expect(edge('n4','prev','n0','added')).toHaveCount(1); await expect(edge('n0','next','n1')).toHaveCount(1);
    await finish(); await expect(edge('n0','next','n4','added')).toHaveCount(1);
    await expect(page.locator('.pointer-logical-order')).toContainText('head → 5 → 10 → 20 → 30 → NULL');
  });
  await check('双链表删除：先正向绕过，再反向绕过，最后释放', async () => {
    await page.getByRole('tab', { name: '双链表删除 · 正反向分别断开', exact: true }).click();
    await jump(4); await expect(edge('n1','next','n3','added')).toHaveCount(1); await expect(edge('n3','prev','n2')).toHaveCount(1);
    await jump(5); await expect(edge('n3','prev','n1','added')).toHaveCount(1); await expect(page.locator('[data-id="n2"]')).toHaveCount(1);
    await page.waitForTimeout(750); await capture('09-double-delete-before-free', '.lecture-demo');
    await finish(); await expect(page.locator('.list-chain [data-id="n2"]')).toHaveCount(0);
    await page.getByRole('tab', { name: '边界：删除尾结点 · 跳过 NULL', exact: true }).click();
    await finish(); await expect(page.locator('.pointer-logical-order')).toContainText('head → 10 → 20 → NULL');
  });
  await check('明暗主题与窄窗口：伪代码、动画和控制仍可用', async () => {
    await page.getByRole('button', { name: /暗色|亮色/ }).click();
    await page.waitForTimeout(750); await capture('10-theme-alternate', '.lecture-demo');
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().startsWith('study://hub/'))?.setSize(1000, 900); });
    await page.locator('.lecture-demo').scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: '重新开始', exact: true })).toBeVisible();
    const dimensions = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, content: document.querySelector('.content')?.clientWidth }));
    assert(dimensions.document <= dimensions.viewport + 2);
    await capture('11-compact-layout');
    return dimensions;
  });
  await check('课堂 BF：课程入口保留例串，结果下标 4 对应第 5 位', async () => {
    await open('/course/7?section=animation');
    await page.locator('.viz-op-card').filter({ hasText: '课堂例：BF 朴素匹配' }).getByRole('link', { name: '在实验室打开 →' }).click();
    await expect(page.locator('#lab-kind')).toHaveValue('kmp');
    await expect(page.locator('#lab-init-input')).toHaveValue('acababca abc');
    await finish();
    await expect(page.locator('.string-phase.found')).toHaveText('匹配成功：位置 4');
    await expect(page.locator('.code-line.active .code-src')).toContainText('return j == m ? i - m : -1');
    await capture('12-bf-class-example');
  });
  await check('课堂练习：二叉树性质题可答题、判分并显示解析', async () => {
    await open('/bank?chapter=8');
    await page.getByRole('button', { name: /10.23 二叉树性质/ }).click();
    await page.locator('.ex-input').fill('7');
    await page.getByRole('button', { name: '提交', exact: true }).click();
    await expect(page.locator('.ex-result.ok')).toHaveText('✓ 回答正确');
    await expect(page.locator('.ex-explain')).toContainText('n₂=n₀−1=11');
  });
  await check('运行期没有 JavaScript 页面异常', async () => assert.deepEqual(errors, []));
} catch (error) {
  if (page) { await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {}); console.error((await page.locator('body').innerText().catch(() => '')).slice(-3500)); }
  throw error;
} finally {
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ packaged, createdAt: new Date().toISOString(), checks: results, errors }, null, 2));
  await app.close();
}
