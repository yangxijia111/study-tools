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
const output = inside(`artifacts/glass-ui-round2/${packaged ? 'packaged' : 'source'}`);
fs.mkdirSync(output, { recursive: true });
const results = [], errors = [];
const app = await _electron.launch({
  executablePath: packaged ? inside('release/StudyTools-win-x64/StudyTools.exe') : benchRequire('electron'),
  args: packaged ? [`--study-data=.ui-refinement-${Date.now()}`] : [root, `--study-data=artifacts/glass-ui-round2/profile-${Date.now()}`],
  cwd: root, env: localEnv(), timeout: 30000,
});
const watch = (page) => page.on('pageerror', (error) => errors.push({ url: page.url(), error: error.message }));
app.context().pages().forEach(watch);
app.context().on('page', watch);
let hub;
async function check(name, task) {
  try { const detail = await task(); results.push({ name, ok: true, detail }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, ok: false, error: String(error) }); throw error; }
}
async function open(id, route) {
  await hub.evaluate(({ id, route }) => window.studyTools.open(id, route), { id, route });
  const item = modules.find((m) => m.id === id);
  const matches = (page) => id === 'codebench' ? page.url().includes(item.directory) : page.url().startsWith(`study://${id}/`);
  await expect.poll(() => app.context().pages().some(matches)).toBe(true);
  const page = app.context().pages().find(matches);
  await page.waitForSelector('#root > *');
  await page.waitForTimeout(400);
  return page;
}
async function capture(page, name) { await page.screenshot({ path: path.join(output, `${name}.png`), scale: 'css' }); }
async function noOverflow(page) {
  const metrics = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, scroll: document.documentElement.scrollWidth }));
  assert(metrics.scroll <= metrics.width + 1, `${page.url()} ${JSON.stringify(metrics)}`);
  return metrics;
}
try {
  hub = await waitForBoot(app);
  await hub.waitForSelector('.module-card');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960));
  const algorithm = await open('algorithms', '/');
  await check('算法欢迎：首焦点、Tab 循环和 Esc 关闭', async () => {
    const dialog = algorithm.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('link', { name: '从学习路线开始' })).toBeFocused();
    for (let i = 0; i < 7; i++) {
      await algorithm.keyboard.press('Tab');
      assert(await dialog.evaluate((node) => node.contains(document.activeElement)));
    }
    await capture(algorithm, '01-welcome');
    await algorithm.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
  await open('algorithms', '/sorting/bubble-sort');
  await check('算法播放器：单步、倍速、快捷键提示与时间轴', async () => {
    await algorithm.getByRole('button', { name: '下一步', exact: true }).click();
    await expect(algorithm.locator('.player-step')).toHaveText(/^2 \/ /);
    await algorithm.getByRole('button', { name: '速度 2x', exact: true }).click();
    await expect(algorithm.getByRole('button', { name: '速度 2x', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await algorithm.getByRole('button', { name: '快捷键', exact: true }).click();
    await expect(algorithm.locator('.player-shortcuts')).toBeVisible();
    await algorithm.getByLabel('时间轴', { exact: true }).focus();
    await algorithm.getByLabel('时间轴', { exact: true }).press('End');
    await expect(algorithm.locator('.player-state')).toHaveText('已到末步');
    await algorithm.getByRole('button', { name: '重播', exact: true }).click();
    await algorithm.locator('.app-main').evaluate((node) => { node.scrollTop = 0; });
    await capture(algorithm, '01-player-dark');
    await algorithm.getByRole('button', { name: '快捷键', exact: true }).click();
  });
  const c = await open('c-visualizer');
  await check('C 回放：直接跳步、无效值、Esc 取消与代码修改锁定', async () => {
    await expect(c.getByRole('button', { name: '🐞 调试', exact: true })).toBeEnabled();
    const seek = c.getByRole('spinbutton', { name: '跳转到执行步骤' });
    await expect(seek).toBeDisabled();
    await c.getByRole('button', { name: '🐞 调试', exact: true }).click();
    await expect(c.locator('.step-indicator')).toHaveText(/第 1 \/ \d+ 步/);
    await expect(seek).toBeEnabled();
    const count = Number(await seek.getAttribute('max'));
    await seek.fill(String(count)); await seek.press('Enter');
    await expect(c.locator('.step-indicator')).toHaveText(`第 ${count} / ${count} 步`);
    await seek.fill(String(count + 10)); await seek.press('Enter');
    assert.equal(await seek.evaluate((input) => input.validity.valid), false);
    await expect(c.locator('.step-indicator')).toHaveText(`第 ${count} / ${count} 步`);
    await seek.press('Escape'); await expect(seek).toHaveValue(String(count));
    await seek.fill('1'); await c.getByRole('button', { name: '跳转', exact: true }).click();
    await expect(c.locator('.step-indicator')).toHaveText(`第 1 / ${count} 步`);
    await c.getByRole('button', { name: '下一步 ▶', exact: true }).click();
    await expect(c.locator('.step-indicator')).toHaveText(`第 2 / ${count} 步`);
    await expect(c.locator('html')).toHaveAttribute('data-theme', 'dark');
    await capture(c, '02-c-replay-dark');
    const code = await c.locator('.cm-content').innerText();
    await c.locator('.cm-content').fill(`${code}\n// local UI acceptance`);
    await expect(seek).toBeDisabled();
    await c.getByRole('button', { name: '🐞 调试', exact: true }).click();
    await expect(seek).toBeEnabled();
    await expect(seek).toHaveValue('1');
  });
  const bench = await open('codebench', '/problems');
  let practiceRoute;
  await check('题库：逐项移除条件保留其他筛选', async () => {
    await bench.getByRole('searchbox', { name: '搜索题目' }).fill('回文');
    await bench.getByLabel('难度筛选', { exact: true }).selectOption('easy');
    await expect(bench.locator('.active-filter-chip')).toHaveCount(2);
    await bench.getByRole('button', { name: '移除搜索：回文', exact: true }).click();
    await expect(bench.getByRole('searchbox', { name: '搜索题目' })).toHaveValue('');
    await expect(bench.getByLabel('难度筛选', { exact: true })).toHaveValue('easy');
    await capture(bench, '03-filter-chips');
    await bench.locator('.active-filter-chip').click();
    await expect(bench.locator('.active-filter-chip')).toHaveCount(0);
    await expect(bench.getByLabel('难度筛选', { exact: true })).toHaveValue('all');
  });
  await check('编程练习：操作分组、知识点导航与结果选中态', async () => {
    await bench.getByRole('link', { name: '回文数判断', exact: true }).click();
    await expect(bench.locator('.practice-layout')).toBeVisible();
    await expect(bench.locator('.editor-area .cm-content')).toBeVisible({ timeout: 30000 });
    await expect(bench.getByRole('button', { name: '运行', exact: true })).toBeEnabled();
    practiceRoute = new URL(bench.url()).hash.slice(1);
    await expect(bench.getByRole('group', { name: '文件操作' })).toBeVisible();
    await expect(bench.getByRole('group', { name: '代码执行' })).toBeVisible();
    const buttons = await bench.locator('.problem-nav button').evaluateAll((nodes) => nodes.map((node) => ({ width: node.clientWidth, height: node.clientHeight })));
    assert(buttons.every((button) => button.width >= 60 && button.height <= 44), JSON.stringify(buttons));
    await bench.getByRole('button', { name: '运行输出', exact: true }).click();
    await expect(bench.getByRole('button', { name: '运行输出', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await bench.getByRole('button', { name: '判题结果', exact: true }).click();
    await expect(bench.getByRole('button', { name: '判题结果', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await capture(bench, '03-practice-dark');
  });
  const ds = await open('structures', '/lab');
  await check('结构实验：操作卡、参数 Enter、最近执行与步骤反馈', async () => {
    await expect(ds.locator('.lab-operation-grid')).toBeVisible();
    const insert = ds.getByRole('button', { name: '头插 pushFront(value)', exact: true });
    await insert.click();
    await expect(ds.locator('.lab-op-recent')).toContainText('头插');
    await expect(ds.locator('.pb-status')).toHaveText('待播放');
    await ds.getByRole('button', { name: '下一步', exact: true }).click();
    await expect(ds.locator('.pb-step-copy strong')).not.toBeEmpty();
    const timeline = ds.getByLabel('跳转到指定步', { exact: true });
    await timeline.focus(); await timeline.press('End');
    await expect(ds.locator('.pb-status')).toHaveText('已完成');
    await ds.locator('.lab-op').filter({ has: insert }).locator('input').fill('42');
    await ds.locator('.lab-op').filter({ has: insert }).locator('input').press('Enter');
    await expect(ds.locator('.pb-status')).toHaveText('待播放');
    await ds.locator('.content').evaluate((node) => { node.scrollTop = 0; });
    await capture(ds, '04-lab-dark');
  });
  await check('四模块：亮色主题与减少动态效果', async () => {
    await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'light' }));
    for (const [id, page, route] of [
      ['algorithms', algorithm, '/sorting/bubble-sort'],
      ['c-visualizer', c, undefined],
      ['codebench', bench, practiceRoute],
      ['structures', ds, '/lab'],
    ]) {
      await open(id, route);
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await capture(page, `${id}-light`);
      await noOverflow(page);
    }
  });
  await check('小窗口和助手：播放器、操作工具栏可达，无横向溢出', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1120, 800));
    await hub.locator('#agnes-toggle').click();
    const metrics = {};
    for (const [id, route, selector] of [
      ['algorithms', '/sorting/bubble-sort', '.player-bar'], ['c-visualizer', undefined, '.cv-playback-toolbar'],
      ['codebench', practiceRoute, '.editor-actions'], ['structures', '/lab', '.lab-operation-grid'],
    ]) {
      const page = await open(id, route);
      await page.locator(selector).scrollIntoViewIfNeeded();
      metrics[id] = await noOverflow(page);
      const box = await page.locator(selector).boundingBox();
      assert(box && box.width > 0 && box.x >= 0 && box.x + box.width <= metrics[id].width + 1, `${id} control overflow`);
      if (id === 'codebench') {
        const layout = await page.locator('.practice-layout').boundingBox();
        const problem = await page.locator('.problem-panel').boundingBox();
        assert(layout && problem && Math.abs(layout.width - problem.width) < 2, 'narrow problem panel must fill the content width');
        const nav = await page.locator('.problem-nav').evaluate((node) => ({ width: node.clientWidth, scroll: node.scrollWidth }));
        assert(nav.scroll <= nav.width + 1, 'problem navigation must not overflow');
      }
      await capture(page, `${id}-narrow`);
    }
    return metrics;
  });
  await check('运行全程无未捕获页面异常', async () => assert.deepEqual(errors, []));
} catch (error) {
  console.error(error); process.exitCode = 1;
  for (const [index, page] of app.context().pages().entries()) await capture(page, `failure-${index}`).catch(() => {});
} finally {
  await app.close();
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ date: new Date().toISOString(), packaged, results, errors }, null, 2));
}
