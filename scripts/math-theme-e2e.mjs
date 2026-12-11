import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, benchDir, inside, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const require = createRequire(path.join(benchDir, 'package.json'));
const qa = createRequire(inside('2026_9-21_AlgoPlayground/package.json'));
const { _electron } = qa('playwright');
const { expect } = qa('@playwright/test');
const report = inside('artifacts', `math-theme-${Date.now()}`);
fs.mkdirSync(report, { recursive: true });
let app;
let errors = [];
async function launch() {
  app = await _electron.launch({ executablePath: require('electron'), args: [root, `--study-data=${path.relative(root, path.join(report, 'profile'))}`], cwd: root, env: localEnv(), timeout: 45000 });
  app.context().on('page', page => page.on('pageerror', e => errors.push(e.message)));
  const hub = await waitForBoot(app, 45000);
  assert.equal((await hub.evaluate(() => window.studyTools.open('math', '/lab'))).ok, true);
  await expect.poll(() => app.context().pages().some(p => p.url().startsWith('study://math/'))).toBe(true);
  const page = app.context().pages().find(p => p.url().startsWith('study://math/'));
  await expect(page.locator('.graph-board svg')).toBeVisible();
  return { hub, page };
}
try {
  let { hub, page } = await launch();
  await expect(page.locator('html')).toHaveAttribute('data-math-theme', 'dark');
  await expect(page.locator('.theme-toggle')).toBeHidden();
  const colors = await page.evaluate(() => ({ base: getComputedStyle(document.documentElement).getPropertyValue('--math-page-background').trim(), body: getComputedStyle(document.body).backgroundColor, board: getComputedStyle(document.querySelector('.graph-board')).backgroundColor }));
  assert.notEqual(colors.board, colors.body);
  await page.screenshot({ path: path.join(report, 'dark-lab.png'), fullPage: true });
  await page.locator('math-field').first().evaluate(field => { field.value = 'x^2'; field.dispatchEvent(new Event('input', { bubbles: true })); });
  await expect(page.locator('[data-expression-id]').first()).toBeVisible();
  await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'light' }));
  await expect(page.locator('html')).toHaveAttribute('data-math-theme', 'light');
  await app.close();
  ({ hub, page } = await launch());
  await expect(page.locator('html')).toHaveAttribute('data-math-theme', 'light');
  await hub.evaluate(() => window.studyTools.saveSettings({ theme: 'dark' }));
  assert.equal((await hub.evaluate(() => window.studyTools.open('math', '/space'))).ok, true);
  await expect.poll(() => app.context().pages().some(p => p.url().startsWith('study://math/space'))).toBe(true);
  page = app.context().pages().find(p => p.url().startsWith('study://math/space'));
  await expect(page.locator('html')).toHaveAttribute('data-math-theme', 'dark');
  await expect(page.getByRole('heading', { name: '三维空间实验室' })).toBeVisible();
  await expect(page.locator('.space-canvas canvas')).toBeVisible();
  await page.screenshot({ path: path.join(report, 'dark-space.png'), fullPage: true });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 700));
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  assert.deepEqual(errors, []);
  console.log(`主题桌面验收通过：默认夜间、明暗切换、重启恢复、二维三维、窄窗口；截图：${report}`);
} finally { if (app) await app.close(); }
