'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAssistant } = require('../desktop/assistant.cjs');
const { complete, readCompletion } = require('../desktop/assistant-provider.cjs');
const { PRESETS, baseUrl, normalizeConnection } = require('../desktop/assistant-models.cjs');
const answer = () => Response.json({ choices: [{ message: { content: '最终回答。' }, finish_reason: 'stop' }] });
const connection = (type, extra = {}) => normalizeConnection({ ...PRESETS[type], id: type, type, ...extra });
function fixture(t) {
  const parent = path.resolve(__dirname, '../.cache/assistant-model-tests');
  fs.mkdirSync(parent, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(parent, 'case-'));
  const requests = [], events = [], services = [];
  let response = async () => answer();
  const safeStorage = { isEncryptionAvailable: () => true, encryptString: (key) => Buffer.from(`encrypted:${key}`), decryptString: (data) => data.toString().slice(10) };
  const open = () => {
    const service = createAssistant({ dataDir, safeStorage, nativeImage: { createFromBuffer: () => ({
      isEmpty: () => false, getSize: () => ({ width: 10, height: 10 }), toJPEG: () => Buffer.from('image'),
    }) }, capture: async () => {}, emit: (event) => events.push(event),
    fetchImpl: async (url, options) => { requests.push({ url, headers: options.headers, redirect: options.redirect,
      body: options.body ? JSON.parse(options.body) : undefined }); return response(url, options); } });
    services.push(service); return service;
  };
  t.after(() => {
    services.forEach((service) => service.shutdown());
    assert(path.relative(parent, dataDir).startsWith('case-'));
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  return { dataDir, requests, events, open, safeStorage, respond: (fn) => { response = fn; } };
}
const ask = (service, text = '解释链表') => service.ask({ text, attachmentIds: [] });

test('桌宠主动气泡默认启用，可关闭并在重启后保留，拒绝非布尔配置', (t) => {
  const f = fixture(t), service = f.open();
  assert.equal(service.getSettings().petBubblesEnabled, true);
  assert.throws(() => service.saveSettings({ petBubblesEnabled: 'false' }), /气泡选项/);
  service.saveSettings({ petBubblesEnabled: false });
  assert.equal(f.open().getSettings().petBubblesEnabled, false);
  assert.equal(service.getSettings().petVisible, true);
  assert.equal(service.getHistory().length, 0);
});

test('自动适配区分模型真实档位，未知模型不猜测；旧手动配置可保留', () => {
  const { resolve } = require('../desktop/ui/model-capabilities.js');
  const auto = (model) => resolve({ type: 'compatible', model, capabilityMode: 'auto' });
  assert.deepEqual(auto('deepseek-flash').values, ['default', 'off', 'low', 'high', 'max']);
  assert.deepEqual(auto('openai/gpt-5').values, ['default', 'minimal', 'low', 'medium', 'high']);
  assert.deepEqual(auto('gpt-5.1').values, ['default', 'off', 'low', 'medium', 'high']);
  assert.deepEqual(auto('gpt-5.4-2026-03-05').values, ['default', 'off', 'low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(auto('gpt-5.4-pro').values, ['default']);
  assert.deepEqual(auto('unknown-reasoner').values, ['default']);
  assert.deepEqual(auto('agnes-2.5-flash').values, ['default', 'off', 'on']);
  assert.equal(resolve({ type: 'compatible', model: 'old-custom', reasoningAdapter: 'reasoning_effort' }).mode, 'manual');
  assert.throws(() => connection('compatible', { baseUrl: 'http://localhost:1234/v1', model: 'my-model', capabilityMode: 'manual', reasoningAdapter: 'deepseek', manualReasoningLevels: ['medium'] }), /手动思考档位/);
});

test('接口元数据优先且严格绑定地址与模型，保存时仅保留能力字段', async (t) => {
  const { resolve, fromModelRecord } = require('../desktop/ui/model-capabilities.js');
  const f = fixture(t), service = f.open();
  const local = { ...connection('compatible', { id: 'metadata', baseUrl: 'http://localhost:1234/v1', model: 'provider/small', requiresKey: false }), capabilityMode: 'auto' };
  f.respond(async () => Response.json({ data: [{ id: local.model, effort: { supported_levels: ['low', 'high'] }, input_modalities: ['text', 'image'], context_window: 65536, max_output_tokens: 8192, instructions: 'UNTRUSTED_METADATA_MARKER' }] }));
  const discovery = await service.probeConnection(local);
  assert.deepEqual(discovery.models, [local.model]);
  assert(!JSON.stringify(discovery).includes('UNTRUSTED_METADATA_MARKER'));
  const modelMetadata = discovery.metadata[0];
  const saved = service.saveSettings({ connection: { ...local, modelMetadata, reasoning: 'high' } });
  assert.deepEqual(saved.connection.capabilities.values, ['default', 'low', 'high']);
  assert.equal(saved.connection.capabilities.source, 'metadata');
  assert.equal(saved.connection.capabilities.contextWindow, 65536);
  assert.throws(() => service.saveSettings({ reasoning: 'medium' }), /不支持/);
  assert.deepEqual(resolve({ ...local, baseUrl: 'http://localhost:1235/v1', modelMetadata }).values, ['default']);
  assert.deepEqual(resolve({ ...local, model: 'other', modelMetadata }).values, ['default']);
  assert.equal(f.open().getSettings().connection.reasoning, 'high');
  const deepseekMetadata = fromModelRecord({ id: 'deepseek-flash', effort: { supported_levels: ['low', 'high'] } }, 'https://api.deepseek.com');
  assert.deepEqual(resolve({ ...connection('deepseek'), modelMetadata: deepseekMetadata }).values, ['default', 'off', 'low', 'high']);
  assert.throws(() => normalizeConnection({ ...local, modelMetadata, maxTokens: 8193 }), /输出上限/);
});

test('回答中可切换下次提问的思考强度，当前请求保持原档位且历史和密钥保留', async (t) => {
  const f = fixture(t), service = f.open();
  service.saveSettings({ connection: { ...connection('deepseek'), apiKey: 'isolated-key', reasoning: 'high' } });
  let finish, started;
  const reached = new Promise(resolve => { started = resolve; });
  f.respond(async () => { started(); await new Promise(resolve => { finish = resolve; }); return answer(); });
  const current = ask(service);
  await reached;
  assert.equal(service.getSettings().busy, true);
  assert.equal(service.saveSettings({ reasoning: 'low' }).connection.reasoning, 'low');
  assert.equal(f.requests[0].body.reasoning_effort, 'high');
  assert.throws(() => service.saveSettings({ activeConnectionId: 'agnes' }), /回答结束/);
  assert.throws(() => service.saveSettings({ reasoning: 'medium' }), /不支持/);
  finish();
  assert.equal((await current).ok, true);
  f.respond(async () => answer());
  assert.equal((await ask(service)).ok, true);
  assert.equal(f.requests[1].body.reasoning_effort, 'low');
  assert.equal(f.requests[1].headers.Authorization, 'Bearer isolated-key');
  assert.equal(service.getHistory().length, 4);
  assert.equal(f.open().getSettings().connection.reasoning, 'low');
});

test('接口地址标准化支持完整 endpoint 与本机服务，拒绝明文远程地址和 URL 内密钥', () => {
  assert.equal(baseUrl('https://api.deepseek.com/'), 'https://api.deepseek.com');
  assert.equal(baseUrl('https://api.example.com/v1/chat/completions/'), 'https://api.example.com/v1');
  assert.equal(baseUrl('http://localhost:11434/v1'), 'http://localhost:11434/v1');
  assert.equal(baseUrl('http://[::1]:11434/v1'), 'http://[::1]:11434/v1');
  for (const url of ['file:///C:/Windows', 'http://api.example.com/v1', 'https://token@api.example.com', 'https://api.example.com?key=hidden', 'https://api.example.com/#token']) assert.throws(() => baseUrl(url));
  assert.throws(() => connection('deepseek', { reasoning: 'medium' }), /不支持/);
  assert.throws(() => connection('compatible', { baseUrl: 'http://localhost:1234/v1', model: 'my-model', maxTokens: 10000001 }), /输出上限/);
});

test('DeepSeek 每个思考档位实际转成官方参数，不混入 Agnes 或采样参数', async () => {
  for (const reasoning of ['default', 'off', 'low', 'high', 'max']) {
    let observed;
    await complete({ key: 'deepseek-test-token', connection: connection('deepseek', { reasoning }), messages: [{ role: 'user', content: '问题' }],
      fetchImpl: async (url, options) => { observed = { url, options, body: JSON.parse(options.body) }; return answer(); } });
    assert.equal(observed.url, 'https://api.deepseek.com/chat/completions');
    assert.equal(observed.options.redirect, 'error');
    assert.equal(observed.body.model, 'deepseek-flash');
    assert(!Object.hasOwn(observed.body, 'chat_template_kwargs'));
    assert(!Object.hasOwn(observed.body, 'temperature'));
    assert(!Object.hasOwn(observed.body, 'max_tokens'), '不把 4096 的小预算强加给深度思考');
    if (reasoning === 'default') { assert(!Object.hasOwn(observed.body, 'thinking')); assert(!Object.hasOwn(observed.body, 'reasoning_effort')); }
    else if (reasoning === 'off') { assert.deepEqual(observed.body.thinking, { type: 'disabled' }); assert(!Object.hasOwn(observed.body, 'reasoning_effort')); }
    else { assert.deepEqual(observed.body.thinking, { type: 'enabled' }); assert.equal(observed.body.reasoning_effort, reasoning); }
  }
});

test('自定义服务的标准 reasoning_effort 与 enable_thinking 适配互不污染，支持无 Key 本机模型', async () => {
  for (const adapter of ['reasoning_effort', 'enable_thinking', 'none']) {
    let observed;
    await complete({ key: '', connection: connection('compatible', { baseUrl: 'http://127.0.0.1:1234/v1/chat/completions', model: 'org/my-model:latest',
      requiresKey: false, reasoningAdapter: adapter, reasoning: adapter === 'reasoning_effort' ? 'medium' : adapter === 'enable_thinking' ? 'on' : 'default' }), messages: [],
      fetchImpl: async (url, options) => { observed = { url, headers: options.headers, body: JSON.parse(options.body) }; return answer(); } });
    assert.equal(observed.url, 'http://127.0.0.1:1234/v1/chat/completions');
    assert(!Object.hasOwn(observed.headers, 'Authorization'));
    if (adapter === 'reasoning_effort') { assert.equal(observed.body.reasoning_effort, 'medium'); assert(!Object.hasOwn(observed.body, 'chat_template_kwargs')); }
    if (adapter === 'enable_thinking') { assert.deepEqual(observed.body.chat_template_kwargs, { enable_thinking: true }); assert(!Object.hasOwn(observed.body, 'reasoning_effort')); }
    if (adapter === 'none') { assert(!Object.hasOwn(observed.body, 'reasoning_effort')); assert(!Object.hasOwn(observed.body, 'chat_template_kwargs')); }
  }
});

test('旧 Agnes 密钥和模型迁移保留，默认名变 cuin；DeepSeek 不会复用 Agnes 密钥', async (t) => {
  const f = fixture(t);
  const directory = path.join(f.dataDir, 'assistant');
  fs.mkdirSync(directory);
  const original = { assistantName: 'Agnes', model: 'agnes-3.0-flash', encryptedKey: f.safeStorage.encryptString('old-agnes-secret').toString('base64'), panelWidth: 570 };
  fs.writeFileSync(path.join(directory, 'settings.json'), JSON.stringify(original));
  const service = f.open();
  assert.equal(service.getSettings().assistantName, 'cuin');
  assert.equal(service.getSettings().model, 'agnes-3.0-flash');
  assert.equal(service.getSettings().panelWidth, 570);
  service.saveSettings({ activeConnectionId: 'deepseek' });
  assert.equal(service.getSettings().configured, false);
  await assert.rejects(ask(service), /API Key/);
  assert.equal(f.requests.length, 0);
  service.saveSettings({ connection: { ...service.getSettings().connection, apiKey: 'new-deepseek-secret', reasoning: 'max' } });
  assert.equal((await ask(service)).ok, true);
  assert.equal(f.requests[0].url, 'https://api.deepseek.com/chat/completions');
  assert.equal(f.requests[0].headers.Authorization, 'Bearer new-deepseek-secret');
  assert.equal(f.requests[0].body.reasoning_effort, 'max');
  service.saveSettings({ activeConnectionId: 'agnes' });
  await ask(service);
  assert.equal(f.requests[1].headers.Authorization, 'Bearer old-agnes-secret');
  assert.equal(f.requests[1].body.model, 'agnes-3.0-flash');
  assert.deepEqual(f.requests[1].body.chat_template_kwargs, { enable_thinking: false });
  const disk = fs.readFileSync(path.join(directory, 'settings.json'), 'utf8');
  assert(!disk.includes('old-agnes-secret') && !disk.includes('new-deepseek-secret'));
  assert(!JSON.stringify(service.getSettings()).includes('encryptedKey'));
  const again = f.open();
  assert.equal(again.getSettings().assistantName, 'cuin');
  again.saveSettings({ activeConnectionId: 'deepseek' });
  assert.equal(again.getSettings().connection.reasoning, 'max');
  assert.equal(again.getSettings().configured, true);
});

test('修改接口地址后旧密钥不会被发送；连接测试只用当前地址绑定的密钥', async (t) => {
  const f = fixture(t), service = f.open();
  service.saveSettings({ apiKey: 'original-secret' });
  const original = service.getSettings().connection;
  await assert.rejects(service.probeConnection({ ...original, baseUrl: 'https://other.example.com/v1' }), /不会从其他连接/);
  assert.equal(f.requests.length, 0);
  service.saveSettings({ connection: { ...original, baseUrl: 'https://other.example.com/v1' } });
  assert.equal(service.getSettings().configured, false);
  await assert.rejects(ask(service), /API Key/);
  assert.equal(f.requests.length, 0);
  const local = connection('compatible', { id: 'local', label: '本机测试', baseUrl: 'http://localhost:1234/v1', model: 'my-local-model', requiresKey: false });
  service.saveSettings({ connection: local });
  assert.equal(service.getSettings().configured, true);
  await ask(service);
  assert(!Object.hasOwn(f.requests[0].headers, 'Authorization'));
  f.respond(async () => Response.json({ data: [{ id: 'model-a' }, { id: 'model-a' }, { id: 'model-b' }] }));
  const result = await service.probeConnection({ ...local, model: '' });
  assert.deepEqual(result.models, ['model-a', 'model-b']);
  assert.equal(f.requests[1].url, 'http://localhost:1234/v1/models');
  assert.equal(f.requests[1].redirect, 'error');
});

test('思考流只发状态，原始 reasoning_content 不进入回答、界面事件或历史', async (t) => {
  const f = fixture(t), service = f.open();
  service.saveSettings({ connection: { ...connection('deepseek'), apiKey: 'deepseek-test-token' } });
  f.respond(async () => new Response('data: {"choices":[{"delta":{"reasoning_content":"PRIVATE_THOUGHT_MARKER"}}]}\n\ndata: {"choices":[{"delta":{"reasoning_content":"more private text"}}]}\n\ndata: {"choices":[{"delta":{"content":"答案是 42。"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } }));
  const result = await ask(service);
  assert.equal(result.text, '答案是 42。');
  assert.equal(f.events.filter((event) => event.type === 'thinking').length, 1);
  assert(!JSON.stringify(f.events).includes('PRIVATE_THOUGHT_MARKER'));
  assert(!JSON.stringify(service.getHistory()).includes('PRIVATE_THOUGHT_MARKER'));
  const id = service.getConversations().activeId;
  assert(!fs.readFileSync(path.join(f.dataDir, 'assistant/conversations', `${id}.json`), 'utf8').includes('PRIVATE_THOUGHT_MARKER'));
});

test('模型出错不自动回退服务商，文字模型拒绝当前图片且保留草稿与历史', async (t) => {
  const f = fixture(t), service = f.open();
  service.saveSettings({ connection: { ...connection('deepseek', { model: 'deepseek-v4-pro', vision: false }), apiKey: 'deepseek-test-token' } });
  const image = service.addImage({ buffer: Buffer.from('image'), name: 'fixture.png' });
  await assert.rejects(service.ask({ text: '看图', attachmentIds: [image.id] }), /未启用图片能力/);
  assert.equal(f.requests.length, 0);
  f.respond(async () => new Response('', { status: 503 }));
  assert.equal((await ask(service)).ok, false);
  assert.equal(f.requests.length, 1);
  assert.equal(service.getSettings().activeConnectionId, 'deepseek');
  assert.equal(service.getHistory().length, 0);
  service.saveSettings({ connection: { ...service.getSettings().connection, vision: true } });
  f.respond(async () => answer());
  assert.equal((await service.ask({ text: '仍可发送原图片', attachmentIds: [image.id] })).ok, true);
});

test('非流式截断、过滤及仅思考无正文不会误报成功', async () => {
  await assert.rejects(readCompletion(Response.json({ choices: [{ message: { content: '半句' }, finish_reason: 'length' }] })), /输出上限/);
  await assert.rejects(readCompletion(Response.json({ choices: [{ message: { content: '半句' }, finish_reason: 'content_filter' }] })), /未正常完成/);
  await assert.rejects(readCompletion(Response.json({ choices: [{ message: { reasoning_content: 'private', content: '' }, finish_reason: 'stop' }] })), /正文/);
});

test('单模型测试只对该模型发一次最小请求，密钥缺失与不存在模型有明确错误', async (t) => {
  const f = fixture(t), service = f.open();
  service.saveSettings({ connection: { id: 'probe-provider', label: '本机课堂', type: 'compatible', baseUrl: 'http://localhost:12345/v1', model: 'classroom', requiresKey: false } });
  const cfg = service.getSettings();
  const modelId = cfg.connections.find(item => item.model === 'classroom').id;
  assert.equal((await service.testModel({ id: modelId })).ok, true);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].body.model, 'classroom');
  assert.equal(f.requests[0].body.max_tokens, 1);
  assert.equal(f.requests[0].url, 'http://localhost:12345/v1/chat/completions');
  await assert.rejects(service.testModel({ id: 'missing' }), /不存在/);
  await assert.rejects(service.testModel(null), /参数无效/);
  const providerId = cfg.connections.find(item => item.model === 'classroom').providerId;
  service.saveSettings({ provider: { ...cfg.providers.find(item => item.id === providerId), requiresKey: true } });
  await assert.rejects(service.testModel({ id: modelId }), /API Key/);
  assert.equal(f.requests.length, 1);
  f.respond(async () => new Response('', { status: 404 }));
  await assert.rejects(service.testModel({ id: modelId }), /404|模型|接口/);
});

test('Responses 格式：/responses 请求构造、图片转换、思考档位与增量流解析', async () => {
  const sse = (events) => new Response(events.map((item) => `data: ${JSON.stringify(item)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  const calls = [];
  let usage;
  const connection = { ...normalizeConnection({ type: 'compatible', id: 'fmt', label: '格式测试', baseUrl: 'http://localhost:9/v1', model: 'demo',
    reasoningAdapter: 'reasoning_effort', reasoning: 'high', maxTokens: 512, timeoutSeconds: 60 }), apiFormat: 'responses' };
  const messages = [{ role: 'user', content: [{ type: 'text', text: '看图' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } }] }];
  const text = await complete({ connection, messages,
    fetchImpl: async (url, options) => { calls.push({ url, options }); return sse([
      { type: 'response.reasoning_summary_text.delta', delta: '思考' },
      { type: 'response.output_text.delta', delta: '回答' },
      { type: 'response.completed', response: { status: 'completed', usage: { input_tokens: 12, output_tokens: 8 } } }]); },
    onUsage: (value) => { usage = value; } });
  assert.equal(text, '回答');
  assert.equal(calls[0].url, 'http://localhost:9/v1/responses');
  const body = JSON.parse(calls[0].options.body);
  assert(typeof body.instructions === 'string' && body.instructions.length > 0);
  assert.equal(body.max_output_tokens, 512);
  assert.deepEqual(body.reasoning, { effort: 'high' });
  assert.equal(body.input[0].content.find((part) => part.type === 'input_image').image_url, 'data:image/png;base64,QUJD');
  assert.deepEqual(usage, { input_tokens: 12, output_tokens: 8 });
});

test('Anthropic Messages 格式：x-api-key 头、思考预算、流式事件与用量合并', async () => {
  const sse = (events) => new Response(events.map((item) => `data: ${JSON.stringify(item)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  const calls = [];
  let usage;
  const connection = { ...normalizeConnection({ type: 'compatible', id: 'fmt', label: '格式测试', baseUrl: 'http://localhost:9/v1', model: 'claude-demo',
    reasoningAdapter: 'mapping', capabilityMode: 'manual', manualReasoningLevels: ['high'], reasoningMap: { high: { budget_tokens: 2048 } },
    reasoning: 'high', maxTokens: 1024, timeoutSeconds: 60 }), apiFormat: 'anthropic-messages' };
  const messages = [{ role: 'user', content: [{ type: 'text', text: '看图' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } }] }];
  const text = await complete({ key: 'anthropic-key', connection, messages,
    fetchImpl: async (url, options) => { calls.push({ url, options }); return sse([
      { type: 'message_start', message: { usage: { input_tokens: 15 } } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: '回答正文' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 9 } },
      { type: 'message_stop' }]); },
    onUsage: (value) => { usage = value; } });
  assert.equal(text, '回答正文');
  assert.equal(calls[0].url, 'http://localhost:9/v1/messages');
  assert.equal(calls[0].options.headers['x-api-key'], 'anthropic-key');
  assert.equal(calls[0].options.headers['anthropic-version'], '2023-06-01');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.max_tokens, 2048 + 4096);
  assert.deepEqual(body.thinking, { type: 'enabled', budget_tokens: 2048 });
  const image = body.messages[0].content.find((part) => part.type === 'image');
  assert.deepEqual(image.source, { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' });
  assert.deepEqual(usage, { input_tokens: 15, output_tokens: 9 });
});

test('两种新格式的非流式响应与长度上限错误分支', async () => {
  const responses = { output: [{ content: [{ type: 'output_text', text: '非流式回答' }] }], usage: { input_tokens: 3, output_tokens: 4 }, status: 'completed' };
  assert.equal(await complete({ connection: { ...normalizeConnection({ type: 'compatible', id: 'fmt', label: 'R', baseUrl: 'http://localhost:9/v1', model: 'd', timeoutSeconds: 60 }), apiFormat: 'responses' },
    messages: [{ role: 'user', content: '你好' }], fetchImpl: async () => Response.json(responses) }), '非流式回答');
  assert.equal(await complete({ connection: { ...normalizeConnection({ type: 'compatible', id: 'fmt', label: 'A', baseUrl: 'http://localhost:9/v1', model: 'd', timeoutSeconds: 60 }), apiFormat: 'anthropic-messages' },
    messages: [{ role: 'user', content: '你好' }], fetchImpl: async () => Response.json({ content: [{ type: 'text', text: '非流式正文' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 6 } }) }), '非流式正文');
  const stream = (events) => new Response(events.map((item) => `data: ${JSON.stringify(item)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  await assert.rejects(complete({ connection: { ...normalizeConnection({ type: 'compatible', id: 'fmt', label: 'A', baseUrl: 'http://localhost:9/v1', model: 'd', timeoutSeconds: 60 }), apiFormat: 'anthropic-messages' },
    messages: [{ role: 'user', content: '你好' }], fetchImpl: async () => stream([
      { type: 'content_block_delta', delta: { type: 'text_delta', text: '半句' } },
      { type: 'message_delta', delta: { stop_reason: 'max_tokens' }, usage: { output_tokens: 9 } },
      { type: 'message_stop' }]) }), /长度上限/);
  await assert.rejects(complete({ connection: { ...normalizeConnection({ type: 'compatible', id: 'fmt', label: 'R', baseUrl: 'http://localhost:9/v1', model: 'd', timeoutSeconds: 60 }), apiFormat: 'responses' },
    messages: [{ role: 'user', content: '你好' }], fetchImpl: async () => stream([
      { type: 'response.output_text.delta', delta: '半句' },
      { type: 'response.completed', response: { status: 'incomplete' } }]) }), /长度上限/);
});

test('供应商可指定新 API 格式，聊天与单模型测试走对应端点', async (t) => {
  const f = fixture(t), service = f.open();
  service.saveSettings({ provider: { id: 'resp', type: 'compatible', label: 'R 服务', baseUrl: 'http://localhost:12345/v1', requiresKey: false, apiFormat: 'responses', enabled: true } });
  service.saveSettings({ connection: { id: 'resp-conn', providerId: 'resp', type: 'compatible', label: 'R 连接', baseUrl: 'http://localhost:12345/v1',
    model: 'r-model', requiresKey: false, vision: false, maxTokens: 0, timeoutSeconds: 60, reasoningAdapter: 'none', reasoning: 'default', capabilityMode: 'auto' } });
  f.respond(async () => Response.json({ output: [{ content: [{ type: 'output_text', text: '回答。' }] }], status: 'completed' }));
  const result = await ask(service, '测一下');
  assert.equal(result.ok, true);
  assert.equal(result.text, '回答。');
  assert.equal(f.requests[0].url, 'http://localhost:12345/v1/responses');
  assert.equal(f.requests[0].body.model, 'r-model');
  const id = service.getSettings().connections.find((item) => item.model === 'r-model').id;
  assert.equal((await service.testModel({ id })).ok, true);
  assert.equal(f.requests[1].url, 'http://localhost:12345/v1/responses');
  assert.throws(() => service.saveSettings({ provider: { id: 'resp', type: 'compatible', label: 'R', baseUrl: 'http://localhost:12345/v1', apiFormat: 'grpc' } }), /API 格式无效/);
});
