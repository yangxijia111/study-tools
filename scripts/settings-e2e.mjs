import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, inside, modules, benchDir, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const require = createRequire(inside(modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const output = inside('artifacts/workbench-settings');
const profile = `artifacts/workbench-settings/profile-${Date.now()}`;
fs.mkdirSync(inside(profile), { recursive: true });
fs.writeFileSync(inside(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
const results = [], errors = [], logs = [];
let app, hub, settings;
async function launch() {
  app = await _electron.launch({ executablePath: benchRequire('electron'),
    args: [root, `--study-data=${profile}`], cwd: root, env: localEnv(), timeout: 30000 });
  app.process().stderr?.on('data', value => logs.push(String(value)));
  app.context().on('page', page => page.on('pageerror', error => errors.push({ url: page.url(), error: error.message })));
  hub = await waitForBoot(app, 45000);
  await expect.poll(() => app.context().pages().some(page => page.url().endsWith('?settings-overlay'))).toBe(true);
  settings = app.context().pages().find(page => page.url().endsWith('?settings-overlay'));
  await settings.waitForLoadState('domcontentloaded');
  await hub.waitForSelector('.module-card', { state: 'attached' });
  await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.setContentSize(1560, 1000); win.show(); win.focus(); });
}
const state = () => hub.evaluate(() => window.studyTools.getState());
const prefs = async () => (await state()).preferences;
async function check(name, task) {
  try { const detail = await task(); results.push({ name, ok: true, detail }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, ok: false, error: String(error.stack) }); throw error; }
}
async function show() {
  await hub.locator('#settings-toggle').click();
  await expect(settings.locator('#workbench-settings')).toBeVisible();
}
async function done() {
  await settings.locator('#settings-done').click();
  await expect(settings.locator('#workbench-settings')).not.toBeVisible();
}
async function transparency(value) {
  await settings.locator('#settings-transparency').fill(String(value));
  await settings.locator('#settings-transparency').dispatchEvent('change');
  await expect.poll(async () => (await prefs()).uiOpacity).toBe(100 - value);
  await expect(settings.locator('#settings-transparency')).toBeEnabled();
}
async function capture(name) {
  if (await settings.locator('#workbench-settings').isVisible()) {
    await expect(settings.locator('#settings-save-status')).not.toHaveText('正在保存…');
  }
  const png = await app.evaluate(async ({ BrowserWindow, desktopCapturer }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const [width, height] = win.getSize();
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: width * 2, height: height * 2 } });
    const source = sources.find(source => source.id === win.getMediaSourceId());
    if (!source || source.thumbnail.isEmpty()) throw new Error('工作台窗口合成截图不可用');
    return source.thumbnail.toPNG().toString('base64');
  });
  fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(png, 'base64'));
}
const nativeViews = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.map(view => ({
  url: view.webContents?.getURL(), visible: view.getVisible(), bounds: view.getBounds(), zoom: view.webContents?.getZoomFactor(),
})));
const settingsShortcut = (prefix = 'study://hub/index.html') => app.evaluate(({ webContents }, prefix) => {
  const wc = webContents.getAllWebContents().find(wc => wc.getURL().startsWith(prefix));
  wc.sendInputEvent({ type: 'keyDown', keyCode: ',', modifiers: ['control'] });
  wc.sendInputEvent({ type: 'keyUp', keyCode: ',', modifiers: ['control'] });
}, prefix);
try {
  await launch();
  await check('顶部设置入口、键盘焦点约束、Esc 与遮罩关闭', async () => {
    await show();
    await expect(settings.locator('#settings-close')).toBeFocused();
    await settings.keyboard.press('Shift+Tab');
    assert(await settings.evaluate(() => document.activeElement.closest('#workbench-settings') !== null));
    await settings.keyboard.press('Escape');
    await expect(settings.locator('#workbench-settings')).not.toBeVisible();
    await settingsShortcut();
    await expect(settings.locator('#workbench-settings')).toBeVisible();
    await settings.mouse.click(4, 4);
    await expect(settings.locator('#workbench-settings')).not.toBeVisible();
    await show();
    await capture('01-settings');
    await done();
  });
  await check('UI 透明度即时改变背景，文字与按钮保持完整不透明', async () => {
    await show();
    await transparency(70);
    await expect(settings.locator('#settings-transparency-value')).toHaveText('70%');
    await done();
    const actual = await hub.evaluate(() => {
      const card = document.querySelector('.module-card');
      return { background: getComputedStyle(card).backgroundColor, cardOpacity: getComputedStyle(card).opacity,
        textOpacity: getComputedStyle(card.querySelector('h3')).opacity, top: getComputedStyle(document.querySelector('.topbar')).backgroundColor };
    });
    assert.match(actual.background, /0\.3\)/); assert.match(actual.top, /0\.3\)/);
    assert.equal(actual.cardOpacity, '1'); assert.equal(actual.textOpacity, '1');
    await capture('02-transparent-overview');
    await show(); await transparency(0); await done();
    const opaquePanel = await hub.locator('.module-card').first().evaluate(node => {
      const ctx = document.createElement('canvas').getContext('2d');
      const rgb = value => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = value; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data]; };
      return {
        actual: rgb(getComputedStyle(node).backgroundColor),
        expected: rgb(getComputedStyle(document.documentElement).getPropertyValue('--suite-panel').trim()),
      };
    });
    assert.deepEqual(opaquePanel.actual.slice(0, 3), opaquePanel.expected.slice(0, 3));
    assert.equal(opaquePanel.actual[3], 255);
    await capture('03-opaque-overview');
    await show(); await transparency(45); await done();
    return actual;
  });
  await check('窗口置顶、固定启动模块与开屏静音能保存', async () => {
    await show();
    await settings.locator('#settings-always-on-top').check();
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop())).toBe(true);
    await expect(settings.locator('#settings-startup')).toBeEnabled();
    await settings.locator('#settings-startup').selectOption('notes');
    await expect.poll(async () => (await prefs()).startupPage).toBe('notes');
    await expect(settings.locator('#settings-startup')).toBeEnabled();
    await settings.locator('#settings-boot-muted').uncheck();
    await expect.poll(() => hub.evaluate(async () => (await window.studyTools.bootSettings()).muted)).toBe(false);
    await settings.locator('#settings-boot-muted').check();
    await done();
    await hub.evaluate(() => window.studyTools.saveBootSettings({ muted: false }));
    await show();
    await expect(settings.locator('#settings-boot-muted')).not.toBeChecked();
    await settings.locator('#settings-boot-muted').check();
    await expect.poll(() => hub.evaluate(async () => (await window.studyTools.bootSettings()).muted)).toBe(true);
    await done();
  });
  await check('弹窗整合原背景设置，压暗与动效偏好刷新恢复', async () => {
    await show();
    await settings.locator('#wallpaper-motion').uncheck();
    await settings.locator('#wallpaper-dim').fill('45');
    await settings.locator('#wallpaper-dim').dispatchEvent('change');
    await hub.reload();
    await expect.poll(async () => (await state()).settingsOpen).toBe(false);
    await show();
    await expect(settings.locator('#wallpaper-motion')).not.toBeChecked();
    await expect(settings.locator('#wallpaper-dim')).toHaveValue('45');
    await expect(settings.locator('#settings-transparency')).toHaveValue('45');
    await settings.locator('#wallpaper-motion').check();
    await done();
  });
  await check('设置在冷启动后保留，并真正打开指定学习模块', async () => {
    await app.close(); await launch();
    await expect.poll(async () => (await state()).active).toBe('notes');
    await expect.poll(async () => (await state()).status.notes.phase).toBe('ready');
    assert.equal((await prefs()).uiOpacity, 55);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop()), true);
    await show();
    await expect(settings.locator('#settings-startup')).toHaveValue('notes');
    await expect(settings.locator('#settings-boot-muted')).toBeChecked();
    await done();
  });
  await check('设置独立覆盖原生页面并暂时隐藏助手，原页面输入保留', async () => {
    await hub.evaluate(() => window.studyTools.open('algorithms', '/sorting/bubble-sort'));
    await expect.poll(async () => (await state()).status.algorithms.phase).toBe('ready');
    const module = app.context().pages().find(page => page.url().startsWith('study://algorithms/'));
    await module.evaluate(() => { const input = document.createElement('input'); input.id = 'settings-test-draft'; input.value = '保留的输入草稿'; document.body.append(input); });
    const before = module.url();
    await hub.locator('#agnes-toggle').click();
    await show();
    assert((await nativeViews()).some(view => view.url.endsWith('?settings-overlay') && view.visible));
    assert((await nativeViews()).some(view => view.url.startsWith('study://algorithms/') && view.visible));
    assert((await nativeViews()).every(view => !view.url.endsWith('/assistant.html') || !view.visible));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1120, 800));
    assert((await nativeViews()).some(view => view.url.endsWith('?settings-overlay') && view.visible));
    assert((await nativeViews()).some(view => view.url.startsWith('study://algorithms/') && view.visible));
    assert((await nativeViews()).every(view => !view.url.endsWith('/assistant.html') || !view.visible));
    await capture('04-narrow-with-module-and-assistant');
    await done();
    assert.equal(module.url(), before);
    assert.equal(await module.locator('#settings-test-draft').inputValue(), '保留的输入草稿');
    assert((await nativeViews()).some(view => view.url.startsWith('study://algorithms/') && view.visible));
    assert((await nativeViews()).some(view => view.url.endsWith('/assistant.html') && view.visible));
    await module.evaluate(() => document.getElementById('settings-test-draft').remove());
    await hub.locator('#agnes-toggle').click();
    await module.locator('body').click({ position: { x: 20, y: 100 } });
    await settingsShortcut('study://algorithms/');
    await expect(settings.locator('#workbench-settings')).toBeVisible();
    await settings.keyboard.press('Escape');
    await expect(settings.locator('#workbench-settings')).not.toBeVisible();
  });
  await check('125% 缩放同步到模块和顶栏边界，窄窗口设置仍可操作', async () => {
    await show();
    await settings.locator('#settings-zoom').selectOption('125');
    await expect.poll(async () => (await prefs()).zoom).toBe(125);
    await expect(settings.locator('#settings-zoom')).toBeEnabled();
    const dimensions = await settings.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth,
      dialog: document.querySelector('#workbench-settings').getBoundingClientRect().toJSON(),
      body: document.querySelector('.settings-body').getBoundingClientRect().toJSON() }));
    assert(dimensions.scroll <= dimensions.width + 1);
    assert(dimensions.dialog.x >= 0 && dimensions.dialog.right <= dimensions.width + 1);
    assert(dimensions.body.height > 150);
    await capture('05-narrow-125-percent');
    await done();
    const view = (await nativeViews()).find(view => view.url.startsWith('study://algorithms/'));
    assert.equal(view.zoom, 1.25); assert.equal(view.bounds.y, 103);
    const barHeight = await hub.locator('.topbar').evaluate(node => node.getBoundingClientRect().height * 1.25);
    assert(Math.abs(barHeight - view.bounds.y) < 1);
    return { dimensions, view };
  });
  await check('缩放在冷启动恢复，上次模块启动选项生效', async () => {
    await show();
    await settings.locator('#settings-startup').selectOption('last');
    await expect.poll(async () => (await prefs()).startupPage).toBe('last');
    await expect(settings.locator('#settings-startup')).toBeEnabled();
    await done();
    await hub.evaluate(() => window.studyTools.home());
    await app.close(); await launch();
    await expect.poll(async () => (await state()).active).toBe('algorithms');
    await expect.poll(async () => (await state()).status.algorithms.phase).toBe('ready');
    assert.equal((await nativeViews()).find(view => view.url.startsWith('study://algorithms/')).zoom, 1.25);
    await show();
    await settings.locator('#settings-reset-appearance').click();
    await expect.poll(async () => (await prefs()).zoom).toBe(100);
    await expect.poll(async () => (await prefs()).uiOpacity).toBe(80);
    assert.equal((await prefs()).startupPage, 'last');
    await expect(settings.locator('#settings-always-on-top')).toBeEnabled();
    await settings.locator('#settings-always-on-top').uncheck();
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop())).toBe(false);
    await done();
  });
  await check('设置保存拒绝非法参数且全程无页面异常', async () => {
    const result = await hub.evaluate(async () => {
      try { await window.studyTools.saveSettings({ zoom: 200 }); return false; } catch { return true; }
    });
    assert.equal(result, true); assert.equal((await prefs()).zoom, 100);
    assert.deepEqual(errors, []);
  });
} catch (error) {
  console.error(error); process.exitCode = 1;
  if (hub) await capture('failure').catch(() => {});
} finally {
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ date: new Date().toISOString(), profile, results, errors, logs }, null, 2));
  if (app) await app.close();
}
