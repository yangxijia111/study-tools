import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, modules, benchDir, inside, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const packaged = process.argv.includes('--packaged');
const output = inside(`artifacts/glass-ui/${packaged ? 'packaged' : 'source'}`);
fs.mkdirSync(output, { recursive: true });
const results = [], errors = [], assets = [];
const app = await _electron.launch({
  executablePath: packaged ? inside('release/StudyTools-win-x64/StudyTools.exe') : benchRequire('electron'),
  args: packaged ? [`--study-data=.glass-ui-${Date.now()}`] : [root, `--study-data=artifacts/glass-ui/profile-${Date.now()}`],
  cwd: root, env: localEnv(), timeout: 30000,
});
const watch = (page) => {
  page.on('pageerror', (error) => errors.push({ url: page.url(), error: error.message }));
  page.on('response', (response) => { if (response.url().includes('silicon')) assets.push({ url: response.url(), status: response.status() }); });
};
app.context().pages().forEach(watch);
app.context().on('page', watch);
let hub;
async function check(name, task) {
  try { const detail = await task(); results.push({ name, ok: true, detail }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, ok: false, error: String(error) }); throw error; }
}
async function open(id, route = '/') {
  await hub.evaluate(({ id, route }) => window.studyTools.open(id, route), { id, route });
  const item = modules.find((m) => m.id === id);
  const matches = (page) => id === 'codebench' ? page.url().includes(item.directory) : page.url().startsWith(`study://${id}/`);
  await expect.poll(() => app.context().pages().some(matches)).toBe(true);
  const page = app.context().pages().find(matches);
  await page.waitForSelector('#root > *');
  await expect(page.locator('html')).toHaveAttribute('data-ui-module', id);
  await page.waitForTimeout(450);
  return page;
}
async function capture(page, name) {
  await page.screenshot({ path: path.join(output, `${name}.png`), scale: 'css' });
}
async function size(page) {
  const metrics = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, scroll: document.documentElement.scrollWidth }));
  assert(metrics.scroll <= metrics.width + 1, JSON.stringify(metrics));
  return metrics;
}
async function motion(page, selector) {
  const card = page.locator(selector).first();
  const isOverview = await page.locator('html').getAttribute('data-ui-module') === 'hub';
  await card.scrollIntoViewIfNeeded();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await card.hover({ position: { x: 35, y: 35 } });
  if (isOverview) await expect(card).toHaveAttribute('data-glass-active', '');
  else await expect(card).not.toHaveAttribute('data-glass-active', '');
  await expect.poll(() => card.evaluate((node) => getComputedStyle(node).transform)).not.toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => card.getAttribute('data-glass-active')).toBe(null);
  await expect.poll(() => card.evaluate((node) => getComputedStyle(node).transform)).toBe('none');
  const animation = await card.evaluate((node) => getComputedStyle(node).transitionDuration);
  assert.equal(animation, '0s');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.mouse.move(2, 2);
}

try {
  hub = await waitForBoot(app);
  await hub.waitForSelector('.module-card');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960));
  await check('总览：玻璃样式、芯片背景、快捷搜索和清除', async () => {
    await expect(hub.locator('html')).toHaveAttribute('data-ui-module', 'hub');
    await hub.locator('#brand').focus();
    await hub.keyboard.press('/');
    await expect(hub.locator('#search')).toBeFocused();
    await hub.locator('#search').fill('指针');
    await expect(hub.locator('.module-card:not([hidden])')).toHaveCount(1);
    await hub.locator('#search').press('Escape');
    await expect(hub.locator('.module-card:not([hidden])')).toHaveCount(4);
    await hub.locator('#search').blur();
    await capture(hub, '00-hub');
    return size(hub);
  });
  await check('总览：鼠标反光、轻倾斜与实时减少动态效果', async () => {
    await motion(hub, '.module-card');
    await hub.locator('.module-card').first().hover({ position: { x: 45, y: 30 } });
    await capture(hub, '00-hub-hover');
    await hub.mouse.move(2, 2);
  });
  let algorithm;
  await check('算法：新入口可用、分类反光与浅深主题', async () => {
    algorithm = await open('algorithms');
    if (await algorithm.getByRole('button', { name: '跳过', exact: true }).isVisible()) await algorithm.getByRole('button', { name: '跳过', exact: true }).click();
    await capture(algorithm, '01-algorithms-dark');
    await motion(algorithm, '.home-card');
    await algorithm.locator('.app-main').evaluate((node) => { node.scrollTop = 0; });
    await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'light' }));
    await capture(algorithm, '01-algorithms-light');
    await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'dark' }));
    await algorithm.getByRole('link', { name: '开始探索 ↗', exact: true }).click();
    await expect(algorithm.locator('.player-bar')).toBeVisible();
    await algorithm.getByRole('button', { name: '下一步', exact: true }).click();
    await algorithm.locator('.app-main').evaluate((node) => { node.scrollTop = 0; });
    await capture(algorithm, '01-algorithms-player');
    return size(algorithm);
  });
  let visualizer;
  await check('C 可视化：运行、调试与双主题代码区', async () => {
    visualizer = await open('c-visualizer');
    await expect(visualizer.getByRole('button', { name: '▶ 运行', exact: true })).toBeEnabled();
    await visualizer.getByRole('button', { name: '🐞 调试', exact: true }).click();
    await expect(visualizer.locator('.step-indicator')).toHaveText(/第 1 \/ \d+ 步/);
    await expect(visualizer.locator('html')).toHaveAttribute('data-theme', 'dark');
    await capture(visualizer, '02-c-visualizer-dark');
    await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'light' }));
    await capture(visualizer, '02-c-visualizer-light');
    return size(visualizer);
  });
  let bench;
  await check('编程：题库筛选、题目入口与双主题', async () => {
    await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'dark' }));
    bench = await open('codebench', '/problems');
    await expect(bench.locator('.problem-title').first()).toBeVisible();
    await capture(bench, '03-codebench-dark');
    await bench.getByRole('searchbox', { name: '搜索题目' }).fill('回文');
    await expect(bench.getByRole('link', { name: '回文数判断', exact: true })).toBeVisible();
    await bench.getByRole('link', { name: '回文数判断', exact: true }).click();
    await expect(bench.locator('.practice-layout')).toBeVisible();
    await capture(bench, '03-codebench-practice');
    await open('codebench', '/problems');
    await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'light' }));
    await capture(bench, '03-codebench-light');
    return size(bench);
  });
  let structures;
  await check('数据结构：学习入口、进度、实验室与双主题', async () => {
    await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'dark' }));
    structures = await open('structures');
    await expect(structures.getByRole('progressbar', { name: '课程完成度' })).toBeVisible();
    await capture(structures, '04-structures-dark');
    await motion(structures, '.home-card');
    await structures.locator('.content').evaluate((node) => { node.scrollTop = 0; });
    await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'light' }));
    await capture(structures, '04-structures-light');
    await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'dark' }));
    await structures.getByRole('link', { name: '开始第一章 ↗', exact: true }).click();
    await expect(structures.locator('.chapter-layout')).toBeVisible();
    await open('structures', '/lab');
    await capture(structures, '04-structures-lab');
    return size(structures);
  });
  await check('窄窗口与助手：所有新首页无横向溢出', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1120, 800));
    await hub.evaluate(() => window.studyTools.home());
    await hub.locator('#agnes-toggle').click();
    await capture(hub, '00-hub-assistant');
    await size(hub);
    const metrics = {};
    for (const id of ['algorithms', 'c-visualizer', 'codebench', 'structures']) {
      const page = await open(id, id === 'codebench' ? '/problems' : '/');
      await page.locator('.app-main, main.content').evaluateAll((nodes) => { nodes.forEach((node) => { node.scrollTop = 0; }); });
      metrics[id] = await size(page);
      await capture(page, `${id}-narrow`);
    }
    return metrics;
  });
  await check('页面导航重置阅读位置，切换模块保留阅读位置', async () => {
    const page = await open('algorithms', '/');
    const canvas = page.locator('.app-main');
    await canvas.evaluate((node) => { node.scrollTop = 180; });
    const before = await canvas.evaluate((node) => node.scrollTop);
    assert(before > 0);
    await open('structures');
    await hub.evaluate(() => window.studyTools.open('algorithms'));
    assert.equal(await canvas.evaluate((node) => node.scrollTop), before);
    await open('algorithms', '/sorting/bubble-sort');
    assert.equal(await canvas.evaluate((node) => node.scrollTop), 0);
  });
  await check('四模块：系统减少动态效果禁用装饰动画', async () => {
    for (const page of [algorithm, visualizer, bench, structures]) {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const animations = await page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === 'running').length);
      assert.equal(animations, 0, page.url());
    }
  });
  await check('页面无未捕获异常，SVG 资源成功加载', async () => {
    assert.deepEqual(errors, []);
    assert(assets.length >= 4, JSON.stringify(assets));
    assert(assets.every((asset) => asset.status === 200));
    return assets;
  });
} catch (error) {
  console.error(error); process.exitCode = 1;
  for (const [index, page] of app.context().pages().entries()) await capture(page, `failure-${index}`).catch(() => {});
} finally {
  await app.close();
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ date: new Date().toISOString(), packaged, results, errors, assets }, null, 2));
}
