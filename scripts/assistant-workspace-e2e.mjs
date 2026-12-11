import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, modules, benchDir, inside, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const packaged = process.argv.includes('--packaged');
const reportDir = inside(packaged ? 'artifacts/assistant-workspace-packaged' : 'artifacts/assistant-workspace');
fs.mkdirSync(reportDir, { recursive: true });
const storageRoot = packaged ? inside('release/StudyTools-win-x64') : root;
const base = packaged ? inside('release/StudyTools-win-x64/.assistant-workspace-validation') : path.join(reportDir, 'profiles');
fs.mkdirSync(base, { recursive: true });
const profile = fs.mkdtempSync(path.join(base, 'run-'));
const profileRelative = path.relative(storageRoot, profile);
const assistantData = path.join(profile, 'assistant');
fs.mkdirSync(assistantData);
const originalHistory = JSON.stringify(Array.from({ length: 66 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', text: `迁移检查 ${index}` })), null, 2);
fs.writeFileSync(path.join(assistantData, 'history.json'), originalHistory);
const results = [], errors = [];
let application, assistant, hub;
let firstId, secondId, thirdId;
const check = async (name, fn) => {
  try { const detail = await fn(); results.push({ name, ok: true, detail }); console.log(`PASS ${name}`, detail ? JSON.stringify(detail) : ''); }
  catch (error) { results.push({ name, ok: false, error: error.message }); throw error; }
};
async function launch() {
  application = await _electron.launch({ executablePath: packaged ? path.join(storageRoot, 'StudyTools.exe') : benchRequire('electron'),
    args: [...(packaged ? [] : [root]), `--study-data=${profileRelative}`], cwd: root, env: localEnv(), timeout: 30000 });
  application.context().on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  hub = await waitForBoot(application);
  await expect.poll(() => application.context().pages().some((page) => page.url().endsWith('/assistant.html'))).toBe(true);
  assistant = application.context().pages().find((page) => page.url().endsWith('/assistant.html'));
  await expect(assistant.locator('#new-chat')).toBeEnabled();
  await assistant.evaluate(() => window.studyAssistant.show(true));
  await expect(assistant.locator('#chat')).toBeVisible();
}
async function mockProvider() {
  await application.evaluate(() => {
    globalThis.__workspaceRequests = [];
    globalThis.fetch = async (_url, options) => {
      globalThis.__workspaceRequests.push(JSON.parse(options.body));
      return Response.json({ choices: [{ message: { content: '先画内存图，再观察指针的类型和指向。\n\n```c\nint value = 42;\nint *p = &value;\n```' } }] });
    };
  });
}
async function send(text) {
  await assistant.locator('#question').fill(text);
  await assistant.locator('#send').click();
  await expect(assistant.locator('#send')).toBeEnabled();
  await expect(assistant.locator('#retry-row')).toBeHidden();
  await expect(assistant.locator('#question')).toHaveValue('');
}
async function openMemory() {
  await assistant.locator('#personalize-button').click();
  await expect(assistant.locator('#personalize-dialog')).toBeVisible();
  await assistant.locator('#memory-tab').click();
}
async function historyRow(id) {
  await assistant.locator('#history-button').click();
  await expect(assistant.locator('#history-dialog')).toBeVisible();
  return assistant.locator(`.conversation-item[data-conversation-id="${id}"]`);
}
try {
  await launch();
  await assistant.evaluate(() => window.studyAssistant.saveSettings({ apiKey: 'sk-offline-workspace-validation-only' }));
  await assistant.reload();
  await expect(assistant.locator('#new-chat')).toBeEnabled();
  await mockProvider();
  await check('旧版 66 条消息完整迁移，原 history.json 字节不变', async () => {
    await expect(assistant.locator('.message')).toHaveCount(66);
    assert.equal(fs.readFileSync(path.join(assistantData, 'history.json'), 'utf8'), originalHistory);
    const value = await assistant.evaluate(() => window.studyAssistant.getConversations());
    assert.equal(value.conversations[0].messageCount, 66);
    await assistant.locator('#new-chat').click();
    await expect(assistant.locator('.message')).toHaveCount(0);
    await expect(assistant.locator('#welcome')).toBeVisible();
    return { migratedMessages: 66, legacyUnchanged: true };
  });
  await check('新对话保留旧会话，历史搜索与切换恢复未发送文字和图片', async () => {
    await send('会话A：指针为什么需要类型？');
    firstId = (await assistant.evaluate(() => window.studyAssistant.getConversations())).activeId;
    await assistant.locator('#question').fill('A 的未发送草稿');
    await assistant.locator('#capture').click();
    await expect(assistant.locator('.attachment')).toHaveCount(1);
    await assistant.locator('#new-chat').click();
    await expect(assistant.locator('.message')).toHaveCount(0);
    await expect(assistant.locator('.attachment')).toHaveCount(0);
    await send('会话B：数组如何遍历？');
    secondId = (await assistant.evaluate(() => window.studyAssistant.getConversations())).activeId;
    const row = await historyRow(firstId);
    await assistant.locator('#history-search').fill('会话A');
    await expect(assistant.locator('.conversation-item')).toHaveCount(1);
    await row.locator('.conversation-open').click();
    await expect(assistant.locator('#history-dialog')).toBeHidden();
    await expect(assistant.locator('.message')).toHaveCount(2);
    await expect(assistant.locator('#question')).toHaveValue('A 的未发送草稿');
    await expect(assistant.locator('.attachment')).toHaveCount(1);
    assert.equal((await assistant.locator('.message.user').innerText()).includes('会话A'), true);
    const requests = await application.evaluate(() => globalThis.__workspaceRequests);
    assert.equal(requests[1].messages.filter((message) => message.role !== 'system').length, 1);
    return { sessionsSeparated: true, textAndImageDraftRestored: true };
  });
  await check('重命名、置顶和 Markdown 复制请求作用于选中的历史会话', async () => {
    const row = await historyRow(firstId);
    await row.locator('[data-action=rename]').click();
    await assistant.locator('#conversation-name').fill('指针复习 · 周四');
    await assistant.locator('#save-rename').click();
    await expect(assistant.locator('#rename-dialog')).toBeHidden();
    await expect(assistant.locator('#conversation-title')).toHaveText('指针复习 · 周四');
    await row.locator('[data-action=pin]').click();
    await expect(row.locator('[data-action=pin]')).toHaveText('取消置顶');
    await expect(assistant.locator('.conversation-item').first()).toHaveAttribute('data-conversation-id', firstId);
    await application.evaluate(({ clipboard }) => {
      const original = clipboard.writeText.bind(clipboard);
      clipboard.writeText = async (text) => { globalThis.__workspaceCopiedText = text; await original(text); };
    });
    await row.locator('[data-action=export]').click();
    await expect(assistant.locator('#history-count')).toContainText('复制为 Markdown');
    const exported = await application.evaluate(() => globalThis.__workspaceCopiedText);
    const nativeText = await application.evaluate(async ({ clipboard }) => await clipboard.readText());
    assert(typeof exported === 'string' && exported.startsWith('# 指针复习 · 周四'));
    assert(exported.includes('会话A') && !exported.includes('会话B'));
    await assistant.screenshot({ path: path.join(reportDir, 'history.png') });
    await assistant.locator('#close-history').click();
    return { renamed: true, pinned: true, markdownIncludesOnlySelectedSession: true, nativeClipboardReadback: nativeText === exported };
  });
  await check('性格预设、自定义称呼与 SOUL.md 真实保存并立即应用', async () => {
    await assistant.locator('#personalize-button').click();
    await assistant.locator('#personality-preset').selectOption('socratic');
    await expect(assistant.locator('#soul-editor')).toHaveValue(/善于提问/);
    await assistant.locator('#assistant-name-input').fill('星星');
    await assistant.locator('#soul-editor').fill('# 我的导师\n请用内存图讲解，每次先问一个问题。');
    await assistant.locator('#save-soul').click();
    await expect(assistant.locator('#personalize-status')).toContainText('性格已保存');
    await expect(assistant.locator('#assistant-name')).toHaveText('星星');
    assert.equal(fs.readFileSync(path.join(assistantData, 'SOUL.md'), 'utf8'), '# 我的导师\n请用内存图讲解，每次先问一个问题。');
    await assistant.screenshot({ path: path.join(reportDir, 'personality.png') });
    await assistant.locator('#memory-tab').click();
    await assistant.locator('#memory-editor').fill('# 学习背景\n我刚学完数组，正在准备数据结构考试。');
    await assistant.locator('#memory-enabled').check();
    await assistant.locator('#save-memory').click();
    await expect(assistant.locator('#personalize-status')).toContainText('记忆已保存');
    await assistant.locator('#close-personalize').click();
    return { presetAndCustom: true, savedInSoulFile: true, assistantName: '星星' };
  });
  await check('聊天记忆先预览确认，新会话请求实际带入性格与已保存的记忆', async () => {
    const requestsBefore = await application.evaluate(() => globalThis.__workspaceRequests.length);
    await assistant.locator('.message.user .remember-message').click();
    await expect(assistant.locator('#remember-dialog')).toBeVisible();
    assert(!fs.readFileSync(path.join(assistantData, 'MEMORY.md'), 'utf8').includes('我希望先自己尝试'));
    await assistant.locator('#remember-editor').fill('我希望先自己尝试，再看完整代码。');
    await assistant.locator('#confirm-remember').click();
    await expect(assistant.locator('#remember-dialog')).toBeHidden();
    assert.equal(await application.evaluate(() => globalThis.__workspaceRequests.length), requestsBefore);
    await assistant.locator('#new-chat').click();
    await send('请按我的习惯解释链表。');
    thirdId = (await assistant.evaluate(() => window.studyAssistant.getConversations())).activeId;
    const request = await application.evaluate(() => globalThis.__workspaceRequests.at(-1));
    assert.match(request.messages[0].content, /称呼设为：星星/);
    assert.match(request.messages[0].content, /每次先问一个问题/);
    assert.match(request.messages[0].content, /刚学完数组/);
    assert.match(request.messages[0].content, /我希望先自己尝试/);
    assert.deepEqual(request.messages.slice(1).map((message) => message.content), ['请按我的习惯解释链表。']);
    await assistant.screenshot({ path: path.join(reportDir, 'conversation.png') });
    return { reviewedMemory: true, actualRequestVerified: true, oldConversationNotIncluded: true };
  });
  await check('关闭记忆停止注入，外部编辑冲突不覆盖，重新载入后可继续保存', async () => {
    await openMemory();
    await assistant.locator('#memory-enabled').uncheck();
    await assistant.locator('#save-memory').click();
    await expect(assistant.locator('#personalize-status')).toContainText('记忆已保存');
    await assistant.locator('#close-personalize').click();
    await send('这次不使用长期记忆。');
    const request = await application.evaluate(() => globalThis.__workspaceRequests.at(-1));
    assert(!request.messages[0].content.includes('learning_memory'));
    assert(!request.messages[0].content.includes('刚学完数组'));
    assert(fs.readFileSync(path.join(assistantData, 'MEMORY.md'), 'utf8').includes('刚学完数组'));
    await openMemory();
    fs.writeFileSync(path.join(assistantData, 'MEMORY.md'), '# 手动更新\n每天可以学习 20 分钟。');
    await assistant.locator('#memory-editor').fill('过期编辑不应覆盖外部更新');
    await assistant.locator('#save-memory').click();
    await expect(assistant.locator('#personalize-status')).toContainText('重新载入');
    assert.equal(fs.readFileSync(path.join(assistantData, 'MEMORY.md'), 'utf8'), '# 手动更新\n每天可以学习 20 分钟。');
    await expect(assistant.locator('#memory-editor')).toHaveValue('过期编辑不应覆盖外部更新');
    await assistant.locator('#reload-documents').click();
    await expect(assistant.locator('#memory-editor')).toHaveValue('# 手动更新\n每天可以学习 20 分钟。');
    await assistant.locator('#memory-enabled').check();
    await assistant.locator('#save-memory').click();
    await expect(assistant.locator('#personalize-status')).toContainText('记忆已保存');
    await assistant.screenshot({ path: path.join(reportDir, 'memory.png') });
    await assistant.locator('#close-personalize').click();
    return { disabledMemoryExcluded: true, filePreserved: true, conflictingEditRejected: true };
  });
  await check('冷启动恢复选中会话、全部历史、称呼、性格和记忆，并用于后续请求', async () => {
    const panel = await assistant.evaluate(() => window.studyAssistant.resizePanel({ width: 600, persist: true }));
    await application.close();
    application = null;
    await launch();
    await expect(assistant.locator('#assistant-name')).toHaveText('星星');
    await expect(assistant.locator('.message')).toHaveCount(4);
    await expect.poll(() => assistant.evaluate(() => innerWidth)).toBe(panel.width);
    const saved = await assistant.evaluate(() => window.studyAssistant.getConversations());
    assert.equal(saved.activeId, thirdId);
    assert.equal(saved.conversations.length, 4);
    assert.equal(saved.conversations[0].id, firstId);
    assert.equal(saved.conversations.find((item) => item.id === secondId).messageCount, 2);
    await mockProvider();
    await send('继续按我的时间安排复习。');
    const request = await application.evaluate(() => globalThis.__workspaceRequests.at(-1));
    assert.match(request.messages[0].content, /每天可以学习 20 分钟/);
    assert.match(request.messages[0].content, /每次先问一个问题/);
    assert.equal(fs.readFileSync(path.join(assistantData, 'history.json'), 'utf8'), originalHistory);
    assert(!fs.readFileSync(path.join(assistantData, 'settings.json'), 'utf8').includes('sk-offline'));
    return { coldStart: true, selectedSessionRestored: true, historyCount: saved.conversations.length, memoryUsedAfterRestart: true, panelWidthRestored: panel.width };
  });
  await check('Electron 当前剪贴板接口的图片可经粘贴事件解码、预览和移除', async () => {
    await application.evaluate(({ clipboard, nativeImage }) => {
      const pixels = Buffer.alloc(32 * 32 * 4, 255);
      const png = nativeImage.createFromBitmap(pixels, { width: 32, height: 32 }).toPNG();
      globalThis.__originalClipboardRead = clipboard.read.bind(clipboard);
      clipboard.read = async () => [{ types: ['image/png'], getType: async () => new Blob([png], { type: 'image/png' }) }];
    });
    try {
      await assistant.locator('#question').evaluate((input) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(['clipboard-test'], 'paste.png', { type: 'image/png' }));
        input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
      });
      await expect(assistant.locator('.attachment')).toHaveCount(1);
      await expect(assistant.locator('.attachment small')).toHaveText('粘贴的图片');
      const bitmap = await assistant.evaluate(() => attachments[0].dataUrl);
      assert(bitmap.startsWith('data:image/jpeg;base64,'));
      await assistant.locator('.attachment .remove').click();
      await expect(assistant.locator('.attachment')).toHaveCount(0);
      return { clipboardRead: 'controlled PNG response', actualImageDecodeAndPreview: true, nativeClipboardAccess: false };
    } finally {
      await application.evaluate(({ clipboard }) => { clipboard.read = globalThis.__originalClipboardRead; });
    }
  });
  assert.deepEqual(errors, []);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
  if (assistant) await assistant.screenshot({ path: path.join(reportDir, 'failure.png') }).catch(() => {});
} finally {
  await application?.close();
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({ packaged, live: false, profile: path.relative(root, profile), results, errors }, null, 2));
}
