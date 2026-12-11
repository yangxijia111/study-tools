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
if (process.argv.includes('--packaged')) throw new Error('本次只验证源码版。');
const report = inside('artifacts/pet-model-talk'); fs.mkdirSync(report, { recursive: true });
const profiles = inside('artifacts/pet-model-talk/profiles'); fs.mkdirSync(profiles, { recursive: true });
const profile = fs.mkdtempSync(path.join(profiles, 'run-'));
const records = [], results = [], errors = []; let delay = 60;
const TEXT = '这个用户脑袋还在加载？学习工作台都快替你拿毕业证了。';
const server = http.createServer(async (request, response) => {
  const chunks = []; for await (const chunk of request) chunks.push(chunk);
  records.push(JSON.parse(Buffer.concat(chunks).toString()));
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const timer = setTimeout(() => response.end('data: ' + JSON.stringify({ choices: [{ delta: { content: TEXT }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n'), delay);
  response.on('close', () => clearTimeout(timer));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let application, assistant;
const check = async (name, fn) => { const detail = await fn(); results.push({ name, ok: true, detail }); console.log('PASS', name); };
const focus = () => application.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.show(); win.focus(); });
const advance = () => application.evaluate(() => { globalThis.__petOffset += 65000; });
const close = async () => { await assistant.evaluate(() => window.studyAssistant.show(false)); await focus(); };
const manual = () => assistant.evaluate(() => window.studyAssistant.petSelfTalk());
const dismiss = () => assistant.evaluate(() => window.studyAssistant.dismissBubble());
try {
  application = await _electron.launch({ executablePath: benchRequire('electron'), args: [root, `--study-data=${path.relative(root, profile)}`], cwd: root, env: localEnv(), timeout: 30000 });
  const attach = page => page.on('pageerror', error => errors.push(error.message)); application.context().on('page', attach); application.context().pages().forEach(attach);
  await application.evaluate(({ BrowserWindow, Menu, powerMonitor }, local) => {
    BrowserWindow.getAllWindows()[0].setIgnoreMouseEvents(true); Menu.prototype.popup = function () {};
    globalThis.__petIdle = 0; globalThis.__petReads = 0;
    powerMonitor.getSystemIdleTime = () => { globalThis.__petReads++; return globalThis.__petIdle; };
    const realNow = Date.now; globalThis.__petOffset = 0; Date.now = () => realNow() + globalThis.__petOffset;
    const realFetch = globalThis.fetch; globalThis.fetch = (url, options) => {
      if (!String(url).startsWith(local + '/')) throw new Error('Unexpected remote request blocked'); return realFetch(url, options);
    };
  }, origin);
  await waitForBoot(application);
  await expect.poll(() => application.context().pages().some(page => page.url().endsWith('/assistant.html'))).toBe(true);
  assistant = application.context().pages().find(page => page.url().endsWith('/assistant.html'));
  await assistant.evaluate(async url => {
    await window.studyAssistant.saveSettings({ connection: { id: 'talk', label: '本地模型', type: 'compatible', model: 'test-text', baseUrl: url + '/v1', requiresKey: false, vision: false }, petSelfTalk: { mode: 'model', enabled: false } });
  }, origin);
  await close();
  await check('当前模型读取工作台页面和闲置状态并显示真实气泡，历史保持为空', async () => {
    assert.equal((await manual()).shown, true); await expect(assistant.locator('#pet-bubble-message')).toHaveText(TEXT);
    assert.equal(records.length, 1); const data = JSON.parse(records[0].messages[1].content.split('\n')[1]);
    assert.equal(data.page.module, '工作台总览'); assert(data.page.text.length > 0); assert.equal(data.idleSeconds, 0); assert.equal(data.hasScreenshot, false);
    assert.equal((await assistant.evaluate(() => window.studyAssistant.getHistory())).length, 0);
    await assistant.screenshot({ path: path.join(report, 'model-bubble.png'), omitBackground: true });
    return { module: data.page.module, textCharacters: data.page.text.length, model: records[0].model };
  });
  await check('图片模型发送真实工作台截图，关闭截图后不发送图片', async () => {
    await dismiss(); await advance();
    await assistant.evaluate(async () => { const cfg = await window.studyAssistant.getSettings(); await window.studyAssistant.saveSettings({ connection: { ...cfg.connection, model: 'test-vision', vision: true } }); });
    assert.equal((await manual()).shown, true); assert.match(records.at(-1).messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,/);
    await dismiss(); await advance();
    await assistant.evaluate(() => window.studyAssistant.saveSettings({ petSelfTalk: { mode: 'model', enabled: false, screenshot: false } }));
    assert.equal((await manual()).shown, true); assert.equal(typeof records.at(-1).messages[1].content, 'string');
    return { screenshot: true, optOut: true };
  });
  await check('模型请求期间打开聊天会取消，晚到吐槽不回放', async () => {
    await dismiss(); await advance(); delay = 1600; const previous = records.length;
    await assistant.evaluate(() => { window.__talkResult = null; void window.studyAssistant.petSelfTalk().then(value => { window.__talkResult = value; }); });
    await expect.poll(() => records.length).toBe(previous + 1);
    await assistant.evaluate(() => window.studyAssistant.show(true));
    await expect.poll(() => assistant.evaluate(() => window.__talkResult?.shown)).toBe(false);
    await close(); await expect(assistant.locator('#pet-bubble')).toBeHidden(); delay = 60;
  });
  await check('定时间隔触发模型调用，显示的气泡使用模型返回正文', async () => {
    await advance(); const previous = records.length;
    await assistant.evaluate(() => window.studyAssistant.saveSettings({ petSelfTalk: { mode: 'model', enabled: true, minSeconds: 5, maxSeconds: 5, screenshot: false } }));
    await expect.poll(() => records.length, { timeout: 16000 }).toBe(previous + 1);
    await expect(assistant.locator('#pet-bubble-message')).toHaveText(TEXT);
    const data = JSON.parse(records.at(-1).messages[1].content.split('\n')[1]); assert.equal(data.event, '定时碎碎念');
    return { automatic: true, event: data.event };
  });
  await check('五分钟闲置由原状态策略触发，闲置秒数和当前页面真正进入模型请求', async () => {
    await dismiss(); await advance(); const previous = records.length;
    const start = await application.evaluate(() => { globalThis.__petIdle = 0; return globalThis.__petReads; });
    await expect.poll(() => application.evaluate(() => globalThis.__petReads), { timeout: 8000 }).toBeGreaterThanOrEqual(start + 2);
    await application.evaluate(() => { globalThis.__petIdle = 400; });
    await expect.poll(() => records.length, { timeout: 8000 }).toBe(previous + 1);
    await expect(assistant.locator('#pet-bubble-message')).toHaveText(TEXT);
    const data = JSON.parse(records.at(-1).messages[1].content.split('\n')[1]); assert.equal(data.event, '系统已闲置一段时间'); assert.equal(data.idleSeconds, 400);
    return { idleSeconds: data.idleSeconds, event: data.event };
  });
  await check('一分钟频率限制及后台/禁用状态阻止模型调用，本地模式仍可用', async () => {
    await dismiss(); const previous = records.length;
    assert.equal((await manual()).reason, 'cooldown'); assert.equal(records.length, previous); await dismiss();
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide());
    assert.equal((await manual()).shown, false); await focus();
    await assistant.evaluate(() => window.studyAssistant.saveSettings({ petBubblesEnabled: false }));
    assert.equal((await manual()).shown, false); assert.equal(records.length, previous);
    await assistant.evaluate(() => window.studyAssistant.saveSettings({ petBubblesEnabled: true, petSelfTalk: { mode: 'local', enabled: false, texts: ['本地模式可用。'] } }));
    assert.equal((await manual()).shown, true); await expect(assistant.locator('#pet-bubble-message')).toHaveText('本地模式可用。'); assert.equal(records.length, previous);
    return { cooldown: true, background: true, disabled: true, local: true };
  });
  await check('碎碎念设置在独立分页，支持模型来源/截图开关并保存，界面无脚本错误', async () => {
    await assistant.evaluate(() => window.studyAssistant.show(true)); await assistant.locator('#settings-button').click();
    await assistant.locator('.settings-nav-item[data-settings-pane=pet]').click();
    await expect(assistant.locator('#pet-talk-mode')).toBeVisible();
    await assistant.locator('#pet-talk-mode').selectOption('model'); await assistant.locator('#pet-talk-screenshot').check();
    await assistant.locator('#save-pet-options').click();
    const cfg = await assistant.evaluate(() => window.studyAssistant.getSettings()); assert.equal(cfg.petSelfTalk.mode, 'model'); assert.equal(cfg.petSelfTalk.screenshot, true);
    assert.deepEqual(errors, []); await assistant.screenshot({ path: path.join(report, 'model-talk-settings.png') });
  });
  await check('文字长度可选短中长，保存后恢复并实际限制模型气泡', async () => {
    await expect(assistant.locator('#pet-talk-length')).toHaveValue('medium');
    const measured = [];
    for (const [length, max, target] of [['short', 15, '5–12'], ['medium', 30, '13–25'], ['long', 100, '15–55']]) {
      await assistant.locator('#pet-talk-length').selectOption(length);
      await assistant.locator('#save-pet-options').click();
      const cfg = await assistant.evaluate(() => window.studyAssistant.getSettings()); assert.equal(cfg.petSelfTalk.length, length);
      assert.equal(JSON.parse(fs.readFileSync(path.join(profile, 'assistant/settings.json'))).petSelfTalk.length, length);
      await assistant.locator('#close-settings').click(); await close(); await advance();
      assert.equal((await manual()).shown, true);
      const text = await assistant.locator('#pet-bubble-message').innerText(); assert(Array.from(text).length <= max);
      assert(records.at(-1).messages[0].content.includes(target + ' 字'));
      if (length === 'long') assert.equal(text, TEXT);
      if (length === 'short') await assistant.screenshot({ path: path.join(report, 'short-bubble.png'), omitBackground: true });
      measured.push({ length, characters: Array.from(text).length });
      await dismiss(); await assistant.evaluate(() => window.studyAssistant.show(true));
      await assistant.locator('#settings-button').click(); await assistant.locator('.settings-nav-item[data-settings-pane=pet]').click();
      await expect(assistant.locator('#pet-talk-length')).toHaveValue(length);
    }
    await assistant.screenshot({ path: path.join(report, 'length-settings.png') });
    assert.deepEqual(errors, []); return measured;
  });
} catch (error) {
  results.push({ name: 'failure', ok: false, error: error.message }); console.error(error.stack); process.exitCode = 1;
  await assistant?.screenshot({ path: path.join(report, 'failure.png') }).catch(() => {});
} finally {
  await application?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  fs.writeFileSync(path.join(report, 'results.json'), JSON.stringify({ sourceOnly: true, live: false, results, errors, requests: records.length }, null, 2));
}
