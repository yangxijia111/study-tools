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
const output = inside('artifacts/default-wallpaper');
const profile = `artifacts/default-wallpaper/profile-${Date.now()}`;
fs.mkdirSync(output, { recursive: true });
fs.mkdirSync(inside(profile), { recursive: true });
fs.writeFileSync(inside(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
const results = [], errors = [];
const app = await _electron.launch({ executablePath: benchRequire('electron'),
  args: [root, `--study-data=${profile}`], cwd: root, env: localEnv(), timeout: 30000 });
app.context().on('page', page => page.on('pageerror', error => errors.push(error.message)));
let hub, settings;
async function check(name, task) {
  try { const detail = await task(); results.push({ name, ok: true, detail }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, ok: false, error: String(error) }); throw error; }
}
async function focus() {
  await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.show(); win.focus(); win.webContents.focus(); });
  await expect.poll(() => hub.evaluate(() => document.hasFocus())).toBe(true);
}
const stats = () => hub.locator('#workspace-wallpaper-video').evaluate(video => ({
  paused: video.paused, time: video.currentTime, duration: video.duration, muted: video.muted,
  volume: video.volume, loop: video.loop, width: video.videoWidth, height: video.videoHeight,
  frames: video.getVideoPlaybackQuality().totalVideoFrames, ready: video.readyState,
}));
async function running() {
  await focus();
  await expect.poll(async () => (await stats()).paused).toBe(false);
  await expect.poll(() => hub.locator('#workspace-wallpaper').getAttribute('data-mode')).toBe('video');
}
async function capture(name) {
  await hub.screenshot({ path: path.join(output, `${name}.png`), scale: 'css' });
}
try {
  hub = await waitForBoot(app, 45000);
  await expect.poll(() => app.context().pages().some(page => page.url().endsWith('?settings-overlay'))).toBe(true);
  settings = app.context().pages().find(page => page.url().endsWith('?settings-overlay'));
  await settings.waitForLoadState('domcontentloaded');
  await hub.waitForSelector('.module-card');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1560, 1000));
  await check('默认背景真实解码播放，视频时钟与帧计数前进且静音循环', async () => {
    await expect(hub.locator('html')).toHaveAttribute('data-wallpaper', 'crimson-night');
    await expect(hub.locator('#wallpaper-name')).toHaveText('绯樱凝眸 · 默认背景');
    await running();
    const first = await stats();
    assert.equal(first.muted, true); assert.equal(first.volume, 0); assert.equal(first.loop, true);
    assert.equal(first.width, 1920); assert.equal(first.height, 1080);
    await expect.poll(async () => { await focus(); return (await stats()).frames; }).toBeGreaterThan(first.frames + 3);
    await capture('01-overview');
    return await stats();
  });
  await check('本地视频支持实际 Range 字节响应', async () => {
    const response = await hub.evaluate(async () => {
      const r = await fetch('./assets/wallpapers/crimson-night.mp4', { headers: { Range: 'bytes=0-63' } });
      return { status: r.status, range: r.headers.get('content-range'), length: (await r.arrayBuffer()).byteLength };
    });
    assert.equal(response.status, 206); assert.equal(response.length, 64); assert(response.range.startsWith('bytes 0-63/'));
    return response;
  });
  await check('三款背景可从预览卡切换，各自真实解码，均静音且支持 Range', async () => {
    const choices = [
      ['crimson-night', '绯樱凝眸', 1920, 1080],
      ['crimson-voyage', '绯红夜航', 1920, 1080],
      ['silver-mist', '银雾晨光', 1280, 720],
    ];
    const details = [];
    for (const [id, name, width, height] of choices) {
      await hub.locator('#settings-toggle').click();
      await expect(settings.locator('#workbench-settings')).toBeVisible();
      await expect(settings.locator('.wallpaper-choice')).toHaveCount(3);
      await settings.getByRole('button', { name: `切换到${name}`, exact: true }).click();
      await expect(settings.locator(`[data-wallpaper-id="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
      await expect(hub.locator('html')).toHaveAttribute('data-wallpaper', id);
      await expect.poll(async () => (await stats()).paused).toBe(true);
      assert.equal(await settings.locator('#workspace-wallpaper-video').getAttribute('src'), null, 'overlay must not decode its own video');
      const posters = await settings.locator('.wallpaper-choice img').evaluateAll(nodes => Promise.all(nodes.map(async image => { await image.decode(); return image.naturalWidth; })));
      assert(posters.every(value => value > 0));
      if (id === 'crimson-night') await settings.locator('#workbench-settings').screenshot({ path: path.join(output, '05-background-picker.png') });
      await settings.locator('#settings-done').click();
      await running();
      await expect.poll(() => hub.locator('#workspace-wallpaper-video').evaluate(v => v.currentSrc)).toContain(`/${id}.mp4`);
      await expect.poll(async () => (await stats()).width).toBe(width);
      assert.equal((await stats()).height, height);
      const frame = (await stats()).frames;
      await expect.poll(async () => { await focus(); return (await stats()).frames; }).toBeGreaterThan(frame + 3);
      const playback = await stats();
      assert.equal(playback.muted, true); assert.equal(playback.volume, 0); assert.equal(playback.loop, true);
      const response = await hub.evaluate(async id => {
        const r = await fetch(`./assets/wallpapers/${id}.mp4`, { headers: { Range: 'bytes=0-63' } });
        return { status: r.status, length: (await r.arrayBuffer()).byteLength };
      }, id);
      assert.deepEqual(response, { status: 206, length: 64 });
      await capture(`background-${id}`);
      details.push({ id, name, playback });
    }
    return details;
  });
  await check('记住背景选择；兼容旧偏好并拒绝未知资源 id', async () => {
    await hub.reload();
    await expect(hub.locator('html')).toHaveAttribute('data-wallpaper', 'silver-mist');
    await running();
    await hub.locator('#settings-toggle').click();
    await expect(settings.locator('[data-wallpaper-id="silver-mist"]')).toHaveAttribute('aria-pressed', 'true');
    // The old schema contains no background id: keep the original default.
    await settings.evaluate(() => localStorage.setItem('studyTools.wallpaper.v1', JSON.stringify({ motion: true, darkness: 35 })));
    await expect(hub.locator('html')).toHaveAttribute('data-wallpaper', 'crimson-night');
    await expect(hub.locator('#wallpaper-dim')).toHaveValue('35');
    await settings.evaluate(() => localStorage.setItem('studyTools.wallpaper.v1', JSON.stringify({ motion: true, darkness: 25, background: '../../not-allowed' })));
    await expect(hub.locator('html')).toHaveAttribute('data-wallpaper', 'crimson-night');
    await settings.locator('#settings-done').click();
    await hub.reload();
    await running();
    await expect(hub.locator('#workspace-wallpaper-video')).toHaveAttribute('data-src', './assets/wallpapers/crimson-night.mp4');
  });
  await check('播放到片尾后自动回到开头并持续解码', async () => {
    await running();
    await hub.locator('#workspace-wallpaper-video').evaluate(v => { v.currentTime = v.duration - .4; });
    await expect.poll(async () => { await focus(); return (await stats()).time; }, { timeout: 8000 }).toBeLessThan(2);
    assert.equal((await stats()).paused, false);
  });
  await check('总览背景不截获点击，进入学习模块时隐藏并暂停', async () => {
    assert.equal(await hub.locator('#workspace-wallpaper').evaluate(n => getComputedStyle(n).pointerEvents), 'none');
    await hub.locator('#search').fill('算法动画');
    await expect(hub.locator('.module-card:not([hidden])')).toHaveCount(1);
    await hub.locator('#search').fill('');
    await hub.locator('.module-card[data-id="algorithms"] .enter-module').click();
    await expect(hub.locator('#home')).toBeHidden();
    await expect(hub.locator('#workspace-wallpaper')).toBeHidden();
    await expect.poll(async () => (await stats()).paused).toBe(true);
    await hub.evaluate(() => window.studyTools.home());
    await expect(hub.locator('#home')).toBeVisible();
    await running();
  });
  await check('失焦与最小化暂停，恢复窗口后继续', async () => {
    const suspended = await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.minimize();
      await new Promise(resolve => setTimeout(resolve, 350));
      return { minimized: win.isMinimized(), paused: await win.webContents.executeJavaScript('document.getElementById("workspace-wallpaper-video").paused') };
    });
    assert.equal(suspended.minimized, true);
    assert.equal(suspended.paused, true);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());
    await running();
  });
  await check('系统减少动态效果切换为静态封面', async () => {
    await hub.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(async () => (await stats()).paused).toBe(true);
    await expect(hub.locator('#wallpaper-motion')).toBeDisabled();
    await expect(hub.locator('#workspace-wallpaper')).toHaveAttribute('data-mode', 'static');
    await capture('02-reduced-motion');
    await hub.emulateMedia({ reducedMotion: 'no-preference' });
    await running();
  });
  await check('动效开关和压暗程度可调，刷新后保留', async () => {
    await hub.locator('#settings-toggle').click();
    await settings.locator('#wallpaper-motion').uncheck();
    await expect.poll(async () => (await stats()).paused).toBe(true);
    await settings.locator('#wallpaper-dim').fill('45');
    await settings.locator('#wallpaper-dim').dispatchEvent('change');
    await hub.reload();
    await hub.locator('#settings-toggle').click();
    await expect(settings.locator('#wallpaper-motion')).not.toBeChecked();
    await expect(settings.locator('#wallpaper-dim')).toHaveValue('45');
    await expect.poll(async () => (await stats()).paused).toBe(true);
    assert.equal(await hub.locator('#workspace-wallpaper-video').getAttribute('src'), null);
    await settings.locator('#wallpaper-dim').fill('25');
    await settings.locator('#wallpaper-dim').dispatchEvent('change');
    await settings.locator('#wallpaper-motion').check();
    await settings.locator('#settings-done').click();
    await hub.evaluate(() => scrollTo(0, 0));
    await running();
  });
  await check('窄窗口与助手展开时内容可读且没有横向溢出', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1120, 820));
    await hub.locator('#agnes-toggle').click();
    await expect(hub.locator('body')).toHaveClass(/assistant-open/);
    const dimensions = await hub.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
    assert(dimensions.scrollWidth <= dimensions.width + 1);
    await capture('03-narrow-with-assistant');
    await hub.locator('#agnes-toggle').click();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1560, 1000));
    return dimensions;
  });
  await check('重播开屏期间暂停，开屏结束恢复', async () => {
    await hub.evaluate(() => window.studyTools.replayBoot());
    await expect(hub.locator('#workspace-wallpaper')).toBeHidden();
    await expect.poll(async () => (await stats()).paused).toBe(true);
    await waitForBoot(app, 45000);
    await running();
  });
  await check('视频加载失败时保留静态封面和可用的界面', async () => {
    await hub.locator('#workspace-wallpaper-video').evaluate(v => { v.src = './assets/wallpapers/missing-test.mp4'; v.load(); });
    await expect(hub.locator('#wallpaper-status')).toContainText('静态背景');
    await expect(hub.locator('#workspace-wallpaper')).toHaveAttribute('data-mode', 'static');
    await expect(hub.locator('#search')).toBeEnabled();
    await hub.locator('#search').fill('数学');
    await expect(hub.locator('.module-card:not([hidden])')).toHaveCount(1);
    await hub.locator('#search').fill('');
    await capture('04-fallback');
  });
  await check('全程没有未捕获页面异常', async () => assert.deepEqual(errors, []));
} catch (error) {
  console.error(error); process.exitCode = 1;
  if (hub) await capture('failure').catch(() => {});
} finally {
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ date: new Date().toISOString(), results, errors }, null, 2));
  await app.close();
}
