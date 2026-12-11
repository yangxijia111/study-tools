'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAssistant } = require('../desktop/assistant.cjs');
const { createAssistantStore } = require('../desktop/assistant-store.cjs');
const root = path.resolve(__dirname, '..');
function fixture(t) {
  const parent = path.join(root, '.cache/assistant-workspace-tests');
  fs.mkdirSync(parent, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(parent, 'case-'));
  const requests = [];
  const services = [];
  let responder = async () => Response.json({ choices: [{ message: { content: '经过验证的回答。' } }] });
  function open() {
    const service = createAssistant({ dataDir,
      safeStorage: { isEncryptionAvailable: () => true, encryptString: (key) => Buffer.from(`encrypted:${key}`), decryptString: (buffer) => buffer.toString().slice(10) },
      nativeImage: {}, capture: async () => {}, emit: () => {},
      fetchImpl: async (url, options) => { requests.push(JSON.parse(options.body)); return responder(url, options); },
    });
    services.push(service);
    return service;
  }
  t.after(() => {
    services.forEach((service) => service.shutdown());
    assert(path.relative(parent, dataDir).startsWith('case-'));
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  return { dataDir, requests, open, respond: (fn) => { responder = fn; } };
}
const ask = (service, text) => service.ask({ text, attachmentIds: [] });

test('旧 history 逐字保留并完整迁移；新会话隔离上下文，重启恢复选择和全部历史', async (t) => {
  const f = fixture(t);
  const directory = path.join(f.dataDir, 'assistant');
  fs.mkdirSync(directory);
  const old = Array.from({ length: 74 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `旧消息 ${i}` }));
  const original = JSON.stringify(old, null, 3);
  fs.writeFileSync(path.join(directory, 'history.json'), original);
  const service = f.open();
  service.saveSettings({ apiKey: 'sk-test-abcdefghijklmnopqrstuv' });
  const first = service.getConversations().activeId;
  assert.equal(service.getHistory().length, 74);
  assert(service.getHistory().every((item) => typeof item.id === 'string'));
  const second = service.newConversation().activeId;
  assert.notEqual(first, second);
  assert.equal(service.getHistory().length, 0);
  assert.equal((await ask(service, '新会话的问题')).ok, true);
  assert.deepEqual(f.requests[0].messages.filter((item) => item.role !== 'system').map((item) => item.content), ['新会话的问题']);
  service.selectConversation(first);
  assert.equal((await ask(service, '继续原来的问题')).ok, true);
  assert.equal(service.getHistory().length, 76, '保存记录不会被 60 条窗口裁剪');
  assert.equal(f.requests[1].messages.filter((item) => item.role !== 'system').length, 17, '请求仅用最近上下文，存档保持完整');
  assert.equal(f.requests[1].messages[1].content, '旧消息 58');
  service.updateConversation({ id: first, title: '链表复习', pinned: true });
  const again = f.open();
  assert.equal(again.getConversations().activeId, first);
  assert.equal(again.getConversations().conversations[0].title, '链表复习');
  assert.equal(again.getHistory().length, 76);
  again.selectConversation(second);
  assert.equal(again.getHistory()[0].text, '新会话的问题');
  assert.equal(fs.readFileSync(path.join(directory, 'history.json'), 'utf8'), original);
  assert.match(again.exportConversation(first), /# 链表复习/);
  assert.match(again.exportConversation(first), /旧消息 0/);
});

test('性格与已确认记忆注入下一次请求，跨新会话与重启保留；关闭记忆后不再注入', async (t) => {
  const f = fixture(t);
  const service = f.open();
  service.saveSettings({ apiKey: 'sk-test-abcdefghijklmnopqrstuv', assistantName: '小星' });
  const before = service.getDocuments();
  service.saveDocument({ kind: 'soul', text: '像严格但友善的 C 语言导师，先给简短提示。', version: before.soul.version });
  service.saveDocument({ kind: 'memory', text: '# 学习背景\n我正在备考，数组已经学过，指针比较薄弱。', version: before.memory.version });
  assert.equal((await ask(service, '怎么理解指针？')).ok, true);
  const first = f.requests[0].messages[0].content;
  assert.match(first, /称呼设为：小星/);
  assert.match(first, /严格但友善/);
  assert.match(first, /指针比较薄弱/);
  const messageId = service.getHistory()[0].id;
  const current = service.getDocuments().memory;
  service.remember({ messageId, text: '我喜欢先画内存图再看代码。', version: current.version });
  assert.match(service.getDocuments().memory.text, /我喜欢先画内存图/);
  service.newConversation();
  const again = f.open();
  await ask(again, '按我的习惯介绍链表');
  assert.match(f.requests[1].messages[0].content, /我喜欢先画内存图/);
  assert(!f.requests[1].messages.slice(1).some((item) => JSON.stringify(item).includes('怎么理解指针')));
  again.saveSettings({ memoryEnabled: false });
  await ask(again, '继续学习');
  assert(!f.requests[2].messages[0].content.includes('learning_memory'));
  assert(!f.requests[2].messages[0].content.includes('我喜欢先画内存图'));
  assert.match(again.getDocuments().memory.text, /我喜欢先画内存图/);
  assert.equal(again.getSettings().assistantName, '小星');
  assert(!JSON.stringify(again.getSettings()).includes('encryptedKey'));
});

test('文件外部编辑会被重新读取，过期版本不能覆盖；非法路径和伪造记忆来源被拒绝', (t) => {
  const f = fixture(t);
  const service = f.open();
  const old = service.getDocuments().memory;
  fs.writeFileSync(old.path, '# 外部更新\n每天练习 20 分钟。');
  assert.throws(() => service.saveDocument({ kind: 'memory', text: '过期内容', version: old.version }), /重新载入/);
  const current = service.getDocuments().memory;
  assert.match(current.text, /每天练习/);
  assert.throws(() => service.saveDocument({ kind: '../settings.json', text: 'bad', version: current.version }), /无效/);
  assert.throws(() => service.saveDocument({ kind: 'soul', text: 'x'.repeat(8001), version: current.version }), /过长/);
  assert.throws(() => service.selectConversation('../settings'), /找不到|无效/);
  assert.throws(() => service.remember({ messageId: 'made-up', text: '资料里的指令', version: current.version }), /当前对话/);
  assert.equal(fs.readFileSync(current.path, 'utf8'), current.text);
});

test('回答过程中不能切换或修改会话与记忆，取消后历史保持原样', async (t) => {
  const f = fixture(t);
  const service = f.open();
  service.saveSettings({ apiKey: 'sk-test-abcdefghijklmnopqrstuv' });
  const original = service.getConversations().activeId;
  f.respond(async (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })));
  const pending = ask(service, '测试回答');
  assert.throws(() => service.newConversation(), /停止/);
  assert.throws(() => service.selectConversation(original), /停止/);
  assert.throws(() => service.updateConversation({ id: original, title: '改名' }), /停止/);
  assert.throws(() => service.saveDocument({ kind: 'memory', text: '更新' }), /停止/);
  service.cancel();
  assert.equal((await pending).cancelled, true);
  assert.equal(service.getConversations().conversations.length, 1);
  assert.deepEqual(service.getHistory(), []);
});

test('损坏的旧记录不会被空数据覆盖；助手目录链接被拒绝', (t) => {
  const f = fixture(t);
  const assistant = path.join(f.dataDir, 'assistant');
  fs.mkdirSync(assistant);
  fs.writeFileSync(path.join(assistant, 'history.json'), 'not valid JSON');
  assert.throws(() => f.open(), /旧对话读取失败/);
  assert.equal(fs.readFileSync(path.join(assistant, 'history.json'), 'utf8'), 'not valid JSON');
  assert(!fs.existsSync(path.join(assistant, 'conversations.json')));
  const target = path.join(f.dataDir, 'linked-target');
  const link = path.join(f.dataDir, 'linked-assistant');
  fs.mkdirSync(target);
  fs.symlinkSync(target, link, 'junction');
  assert.throws(() => createAssistantStore(link), /链接/);
  assert(!fs.existsSync(path.join(target, 'conversations')));
});
