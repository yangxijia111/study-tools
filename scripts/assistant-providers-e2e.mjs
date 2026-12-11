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
if (process.argv.includes('--packaged')) throw new Error('本次仅验证源码版，便携版需在明确更新后再验证。');
const report = inside('artifacts/assistant-providers'); fs.mkdirSync(report, { recursive: true });
const profiles = inside('artifacts/assistant-providers/profiles'); fs.mkdirSync(profiles, { recursive: true });
const profile = fs.mkdtempSync(path.join(profiles, 'run-'));
const errors = [], records = [], results = []; let waiting = false;
const server = http.createServer(async (request, response) => {
  const chunks = []; for await (const chunk of request) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
  records.push({ path: request.url, authorization: request.headers.authorization, body });
  if (request.url.endsWith('/models')) return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ data: [
    { id: 'study-fast', effort: { supported_levels: ['low', 'high'] }, input_modalities: ['text', 'image'], context_window: 12000, max_output_tokens: 2048 },
    { id: 'study-deep', effort: { supported_levels: ['low', 'medium', 'high'] }, input_modalities: ['text'], context_window: 32000, max_output_tokens: 4096 },
    { id: 'study-special' },
  ] }));
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  response.write('data: {"choices":[{"delta":{"reasoning_content":"PRIVATE_REASONING_MARKER"}}]}\n\n');
  if (waiting) return;
  setTimeout(() => response.end('data: {"choices":[{"delta":{"content":"可以先画图，再分步理解。"},"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":321,"completion_tokens":45}}\n\ndata: [DONE]\n\n'), 80);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let application, assistant, providerId, fastId, deepId;
const check = async (name, fn) => { try { const detail = await fn(); results.push({ name, ok: true, detail }); console.log('PASS', name, detail ? JSON.stringify(detail) : ''); } catch (error) { results.push({ name, ok: false, error: error.message }); throw error; } };
async function launch() {
  application = await _electron.launch({ executablePath: benchRequire('electron'), args: [root, `--study-data=${path.relative(root, profile)}`], cwd: root, env: localEnv(), timeout: 30000 });
  const attach = page => page.on('pageerror', error => errors.push(error.message)); application.context().on('page', attach); application.context().pages().forEach(attach);
  await application.evaluate(({ BrowserWindow, Menu }, local) => {
    const win = BrowserWindow.getAllWindows()[0]; win.setIgnoreMouseEvents(true);
    Menu.prototype.popup = function () { return this; };
    const original = globalThis.fetch;
    globalThis.fetch = (url, options) => { if (!String(url).startsWith(local + '/')) throw new Error('Unexpected remote model request blocked'); return original(url, options); };
  }, origin);
  await waitForBoot(application);
  await expect.poll(() => application.context().pages().some(page => page.url().endsWith('/assistant.html'))).toBe(true);
  assistant = application.context().pages().find(page => page.url().endsWith('/assistant.html'));
  await assistant.evaluate(() => window.studyAssistant.show(true)); await expect(assistant.locator('#settings-button')).toBeEnabled();
}
const config = () => assistant.evaluate(() => window.studyAssistant.getSettings());
async function openSettings() { await assistant.locator('#settings-button').click(); await expect(assistant.locator('#settings-dialog')).toBeVisible(); }
async function chooseProvider() { await assistant.locator(`[data-provider-id="${providerId}"]`).click(); }
async function closeSettings() { await assistant.locator('#close-settings').click(); await expect(assistant.locator('#settings-dialog')).toBeHidden(); }
async function pick(id) {
  await assistant.locator('#model-picker-trigger').click();
  await assistant.locator('#picker-provider-header').click();
  await assistant.locator('#picker-provider-list button').filter({ hasText: '本地课堂' }).click();
  await assistant.locator(`#picker-model-list [data-model-id="${id}"]`).click();
}
async function closePopover() {
  if (await assistant.locator('#model-picker').isVisible()) await assistant.locator('#model-picker-trigger').click();
  if (await assistant.locator('#context-popover').isVisible()) await assistant.locator('#context-trigger').click();
}
async function send(text) {
  await assistant.locator('#question').fill(text); await assistant.locator('#send').click();
  await expect(assistant.locator('#send')).toBeEnabled(); await expect(assistant.locator('#question')).toHaveValue('');
}
try {
  await launch();
  await check('供应商管理采用独立侧栏，新增供应商后地址和加密密钥统一保存', async () => {
    await openSettings();
    await expect(assistant.locator('#provider-navigation')).toBeVisible();
    await assistant.locator('#add-provider').click();
    await assistant.locator('#new-provider-name').fill('本地课堂'); await assistant.locator('#new-provider-url').fill(origin + '/v1');
    await assistant.locator('#new-provider-key').fill('fixture-provider-secret'); await assistant.locator('#add-provider-form button[type=submit]').click();
    await expect(assistant.locator('#add-provider-dialog')).toBeHidden();
    const cfg = await config(); const provider = cfg.providers.find(item => item.label === '本地课堂'); providerId = provider.id;
    assert.equal(provider.models.length, 0); assert.equal(provider.configured, true); assert.equal(provider.enabled, true);
    assert(!JSON.stringify(cfg).includes('fixture-provider-secret')); await expect(assistant.locator('#provider-key')).toHaveValue('');
    return { providerId, configured: true, independentProvider: true };
  });
  await check('读取供应商模型列表并勾选多个添加，不会把所有远程模型强制加入', async () => {
    await assistant.locator('#add-models').click(); await assistant.locator('#discover-models').click();
    await expect(assistant.locator('#add-models-status')).toContainText('获取 3 个模型');
    await assistant.locator('#discovered-models input[value="study-fast"]').check(); await assistant.locator('#discovered-models input[value="study-deep"]').check();
    await assistant.locator('#confirm-add-models').click(); await expect(assistant.locator('#add-models-dialog')).toBeHidden();
    const provider = (await config()).providers.find(item => item.id === providerId); assert.equal(provider.models.length, 2);
    fastId = provider.models.find(item => item.model === 'study-fast').id; deepId = provider.models.find(item => item.model === 'study-deep').id;
    assert.equal(provider.models[0].providerId, provider.models[1].providerId);
    assert(!provider.models.some(item => item.model === 'study-special'));
    await assistant.locator('.provider-details').evaluate(item => { item.scrollTop = 0; });
    await assistant.screenshot({ path: path.join(report, 'provider-manager.png') });
    return { remoteModels: 3, selectedModels: 2, oneSharedProvider: true };
  });
  await check('每个模型独立编辑容量、输出与图片能力，智能档位按接口适配', async () => {
    await assistant.locator(`[data-model-id="${fastId}"] .edit-model`).click();
    await expect(assistant.locator('#model-editor-dialog')).toBeVisible();
    await expect(assistant.locator('#reasoning-level-chips')).toContainText('low'); await expect(assistant.locator('#reasoning-level-chips')).toContainText('high');
    await assistant.locator('#edit-context-window').fill('1000000'); await assistant.locator('#edit-max-output').fill('2000');
    await assistant.screenshot({ path: path.join(report, 'model-editor.png') });
    await assistant.locator('#save-model').click(); await expect(assistant.locator('#model-editor-dialog')).toBeHidden();
    const models = (await config()).providers.find(item => item.id === providerId).models;
    assert.equal(models.find(item => item.id === fastId).contextWindow, 1000000); assert.equal(models.find(item => item.id === deepId).contextWindow, 0);
    assert.equal(models.find(item => item.id === deepId).vision, false); assert.equal(models.find(item => item.id === fastId).vision, true);
    return { independentContext: true, siblingUnchanged: true, supportedLevels: ['default', 'low', 'high'] };
  });
  await check('聊天弹层按供应商选择模型，强度滑条与 Ctrl+T 都改变下一次请求', async () => {
    await closeSettings(); await pick(fastId);
    await expect(assistant.locator('#thought-level')).toHaveAttribute('max', '2');
    await assistant.locator('#thought-level').fill('2'); await assistant.locator('#thought-level').dispatchEvent('change');
    await expect(assistant.locator('#thought-status')).toContainText('已保存');
    await assistant.waitForTimeout(180);
    await assistant.screenshot({ path: path.join(report, 'composer-picker.png') });
    await closePopover(); await assistant.locator('#question').click(); await send('解释链表');
    assert.equal(records.at(-1).body.model, 'study-fast'); assert.equal(records.at(-1).body.reasoning_effort, 'high');
    assert.equal(records.at(-1).authorization, 'Bearer fixture-provider-secret');
    await assistant.keyboard.press('Control+t'); await expect.poll(async () => (await config()).connection.reasoning).toBe('default');
    await send('用默认模式继续'); assert(!records.at(-1).body.reasoning_effort);
    assert(!(await assistant.locator('#messages').innerText()).includes('PRIVATE_REASONING_MARKER'));
    return { groupedPicker: true, slider: 'high', keyboardCycle: 'default', actualWireParameters: true };
  });
  await check('上下文圆圈使用当前输入估算，详情展示真实返回 Token 用量', async () => {
    await assistant.locator('#question').fill('下一次提问的草稿'); await assistant.locator('#context-trigger').click();
    await expect(assistant.locator('#context-summary')).toContainText('1M'); await expect(assistant.locator('#context-details')).toContainText('321');
    await expect(assistant.locator('#context-details')).toContainText('45'); await assistant.screenshot({ path: path.join(report, 'context-meter.png') });
    const context = await assistant.evaluate(() => window.studyAssistant.getContext({ text: document.querySelector('#question').value, attachmentIds: [] }));
    assert(context.usedTokens > 0); assert.equal(context.contextWindow, 1000000); assert(context.estimated);
    await closePopover(); await assistant.locator('#question').click(); return { contextWindow: context.contextWindow, estimatedTokens: context.usedTokens, apiUsage: context.lastUsage };
  });
  await check('供应商和单个模型都能禁用，禁用后从聊天候选中排除且不自动改用其他服务', async () => {
    await openSettings(); await chooseProvider();
    await assistant.locator(`[data-model-id="${deepId}"] .model-enabled`).click();
    await expect(assistant.locator(`[data-model-id="${deepId}"] .model-enabled`)).toHaveAttribute('aria-checked', 'false');
    await assistant.locator('#provider-enabled').click(); await expect(assistant.locator('#provider-enabled')).toHaveAttribute('aria-checked', 'false');
    assert.equal((await config()).activeConnectionId, fastId); await closeSettings();
    await assistant.locator('#model-picker-trigger').click(); await assistant.locator('#picker-provider-header').click();
    await expect(assistant.locator('#picker-provider-list')).not.toContainText('本地课堂');
    const count = records.length; await closePopover(); await assistant.locator('#question').click(); await assistant.locator('#send').click();
    await expect(assistant.locator('#settings-dialog')).toBeVisible(); assert.equal(records.length, count);
    await chooseProvider(); await assistant.locator('#provider-enabled').click(); await expect(assistant.locator('#provider-enabled')).toHaveAttribute('aria-checked', 'true');
    await closeSettings(); await pick(fastId); await expect(assistant.locator('#picker-model-list')).not.toContainText('study-deep'); await closePopover(); await assistant.locator('#question').click();
    return { providerDisabledExcluded: true, modelDisabledExcluded: true, noFallbackRequest: true };
  });
  await check('手动独立档位与 JSON 推理映射生效，回答期间可调整下次档位', async () => {
    await openSettings(); await chooseProvider(); await assistant.locator(`[data-model-id="${fastId}"] .edit-model`).click();
    await assistant.locator('#model-smart').uncheck(); await assistant.locator('#edit-reasoning-adapter').selectOption('mapping');
    for (const level of ['low', 'ultra']) { await assistant.locator('#new-reasoning-level').fill(level); await assistant.locator('#add-reasoning-level').click(); }
    await assistant.locator('#edit-reasoning-map').fill(JSON.stringify({ low: { reasoning_effort: 'low' }, ultra: { thinking: { type: 'enabled', budget_tokens: 8192 } } }, null, 2));
    await assistant.locator('#save-model').click(); await expect(assistant.locator('#model-editor-dialog')).toBeHidden(); await closeSettings();
    await assistant.locator('#model-picker-trigger').click(); await assistant.locator('#thought-level').fill('2'); await assistant.locator('#thought-level').dispatchEvent('change');
    await expect.poll(async () => (await config()).connection.reasoning).toBe('ultra'); await closePopover(); await assistant.locator('#question').click();
    waiting = true; await assistant.locator('#question').fill('保留正在回答的问题'); await assistant.locator('#send').click();
    await expect(assistant.locator('#stop')).toBeVisible(); await expect.poll(() => records.at(-1).body?.thinking?.budget_tokens).toBe(8192);
    await assistant.locator('#model-picker-trigger').click(); await assistant.locator('#thought-level').fill('1'); await assistant.locator('#thought-level').dispatchEvent('change');
    await expect(assistant.locator('#thought-status')).toContainText('下次发送生效'); assert.equal(records.at(-1).body.thinking.budget_tokens, 8192);
    await assistant.locator('#stop').click(); await expect(assistant.locator('#send')).toBeEnabled(); waiting = false;
    await closePopover(); await assistant.locator('#question').click(); await send('使用新档位继续'); assert.equal(records.at(-1).body.reasoning_effort, 'low');
    return { mapping: 'ultra -> budget_tokens:8192', currentRequestUnchanged: true, nextReasoning: 'low' };
  });
  await check('重启恢复供应商、多模型、独立配置与上次 API 用量，密钥仅加密保存', async () => {
    const disk = fs.readFileSync(path.join(profile, 'assistant/settings.json'), 'utf8'); assert(!disk.includes('fixture-provider-secret'));
    await application.close(); application = null; await launch(); const cfg = await config();
    assert.equal(cfg.activeConnectionId, fastId); assert.equal(cfg.connection.reasoning, 'low'); assert.equal(cfg.connection.contextWindow, 1000000);
    assert.equal(cfg.providers.find(item => item.id === providerId).models.length, 2); assert.equal(cfg.connection.configured, true);
    assert.equal((await assistant.evaluate(() => window.studyAssistant.getContext({}))).lastUsage.inputTokens, 321);
    await send('重启后使用同一供应商'); assert.equal(records.at(-1).authorization, 'Bearer fixture-provider-secret');
    return { coldStart: true, modelCount: 2, reasoning: 'low', encryptedKeyRestored: true, usageRestored: true };
  });
  assert.deepEqual(errors, []);
} catch (error) {
  console.error(error.stack || error.message); process.exitCode = 1;
  await assistant?.screenshot({ path: path.join(report, 'failure.png') }).catch(() => {});
  console.error('Renderer errors:', JSON.stringify(errors));
} finally {
  await application?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  fs.writeFileSync(path.join(report, 'results.json'), JSON.stringify({ live: false, sourceOnly: true, transport: 'actual local HTTP fixture', results, errors }, null, 2));
}
