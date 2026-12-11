import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, modules, benchDir, inside, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const packaged = process.argv.includes('--packaged');
const reportDir = inside(packaged ? 'artifacts/pet-bubbles-packaged' : 'artifacts/pet-bubbles');
fs.mkdirSync(reportDir, { recursive: true });
const storageRoot = packaged ? inside('release/StudyTools-win-x64') : root;
const parent = packaged ? inside('release/StudyTools-win-x64/.pet-bubbles-validation') : path.join(reportDir, 'profiles');
fs.mkdirSync(parent, { recursive: true });
const profile = fs.mkdtempSync(path.join(parent, 'run-'));
const results = [], errors = [], requests = [];
const IDLE_TEXT = '你是不是丢下我去玩了？我还在这里等你呢。';
const server = http.createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  requests.push({ method: request.method, path: request.url, body: Buffer.concat(chunks).toString('utf8') });
  // A deliberately pending local response lets the real assistant enter its
  // busy state; no remote service or real credential is used by this script.
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  response.write('data: {"choices":[{"delta":{"reasoning_content":"fixture pending"}}]}\n\n');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let application, assistant, hub;

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const check = async (name, fn) => {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail });
    console.log(`PASS ${name}`, detail ? JSON.stringify(detail) : '');
  } catch (error) {
    results.push({ name, ok: false, error: error.message });
    throw error;
  }
};
async function launch() {
  application = await _electron.launch({
    executablePath: packaged ? path.join(storageRoot, 'StudyTools.exe') : benchRequire('electron'),
    args: [...(packaged ? [] : [root]), `--study-data=${path.relative(storageRoot, profile)}`],
    cwd: root, env: localEnv(), timeout: 30000,
  });
  const attach = page => page.on('pageerror', error => errors.push(error.message));
  application.context().on('page', attach);
  application.context().pages().forEach(attach);
  await application.evaluate(({ powerMonitor, BrowserWindow, Menu }, localOrigin) => {
    globalThis.__petMainWindowId = BrowserWindow.getAllWindows()[0].id;
    const win = BrowserWindow.fromId(globalThis.__petMainWindowId);
    // CDP mouse input still exercises the renderer, while unrelated physical
    // clicks cannot choose a native menu action inside this validation window.
    win.setIgnoreMouseEvents(true);
    win.setTitle('桌宠气泡自动验证');
    Menu.prototype.popup = function () { globalThis.__petLastMenu = this; return this; };
    globalThis.__petTestIdle = 0;
    globalThis.__petIdleReads = 0;
    powerMonitor.getSystemIdleTime = () => {
      globalThis.__petIdleReads += 1;
      return globalThis.__petTestIdle;
    };
    // Only the main-process wall clock changes for cooldown checks. Native
    // intervals, renderer animation clocks and expiry timers remain real.
    const realNow = Date.now;
    globalThis.__petClockOffset = 0;
    Date.now = () => realNow() + globalThis.__petClockOffset;
    const realFetch = globalThis.fetch;
    globalThis.__petFetchTargets = [];
    globalThis.fetch = (url, options) => {
      const target = String(url);
      globalThis.__petFetchTargets.push(target);
      if (target.startsWith(localOrigin + '/')) return realFetch(target, options);
      throw new Error('Pet bubble test blocked unexpected external model traffic');
    };
  }, origin);
  hub = await waitForBoot(application);
  await expect.poll(() => application.context().pages().some(page => page.url().endsWith('/assistant.html'))).toBe(true);
  assistant = application.context().pages().find(page => page.url().endsWith('/assistant.html'));
  await expect(assistant.locator('#pet')).toBeVisible();
  await expect(assistant.locator('#pet-bubble')).toBeHidden();
  // This suite verifies deterministic local presence text and native bounds.
  // Model-backed page-aware speech has its own actual HTTP fixture suite.
  await assistant.evaluate(() => window.studyAssistant.saveSettings({ petSelfTalk: { mode: 'local', enabled: false } }));
  await focus();
  await sampleIdle(0);
}
async function focus() {
  await application.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.fromId(globalThis.__petMainWindowId);
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
  });
  await expect.poll(() => application.evaluate(({ BrowserWindow }) => BrowserWindow.fromId(globalThis.__petMainWindowId).isFocused())).toBe(true);
}
async function setIdle(value) {
  return application.evaluate((_electron, idle) => {
    globalThis.__petTestIdle = idle;
    return globalThis.__petIdleReads;
  }, value);
}
async function sampleIdle(value) {
  const before = await setIdle(value);
  await expect.poll(() => application.evaluate(() => globalThis.__petIdleReads), { timeout: 7000 }).toBeGreaterThan(before);
}
async function advanceCooldown(keepEpisode = false) {
  if (keepEpisode) {
    // Preserve adjacent production samples while moving beyond the 15 minute
    // cooldown. Large single jumps correctly count as sleep/resume instead.
    for (let i = 0; i < 21; i += 1) {
      const before = await application.evaluate(() => {
        globalThis.__petClockOffset += 45000;
        return globalThis.__petIdleReads;
      });
      await expect.poll(() => application.evaluate(() => globalThis.__petIdleReads), { timeout: 7000 }).toBeGreaterThan(before);
    }
    return;
  }
  await application.evaluate(() => { globalThis.__petClockOffset += 60 * 60 * 1000; });
  // A discontinuous clock intentionally discards the old focus period. Two
  // native active samples establish a fresh baseline before a new episode.
  await sampleIdle(0); await sampleIdle(0);
}
async function bounds() {
  return application.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.fromId(globalThis.__petMainWindowId);
    const view = win.contentView.children.find(child => child.webContents?.getURL().endsWith('/assistant.html'));
    return { ...view.getBounds(), visible: view.getVisible(), windowWidth: win.getContentSize()[0], windowHeight: win.getContentSize()[1] };
  });
}
async function characterAnchor() {
  const native = await bounds();
  const box = await assistant.locator('#pet-canvas').boundingBox();
  return { x: native.x + box.x, y: native.y + box.y, width: box.width, height: box.height };
}
function sameAnchor(before, after, dx = 0, dy = 0) {
  assert(Math.abs(after.x - before.x - dx) <= 1, `角色横向位置跳变：${JSON.stringify({ before, after, dx })}`);
  assert(Math.abs(after.y - before.y - dy) <= 1, `角色纵向位置跳变：${JSON.stringify({ before, after, dy })}`);
  assert.equal(after.width, before.width);
  assert.equal(after.height, before.height);
}
async function hiddenAndCompact() {
  await expect(assistant.locator('#pet-bubble')).toBeHidden();
  await expect.poll(async () => {
    const value = await bounds();
    return [value.width, value.height];
  }).toEqual([184, 238]);
}
async function dismiss() {
  await assistant.evaluate(() => window.studyAssistant.dismissBubble());
  await hiddenAndCompact();
}
async function triggerIdle() {
  // The return phrase may be shown after the previous idle episode. Clearing
  // it uses the same public explicit-dismiss API as the bubble close button.
  await dismiss();
  await advanceCooldown();
  await setIdle(300);
  await expect(assistant.locator('#pet-bubble')).toBeVisible({ timeout: 8000 });
  return assistant.locator('#pet-bubble-message').innerText();
}
async function settings() {
  await assistant.evaluate(() => window.studyAssistant.show(true));
  await expect(assistant.locator('#chat')).toBeVisible();
  await assistant.locator('#settings-button').click();
  await expect(assistant.locator('#settings-dialog')).toBeVisible();
  await expect(assistant.locator('#pet-bubbles-enabled')).toBeVisible();
}
async function saveSettings() {
  await assistant.locator('#save-pet-options').click();
  await expect(assistant.locator('#manager-status')).toContainText('已保存');
  await assistant.locator('#close-settings').click();
  await expect(assistant.locator('#settings-dialog')).toBeHidden();
}
async function closeChat() {
  await assistant.evaluate(() => window.studyAssistant.show(false));
  await expect(assistant.locator('#chat')).toBeHidden();
  await focus();
}

try {
  await launch();
  await check('真实闲置检测弹出头顶气泡，扩大原生视图时角色位置不跳变', async () => {
    assert.deepEqual(await assistant.evaluate(() => window.studyAssistant.menu()), { ok: true });
    const initial = await bounds();
    assert.deepEqual([initial.width, initial.height], [184, 238]);
    assert.equal((await assistant.evaluate(() => window.studyAssistant.getSettings())).petBubblesEnabled, true);
    const anchor = await characterAnchor();
    await setIdle(300);
    await expect(assistant.locator('#pet-bubble')).toBeVisible({ timeout: 8000 });
    await expect(assistant.locator('#pet-bubble-message')).toHaveText(IDLE_TEXT);
    assert.deepEqual(((value) => [value.width, value.height])(await bounds()), [280, 330]);
    sameAnchor(anchor, await characterAnchor());
    await expect(assistant.locator('#pet-stage')).toHaveAttribute('data-placement', 'above');
    await assistant.screenshot({ path: path.join(reportDir, 'idle-bubble.png'), omitBackground: true });
    return { productionPoll: true, idleSeconds: 300, idleText: IDLE_TEXT, compact: [184, 238], expanded: [280, 330], characterAnchorStable: true };
  });
  await check('关闭气泡恢复原生视图，同一次闲置即使超过冷却也不会重复打扰', async () => {
    const anchor = await characterAnchor();
    await assistant.locator('#dismiss-pet-bubble').click();
    await hiddenAndCompact();
    sameAnchor(anchor, await characterAnchor());
    await advanceCooldown(true);
    await sampleIdle(300);
    await sampleIdle(300);
    await hiddenAndCompact();
    return { explicitDismiss: true, compactRestored: true, oneBubblePerIdleEpisode: true };
  });
  await check('用户恢复操作后回应欢迎回来，点击内容仅打开已有对话', async () => {
    await triggerIdle();
    await setIdle(0);
    await expect(assistant.locator('#pet-bubble-message')).toHaveText('你回来啦！我们接着把刚才的问题想明白吧。', { timeout: 8000 });
    await expect(assistant.locator('#pet-bubble')).toBeVisible();
    const text = await assistant.locator('#pet-bubble-message').innerText();
    assert(text.trim());
    const before = requests.length;
    await assistant.screenshot({ path: path.join(reportDir, 'welcome-back-bubble.png'), omitBackground: true });
    await assistant.locator('#pet-bubble-message').click();
    await expect(assistant.locator('#chat')).toBeVisible();
    await expect(assistant.locator('#pet-bubble')).toBeHidden();
    await advanceCooldown();
    await setIdle(300);
    await pause(4500);
    await expect(assistant.locator('#pet-bubble')).toBeHidden();
    assert.equal(requests.length, before);
    assert.deepEqual(await application.evaluate(() => globalThis.__petFetchTargets), []);
    return { returnText: text, contentOpensExistingChat: true, noModelRequest: true, chatSuppressesBubble: true };
  });
  await check('设置可关闭主动气泡，隐藏桌宠时也不会触发', async () => {
    await settings();
    await expect(assistant.locator('#pet-bubbles-enabled')).toBeChecked();
    await assistant.locator('#pet-bubbles-enabled').uncheck();
    await saveSettings();
    assert.equal((await assistant.evaluate(() => window.studyAssistant.getSettings())).petBubblesEnabled, false);
    await closeChat();
    await advanceCooldown();
    await sampleIdle(0); await setIdle(300);
    await pause(4500);
    await hiddenAndCompact();
    await settings();
    await assistant.locator('#pet-bubbles-enabled').check();
    await assistant.locator('#pet-visible').uncheck();
    await saveSettings();
    await closeChat();
    await setIdle(0); await pause(2300);
    await setIdle(300); await pause(4500);
    assert.equal((await bounds()).visible, false);
    await expect(assistant.locator('#pet-bubble')).toBeHidden();
    await settings();
    await assistant.locator('#pet-visible').check();
    await saveSettings();
    await closeChat();
    await focus();
    return { preferencePersists: true, disabledSuppressesBubble: true, hiddenPetSuppressesBubble: true };
  });
  await check('后台和最小化时不打扰，重新聚焦的旧闲置不会立即触发', async () => {
    await dismiss();
    await advanceCooldown();
    await sampleIdle(0);
    await application.evaluate(async ({ BrowserWindow }) => {
      // Windows can immediately reactivate its only window after blur(). A
      // second window owned solely by this isolated test supplies real focus.
      const helper = new BrowserWindow({ width: 320, height: 200, show: false, webPreferences: { sandbox: true } });
      globalThis.__petFocusHelper = helper;
      await helper.loadURL('data:text/html,<title>Pet bubble focus validation</title>');
      helper.show(); helper.focus();
    });
    await expect.poll(() => application.evaluate(({ BrowserWindow }) => BrowserWindow.fromId(globalThis.__petMainWindowId).isFocused())).toBe(false);
    await setIdle(300); await pause(4500);
    await expect(assistant.locator('#pet-bubble')).toBeHidden();
    await application.evaluate(() => { globalThis.__petFocusHelper.destroy(); globalThis.__petFocusHelper = null; });
    await focus(); await pause(2500);
    await hiddenAndCompact();
    await sampleIdle(0);
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.fromId(globalThis.__petMainWindowId).minimize());
    await expect.poll(() => application.evaluate(({ BrowserWindow }) => BrowserWindow.fromId(globalThis.__petMainWindowId).isMinimized())).toBe(true);
    await setIdle(300); await pause(4500);
    await expect(assistant.locator('#pet-bubble')).toBeHidden();
    await focus(); await pause(2500);
    await hiddenAndCompact();
    return { backgroundSuppressed: true, minimizedSuppressed: true, staleIdleAfterFocusSuppressed: true };
  });
  await check('长按摸头得到回应，拖动与边界布局保持角色连续且不误开聊天', async () => {
    await sampleIdle(0);
    await advanceCooldown();
    const anchor = await characterAnchor();
    const box = await assistant.locator('#pet-canvas').boundingBox();
    await assistant.mouse.move(box.x + box.width * .5, box.y + box.height * .35);
    await assistant.mouse.down();
    await expect(assistant.locator('#pet-bubble')).toBeVisible({ timeout: 4000 });
    assert.equal(await assistant.evaluate(() => pet.timeline.action), 'pet', '气泡不能打断摸头动作');
    await assistant.mouse.up();
    await expect(assistant.locator('#chat')).toBeHidden();
    sameAnchor(anchor, await characterAnchor());
    const text = await assistant.locator('#pet-bubble-message').innerText();
    assert(text.trim());
    const beforeMove = await characterAnchor();
    await assistant.evaluate(() => window.studyAssistant.move({ x: -40, y: -20 }));
    await expect.poll(async () => (await characterAnchor()).x).toBe(beforeMove.x - 40);
    sameAnchor(beforeMove, await characterAnchor(), -40, -20);
    await dismiss();
    let dragBox = await assistant.locator('#pet-canvas').boundingBox();
    await assistant.mouse.move(dragBox.x + dragBox.width * .5, dragBox.y + dragBox.height * .4);
    await assistant.mouse.down();
    await assistant.mouse.move(dragBox.x + dragBox.width * .5 - 25, dragBox.y + dragBox.height * .4 - 15, { steps: 8 });
    await expect.poll(() => assistant.evaluate(() => pet.timeline.action)).toBe('lift');
    await assistant.mouse.up();
    await expect(assistant.locator('#chat')).toBeHidden();
    for (let i = 0; i < 4; i += 1) await assistant.evaluate(() => window.studyAssistant.move({ x: 500, y: -500 }));
    const atEdge = await characterAnchor();
    await advanceCooldown();
    await assistant.evaluate(() => window.studyAssistant.petReaction('pet'));
    await expect(assistant.locator('#pet-bubble')).toBeVisible();
    await expect(assistant.locator('#pet-stage')).toHaveAttribute('data-placement', 'below');
    sameAnchor(atEdge, await characterAnchor());
    const expanded = await bounds();
    assert(expanded.x >= 0 && expanded.y >= 82);
    assert(expanded.x + expanded.width <= expanded.windowWidth);
    assert(expanded.y + expanded.height <= expanded.windowHeight);
    await assistant.screenshot({ path: path.join(reportDir, 'top-edge-bubble.png'), omitBackground: true });
    await dismiss();
    sameAnchor(atEdge, await characterAnchor());
    return { actualLongPress: true, petText: text, actualDrag: true, characterAnchorStable: true, topEdgePlacement: 'below', nativeBoundsFit: true };
  });
  await check('气泡约十秒自动消失，恢复紧凑视图且回答期间不会触发', async () => {
    await sampleIdle(0); await advanceCooldown();
    await assistant.evaluate(() => window.studyAssistant.petReaction('pet'));
    await expect(assistant.locator('#pet-bubble')).toBeVisible();
    const shown = Date.now();
    await expect(assistant.locator('#pet-bubble')).toBeHidden({ timeout: 12500 });
    const duration = Date.now() - shown;
    assert(duration >= 9000 && duration <= 12500, `自动隐藏时间异常：${duration} ms`);
    await hiddenAndCompact();
    await assistant.evaluate(localOrigin => window.studyAssistant.saveSettings({ connection: {
      id: 'bubble-local', type: 'compatible', label: '气泡验证本机模型',
      baseUrl: localOrigin + '/v1', model: 'fixture-pending', requiresKey: false,
    } }), origin);
    // Saving through IPC does not update this renderer's cached settings. A
    // normal reload exercises the persisted selection before sending a prompt.
    await assistant.reload();
    await expect(assistant.locator('#settings-button')).toBeEnabled();
    await assistant.evaluate(() => window.studyAssistant.show(true));
    await expect(assistant.locator('#chat')).toBeVisible();
    await assistant.locator('#question').fill('气泡测试的本机等待请求');
    await assistant.locator('#send').click();
    await expect.poll(() => assistant.evaluate(async () => (await window.studyAssistant.getSettings()).busy)).toBe(true);
    await expect.poll(() => requests.length).toBe(1);
    await closeChat();
    await advanceCooldown();
    await sampleIdle(0); await setIdle(300); await pause(4500);
    await expect(assistant.locator('#pet-bubble')).toBeHidden();
    await assistant.evaluate(() => window.studyAssistant.petReaction('pet'));
    await expect(assistant.locator('#pet-bubble')).toBeHidden();
    await assistant.evaluate(() => window.studyAssistant.cancel());
    await expect.poll(() => assistant.evaluate(async () => (await window.studyAssistant.getSettings()).busy)).toBe(false);
    return { automaticExpiryMs: duration, nativeViewShrinks: true, pendingLocalRequestSuppressesBubble: true, noExtraRequests: requests.length === 1 };
  });
  await check('重启保留关闭气泡设置，首次采样已有闲置不会触发', async () => {
    await assistant.evaluate(() => window.studyAssistant.saveSettings({ petBubblesEnabled: false }));
    await application.close(); application = null;
    await launch();
    assert.equal((await assistant.evaluate(() => window.studyAssistant.getSettings())).petBubblesEnabled, false);
    await settings();
    await expect(assistant.locator('#pet-bubbles-enabled')).not.toBeChecked();
    await assistant.locator('#pet-bubbles-enabled').check();
    await saveSettings();
    await setIdle(300);
    await closeChat();
    await pause(4500);
    await hiddenAndCompact();
    await focus();
    await sampleIdle(0);
    await setIdle(300);
    await expect(assistant.locator('#pet-bubble')).toBeVisible({ timeout: 8000 });
    await expect(assistant.locator('#pet-bubble-message')).toHaveText(IDLE_TEXT);
    return { coldStartPreference: false, newIdleCrossingRequired: true };
  });
  assert.deepEqual(errors, []);
} catch (error) {
  console.error(error.stack || error.message);
  process.exitCode = 1;
  if (application) {
    console.error('State:', await application.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.fromId(globalThis.__petMainWindowId);
      return { focused: win?.isFocused(), visible: win?.isVisible(), minimized: win?.isMinimized(), idle: globalThis.__petTestIdle, reads: globalThis.__petIdleReads };
    }).catch(() => null));
    console.error('Assistant:', await assistant?.evaluate(async () => ({ chatHidden: document.querySelector('#chat').hidden, settings: await window.studyAssistant.getSettings() })).catch(() => null));
  }
  await assistant?.screenshot({ path: path.join(reportDir, 'failure.png'), omitBackground: true }).catch(() => {});
} finally {
  await application?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({ packaged, profile: path.relative(root, profile), live: false,
    transport: 'actual local HTTP fixture only for the pending-response suppression case', results, errors,
    modelRequestCount: requests.length }, null, 2));
}
