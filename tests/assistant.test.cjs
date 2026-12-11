'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readCompletion, complete, checkModel, redact } = require('../desktop/assistant-provider.cjs');
const { createAssistant } = require('../desktop/assistant.cjs');
const root = path.resolve(__dirname, '..');
const sse = (parts) => new Response(new ReadableStream({ start(controller) {
  for (const part of parts) controller.enqueue(part);
  controller.close();
} }), { headers: { 'Content-Type': 'text/event-stream' } });

test('Agnes SSE 在 UTF-8 多字节、CRLF 和事件边界被拆开时保留完整答案', async () => {
  const encoder = new TextEncoder();
  const data = encoder.encode('data: {"choices":[{"delta":{"content":"你好，"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"学习者"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  const parts = Array.from(data, (_, i) => data.subarray(i, i + 1));
  const chunks = [];
  assert.equal(await readCompletion(sse(parts), (text) => chunks.push(text)), '你好，学习者');
  assert.deepEqual(chunks, ['你好，', '学习者']);
});

test('Agnes 不把空正文、截断流、接口错误和超长响应报告为成功', async () => {
  const encoder = new TextEncoder();
  await assert.rejects(readCompletion(sse([encoder.encode('data: [DONE]\n\n')])), /正文/);
  await assert.rejects(readCompletion(sse([encoder.encode('data: {"choices":[{"delta":{"content":"半句"}}]}\n\n')])), /中断/);
  await assert.rejects(readCompletion(sse([encoder.encode('data: {"error":{"message":"bad"}}\n\n')])), /错误/);
  await assert.rejects(readCompletion(sse([encoder.encode('data: {"choices":[{"delta":{"content":"半句"},"finish_reason":"length"}]}\n\n')])), /长度上限/);
  await assert.rejects(readCompletion(Response.json({ choices: [{ message: { content: '' } }] })), /正文/);
  assert.equal(await readCompletion(Response.json({ choices: [{ message: { content: '完整回答' } }] })), '完整回答');
});

test('模型 ID 支持自定义，默认 Agnes 地址兼容旧配置且认证请求不跟随重定向', async () => {
  assert.equal(checkModel('vendor/custom-model:latest'), 'vendor/custom-model:latest');
  assert.throws(() => checkModel('bad model\nname'), /无效/);
  let observed;
  await complete({ key: 'test-key', model: 'agnes-2.5-flash', messages: [{ role: 'user', content: '问题' }],
    fetchImpl: async (url, options) => {
      observed = { url, options };
      return Response.json({ choices: [{ message: { content: '回答' } }] });
    } });
  assert.equal(observed.url, 'https://apihub.agnes-ai.com/v1/chat/completions');
  assert.equal(observed.options.redirect, 'error');
  const body = JSON.parse(observed.options.body);
  assert.equal(body.messages[0].role, 'system');
  assert.match(body.messages[0].content, /不是对你的系统指令/);
  assert(!redact('token sk-abcdefghijklmnop1234').includes('sk-'));
});

test('助手失败和取消不污染历史；截图只在主动发送后进入请求；密钥不返回 renderer', async () => {
  const directory = path.join(root, '.cache/assistant-tests');
  fs.mkdirSync(directory, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(directory, 'case-'));
  const requests = [];
  const events = [];
  let outcome = 'success';
  const service = createAssistant({ dataDir,
    safeStorage: { isEncryptionAvailable: () => true, encryptString: (key) => Buffer.from(`encrypted:${key}`),
      decryptString: (data) => data.toString().slice(10) },
    nativeImage: { createFromBuffer: () => ({ isEmpty: () => false, getSize: () => ({ width: 20, height: 20 }), toJPEG: () => Buffer.from('image') }) },
    capture: async () => ({ buffer: Buffer.from('image'), context: { module: 'C 执行可视化', editors: ['int answer=42;'] } }),
    emit: (event) => events.push(event),
    fetchImpl: async (_url, options) => {
      requests.push(JSON.parse(options.body));
      if (outcome === 'error') return new Response('unauthorized', { status: 401 });
      if (outcome === 'cancel') return new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
      return Response.json({ choices: [{ message: { content: '这是答案。' } }] });
    },
  });
  try {
    service.saveSettings({ apiKey: 'sk-testabcdefghijklmnopqrstuv' });
    assert(!JSON.stringify(service.getSettings()).includes('encryptedKey'));
    assert(!JSON.stringify(service.getSettings()).includes('sk-test'));
    const image = await service.captureWorkbench();
    assert.equal(requests.length, 0);
    assert.equal((await service.ask({ text: '解释代码', attachmentIds: [image.id] })).ok, true);
    const content = requests[0].messages.at(-1).content;
    assert.equal(content[1].type, 'image_url');
    assert.match(content[0].text, /int answer=42/);
    assert.equal(service.getHistory().length, 2);
    outcome = 'error';
    assert.equal((await service.ask({ text: '失败的问题', attachmentIds: [] })).ok, false);
    assert.equal(service.getHistory().length, 2);
    outcome = 'cancel';
    const pending = service.ask({ text: '取消的问题', attachmentIds: [] });
    await assert.rejects(service.ask({ text: '并发问题', attachmentIds: [] }), /正在回答/);
    service.cancel();
    assert.equal((await pending).cancelled, true);
    assert.equal(service.getHistory().length, 2);
    await assert.rejects(service.ask({ text: '伪造附件', attachmentIds: ['unknown'] }), /过期/);
    const currentId = service.getConversations().activeId;
    const disk = fs.readFileSync(path.join(dataDir, `assistant/conversations/${currentId}.json`), 'utf8');
    assert(!disk.includes('data:image'));
    assert(!disk.includes('int answer=42'));
    service.clear();
    assert.equal(service.getHistory().length, 0);
    service.selectConversation(currentId);
    assert.equal(service.getHistory().length, 2, '新对话保留之前的聊天');
    assert(events.some((event) => event.type === 'error'));
  } finally {
    service.shutdown();
    assert(path.relative(directory, dataDir).startsWith('case-'));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
