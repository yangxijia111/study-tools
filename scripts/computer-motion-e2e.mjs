import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, inside, modules, benchDir, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const qa = createRequire(inside(modules[0].directory, 'package.json'));
const { _electron, expect } = qa('@playwright/test');
const electron = createRequire(path.join(benchDir, 'package.json'))('electron');
const output = inside('artifacts', 'computer-motion');
const profile = path.join(output, `profile-${Date.now()}`);
fs.mkdirSync(profile, { recursive: true });
fs.writeFileSync(path.join(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));

const app = await _electron.launch({ executablePath: electron, args: [root, `--study-data=${path.relative(root, profile)}`],
  cwd: root, env: localEnv(), timeout: 45000 });
const results = { checks: [], errors: [] };
app.context().on('page', page => page.on('pageerror', error => results.errors.push(`${page.url()} ${error.message}`)));
let hub;

async function open(id, route) {
  const result = await hub.evaluate(({ id, route }) => window.studyTools.open(id, route), { id, route });
  assert(result.ok, `${id} ${JSON.stringify(result)}`);
  const moduleDirectory = modules.find(module => module.id === id).directory;
  const pageFor = () => app.context().pages().find(page => page.url().startsWith(`study://${id}/`) ||
    (id === 'codebench' && page.url().includes(moduleDirectory)));
  await expect.poll(() => Boolean(pageFor())).toBe(true);
  return pageFor();
}
const button = (page, name) => page.getByRole('button', { name, exact: true });
const capture = (page, name) => page.screenshot({ path: path.join(output, `${name}.png`), scale: 'css', animations: 'disabled' });
async function check(name, run) {
  try {
    const detail = await run();
    results.checks.push({ name, detail, ok: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.checks.push({ name, ok: false, error: error.message });
    throw error;
  }
}

try {
  hub = await waitForBoot(app);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 930));
  await check('计算机菜单可聚焦，减少动态效果时直接展开', async () => {
    const toggle = hub.locator('#computer-menu-toggle');
    await toggle.click();
    const getOverlay = () => app.context().pages().find(page => page.url().endsWith('?utility-overlay'));
    await expect.poll(() => Boolean(getOverlay())).toBe(true);
    const overlay = getOverlay();
    const menu = overlay.locator('#computer-menu-dialog');
    await expect(menu.locator('button[data-module]')).toHaveCount(5);
    await expect.poll(() => menu.evaluate(node => node.contains(document.activeElement))).toBe(true);
    await expect(menu).toHaveCSS('animation-name', 'computer-menu-in');
    await overlay.emulateMedia({ reducedMotion: 'reduce' });
    await expect(menu).toHaveCSS('animation-name', 'none');
    await overlay.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  const algorithm = await open('algorithms', '/sorting/bubble-sort');
  await check('算法切出暂停，返回留在原步，继续播放和拖动可用', async () => {
    const welcome = button(algorithm, '跳过');
    if (await welcome.isVisible()) await welcome.click();
    const step = algorithm.locator('.player-step');
    await expect(algorithm.locator('html')).toHaveAttribute('data-suite-active', 'true');
    await button(algorithm, '速度 1x').click();
    await button(algorithm, '播放').click();
    await expect(step).not.toHaveText(/^1 \/ /);
    await open('structures', '/lab?chapter=3');
    await expect(algorithm.locator('html')).toHaveAttribute('data-suite-active', 'false');
    await expect(algorithm.locator('.player-state')).toHaveText('已暂停');
    const frozen = await step.innerText();
    // More than one playback interval is needed to detect a hidden tick.
    await hub.waitForTimeout(1150);
    await expect(step).toHaveText(frozen);
    await open('algorithms', '/sorting/bubble-sort');
    await expect(step).toHaveText(frozen);
    await button(algorithm, '播放').click();
    await expect(step).not.toHaveText(frozen);
    const timeline = algorithm.getByRole('slider', { name: '时间轴' });
    await timeline.press('End');
    await expect(algorithm.locator('.player-state')).toHaveText('已到末步');
    await capture(algorithm, '算法排序');
    return { frozen, end: await step.innerText() };
  });
  await check('排序比较支持键盘单步，并分别显示各算法的进度', async () => {
    await open('algorithms', '/compare');
    await expect(algorithm.locator('.compare-run').first()).toBeVisible();
    await expect(algorithm.locator('.compare-run-progress').first()).not.toBeEmpty();
    const step = algorithm.locator('.player-step');
    const initial = await step.innerText();
    await algorithm.locator('h1').click();
    await algorithm.keyboard.press('ArrowRight');
    await expect(step).not.toHaveText(initial);
    await capture(algorithm, '排序比较');
  });

  const structures = await open('structures', '/lab?chapter=3');
  await check('链表 4× 断边与接入提示，减少动态效果时仍能看图和放大', async () => {
    await structures.locator('#lab-init-input').fill('10 20 30');
    await button(structures, '初始化').click();
    const deletion = button(structures, '按下标删除 deleteAt(pos)');
    await structures.locator('.lab-op').filter({ has: deletion }).locator('input').fill('1');
    await deletion.click();
    await button(structures, '4x').click();
    await button(structures, '放大画布').click();
    const changedEdge = structures.locator('.pointer-edge.edge-added,.pointer-edge.edge-removed').first();
    for (let step = 0; step < 8 && !await changedEdge.count(); step++) {
      const next = button(structures, '下一步');
      if (await next.isDisabled()) break;
      await next.click();
    }
    await expect(changedEdge).toHaveCount(1);
    const duration = await changedEdge.evaluate(node => getComputedStyle(node).animationDuration);
    assert(Number.parseFloat(duration) > 0 && Number.parseFloat(duration) <= .3, duration);
    await structures.emulateMedia({ reducedMotion: 'reduce' });
    await expect(changedEdge).toHaveCSS('animation-name', 'none');
    await expect(structures.locator('.pointer-scene')).toBeVisible();
    assert(await changedEdge.evaluate(edge => edge.getTotalLength() > 0 && Number.parseFloat(getComputedStyle(edge).strokeWidth) > 0));
    await capture(structures, '链表接入与断边');
    await structures.keyboard.press('Escape');
    await expect(structures.locator('dialog:modal')).toHaveCount(0);
    return { duration };
  });

  const visualizer = await open('c-visualizer');
  await check('C 真实调试时编辑器跟踪远处活动行，外层工作区稳定', async () => {
    const code = ['int main(void) {', ...Array.from({ length: 80 }, (_, i) => `  // line ${i + 1}`),
      '  int value = 0;', '  value++;', '  value += 2;', '  value -= 3;', '  return value;', '}'].join('\n');
    await visualizer.locator('.cm-content').fill(code);
    await button(visualizer, '🐞 调试').click();
    const step = visualizer.locator('.native-step');
    await expect(step).not.toHaveText('0 / 0', { timeout: 20000 });
    const editor = visualizer.locator('.cm-scroller');
    const topbar = visualizer.locator('.topbar');
    await editor.evaluate(node => { node.scrollTop = 0; });
    const start = await topbar.boundingBox();
    const next = button(visualizer, '下一步');
    if (await next.isEnabled()) await next.click();
    await expect.poll(() => editor.evaluate(node => node.scrollTop)).toBeGreaterThan(150);
    await expect(visualizer.locator('.cm-current-line')).toBeVisible();
    assert.equal((await topbar.boundingBox()).y, start.y);
    await capture(visualizer, 'C执行活动行');
    await button(visualizer, '播放').click();
    await open('algorithms', '/compare');
    await expect(visualizer.locator('html')).toHaveAttribute('data-suite-active', 'false');
    await expect(button(visualizer, '播放')).toHaveCount(1);
    const suspended = await step.innerText();
    await open('c-visualizer');
    await expect(visualizer.locator('html')).toHaveAttribute('data-suite-active', 'true');
    await hub.waitForTimeout(1100);
    await expect(step).toHaveText(suspended);
  });

  const bench = await open('codebench', '/problems');
  await check('编程练习运行、判题和异常反馈清楚，编辑器位置稳定', async () => {
    await bench.getByRole('searchbox', { name: '搜索题目' }).fill('回文');
    await bench.getByRole('link', { name: '回文数判断', exact: true }).click();
    await button(bench, 'Python').click();
    const editor = bench.locator('.editor-area .cm-editor');
    const source = bench.locator('.editor-area .cm-content');
    await source.fill('for row in range(80):\n    print(f"row {row}")\nprint("motion pass")');
    const height = (await editor.boundingBox()).height;
    await button(bench, '运行').click();
    await expect(bench.locator('.run-result')).toContainText('motion pass', { timeout: 20000 });
    assert(Math.abs((await editor.boundingBox()).height - height) < 2);
    await capture(bench, '编程练习运行反馈');
    await button(bench, '判题').click();
    await expect(bench.locator('.judge-result .status-pill').first()).toHaveText('答案错误', { timeout: 20000 });
    assert(Math.abs((await editor.boundingBox()).height - height) < 2);
    await source.fill('raise ValueError("motion error")');
    await button(bench, '运行').click();
    await expect(bench.locator('.run-result .status-pill')).toHaveText('运行异常', { timeout: 20000 });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1120, 800));
    await hub.locator('#agnes-toggle').click();
    await button(bench, '跳到结果').click();
    await expect(bench.getByRole('heading', { name: '执行结果' })).toBeFocused();
  });
  assert.deepEqual(results.errors, []);
} finally {
  await app.close();
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
}
