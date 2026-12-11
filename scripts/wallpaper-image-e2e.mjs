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
const profile = `artifacts/wallpaper-image/profile-${Date.now()}`;
const output = inside('artifacts/wallpaper-image');
fs.mkdirSync(inside(profile), { recursive: true });
fs.writeFileSync(inside(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
let app, hub, settings;
const errors = [];
async function launch() {
  app = await _electron.launch({ executablePath: benchRequire('electron'), args: [root, `--study-data=${profile}`], cwd: root, env: localEnv(), timeout: 30000 });
  app.context().on('page', page => page.on('pageerror', error => errors.push(error.message)));
  hub = await waitForBoot(app, 45000);
  await expect.poll(() => app.context().pages().some(page => page.url().endsWith('?settings-overlay'))).toBe(true);
  settings = app.context().pages().find(page => page.url().endsWith('?settings-overlay'));
  await hub.waitForSelector('.module-card');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1560, 1000));
}
async function openSettings() {
  await hub.locator('#settings-toggle').click();
  await expect(settings.locator('#workbench-settings')).toBeVisible();
}
async function fixture(width, height) {
  const data = await settings.evaluate(({ width, height }) => {
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#ef2535'; ctx.fillRect(0, 0, width, height / 2);
    ctx.fillStyle = '#205cff'; ctx.fillRect(0, height / 2, width, height / 2);
    return c.toDataURL('image/png').split(',')[1];
  }, { width, height });
  return Buffer.from(data, 'base64');
}
async function upload(name, buffer, mimeType = 'image/png') {
  await settings.locator('#wallpaper-file').setInputFiles({ name, mimeType, buffer });
}
try {
  await launch(); await openSettings();
  const portrait = await fixture(400, 800);
  await upload('竖图.png', portrait);
  await expect(settings.locator('#wallpaper-crop')).toBeVisible();
  await settings.locator('#wallpaper-crop-zoom').fill('2');
  const bounds = await settings.locator('#wallpaper-crop-preview').boundingBox();
  const cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2;
  await settings.mouse.move(cx, cy); await settings.mouse.down(); await settings.mouse.move(cx, cy + 100, { steps: 5 }); await settings.mouse.up();
  const dragged = await settings.locator('#wallpaper-crop-preview').evaluate(c => Array.from(c.getContext('2d').getImageData(480, 270, 1, 1).data));
  assert(dragged[0] > dragged[2], `drag should move to upper red region: ${dragged}`);
  await settings.mouse.move(cx, cy); await settings.mouse.down(); await settings.mouse.move(cx, cy - 100, { steps: 5 }); await settings.mouse.up();
  await settings.locator('#wallpaper-crop-preview').focus();
  for (let i = 0; i < 12; i++) await settings.keyboard.press('Shift+ArrowDown');
  const preview = await settings.locator('#wallpaper-crop-preview').evaluate(c => Array.from(c.getContext('2d').getImageData(480, 270, 1, 1).data));
  assert(preview[2] > preview[0], `crop should show lower blue region: ${preview}`);
  await settings.screenshot({ path: path.join(output, 'crop.png') });
  await settings.locator('#wallpaper-crop-save').click();
  await expect(settings.locator('#wallpaper-crop')).toBeHidden();
  const card = settings.locator('.wallpaper-custom-card');
  await expect(card).toHaveCount(1);
  await expect(card.locator('.wallpaper-choice')).toHaveAttribute('aria-pressed', 'true');
  const id = await card.locator('.wallpaper-choice').getAttribute('data-wallpaper-id');
  await expect(hub.locator('html')).toHaveAttribute('data-wallpaper', id);
  await expect(hub.locator('#workspace-wallpaper')).toHaveAttribute('data-mode', 'static');
  const finalPixel = await hub.evaluate(async () => {
    const value = getComputedStyle(document.getElementById('workspace-wallpaper')).backgroundImage;
    const image = new Image(); image.src = value.slice(5, -2); await image.decode();
    const c = document.createElement('canvas'); c.width = image.width; c.height = image.height;
    const ctx = c.getContext('2d'); ctx.drawImage(image, 0, 0); return Array.from(ctx.getImageData(c.width / 2, c.height / 2, 1, 1).data);
  });
  assert(finalPixel[2] > finalPixel[0], `saved crop should retain placement: ${finalPixel}`);
  await settings.locator('#settings-done').click();
  await hub.reload(); await expect(hub.locator('html')).toHaveAttribute('data-wallpaper', id);
  await app.close(); app = null;
  await launch(); await expect(hub.locator('html')).toHaveAttribute('data-wallpaper', id);
  await openSettings(); await expect(settings.locator('.wallpaper-custom-card')).toHaveCount(1);
  await settings.getByRole('button', { name: '重新裁剪竖图' }).click();
  await expect(settings.locator('#wallpaper-crop')).toBeVisible();
  await expect(settings.locator('#wallpaper-crop-zoom')).toHaveValue('2');
  const recrop = await settings.locator('#wallpaper-crop-preview').evaluate(c => Array.from(c.getContext('2d').getImageData(480, 270, 1, 1).data));
  assert(recrop[2] > recrop[0], `recrop should retain original placement: ${recrop}`);
  await settings.locator('#wallpaper-crop-cancel').click();
  await expect(settings.locator('.wallpaper-custom-card .wallpaper-choice')).toHaveAttribute('aria-pressed', 'true');
  await settings.getByRole('button', { name: '重新裁剪竖图' }).click();
  await settings.locator('#wallpaper-crop-preview').focus();
  for (let i = 0; i < 28; i++) await settings.keyboard.press('Shift+ArrowUp');
  await settings.locator('#wallpaper-crop-save').click();
  await expect(settings.locator('.wallpaper-custom-card')).toHaveCount(1);
  await expect(hub.locator('html')).toHaveAttribute('data-wallpaper', id);
  await expect.poll(() => hub.evaluate(async () => {
    const value = getComputedStyle(document.getElementById('workspace-wallpaper')).backgroundImage;
    const image = new Image(); image.src = value.slice(5, -2); await image.decode();
    const c = document.createElement('canvas'); c.width = image.width; c.height = image.height;
    const ctx = c.getContext('2d'); ctx.drawImage(image, 0, 0);
    const pixel = ctx.getImageData(c.width / 2, c.height / 2, 1, 1).data; return pixel[0] > pixel[2];
  })).toBe(true);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 700));
  await upload('取消.png', portrait);
  await expect(settings.locator('#wallpaper-crop')).toBeVisible();
  const narrow = await settings.locator('#wallpaper-crop').evaluate(el => ({ width: el.getBoundingClientRect().width, viewport: innerWidth, scroll: el.scrollWidth, client: el.clientWidth }));
  assert(narrow.width <= narrow.viewport && narrow.scroll <= narrow.client + 1);
  await settings.locator('#wallpaper-crop-cancel').click();
  await expect(settings.locator('.wallpaper-custom-card')).toHaveCount(1);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1560, 1000));
  await upload('宽图.png', await fixture(640, 360));
  await expect(settings.locator('#wallpaper-crop')).toBeHidden();
  await expect(settings.locator('.wallpaper-custom-card')).toHaveCount(2);
  await expect(settings.locator('#wallpaper-name')).toHaveText('宽图');
  await upload('错误.png', Buffer.from('not an image'));
  await expect(settings.locator('#wallpaper-upload-status')).toContainText('上传失败');
  await expect(settings.locator('.wallpaper-custom-card')).toHaveCount(2);
  await settings.getByRole('button', { name: '删除宽图' }).click();
  await settings.getByRole('button', { name: '删除宽图' }).click();
  await expect(settings.locator('.wallpaper-custom-card')).toHaveCount(1);
  await expect(hub.locator('html')).toHaveAttribute('data-wallpaper', 'crimson-night');
  await settings.getByRole('button', { name: '切换到竖图' }).click();
  await expect(hub.locator('html')).toHaveAttribute('data-wallpaper', id);
  await settings.screenshot({ path: path.join(output, 'picker.png') });
  await settings.locator('#settings-done').click();
  await hub.screenshot({ path: path.join(output, 'background.png') });
  assert.deepEqual(errors, []);
  console.log('PASS 上传、交互裁剪、取消、重复裁剪、图片持久化、重启同步、删除回退与错误处理');
} catch (error) {
  console.error(error); process.exitCode = 1;
  if (settings) await settings.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
} finally { if (app) await app.close(); }
