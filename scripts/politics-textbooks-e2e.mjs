import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

if (!buildsReady()) throw new Error('请先执行 npm run build。');
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const portableArg = process.argv.find((arg) => arg.startsWith('--portable-dir='))?.slice('--portable-dir='.length);
const executablePath = portableArg ? inside(portableArg, 'StudyTools.exe') : createRequire(path.join(benchDir, 'package.json'))('electron');
const profile = `artifacts/politics-textbooks-e2e-${Date.now()}`;
if (portableArg) fs.cpSync(inside(portableArg, '.study-tools-data/politics/textbooks'),
  inside(portableArg, profile, 'politics/textbooks'), { recursive: true, force: false });
let app;
async function launch() {
  app = await _electron.launch({ executablePath, args: [...(portableArg ? [] : [root]), `--study-data=${profile}`], cwd: root, env: localEnv(), timeout: 30000 });
  const hub = await waitForBoot(app);
  assert.equal((await hub.evaluate(() => window.studyTools.open('politics'))).ok, true);
  for (let i = 0; i < 100; i++) {
    const page = app.context().pages().find((p) => p.url().startsWith('study://politics/'));
    if (page) { await page.waitForSelector('#view h1'); return page; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('政治模块未打开');
}
try {
  let page = await launch();
  await page.locator('[data-route="#/textbooks"]').click();
  await expect(page.locator('#view')).toContainText('毛泽东思想和中国特色社会主义理论体系概论');
  await expect(page.locator('#view')).toContainText('习近平新时代中国特色社会主义思想概论');
  await page.getByRole('button', { name: '开始阅读' }).first().click();
  await page.getByLabel('选择教材章节').selectOption({ label: '第一章 毛泽东思想及其历史地位' });
  await expect(page.locator('.po-textbook-body')).toContainText('毛泽东思想的形成和发展');
  await expect.poll(() => page.locator('.po-textbook-body img').first().evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  await page.locator('#global-search').fill('新民主主义革命的三大法宝');
  await page.locator('#global-search').press('Enter');
  await expect(page.locator('#view')).toContainText('教材原文');
  await page.getByRole('button', { name: '定位原文' }).first().click();
  await expect(page.locator('.po-textbook-body')).toContainText('新民主主义革命');
  await page.locator('[data-route="#/courses"]').click();
  await expect(page.locator('#view')).toContainText('第一章 毛泽东思想及其历史地位');
  const trial = page.locator('.po-card').filter({ hasText: '第二章 新民主主义革命理论' });
  await trial.getByRole('button', { name: '进入章节' }).click();
  await expect(page.locator('#view')).toContainText('试点章节');
  await page.getByRole('button', { name: '阅读对应教材' }).click();
  await expect(page.locator('.po-textbook-body')).toContainText('新民主主义革命理论');
  await page.locator('[data-route="#/textbooks"]').click();
  const second = page.locator('.po-card').filter({ hasText: '习近平新时代中国特色社会主义思想概论' });
  await second.getByRole('button', { name: '开始阅读' }).click();
  await page.getByLabel('选择教材章节').selectOption({ label: '第一章 新时代坚持和发展中国特色社会主义' });
  await page.locator('.po-textbook-body img').first().scrollIntoViewIfNeeded();
  await expect.poll(() => page.locator('.po-textbook-body img').first().evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  await app.close();
  page = await launch();
  await page.locator('[data-route="#/textbooks"]').click();
  await page.locator('.po-card').filter({ hasText: '习近平新时代中国特色社会主义思想概论' }).getByRole('button', { name: '继续阅读' }).click();
  await expect(page.getByLabel('选择教材章节')).toHaveValue('1');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 700));
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  console.log(`教材桌面验收通过：两书、章节、插图、搜索、课程入口、重启恢复、窄窗口；隔离数据：${profile}`);
} finally { if (app) await app.close(); }
