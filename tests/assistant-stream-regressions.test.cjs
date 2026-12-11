'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readCompletion } = require('../desktop/assistant-provider.cjs');
const encode = (text) => new TextEncoder().encode(text);
const response = (parts) => ({
  headers: new Headers({ 'content-type': 'text/event-stream' }),
  body: (async function* () { yield* parts; })(),
});
const bytewise = (text) => Array.from(encode(text), (byte) => Uint8Array.of(byte));
const chat = (text, ending = '\n') =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] })}${ending}${ending}`;

test('SSE preserves UTF-8 and split CRLF across single-byte chunks', async () => {
  const parts = bytewise(chat('你好，学习者', '\r\n') + 'data: [DONE]\r\n\r\n');
  const deltas = [];
  assert.equal(await readCompletion(response(parts), (value) => deltas.push(value)), '你好，学习者');
  assert.deepEqual(deltas, ['你好，学习者']);
});
test('SSE accepts CR line endings, comments and multiline data', async () => {
  const data = ':comment\revent: message\rdata: {"choices":\rdata: [{"message":{"content":"ok"},"finish_reason":"stop"}]}\r\r';
  assert.equal(await readCompletion(response(bytewise(data))), 'ok');
});
test('SSE preserves Responses and Anthropic completion and usage events', async () => {
  const responses = 'data: {"type":"response.output_text.delta","delta":"响应"}\n\n' +
    'data: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":2}}}\n\n';
  const usage = [];
  assert.equal(await readCompletion(response(bytewise(responses)), undefined, undefined, (value) => usage.push(value), 'responses'), '响应');
  assert.deepEqual(usage, [{ input_tokens: 2 }]);
  const anthropic = 'data: {"type":"message_start","message":{"usage":{"input_tokens":3}}}\n\n' +
    'data: {"type":"content_block_delta","delta":{"text":"消息"}}\n\n' +
    'data: {"type":"message_delta","usage":{"output_tokens":4}}\n\n' +
    'data: {"type":"message_stop"}\n\n';
  assert.equal(await readCompletion(response(bytewise(anthropic)), undefined, undefined, (value) => usage.push(value), 'anthropic-messages'), '消息');
  assert.deepEqual(usage[1], { input_tokens: 3, output_tokens: 4 });
});
test('SSE refuses malformed, truncated, empty and limited completions', async () => {
  await assert.rejects(readCompletion(response([encode('data: {bad}\n\n')])), /格式异常/);
  await assert.rejects(readCompletion(response([encode('data: {"choices":[{"delta":{"content":"半句"}}]}\n\n')])), /中断/);
  await assert.rejects(readCompletion(response([encode('data: [DONE]\n\n')])), /正文/);
  await assert.rejects(readCompletion(response([encode('data: {"choices":[{"delta":{"content":"半句"},"finish_reason":"length"}]}\n\n')])), /长度上限/);
});
test('SSE bounds one unfinished line before reading the remaining chunks', async () => {
  let chunksRead = 0;
  const stream = response([]);
  stream.body = (async function* () {
    for (let i = 0; i < 5000; i++) { chunksRead++; yield Buffer.alloc(256, 120); }
  })();
  await assert.rejects(readCompletion(stream), /单个流式行/);
  assert.equal(chunksRead, 4097);
});
test('SSE bounds a multi-line event and the total response independently', async () => {
  const event = Array.from({ length: 1025 }, () => encode('data: ' + 'x'.repeat(1024) + '\n'));
  await assert.rejects(readCompletion(response(event)), /单个流式事件/);
  const comment = encode(':' + 'x'.repeat(1020) + '\n\n');
  const stream = response([]);
  stream.body = (async function* () { for (let i = 0; i < 33000; i++) yield comment; })();
  await assert.rejects(readCompletion(stream), /流式响应过大/);
});
test('SSE EOF retains the existing final-event handling', async () => {
  assert.equal(await readCompletion(response([encode(chat('ok').trimEnd())])), 'ok');
});
