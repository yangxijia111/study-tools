import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, inside, modules, benchDir, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const report = inside('artifacts/pet-size', Date.now().toString());
const profile = path.join(report, 'profile');
fs.mkdirSync(profile, { recursive: true });
const results = [], errors = [];
let app, page;
const check = async (name, fn) => {
  try { const detail = await fn(); results.push({ name, ok: true, detail }); console.log('PASS', name, JSON.stringify(detail)); }
  catch (error) { results.push({ name, ok: false, error: error.message }); throw error; }
};
async function launch() {
  app = await _electron.launch({ executablePath: benchRequire('electron'),
    args: [root, '--study-data=' + path.relative(root, profile)], cwd: root, env: localEnv(), timeout: 30000 });
  await waitForBoot(app);
  await app.evaluate(({ BrowserWindow, Menu }) => {
    BrowserWindow.getAllWindows()[0].setIgnoreMouseEvents(true);
    Menu.prototype.popup = function () { globalThis.__sizeMenu = this; };
  });
  page = app.context().pages().find(p => p.url().endsWith('/assistant.html'));
  page.on('pageerror', error => errors.push(error.message));
  await page.waitForFunction(() => pet.loaded && settings && !preparing, { timeout: 25000 });
}
const sizeMenu = async () => {
  // Exercise the real contextmenu event and trusted IPC, retaining native Menu construction.
  await page.locator('#pet').click({ button: 'right' });
  await expect.poll(() => app.evaluate(() => Boolean(globalThis.__sizeMenu?.items.find(i => i.label === '桌宠尺寸')))).toBe(true);
};
async function choose(label) {
  await sizeMenu();
  await app.evaluate(`(() => {
    const item = globalThis.__sizeMenu.items.find(i => i.label === '桌宠尺寸').submenu.items.find(i => i.label === ${JSON.stringify(label)});
    if (!item?.enabled) throw new Error('Missing/enabled menu item');
    item.click();
  })()`);
}
const snapshot = () => page.evaluate(() => {
  const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
  return { pet: rect('#pet'), canvas: rect('#pet-canvas'), bubble: rect('#pet-bubble'),
    bubbleVisible: !document.querySelector('#pet-bubble').hidden, placement: document.querySelector('#pet-stage').dataset.placement,
    playing: pet.video?.active, canvasPixels: [document.querySelector('#pet-canvas').width, document.querySelector('#pet-canvas').height] };
});
const nativeBounds = () => app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  const view = win.contentView.children.find(v => v.webContents.getURL().endsWith('/assistant.html'));
  return { ...view.getBounds(), contentSize: win.getContentSize() };
});
try {
  await launch();
  await check('右键尺寸菜单的放大缩小、档位及上下限真实生效', async () => {
    assert.equal((await snapshot()).pet.width, 184);
    await choose('放大');
    await expect.poll(async () => (await snapshot()).pet.width).toBe(230);
    await choose('缩小');
    await expect.poll(async () => (await snapshot()).pet.width).toBe(184);
    const widths = [];
    for (const [label, width] of [['50%', 92], ['200%', 368]]) {
      await choose(label);
      await expect.poll(async () => (await snapshot()).pet.width).toBe(width);
      const value = await snapshot(), bounds = await nativeBounds();
      assert.equal(value.canvas.width, width);
      assert.equal(bounds.width, width);
      assert(value.canvas.x >= 0 && value.canvas.x + value.canvas.width <= bounds.width);
      assert(value.canvas.y >= 0 && value.canvas.y + value.canvas.height <= bounds.height);
      await sizeMenu();
      const items = await app.evaluate(() => globalThis.__sizeMenu.items.find(i => i.label === '桌宠尺寸').submenu.items.map(i => ({ label: i.label, checked: i.checked, enabled: i.enabled })));
      assert.equal(items.find(i => i.label === label).checked, true);
      assert.equal(items.find(i => i.label === (label === '50%' ? '缩小' : '放大')).enabled, false);
      await page.screenshot({ path: path.join(report, label === '50%' ? 'small.png' : 'large.png'), omitBackground: true });
      widths.push(value);
    }
    return widths;
  });
  await check('大尺寸拖动、气泡上下排布和缩放后脚底位置保持正常', async () => {
    const before = await nativeBounds();
    await choose('150%');
    const after = await nativeBounds();
    assert(Math.abs(before.y + before.height - after.y - after.height) <= 1);
    await page.locator('#pet').dispatchEvent('pointerdown', { button: 0, pointerId: 1, screenX: 1000, screenY: 600 });
    await page.locator('#pet').dispatchEvent('pointermove', { pointerId: 1, screenX: 900, screenY: 580 });
    await page.locator('#pet').dispatchEvent('pointerup', { pointerId: 1 });
    await expect.poll(async () => (await nativeBounds()).x).toBe(after.x - 100);
    await page.evaluate(() => window.studyAssistant.saveSettings({ petSelfTalk: { mode: 'local', enabled: false, texts: ['调整尺寸后，我也会继续陪你学习。'] } }));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus());
    await page.evaluate(() => window.studyAssistant.petSelfTalk());
    await expect(page.locator('#pet-bubble')).toBeVisible();
    const above = await snapshot();
    assert(above.bubble.y >= 0 && above.bubble.y + above.bubble.height <= above.pet.y);
    await page.evaluate(() => window.studyAssistant.move({ x: 0, y: -500 }));
    await expect(page.locator('#pet-stage')).toHaveAttribute('data-placement', 'below');
    const below = await snapshot(), bounds = await nativeBounds();
    assert(below.bubble.y >= below.pet.y + below.pet.height);
    assert(below.bubble.y + below.bubble.height <= bounds.height);
    await page.screenshot({ path: path.join(report, 'bubble-below.png'), omitBackground: true });
    return { above, below, bounds };
  });
  await check('缩放后点击聊天及关闭恢复角色，聊天面板和头像保持原尺寸', async () => {
    await page.evaluate(() => window.studyAssistant.dismissBubble());
    await page.locator('#pet').click();
    await expect(page.locator('#chat')).toBeVisible();
    const chat = await nativeBounds();
    assert.equal(chat.width, 420);
    const avatar = await page.locator('#avatar-canvas').boundingBox();
    assert(avatar.width <= 60);
    await page.evaluate(() => window.studyAssistant.show(false));
    await expect.poll(async () => (await snapshot()).pet.width).toBe(276);
    return { chatWidth: chat.width, avatarWidth: avatar.width };
  });
  await check('重启保留选择，恢复默认也写入偏好', async () => {
    await app.close(); app = null;
    await launch();
    assert.equal((await page.evaluate(() => window.studyAssistant.getSettings())).petScale, 1.5);
    await expect.poll(async () => (await snapshot()).pet.width).toBe(276);
    await choose('恢复默认（100%）');
    await expect.poll(async () => (await snapshot()).pet.width).toBe(184);
    const disk = JSON.parse(fs.readFileSync(path.join(profile, 'assistant/settings.json')));
    assert.equal(disk.petScale, 1);
    return { retainedAfterRestart: 1.5, resetSaved: disk.petScale };
  });
  assert.deepEqual(errors, []);
} finally {
  if (app) await app.close();
  fs.writeFileSync(path.join(report, 'results.json'), JSON.stringify({ results, errors }, null, 2));
  console.log('Report:', report);
}
