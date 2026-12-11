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
const output = inside('artifacts/global-transparency');
const profile = `artifacts/global-transparency/profile-${Date.now()}`;
fs.mkdirSync(inside(profile), { recursive: true });
fs.writeFileSync(inside(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
let app, hub, settings;
const results = [], errors = [];
async function check(name, fn) {
  try { const detail = await fn(); results.push({ name, ok: true, detail }); console.log(`PASS ${name}`, JSON.stringify(detail ?? '')); }
  catch (error) { results.push({ name, ok: false, error: error.stack }); throw error; }
}
async function launch() {
  app = await _electron.launch({ executablePath: benchRequire('electron'), args: [root, `--study-data=${profile}`], cwd: root, env: localEnv(), timeout: 30000 });
  app.context().on('page', page => page.on('pageerror', error => errors.push(error.message)));
  hub = await waitForBoot(app);
  await hub.locator('#settings-toggle').waitFor();
  await expect.poll(() => app.context().pages().some(page => page.url().endsWith('?settings-overlay'))).toBe(true);
  settings = app.context().pages().find(page => page.url().endsWith('?settings-overlay'));
  await settings.waitForLoadState('domcontentloaded');
  await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.setContentSize(1400, 960); win.show(); win.focus(); });
}
async function pageFor(id) {
  await hub.evaluate(id => window.studyTools.open(id), id);
  await expect.poll(() => hub.evaluate(async id => (await window.studyTools.getState()).status[id].phase, id)).toBe('ready');
  const page = app.context().pages().find(page => page.url().startsWith(`study://${id}/`) || (id === 'codebench' && page.url().includes(modules.find(m => m.id === id).directory)));
  assert(page, `missing ${id} page`);
  return page;
}
async function opacity(value) {
  await hub.evaluate(value => window.studyTools.saveSettings({ uiOpacity: value }), value);
}
const surface = (page, selector) => page.locator(selector).first().evaluate(node => ({
  color: getComputedStyle(node).backgroundColor, opacity: getComputedStyle(node).opacity,
  alpha: document.documentElement.style.getPropertyValue('--workbench-ui-alpha').trim(),
  backgroundAlpha: (() => {
    const context = document.createElement('canvas').getContext('2d');
    context.fillStyle = getComputedStyle(node).backgroundColor; context.fillRect(0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data[3] / 255;
  })(),
}));
async function capture(name) {
  const png = await app.evaluate(async ({ BrowserWindow, desktopCapturer }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const id = win.getMediaSourceId();
    const [width, height] = win.getSize();
    await new Promise(resolve => setTimeout(resolve, 200));
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: width * 2, height: height * 2 } });
    const source = sources.find(source => source.id === id);
    if (!source || source.thumbnail.isEmpty()) throw new Error('工作台窗口合成截图不可用');
    return source.thumbnail.toPNG().toString('base64');
  });
  fs.writeFileSync(path.join(output, `${name}.png`), Buffer.from(png, 'base64'));
}
try {
  await launch();
  await check('随心记侧栏真实背景随全局透明度变化，文字保持清晰', async () => {
    const page = await pageFor('notes');
    await opacity(100); const opaque = await surface(page, '.notes-side');
    await opacity(30); const transparent = await surface(page, '.notes-side');
    assert.notEqual(opaque.color, transparent.color, `透明度变化未传入学习页面：${JSON.stringify({ opaque, transparent })}`);
    assert.equal(transparent.opacity, '1');
    return { opaque, transparent };
  });
  await check('十个模块的背景和主要面板均同步，页面文字保持清晰', async () => {
    const selectors = { algorithms: '.sidebar,.app-header', 'c-visualizer': '.panel,.topbar', codebench: '.sidebar', structures: '.sidebar,.topbar', math: '.learning-catalog', planner: '.sidebar', notes: '.notes-side', english: '.fe-topbar', politics: '.po-topbar', 'c-library': '.top' };
    const details = [];
    for (const item of modules) {
      const page = await pageFor(item.id);
      await opacity(100); const opaque = await surface(page, selectors[item.id]);
      await opacity(30);
      await expect.poll(async () => (await surface(page, selectors[item.id])).backgroundAlpha).toBeLessThan(.32);
      const transparent = await surface(page, selectors[item.id]);
      assert.notEqual(opaque.color, transparent.color, `${item.id} surface stays opaque`);
      assert.equal(transparent.alpha, '0.3', item.id);
      assert.equal(transparent.opacity, '1', item.id);
      assert.equal(await page.locator('body').evaluate(node => getComputedStyle(node).opacity), '1');
      details.push({ id: item.id, opaque, transparent });
      if (['c-visualizer', 'notes', 'math'].includes(item.id)) await capture(`${item.id}-transparent`);
    }
    return details;
  });
  await check('鼠标真实拖动只留下滑条，底下仍是真实模块，松手恢复设置并保存终值', async () => {
    const page = await pageFor('notes');
    await opacity(80);
    await hub.locator('#settings-toggle').click();
    await expect(settings.locator('#workbench-settings')).toBeVisible();
    const slider = settings.locator('#settings-transparency');
    const box = await slider.boundingBox();
    const x = box.x + box.width * 20 / 70, y = box.y + box.height / 2;
    const before = fs.readFileSync(inside(profile, 'workbench-settings.json'), 'utf8');
    await settings.mouse.move(x, y); await settings.mouse.down();
    await settings.mouse.move(box.x + box.width * .88, y, { steps: 10 });
    await expect(settings.locator('html')).toHaveClass(/settings-preview/);
    await expect(settings.locator('.settings-header')).toBeHidden();
    await expect(slider).toBeVisible();
    const expectedAlpha = String((100 - Number(await slider.inputValue())) / 100);
    await expect.poll(async () => (await surface(page, '.notes-side')).alpha).toBe(expectedAlpha);
    const native = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.map(view => ({ url: view.webContents?.getURL(), visible: view.getVisible() })));
    assert(native.some(view => view.url.startsWith('study://notes/') && view.visible));
    assert.equal(await settings.locator('#workbench-settings').evaluate(node => getComputedStyle(node, '::backdrop').backdropFilter), 'none');
    assert.equal(fs.readFileSync(inside(profile, 'workbench-settings.json'), 'utf8'), before, 'drag preview should not write settings per frame');
    await capture('drag-preview');
    const selected = await slider.inputValue();
    await settings.mouse.up();
    await expect(settings.locator('html')).not.toHaveClass(/settings-preview/);
    await expect(settings.locator('.settings-header')).toBeVisible();
    await expect.poll(() => hub.evaluate(async () => (await window.studyTools.getState()).preferences.uiOpacity)).toBe(100 - Number(selected));
    await expect(slider).toBeEnabled();
    assert.equal(await slider.inputValue(), selected);
    await capture('settings-restored');
    await settings.locator('#settings-done').click();
  });
  await check('键盘调整、失焦收尾、刷新及新文档导航保留最终透明度', async () => {
    await hub.locator('#settings-toggle').click();
    const slider = settings.locator('#settings-transparency');
    await slider.focus();
    await settings.keyboard.down('ArrowLeft');
    await expect(settings.locator('html')).toHaveClass(/settings-preview/);
    await settings.keyboard.up('ArrowLeft');
    await expect(settings.locator('html')).not.toHaveClass(/settings-preview/);
    await expect(slider).toBeEnabled();
    const value = 100 - Number(await slider.inputValue());
    await settings.locator('#settings-done').click();
    const page = await pageFor('notes');
    await page.reload();
    await expect.poll(async () => (await surface(page, '.notes-side')).alpha).toBe(String(value / 100));
    await pageFor('math');
    await hub.evaluate(() => window.studyTools.open('math', '/space'));
    await expect.poll(async () => {
      const page = app.context().pages().find(page => page.url().startsWith('study://math/'));
      return page.evaluate(() => document.documentElement.style.getPropertyValue('--workbench-ui-alpha'));
    }).toBe(String(value / 100));
    await app.close(); await launch();
    const notes = await pageFor('notes');
    assert.equal((await surface(notes, '.notes-side')).alpha, String(value / 100));
  });
  await check('取消拖动、失焦和 Esc 均恢复设置层并保留最终选择', async () => {
    await pageFor('notes');
    await hub.locator('#settings-toggle').click();
    const slider = settings.locator('#settings-transparency');
    async function down() {
      const box = await slider.boundingBox();
      await settings.mouse.move(box.x + box.width * Number(await slider.inputValue()) / 70, box.y + box.height / 2);
      await settings.mouse.down();
      await settings.mouse.move(box.x + box.width * .7, box.y + box.height / 2, { steps: 5 });
      await expect(settings.locator('html')).toHaveClass(/settings-preview/);
    }
    async function finished() {
      await expect(settings.locator('html')).not.toHaveClass(/settings-preview/);
      await expect(slider).toBeEnabled();
      await expect.poll(() => hub.evaluate(async () => (await window.studyTools.getState()).opacityPreview)).toBe(null);
      const value = 100 - Number(await slider.inputValue());
      assert.equal(await hub.evaluate(async () => (await window.studyTools.getState()).preferences.uiOpacity), value);
    }
    await down();
    await slider.dispatchEvent('pointercancel', { pointerId: 1 });
    await settings.mouse.up();
    await finished();
    await down();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.focus());
    await settings.mouse.up();
    await finished();
    await down();
    await settings.keyboard.press('Escape');
    await settings.mouse.up();
    await expect.poll(() => hub.evaluate(async () => (await window.studyTools.getState()).settingsOpen)).toBe(false);
    assert.equal(await hub.evaluate(async () => (await window.studyTools.getState()).opacityPreview), null);
  });
  await check('无未捕获页面异常', () => assert.deepEqual(errors, []));
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally {
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ results, errors, profile }, null, 2));
  if (app) await app.close();
}
