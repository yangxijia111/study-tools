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
const output = inside(`artifacts/optimization/${packaged ? 'packaged' : 'e2e'}`);
fs.mkdirSync(output, { recursive: true });
const results = [];
const errors = [];
const cCode = 'int main() { int value = 37; printf("%d", value); return 0; }';
const codingMarker = '// optimization-draft-recovery\n';
const profile = `artifacts/optimization/profile-${Date.now()}`;
const packagedProfile = `.optimization-${Date.now()}`;
let app;
let hub;
async function check(name, task) {
  const started = Date.now();
  try { const detail = await task(); results.push({ name, ok: true, durationMs: Date.now() - started, detail }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, ok: false, error: error.stack }); throw error; }
}
async function launch() {
  app = await _electron.launch({ executablePath: packaged ? inside('release/StudyTools-win-x64/StudyTools.exe') : benchRequire('electron'), args: packaged ? [`--study-data=${packagedProfile}`] : [root, `--study-data=${profile}`], cwd: root, env: localEnv(), timeout: 30000 });
  app.context().on('page', (page) => page.on('pageerror', (error) => errors.push({ url: page.url(), message: error.message })));
  hub = await waitForBoot(app);
  await hub.waitForSelector('.module-card', { state: 'attached' });
}
async function open(id, route) {
  const response = await hub.evaluate(({ id, route }) => window.studyTools.open(id, route), { id, route });
  assert.equal(response.ok, true);
  const item = modules.find((m) => m.id === id);
  const matches = (page) => id === 'codebench' ? page.url().includes(item.directory) : page.url().startsWith(`study://${id}/`);
  await expect.poll(() => app.context().pages().some(matches)).toBe(true);
  const page = app.context().pages().find(matches);
  await page.waitForSelector('#root > *');
  return page;
}
async function finishTrace(page) {
  const slider = page.getByLabel('跳转到指定步', { exact: true });
  await slider.focus();
  await slider.press('End');
}

let practiceId;
let firstCodingTitle;
try {
  await launch();
  const algorithm = await open('algorithms', '/sorting/bubble-sort');
  await check('算法：输入大小、立即换批、错误输入保留动画', async () => {
    assert.equal(await algorithm.getByLabel('数组大小', { exact: true }).inputValue(), '10');
    const array = algorithm.getByLabel('自定义数组', { exact: true });
    const prior = await array.inputValue();
    await algorithm.getByRole('button', { name: /换一批/ }).click();
    assert.notEqual(await array.inputValue(), prior);
    await algorithm.getByRole('button', { name: '下一步', exact: true }).click();
    const step = await algorithm.locator('.player-step').innerText();
    await array.fill('1, bad');
    await algorithm.getByRole('button', { name: '应用', exact: true }).click();
    await expect(algorithm.getByRole('alert').first()).toBeVisible();
    assert.equal(await algorithm.locator('.player-step').innerText(), step);
    await array.fill('3, 2, 1');
    await array.press('Enter');
    await expect(algorithm.getByLabel('数组大小', { exact: true })).toHaveValue('3');
    await expect(algorithm.locator('.player-step')).toHaveText(/^1 \//);
  });
  await check('算法：搜索英文、无结果反馈、输入焦点不触发播放', async () => {
    const search = algorithm.getByLabel('搜索算法', { exact: true });
    await search.fill('bubble');
    assert.equal(await algorithm.locator('.sidebar-group .sidebar-link').count(), 1);
    await search.fill('不存在的算法');
    await expect(algorithm.locator('.sidebar-empty')).toBeVisible();
    await search.fill('');
    await search.press('Space');
    await expect(algorithm.getByRole('button', { name: '播放', exact: true })).toBeVisible();
    await search.fill('');
    const player = await algorithm.locator('.player-bar').boundingBox();
    assert(player.y >= 0 && player.y + player.height <= (await algorithm.evaluate(() => innerHeight)));
    await algorithm.screenshot({ path: path.join(output, 'algorithm.png') });
  });

  const visualizer = await open('c-visualizer');
  await check('C 可视化：快捷键运行、编辑后旧结果提示、示例替换可取消', async () => {
    await expect(visualizer.getByRole('button', { name: '▶ 运行', exact: true })).toBeEnabled();
    await visualizer.locator('.cm-content').fill(cCode);
    await visualizer.locator('.cm-content').press('Control+Enter');
    await expect(visualizer.locator('.output-pre')).toHaveText('37');
    await visualizer.locator('.cm-content').fill(`${cCode}\n// saved draft`);
    await expect(visualizer.locator('.stale-result-banner')).toBeVisible();
    const select = visualizer.getByLabel('选择示例', { exact: true });
    const options = await select.locator('option').evaluateAll((items) => items.map((item) => item.value));
    visualizer.once('dialog', (dialog) => dialog.dismiss());
    await select.selectOption(options[0]);
    await expect(visualizer.locator('.cm-content')).toContainText('saved draft');
    await visualizer.locator('.cm-content').fill(cCode);
    await visualizer.locator('.cm-content').press('Control+Shift+Enter');
    await expect(visualizer.locator('.step-indicator')).toHaveText(/^第 1 \//);
    await visualizer.getByRole('button', { name: '下一步 ▶', exact: true }).click();
    await visualizer.getByRole('button', { name: '下一步 ▶', exact: true }).click();
    await visualizer.screenshot({ path: path.join(output, 'c-visualizer.png') });
  });
  await check('C 可视化：刷新后真实恢复草稿并可重新运行', async () => {
    await visualizer.reload();
    await expect(visualizer.locator('.cm-content')).toContainText('value = 37');
    await expect(visualizer.getByRole('button', { name: '▶ 运行', exact: true })).toBeEnabled();
    await visualizer.getByRole('button', { name: '▶ 运行', exact: true }).click();
    await expect(visualizer.locator('.output-pre')).toHaveText('37');
  });

  const structures = await open('structures', '/lab');
  await check('数据结构：默认值执行、连续操作换轨迹、无效输入不覆盖', async () => {
    await structures.getByRole('button', { name: '头插 pushFront(value)', exact: true }).click();
    await finishTrace(structures);
    await expect(structures.locator('.list-chain .ln-data')).toHaveText(['head', '5', '10', '20', '30']);
    await structures.getByRole('button', { name: '尾插 pushBack(value)', exact: true }).click();
    await expect(structures.locator('.pb-count')).toHaveText(/^0 \//);
    await finishTrace(structures);
    await expect(structures.locator('.list-chain .ln-data')).toHaveText(['head', '5', '10', '20', '30', '40']);
    await expect(structures.locator('.viz-canvas .ln-data').first()).toBeInViewport();
    const op = structures.locator('.lab-op').filter({ has: structures.getByRole('button', { name: '尾插 pushBack(value)', exact: true }) });
    await op.locator('input').fill('');
    await op.locator('button').click();
    await expect(structures.locator('.lab-message')).toContainText('有效数字');
    await expect(structures.locator('.list-chain .ln-data')).toHaveText(['head', '5', '10', '20', '30', '40']);
    const shape = await structures.locator('.list-node').first().boundingBox();
    assert(shape.height >= 45);
    await structures.screenshot({ path: path.join(output, 'structures-operation.png') });
  });
  await check('数据结构：排序/比较切换复位，排序实验室可返回其他结构', async () => {
    await structures.getByLabel('数据结构', { exact: true }).selectOption('sorting');
    await structures.getByRole('button', { name: '下一步', exact: true }).click();
    await expect(structures.locator('.pb-count')).toHaveText(/^1 \//);
    await structures.getByLabel('选择排序算法', { exact: true }).selectOption('quick');
    await expect(structures.locator('.pb-count')).toHaveText(/^0 \//);
    await structures.getByLabel('Compare Mode', { exact: true }).check();
    await structures.getByRole('button', { name: '下一步', exact: true }).click();
    await structures.locator('.sort-data input').first().fill('6 2 3');
    await expect(structures.locator('.pb-count')).toHaveText(/^0 \//);
    await structures.getByLabel('数据结构', { exact: true }).selectOption('stack');
    await expect(structures.locator('.stack-frame').first()).toBeVisible();
    await structures.getByLabel('数据结构', { exact: true }).selectOption('queue');
    await expect(structures.locator('.cqueue-cell').first()).toBeVisible();
    await structures.getByLabel('数据结构', { exact: true }).selectOption('seqlist');
    await expect(structures.locator('.array-cell').first()).toBeVisible();
  });
  await check('数据结构编程：草稿按题目隔离、切题恢复、重置可取消', async () => {
    await open('structures', '/coding');
    const choices = structures.locator('.coding-item');
    firstCodingTitle = await choices.first().innerText();
    await choices.first().click();
    const initial = await structures.locator('.cm-content').innerText();
    await structures.locator('.cm-content').fill(codingMarker + initial);
    await choices.nth(1).click();
    await expect(structures.locator('.cm-content')).not.toContainText('optimization-draft-recovery');
    await choices.first().click();
    await expect(structures.locator('.cm-content')).toContainText('optimization-draft-recovery');
    structures.once('dialog', (dialog) => dialog.dismiss());
    await structures.getByRole('button', { name: '重置模板', exact: true }).click();
    await expect(structures.locator('.cm-content')).toContainText('optimization-draft-recovery');
    await structures.screenshot({ path: path.join(output, 'structures-coding.png') });
  });

  const bench = await open('codebench', '/problems');
  await check('编程练习：题库筛选、空结果清除、返回保留筛选', async () => {
    await bench.getByRole('searchbox', { name: '搜索题目' }).fill('回文');
    await expect.poll(async () => { const count = await bench.locator('.problem-title').count(); return count > 0 && count < 10; }).toBe(true);
    await expect(bench.getByRole('link', { name: '回文数判断', exact: true })).toBeVisible();
    await bench.getByRole('link', { name: '回文数判断', exact: true }).click();
    await expect(bench.locator('.practice-layout')).toBeVisible();
    await bench.goBack();
    await expect(bench.getByRole('searchbox', { name: '搜索题目' })).toHaveValue('回文');
    await bench.getByRole('searchbox', { name: '搜索题目' }).fill('no-matching-problem-123456');
    await expect(bench.locator('.problem-title')).toHaveCount(0);
    await bench.getByRole('button', { name: '清除筛选', exact: true }).click();
    await expect(bench.locator('.problem-title').first()).toBeVisible();
  });
  await check('编程练习：浅色主题和编辑器同步', async () => {
    await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'light' }));
    await expect(bench.locator('html')).toHaveAttribute('data-theme', 'light');
    const created = await bench.evaluate(() => window.api.createProblem({ title: '优化验收 A+B', description: '输出两个整数的和。', difficulty: 'easy', tags: ['验收'], inputDesc: 'a b', outputDesc: 'a+b', samples: [{ input: '5 7', output: '12' }], initialCode: { c: '', cpp: '', python: '' }, testCases: [{ stdin: '5 7\n', expectedStdout: '12\n', timeoutMs: 2000 }, { stdin: '-2 9\n', expectedStdout: '7\n', timeoutMs: 2000 }] }));
    assert(created.ok, JSON.stringify(created));
    practiceId = created.data.id;
    await open('codebench', `/practice/${practiceId}`);
    await bench.waitForSelector('.cm-content');
    await expect(bench.locator('.cm-editor')).not.toHaveClass(/cm-dark/);
  });
  await check('编程练习：真实运行和判题快捷键、结果过期提示、语言隔离', async () => {
    await bench.locator('.cm-content').fill('a,b=map(int,input().split())\nprint(a+b)\n');
    await bench.getByLabel('自定义 stdin 输入', { exact: true }).fill('5 7\n');
    await bench.locator('.cm-content').press('Control+Enter');
    await expect(bench.locator('.run-result')).toContainText('12', { timeout: 15000 });
    await bench.locator('.cm-content').press('Control+Shift+Enter');
    await expect(bench.locator('.judge-result')).toContainText('通过', { timeout: 15000 });
    await bench.locator('.cm-content').fill('print(0)\n');
    await expect(bench.locator('.result-stale')).toBeVisible();
    await bench.getByRole('button', { name: 'C', exact: true }).click();
    await expect(bench.locator('.judge-result')).toHaveCount(0);
    await bench.getByRole('button', { name: 'Python', exact: true }).click();
    await expect(bench.locator('.cm-content')).toContainText('print(0)');
    await bench.screenshot({ path: path.join(output, 'codebench-practice-light.png') });
  });

  await check('四模块：最小窗口与助手打开后的布局适配', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1120, 800));
    for (const [id, route] of [['algorithms', '/sorting/bubble-sort'], ['c-visualizer', undefined], ['codebench', `/practice/${practiceId}`], ['structures', '/lab']]) {
      const page = await open(id, route);
      await page.waitForTimeout(150);
      const size = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
      assert(size.scroll <= size.width + 1, `${id} page overflow: ${JSON.stringify(size)}`);
      await page.screenshot({ path: path.join(output, `${id}-1120.png`) });
    }
    await hub.locator('#agnes-toggle').click();
    for (const [id, route] of [['algorithms', '/sorting/bubble-sort'], ['c-visualizer', undefined], ['codebench', '/problems'], ['structures', '/lab']]) {
      const page = await open(id, route);
      await page.waitForTimeout(150);
      const size = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
      assert(size.scroll <= size.width + 1, `${id} assistant overflow: ${JSON.stringify(size)}`);
      if (id === 'algorithms' && size.width <= 720) {
        await expect(page.getByLabel('快速导航', { exact: true })).toBeInViewport();
        const navigation = await page.locator('.sidebar').boundingBox();
        assert(navigation.height <= 60, 'Algorithm navigation consumes the learning canvas');
      }
      if (id === 'structures' && size.width <= 900) {
        const navigation = await page.locator('.sidebar').boundingBox();
        assert(navigation.height <= 60, 'Structure navigation consumes the learning canvas');
        await expect(page.getByLabel('数据结构', { exact: true })).toBeInViewport();
      }
      await page.screenshot({ path: path.join(output, `${id}-assistant.png`) });
    }
  });
  await check('关闭重启：两类草稿与主题实际保留', async () => {
    await app.close();
    await launch();
    const c = await open('c-visualizer');
    await expect(c.locator('.cm-content')).toContainText('value = 37');
    const ds = await open('structures', '/coding');
    await ds.locator('.coding-item').first().click();
    await expect(ds.locator('.cm-content')).toContainText('optimization-draft-recovery');
    const cb = await open('codebench', `/practice/${practiceId}`);
    await expect(cb.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(cb.locator('.cm-content')).toContainText('print(0)');
  });
  await check('运行全程无未捕获页面异常', async () => assert.deepEqual(errors, []));
} catch (error) {
  console.error(error);
  process.exitCode = 1;
  for (const [index, page] of (app?.context().pages() ?? []).entries()) {
    await page.screenshot({ path: path.join(output, `failure-${index}.png`) }).catch(() => {});
    fs.writeFileSync(path.join(output, `failure-${index}.txt`), `${page.url()}\n${await page.locator('body').innerText().catch(() => '')}`);
  }
} finally {
  await app?.close().catch(() => {});
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ date: new Date().toISOString(), packaged, profile, results, errors }, null, 2));
}
