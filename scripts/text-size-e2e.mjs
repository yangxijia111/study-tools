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
const profile = `artifacts/text-size/profile-${Date.now()}`;
const output = inside('artifacts/text-size');
fs.mkdirSync(inside(profile), { recursive: true });
fs.writeFileSync(inside(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
const results = [], errors = [], logs = [];
let app, hub, settings;
async function launch() {
  app = await _electron.launch({ executablePath: benchRequire('electron'), args: [root, `--study-data=${profile}`], cwd: root, env: localEnv(), timeout: 30000 });
  app.process().stderr?.on('data', value => logs.push(String(value)));
  app.context().on('page', page => page.on('pageerror', error => errors.push({ url: page.url(), message: error.message })));
  hub = await waitForBoot(app);
  await hub.locator('#settings-toggle').waitFor();
  await expect.poll(() => app.context().pages().some(page => page.url().endsWith('?settings-overlay'))).toBe(true);
  settings = app.context().pages().find(page => page.url().endsWith('?settings-overlay'));
  await settings.waitForLoadState('domcontentloaded');
  await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.setContentSize(1450, 1000); win.show(); win.focus(); });
}
async function check(name, fn) {
  if (process.argv.includes('--document-only') && !name.startsWith('动态内容')) return;
  const started = Date.now();
  try { const detail = await fn(); results.push({ name, ok: true, durationMs: Date.now() - started, detail }); console.log(`PASS ${name}`, JSON.stringify(detail ?? '')); }
  catch (error) { results.push({ name, ok: false, error: error.stack }); throw error; }
}
async function size(value) { await hub.evaluate(value => window.studyTools.saveSettings({ textSize: value }), value); }
const font = (page, selector) => page.locator(selector).first().evaluate(node => parseFloat(getComputedStyle(node).fontSize));
const prefs = () => hub.evaluate(async () => (await window.studyTools.getState()).preferences);
async function pageFor(id, route) {
  await hub.evaluate(({ id, route }) => window.studyTools.open(id, route), { id, route });
  await expect.poll(() => hub.evaluate(async id => (await window.studyTools.getState()).status[id].phase, id)).toBe('ready');
  const page = app.context().pages().find(page => page.url().startsWith(`study://${id}/`) || (id === 'codebench' && page.url().includes(modules.find(m => m.id === id).directory)));
  assert(page, id); return page;
}
async function capture(name) {
  await settings.screenshot({ path: path.join(output, `${name}.png`), scale: 'css' });
}
try {
  await launch();
  if (process.argv.includes('--document-only')) { await pageFor('math'); for (const value of [120, 140, 80, 100]) await size(value); }
  await check('文字尺寸可在设置中选择，字号改变且界面缩放与顶栏尺寸不变', async () => {
    const before = await font(hub, '.card-description');
    const assistant = app.context().pages().find(page => page.url().endsWith('/assistant.html'));
    assert(assistant);
    const assistantBefore = await font(assistant, '.identity h1');
    const bounds = await hub.locator('.topbar').boundingBox();
    await hub.locator('#settings-toggle').click();
    await expect(settings.locator('#settings-text-size')).toHaveValue('100');
    await settings.locator('#settings-text-size').selectOption('120');
    await expect.poll(() => font(hub, '.card-description')).toBeCloseTo(before * 1.2, 1);
    await expect(settings.locator('#settings-text-size')).toBeEnabled();
    await expect.poll(() => font(assistant, '.identity h1')).toBeCloseTo(assistantBefore * 1.2, 1);
    assert.equal((await prefs()).zoom, 100);
    assert.equal((await hub.locator('.topbar').boundingBox()).height, bounds.height);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor()), 1);
    await capture('01-settings-120');
    await settings.locator('#settings-done').click();
    return { before, after: await font(hub, '.card-description') };
  });
  await check('九个学习模块均按原字号比例调整，反复切换不会累计放大', async () => {
    const selectors = { algorithms: '.app-brand', 'c-visualizer': '.brand', codebench: '.brand-name', structures: '.sidebar .brand', math: '.intro h1', planner: '.sidebar', notes: '.notes-heading h1', english: '.fe-heading h1', politics: '.po-brand' };
    const details = [];
    for (const item of modules) {
      const page = await pageFor(item.id);
      await size(100); const original = await font(page, selectors[item.id]);
      await size(120);
      await expect.poll(() => font(page, selectors[item.id])).toBeCloseTo(original * 1.2, 1);
      await size(140);
      await expect.poll(() => font(page, selectors[item.id])).toBeCloseTo(original * 1.4, 1);
      await size(80);
      await expect.poll(() => font(page, selectors[item.id])).toBeCloseTo(original * .8, 1);
      await size(100);
      await expect.poll(() => font(page, selectors[item.id])).toBeCloseTo(original, 1);
      details.push({ id: item.id, original });
    }
    return details;
  });
  await check('动态内容继承字号，刷新、文档导航及重启后恢复', async () => {
    const notes = await pageFor('notes');
    await size(120);
    await notes.evaluate(() => {
      const p = document.createElement('p'); p.id = 'font-dynamic-test'; p.style.fontSize = '15px';
      p.textContent = '新加入的阅读文字'; document.body.append(p);
    });
    await expect.poll(() => font(notes, '#font-dynamic-test')).toBe(18);
    await notes.locator('#font-dynamic-test').evaluate(node => node.remove());
    const expected = await font(notes, '.notes-heading h1');
    await notes.reload();
    await expect.poll(() => font(notes, '.notes-heading h1')).toBeCloseTo(expected, 1);
    const math = await pageFor('math', '/space');
    await math.locator('.space-layout').waitFor({ timeout: 30000 });
    await expect.poll(() => math.evaluate(() => document.documentElement.dataset.workbenchTextSize)).toBe('120');
    await app.close(); await launch();
    assert.equal((await prefs()).textSize, 120);
    const restored = await pageFor('notes');
    await expect.poll(() => font(restored, '.notes-heading h1')).toBeCloseTo(expected, 1);
  });
  await check('代码文字随字号变化，行距足够且代码内容保留', async () => {
    const page = await pageFor('c-visualizer');
    await page.locator('.cm-line').first().waitFor();
    await size(100); const original = await font(page, '.cm-line');
    const code = await page.locator('.cm-content').innerText();
    await size(140);
    await expect.poll(() => font(page, '.cm-line')).toBeCloseTo(original * 1.4, 1);
    const lines = await page.locator('.cm-line').evaluateAll(nodes => nodes.slice(0, 3).map(node => ({ size: parseFloat(getComputedStyle(node).fontSize), line: parseFloat(getComputedStyle(node).lineHeight), top: node.getBoundingClientRect().top })));
    for (const line of lines) assert(line.line >= line.size, JSON.stringify(line));
    if (lines.length > 1) assert(lines[1].top - lines[0].top >= lines[0].size - 1);
    assert.equal(await page.locator('.cm-content').innerText(), code);
    return lines;
  });
  await check('窄窗口、放大文字及透明度预览可一起使用，恢复默认外观会还原字号', async () => {
    await pageFor('notes');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1120, 820));
    await hub.locator('#settings-toggle').click();
    await expect(settings.locator('#settings-text-size')).toHaveValue('140');
    const width = await settings.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
    assert(width.scroll <= width.width + 1);
    await capture('02-narrow-140');
    const slider = settings.locator('#settings-transparency'), box = await slider.boundingBox();
    await settings.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await settings.mouse.down();
    await settings.mouse.move(box.x + box.width * .7, box.y + box.height / 2, { steps: 4 });
    await expect(settings.locator('html')).toHaveClass(/settings-preview/);
    await settings.mouse.up();
    await expect(settings.locator('html')).not.toHaveClass(/settings-preview/);
    await expect(slider).toBeEnabled();
    assert.equal((await prefs()).textSize, 140);
    await settings.locator('#settings-reset-appearance').click();
    await expect.poll(async () => (await prefs()).textSize).toBe(100);
    await expect(settings.locator('#settings-text-size')).toHaveValue('100');
    await expect(settings.locator('#settings-done')).toBeVisible();
  });
  await check('无未捕获页面异常', () => assert.deepEqual(errors, []));
} catch (error) { console.error(error.stack); process.exitCode = 1; }
finally {
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ profile, results, errors, logs }, null, 2));
  if (app) await app.close();
}
