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
const output = inside('artifacts/settings-opacity');
const profile = `artifacts/settings-opacity/profile-${Date.now()}`;
fs.mkdirSync(inside(profile), { recursive: true });
fs.writeFileSync(inside(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
let app, hub, settings;
const results = [], errors = [];
async function launch() {
  app = await _electron.launch({ executablePath: benchRequire('electron'), args: [root, `--study-data=${profile}`], cwd: root, env: localEnv(), timeout: 30000 });
  app.context().on('page', page => page.on('pageerror', error => errors.push(error.message)));
  hub = await waitForBoot(app);
  await hub.waitForLoadState('load');
  await hub.locator('#settings-toggle').waitFor();
  await expect.poll(() => app.context().pages().some(p => p.url().endsWith('?settings-overlay'))).toBe(true);
  settings = app.context().pages().find(p => p.url().endsWith('?settings-overlay'));
  await settings.waitForLoadState('load');
  await hub.locator('.module-card').first().waitFor();
}
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, ok: false, error: error.stack }); throw error; }
}
const alpha = selector => settings.locator(selector).first().evaluate(node => {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.fillStyle = getComputedStyle(node).backgroundColor; ctx.fillRect(0, 0, 1, 1);
  return ctx.getImageData(0, 0, 1, 1).data[3] / 255;
});
async function change(value) {
  await settings.locator('#settings-transparency').fill(String(value));
  await settings.locator('#settings-transparency').dispatchEvent('change');
  await expect(settings.locator('#settings-transparency')).toBeEnabled();
  await expect.poll(() => alpha('#workbench-settings')).toBeCloseTo(1 - value / 100, 2);
}
try {
  await launch();
  await hub.locator('#settings-toggle').click();
  await check('设置面板、底栏、选项和内嵌卡片随 UI 透明度同步，文字保持清晰', async () => {
    for (const value of [0, 70, 30]) {
      await change(value);
      for (const selector of ['.settings-footer', '#settings-zoom', '.boot-preferences', '#settings-done']) {
        await expect.poll(() => alpha(selector), { message: selector }).toBeCloseTo(1 - value / 100, 2);
      }
      assert.equal(await settings.locator('#settings-title').evaluate(node => getComputedStyle(node).opacity), '1');
    }
  });
  await check('拖动时仍只显示滑条，松手恢复为所选的面板透明度', async () => {
    const slider = settings.locator('#settings-transparency'), box = await slider.boundingBox();
    await settings.mouse.move(box.x + box.width * .4, box.y + box.height / 2);
    await settings.mouse.down(); await settings.mouse.move(box.x + box.width * .8, box.y + box.height / 2, { steps: 5 });
    await expect(settings.locator('.settings-header')).toBeHidden();
    assert.equal(await alpha('#workbench-settings'), 0);
    const value = Number(await slider.inputValue());
    await settings.mouse.up();
    await expect(settings.locator('.settings-header')).toBeVisible();
    await expect.poll(() => alpha('#workbench-settings')).toBeCloseTo(1 - value / 100, 2);
    await expect(slider).toBeEnabled();
    await settings.screenshot({ path: path.join(output, 'settings-transparent.png'), scale: 'css' });
  });
  await check('重新打开、刷新与重启后仍沿用设置透明度', async () => {
    await change(60);
    await settings.locator('#settings-done').click(); await hub.locator('#settings-toggle').click();
    assert(Math.abs(await alpha('#workbench-settings') - .4) < .02);
    await settings.reload();
    await expect.poll(() => alpha('#workbench-settings')).toBeCloseTo(.4, 2);
    await app.close(); await launch(); await hub.locator('#settings-toggle').click();
    await expect.poll(() => alpha('#workbench-settings')).toBeCloseTo(.4, 2);
  });
  await check('没有未捕获页面异常', () => assert.deepEqual(errors, []));
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally {
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ results, errors, profile }, null, 2));
  if (app) await app.close();
}
