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
const packaged = process.argv.includes('--packaged');
const storage = packaged ? inside('release/StudyTools-win-x64') : root;
const relative = (packaged ? '.workbench-pet-validation/' : 'artifacts/workbench-pet-validation/') + Date.now();
const profile = path.join(storage, relative);
const report = inside('artifacts', packaged ? 'workbench-pet-packaged' : 'workbench-pet-source');
fs.mkdirSync(path.join(profile, 'assistant'), { recursive: true }); fs.mkdirSync(report, { recursive: true });
fs.writeFileSync(path.join(profile, 'desktop-pet-mode.json'), JSON.stringify({ enabled: true }));
fs.writeFileSync(path.join(profile, 'assistant/settings.json'), JSON.stringify({ petVisible: false }));
const results = [], errors = [];
let application;
try {
  application = await _electron.launch({ executablePath: packaged ? path.join(storage, 'StudyTools.exe') : benchRequire('electron'),
    args: [...(packaged ? [] : [root]), '--study-data=' + relative], cwd: root, env: localEnv(), timeout: 30000 });
  await waitForBoot(application);
  const assistant = application.context().pages().find(page => page.url().endsWith('/assistant.html'));
  assistant.on('pageerror', error => errors.push(error.message));
  await assistant.waitForFunction(() => !preparing && settings);
  await application.evaluate(({ BrowserWindow, Menu }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setIgnoreMouseEvents(true);
    // Keep only the eligibility input deterministic: the user can continue
    // working in another app while this isolated fixture uses real timers.
    win.isFocused = () => true;
    Menu.buildFromTemplate = template => { globalThis.__workbenchPetMenu = template; return { popup() {} }; };
  });
  assert.equal(JSON.parse(fs.readFileSync(path.join(profile, 'desktop-pet-mode.json'), 'utf8')).enabled, false);
  assert.equal(await assistant.evaluate(() => typeof window.studyAssistant.desktopPet), 'undefined');
  assert.equal((await assistant.evaluate(() => window.studyAssistant.getSettings())).petVisible, true);
  assert.equal(await assistant.locator('#open-desktop-pet').count(), 0);
  await assistant.evaluate(() => window.studyAssistant.menu());
  const labels = await application.evaluate(() => globalThis.__workbenchPetMenu.map(item => item.label).filter(Boolean));
  assert(!labels.includes('完整桌面模式')); assert(labels.includes('碎碎念一句'));
  assert.equal(fs.existsSync(path.join(profile, 'desktop-pet/runtime.json')), false);
  results.push({ name: '旧独立模式偏好被关闭，只保留工作台入口和桌宠', ok: true, labels });

  await assistant.evaluate(() => window.studyAssistant.show(true));
  await assistant.locator('#settings-button').click();
  await assistant.locator('.pet-talk-options summary').click();
  await assistant.locator('#pet-talk-min').fill('5'); await assistant.locator('#pet-talk-max').fill('5');
  await assistant.locator('#pet-talk-duration').fill('3');
  await assistant.locator('#pet-talk-mode').selectOption('local');
  await assistant.locator('#pet-talk-texts').fill('工作台内的第一句碎碎念。\n工作台内的第二句碎碎念。');
  await assistant.locator('#save-pet-options').click();
  await expect(assistant.locator('#manager-status')).toContainText('已保存');
  const settingsValue = await assistant.evaluate(() => window.studyAssistant.getSettings());
  assert.deepEqual(settingsValue.petSelfTalk.texts, ['工作台内的第一句碎碎念。', '工作台内的第二句碎碎念。']);
  assert.equal(settingsValue.petSelfTalk.minSeconds, 5);
  const stored = JSON.parse(fs.readFileSync(path.join(profile, 'assistant/settings.json'), 'utf8'));
  assert.deepEqual(stored.petSelfTalk, settingsValue.petSelfTalk);
  await assistant.screenshot({ path: path.join(report, 'settings.png') });
  results.push({ name: '工作台内可编辑并保存台词、间隔和显示时长', ok: true });

  await assistant.locator('#preview-pet-self-talk').click();
  await expect(assistant.locator('#pet-bubble')).toBeVisible();
  await expect.poll(() => assistant.evaluate(() => [innerWidth, innerHeight])).toEqual([280, 330]);
  const text = await assistant.locator('#pet-bubble-message').innerText();
  assert(settingsValue.petSelfTalk.texts.includes(text));
  await assistant.screenshot({ path: path.join(report, 'bubble.png'), omitBackground: true });
  await assistant.evaluate(() => window.studyAssistant.dismissBubble());
  await expect(assistant.locator('#pet-bubble')).toBeHidden();
  // Real native timer, with no clock override or model request.
  await expect(assistant.locator('#pet-bubble')).toBeVisible({ timeout: 12000 });
  results.push({ name: '预览和真实定时器均在工作台角色头顶显示气泡', ok: true, text });

  await assistant.evaluate(() => window.studyAssistant.show(true));
  await expect(assistant.locator('#pet-bubble')).toBeHidden();
  await new Promise(resolve => setTimeout(resolve, 7000));
  await expect(assistant.locator('#pet-bubble')).toBeHidden();
  assert.equal(fs.existsSync(path.join(profile, 'desktop-pet/runtime.json')), false);
  assert.deepEqual(errors, []);
  results.push({ name: '聊天暂停碎碎念，全程不创建独立桌宠实例', ok: true });
  console.log(JSON.stringify(results, null, 2));
} catch (error) {
  results.push({ ok: false, error: error.message });
  throw error;
} finally {
  if (application) await application.close();
  fs.writeFileSync(path.join(report, 'results.json'), JSON.stringify({ packaged, results, errors }, null, 2));
}
