'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAssistant } = require('../desktop/assistant.cjs');
const { normalizeConnection, PRESETS } = require('../desktop/assistant-models.cjs');
const { prepareContext, estimateMessages } = require('../desktop/assistant-context.cjs');
function fixture(t) {
  const parent = path.resolve(__dirname, '../.cache/provider-tests'); fs.mkdirSync(parent, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(parent, 'case-')); const requests = [], services = [];
  const safeStorage = { isEncryptionAvailable: () => true, encryptString: key => Buffer.from('cipher:' + key), decryptString: bytes => bytes.toString().slice(7) };
  const open = () => { const service = createAssistant({ dataDir, safeStorage, nativeImage: {}, capture: async () => {}, emit: () => {},
    fetchImpl: async (url, options) => { requests.push({ url, options, body: options.body ? JSON.parse(options.body) : null }); return Response.json({ choices: [{ message: { content: '回答正文。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 123, completion_tokens: 45 } }); } }); services.push(service); return service; };
  t.after(() => { services.forEach(service => service.shutdown()); assert(path.relative(parent, dataDir).startsWith('case-')); fs.rmSync(dataDir, { recursive: true, force: true }); });
  return { dataDir, requests, safeStorage, open };
}
const provider = (id = 'local', extra = {}) => ({ id, type: 'compatible', label: id, baseUrl: 'http://localhost:4321/v1', requiresKey: false, enabled: true, ...extra });
const ask = (service, text = '解释链表') => service.ask({ text, attachmentIds: [] });

test('旧连接按接口和密钥迁移为供应商，活动模型与原文件备份都保留', (t) => {
  const f = fixture(t); const directory = path.join(f.dataDir, 'assistant'); fs.mkdirSync(directory);
  const old = { schemaVersion: 2, activeConnectionId: 'second', connections: ['first', 'second', 'third'].map((id, at) => ({
    ...normalizeConnection({ ...PRESETS.deepseek, id, type: 'deepseek', model: at === 1 ? 'deepseek-v4-pro' : 'deepseek-flash' }),
    encryptedKey: f.safeStorage.encryptString(at === 2 ? 'different-secret' : 'same-secret').toString('base64'), keyBaseUrl: PRESETS.deepseek.baseUrl,
  })) };
  const original = JSON.stringify(old, null, 3); fs.writeFileSync(path.join(directory, 'settings.json'), original);
  const service = f.open(); const cfg = service.getSettings();
  assert.equal(cfg.providers.length, 2); assert.equal(cfg.providers[0].models.length, 2); assert.equal(cfg.activeConnectionId, 'second');
  assert.equal(fs.readFileSync(path.join(directory, 'settings.json'), 'utf8'), original);
  service.saveSettings({ petBubblesEnabled: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, 'settings-before-providers.json'))), old);
  assert.equal(fs.readFileSync(path.join(directory, 'settings-before-providers.json'), 'utf8'), original);
  const stored = JSON.parse(fs.readFileSync(path.join(directory, 'settings.json')));
  assert.equal(stored.schemaVersion, 3); assert(stored.providers.every(item => item.encryptedKey)); assert(stored.connections.every(item => !item.encryptedKey));
  assert(!JSON.stringify(cfg).includes('cipher:')); assert(!JSON.stringify(cfg).includes('encryptedKey'));
  assert.equal(f.open().getSettings().activeConnectionId, 'second');
});

test('旧配置中相同 API 模型的不同条目不会丢失，迁移后仍能单独编辑', (t) => {
  const f = fixture(t); const directory = path.join(f.dataDir, 'assistant'); fs.mkdirSync(directory);
  const base = normalizeConnection({ ...PRESETS.deepseek, id: 'one', type: 'deepseek' });
  fs.writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({ schemaVersion: 2, activeConnectionId: 'one', connections: [base, { ...base, id: 'two', label: '另一份模型配置', reasoning: 'high' }] }));
  const service = f.open(); const cfg = service.getSettings(); assert.equal(cfg.connections.length, 2); assert.equal(cfg.providers.length, 2);
  service.saveSettings({ modelEntry: { ...cfg.connections[1], enabled: false } });
  assert.equal(service.getSettings().connections[0].enabled, true); assert.equal(service.getSettings().connections[1].enabled, false);
});

test('供应商可批量添加多个模型，独立编辑与开关不会污染兄弟模型，禁用不自动回退', async (t) => {
  const f = fixture(t), service = f.open(); service.saveSettings({ provider: provider() });
  service.saveSettings({ addModels: { providerId: 'local', models: [{ model: 'model-a' }, { model: 'model-b' }] } });
  let models = service.getSettings().providers.find(item => item.id === 'local').models; assert.equal(models.length, 2);
  service.saveSettings({ modelEntry: { ...models[0], contextWindow: 1000000, maxTokens: 50000, vision: true } });
  models = service.getSettings().providers.find(item => item.id === 'local').models;
  assert.equal(models[0].contextWindow, 1000000); assert.equal(models[1].contextWindow, 0); assert.equal(models[1].maxTokens, 0); assert.equal(models[1].vision, false);
  service.saveSettings({ activeConnectionId: models[0].id }); service.saveSettings({ provider: provider('local', { enabled: false }) });
  await assert.rejects(ask(service), /启用/); assert.equal(f.requests.length, 0); assert.equal(service.getSettings().activeConnectionId, models[0].id);
  assert.throws(() => service.saveSettings({ activeConnectionId: models[1].id }), /禁用/);
  service.saveSettings({ provider: provider() }); service.saveSettings({ modelEntry: { ...models[0], enabled: false } });
  await assert.rejects(ask(service), /启用/);
  service.saveSettings({ activeConnectionId: models[1].id }); assert.equal((await ask(service)).ok, true);
  assert.equal(f.requests[0].body.model, 'model-b'); assert(!f.requests[0].options.headers.Authorization);
  assert.equal(f.open().getSettings().connection.model, 'model-b');
});

test('同供应商模型共享加密密钥，改地址立即失效，不会借用其他供应商认证', async (t) => {
  const f = fixture(t), service = f.open(); service.saveSettings({ provider: provider('private', { requiresKey: true, apiKey: 'private-secret' }) });
  service.saveSettings({ addModels: { providerId: 'private', models: [{ model: 'a' }, { model: 'b' }] } });
  const models = service.getSettings().providers.find(item => item.id === 'private').models;
  for (const model of models) { service.saveSettings({ activeConnectionId: model.id }); await ask(service); }
  assert(f.requests.every(item => item.options.headers.Authorization === 'Bearer private-secret'));
  service.saveSettings({ provider: provider('private', { requiresKey: true, baseUrl: 'http://localhost:4322/v1' }) });
  assert(service.getSettings().providers.find(item => item.id === 'private').models.every(item => !item.configured));
  await assert.rejects(ask(service), /API Key/); assert.equal(f.requests.length, 2);
});

test('自定义有序推理档位映射真实进入请求，禁止覆盖模型、消息与原型字段', async (t) => {
  const f = fixture(t), service = f.open(); service.saveSettings({ provider: provider() });
  const model = { providerId: 'local', model: 'custom-thought', label: '独立推理', capabilityMode: 'manual', reasoningAdapter: 'mapping', manualReasoningLevels: ['low', 'ultra'],
    reasoningMap: { low: { reasoning_effort: 'low' }, ultra: { thinking: { type: 'enabled', budget_tokens: 16000 } } }, reasoning: 'ultra' };
  service.saveSettings({ modelEntry: model }); const cfg = service.getSettings().providers.find(item => item.id === 'local').models[0];
  service.saveSettings({ activeConnectionId: cfg.id }); await ask(service);
  assert.deepEqual(f.requests[0].body.thinking, { type: 'enabled', budget_tokens: 16000 }); assert.equal(f.requests[0].body.model, 'custom-thought');
  assert.deepEqual(service.getSettings().connection.capabilities.values, ['default', 'low', 'ultra']);
  assert.throws(() => service.saveSettings({ modelEntry: { ...cfg, reasoningMap: { low: { model: 'other' }, ultra: {} } } }), /思考参数/);
  assert.throws(() => service.saveSettings({ modelEntry: { ...cfg, reasoningMap: JSON.parse('{"low":{"thinking":{"__proto__":1}},"ultra":{}}') } }), /无效字段/);
  service.saveSettings({ reasoning: 'low' }); await ask(service); assert.equal(f.requests[1].body.reasoning_effort, 'low');
  assert.equal(f.open().getSettings().connection.reasoning, 'low');
});

test('上下文按当前请求估算并整对裁剪旧消息，实际 API 用量可随历史恢复', async (t) => {
  const f = fixture(t), service = f.open(); service.saveSettings({ provider: provider('local', { includeUsage: true }) });
  service.saveSettings({ modelEntry: { providerId: 'local', model: 'context-model', contextWindow: 1800, maxTokens: 0 } });
  const model = service.getSettings().providers.find(item => item.id === 'local').models[0]; service.saveSettings({ activeConnectionId: model.id });
  for (let at = 0; at < 12; at++) assert.equal((await ask(service, '学习问题' + 'a'.repeat(650))).ok, true);
  const preview = service.getContext({ text: '下一题', attachmentIds: [] });
  assert.equal(preview.estimated, true); assert.equal(preview.contextWindow, 1800); assert(preview.usedTokens <= 1800); assert(preview.removedMessages > 0);
  assert.equal(service.getHistory().length, 24); assert.equal(preview.historyMessages % 2, 0);
  assert.deepEqual(preview.lastUsage, { inputTokens: 123, outputTokens: 45, totalTokens: 168 });
  assert.deepEqual(f.open().getContext({}).lastUsage, preview.lastUsage);
  assert.equal(f.requests[0].body.stream_options.include_usage, true);
  assert(f.requests.at(-1).body.messages.filter(item => item.role === 'user').length < 12);
  const before = f.requests.length; const large = '汉'.repeat(2000);
  assert.equal(service.getContext({ text: large }).overLimit, true);
  await assert.rejects(ask(service, large), /超过模型上下文/); assert.equal(f.requests.length, before);
});

test('删除供应商与模型需确认且保存备份，删除全部模型后仍能安全打开配置', async (t) => {
  const f = fixture(t), service = f.open(); const cfg = service.getSettings();
  assert.throws(() => service.saveSettings({ remove: { kind: 'provider', id: cfg.providers[0].id } }), /确认/);
  for (const item of cfg.providers) service.saveSettings({ remove: { kind: 'provider', id: item.id, confirmed: true } });
  assert.deepEqual(service.getSettings().providers, []); assert.deepEqual(service.getSettings().connections, []);
  assert.equal(service.getSettings().configured, false); await assert.rejects(ask(service), /启用/);
  const backups = fs.readdirSync(path.join(f.dataDir, 'assistant/model-config-backups')); assert.equal(backups.length, 2);
  service.saveSettings({ provider: provider() }); service.saveSettings({ addModels: { providerId: 'local', models: [{ model: 'only-one' }] } });
  assert.equal(service.getSettings().providers[0].models.length, 1);
});

test('上下文估算与裁剪不拆散历史问答，不把裁剪当作删除历史', () => {
  const history = Array.from({ length: 8 }, (_, at) => ({ role: at % 2 ? 'assistant' : 'user', content: String(at).repeat(100) }));
  const result = prepareContext({ system: 'system', history, user: { role: 'user', content: 'new' }, contextWindow: 120 });
  assert.equal(result.historyMessages % 2, 0); assert(result.removedMessages > 0); assert.equal(history.length, 8);
  assert(estimateMessages([{ role: 'system', content: 'system' }, ...result.messages]) <= 120);
});
