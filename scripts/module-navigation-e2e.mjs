import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
import { gitHead } from './verification-core.mjs';

const require = createRequire(inside(modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const electron = createRequire(path.join(benchDir, 'package.json'))('electron');
const runId = new Date().toISOString().replace(/[^0-9]/g, '');
const reportDir = inside('artifacts', 'module-navigation-e2e', runId);
const profile = path.join(reportDir, 'profile');
const temp = path.join(reportDir, 'temp');
fs.mkdirSync(temp, { recursive: true });
fs.mkdirSync(profile, { recursive: true });
fs.writeFileSync(path.join(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temp;

const utilityUrl = 'study://hub/index.html?utility-overlay';
const settingsUrl = 'study://hub/index.html?settings-overlay';
const topLevel = ['home', 'planner', 'notes', 'computer', 'math', 'english', 'politics', 'mini-games'];
const computerModules = ['algorithms', 'c-visualizer', 'codebench', 'structures', 'c-library'];
const screenshots = [];
const checks = [];
const errors = [];
let application, hub, overlay, settings, toggle, menu, entries;
const state = () => hub.evaluate(() => window.studyTools.getState());
const evidence = { gitHead: gitHead(root), startedAt: new Date().toISOString() };

async function pageFor(matches) {
  const getPage = () => application.context().pages().find(page => matches(page.url()));
  await expect.poll(() => Boolean(getPage())).toBe(true);
  return getPage();
}

async function check(name, operation) {
  try {
    await operation();
    checks.push({ name, ok: true });
    console.log('PASS ' + name);
  } catch (error) {
    checks.push({ name, ok: false, error: error.stack });
    throw error;
  }
}

async function capture(name) {
  const png = await application.evaluate(async ({ BrowserWindow, desktopCapturer }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const [width, height] = win.getSize();
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: width * 2, height: height * 2 } });
    const source = sources.find(item => item.id === win.getMediaSourceId());
    if (!source || source.thumbnail.isEmpty()) throw new Error('无法采集工作台合成窗口截图');
    return source.thumbnail.toPNG().toString('base64');
  });
  fs.writeFileSync(path.join(reportDir, name), Buffer.from(png, 'base64'));
  screenshots.push(name);
}

const nativeViews = () => application.evaluate(({ BrowserWindow }) =>
  BrowserWindow.getAllWindows()[0].contentView.children.map(view => ({
    id: view.webContents?.id, url: view.webContents?.getURL(), visible: view.getVisible(), bounds: view.getBounds(),
  })));

async function expectMenu(open) {
  await expect.poll(async () => (await state()).utilityOpen === 'computer').toBe(open);
  await expect(toggle).toHaveAttribute('aria-expanded', String(open));
  if (open) {
    await expect(menu).toBeVisible();
    const { utilityAnchor } = await state();
    assert(utilityAnchor != null, '计算机菜单应记录顶栏锚点');
  } else await expect(menu).toBeHidden();
}

async function altDigit(digit, moduleId) {
  await application.evaluate(({ BrowserWindow }, keyCode) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents;
    contents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['alt'] });
    contents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: ['alt'] });
  }, digit);
  await expect.poll(async () => (await state()).active).toBe(moduleId);
}

let failure;
try {
  if (!buildsReady()) throw new Error('学习模块需要先构建。');
  application = await _electron.launch({
    executablePath: electron, args: [root, '--study-data=' + path.relative(root, profile)],
    cwd: root, env: localEnv({ TEMP: temp, TMP: temp, TMPDIR: temp }), timeout: 45000,
  });
  application.context().on('page', page => page.on('pageerror', error => errors.push({ url: page.url(), message: error.message })));
  hub = await waitForBoot(application, 45000);
  overlay = await pageFor(url => url === utilityUrl);
  settings = await pageFor(url => url === settingsUrl);
  toggle = hub.locator('#computer-menu-toggle');
  menu = overlay.locator('#computer-menu-dialog');
  entries = menu.locator('#computer-menu-items button[data-module]');
  await expect(hub.locator('.module-card')).toHaveCount(modules.length);

  await check('顶栏末项为小游戏，计算机保留五项，支持单击开关和点空白关闭', async () => {
    const tabs = hub.locator('#tabs button');
    assert.deepEqual(await tabs.evaluateAll(buttons => buttons.map(button => button.id === 'computer-menu-toggle' ? 'computer' : button.dataset.module)), topLevel);
    assert.equal((await state()).active, null);
    await toggle.hover();
    await expectMenu(false);
    await toggle.click();
    await expectMenu(true);
    assert.deepEqual(await entries.evaluateAll(buttons => buttons.map(button => button.dataset.module)), computerModules);
    assert.deepEqual(await entries.locator('.computer-menu-label').allTextContents(), computerModules.map(id => modules.find(module => module.id === id).name));
    assert.equal((await state()).active, null);
    await overlay.mouse.click(6, 6);
    await expectMenu(false);
    await toggle.click();
    await expectMenu(true);
    await toggle.click();
    await expectMenu(false);
  });

  await check('键盘展开、方向键和 Home/End 移动、Esc 恢复焦点、Enter 进入', async () => {
    await toggle.press('ArrowDown');
    await expectMenu(true);
    await expect(entries.nth(0)).toBeFocused();
    await overlay.keyboard.press('ArrowDown');
    await expect(entries.nth(1)).toBeFocused();
    await overlay.keyboard.press('End');
    await expect(entries.last()).toBeFocused();
    await overlay.keyboard.press('Home');
    await expect(entries.first()).toBeFocused();
    await overlay.keyboard.press('Escape');
    await expectMenu(false);
    await expect(toggle).toBeFocused();
    await toggle.press('Enter');
    await expectMenu(true);
    await overlay.keyboard.press('ArrowDown');
    await overlay.keyboard.press('Enter');
    await expectMenu(false);
    await expect.poll(async () => (await state()).active).toBe('c-visualizer');
    await expect(toggle).toHaveAttribute('aria-current', 'page');
    await expect(toggle).toHaveAccessibleName('计算机，当前为C 执行可视化');
  });

  await check('C 当前页与原稿保留，点击子模块后可以回到原编辑状态', async () => {
    const cPage = await pageFor(url => url.startsWith('study://c-visualizer/'));
    const input = cPage.getByLabel('标准输入', { exact: true });
    const code = cPage.locator('.cm-content');
    await input.fill('137\n');
    await code.fill('int main(void) { return 137; }');
    const url = cPage.url();
    const before = (await nativeViews()).find(view => view.visible && view.url === url);
    assert(before, '当前 C 模块应保留可见原生视图');
    await toggle.click();
    await expectMenu(true);
    await expect(entries.nth(1)).toBeFocused();
    await expect(entries.nth(1)).toHaveAttribute('aria-current', 'page');
    const openViews = await nativeViews();
    const activeIndex = openViews.findIndex(view => view.visible && view.id === before.id);
    assert(activeIndex >= 0, '菜单打开时 C 原生视图仍在');
    const overlayIndex = openViews.findIndex(view => view.visible && view.url === utilityUrl);
    assert(overlayIndex > activeIndex, '计算机菜单应在当前模块上层');
    assert.equal(openViews[overlayIndex].bounds.y, before.bounds.y);
    assert.equal((await state()).active, 'c-visualizer');
    await capture('01-computer-over-c-visualizer.png');
    await overlay.mouse.click(6, 6);
    await expectMenu(false);
    assert.equal(cPage.url(), url);
    await expect(input).toHaveValue('137\n');
    await toggle.click();
    await menu.locator('button[data-module="c-library"]').click();
    await expectMenu(false);
    await expect.poll(async () => (await state()).active).toBe('c-library');
    await pageFor(current => current.startsWith('study://c-library/'));
    await altDigit('2', 'c-visualizer');
    await expect(input).toHaveValue('137\n');
    await expect(code).toHaveText('int main(void) { return 137; }');
    assert.equal((await nativeViews()).find(view => view.visible && view.url === url).id, before.id);
  });

  await check('和搜索、设置互斥，并保留原 Alt 数字快捷键映射', async () => {
    await toggle.click();
    await expectMenu(true);
    await hub.locator('#global-search-toggle').click();
    await expect(overlay.locator('#global-search-dialog')).toBeVisible();
    await expectMenu(false);
    await toggle.click();
    await expectMenu(true);
    await expect(overlay.locator('#global-search-dialog')).toBeHidden();
    await hub.locator('#settings-toggle').click();
    await expect(settings.locator('#workbench-settings')).toBeVisible();
    await expectMenu(false);
    await settings.locator('#settings-done').click();
    await expect(settings.locator('#workbench-settings')).toBeHidden();
    await altDigit('5', 'math');
    await altDigit('6', 'planner');
    await altDigit('7', 'notes');
    await altDigit('9', 'politics');
    await altDigit('0', null);
  });

  await check('编程练习展开计算机菜单时，桌宠保留在菜单下层', async () => {
    await toggle.click();
    await expectMenu(true);
    await menu.locator('button[data-module="codebench"]').click();
    await expectMenu(false);
    await expect.poll(async () => (await state()).status.codebench.phase).toBe('ready');
    assert.equal((await state()).active, 'codebench');
    const assistant = await pageFor(url => url.endsWith('/assistant.html'));
    await expect(assistant.locator('#pet')).toBeVisible();
    await assistant.waitForFunction(() => pet.loaded === true, undefined, { timeout: 15000 });
    const initialViews = await nativeViews();
    const initialPet = initialViews.find(view => view.url?.endsWith('/assistant.html'));
    assert.equal(initialPet?.visible, true, '编程练习中桌宠原本应可见');
    await toggle.click();
    await expectMenu(true);
    await capture('03-computer-menu-over-codebench-pet.png');
    const menuViews = await nativeViews();
    const petIndex = menuViews.findIndex(view => view.id === initialPet.id && view.visible);
    assert(petIndex >= 0, '计算机菜单展开时应保留同一个可见的桌宠原生视图');
    assert.deepEqual(menuViews[petIndex].bounds, initialPet.bounds, '展开菜单不应移动桌宠');
    const menuIndex = menuViews.findIndex(view => view.url === utilityUrl && view.visible);
    assert(menuIndex > petIndex, '计算机菜单应叠在桌宠上层');
    await overlay.keyboard.press('Escape');
    await expectMenu(false);
    assert.equal((await nativeViews()).find(view => view.id === initialPet.id)?.visible, true);
    await toggle.click();
    await expectMenu(true);
    await overlay.mouse.click(6, 6);
    await expectMenu(false);
    assert.equal((await nativeViews()).find(view => view.id === initialPet.id)?.visible, true);
    assert.equal((await state()).active, 'codebench');
  });

  await check('最小窗口与 125% 缩放下八项导航及右侧工具均可达', async () => {
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1120, 800));
    await hub.locator('#settings-toggle').click();
    await settings.locator('#settings-zoom').selectOption('125');
    await expect.poll(async () => (await state()).preferences.zoom).toBe(125);
    await settings.locator('#settings-done').click();
    await expect(settings.locator('#workbench-settings')).toBeHidden();
    const [width] = await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentSize());
    evidence.minimumWidthDip = width;
    assert(Math.abs(width - 1120) <= 1, '系统返回的内容宽度应在 1120 DIP 的取整误差内');
    const tabsAndTools = hub.locator('#tabs button, .topbar-actions button');
    const clipped = await tabsAndTools.evaluateAll(buttons => buttons.filter(button => {
      const rect = button.getBoundingClientRect();
      const clip = button.closest('#module-tab-viewport')?.getBoundingClientRect();
      return rect.width <= 0 || rect.left < 0 || rect.right > innerWidth || (clip && (rect.left < clip.left - 1 || rect.right > clip.right + 1));
    }).map(button => button.id || button.dataset.module));
    assert.deepEqual(clipped, [], '所有顶部目标应处在自身视口和窗口边界内');
    await toggle.click();
    await expectMenu(true);
    for (const index of computerModules.keys()) await expect(entries.nth(index)).toBeInViewport();
    await capture('02-computer-1120-at-125-percent.png');
    await overlay.keyboard.press('Escape');
    await expectMenu(false);
    await hub.locator('#global-help-toggle').click();
    await expect(overlay.locator('#global-help-dialog')).toBeVisible();
    await overlay.keyboard.press('Escape');
    await expect(overlay.locator('#global-help-dialog')).toBeHidden();
  });
  assert.deepEqual(errors, []);
} catch (error) {
  failure = error;
  console.error(error.stack);
} finally {
  await application?.close().catch(error => { failure ??= error; });
  fs.writeFileSync(path.join(reportDir, 'result.json'), JSON.stringify({
    ...evidence, finishedAt: new Date().toISOString(), checks, screenshots, errors, failure: failure?.stack ?? null,
  }, null, 2));
}
if (failure) process.exitCode = 1;
console.log('验收记录：' + reportDir);
