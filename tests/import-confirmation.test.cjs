'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createImportConfirmation } = require('../desktop/import-confirmation.cjs');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const INVALID = '导入会话已失效，请重新选择文件';

function setup({ applyImport, tokens = ['t_first', 't_second'] } = {}) {
  let tokenIndex = 0;
  const coordinator = createImportConfirmation({
    applyImport: applyImport ?? (async bundle => ({ committed: bundle.id })),
    createToken: () => tokens[tokenIndex++],
    invalidMessage: INVALID,
  });
  return coordinator;
}

test('同一个待确认 token 并发调用共享一次真实提交和同一个结果', async () => {
  const gate = deferred();
  const bundle = { id: 'one' };
  const result = { committed: 'one' };
  let attempts = 0;
  const confirmation = setup({ applyImport: input => { attempts++; assert.strictEqual(input, bundle); return gate.promise; } });
  const token = confirmation.preview(bundle);
  const first = confirmation.confirm(token);
  const second = confirmation.confirm(token);
  await Promise.resolve();
  assert.equal(attempts, 1);
  gate.resolve(result);
  const [a, b] = await Promise.all([first, second]);
  assert.strictEqual(a, result);
  assert.strictEqual(b, result);
  assert.equal(attempts, 1);
  await assert.rejects(confirmation.confirm(token), new RegExp(INVALID));
});

test('旧确认完成只清除自己的预览，不清除较新的预览', async () => {
  const gate = deferred();
  const applied = [];
  const confirmation = setup({ applyImport: async bundle => {
    if (bundle.id === 'old') await gate.promise;
    applied.push(bundle.id);
    return bundle.id;
  } });
  const oldToken = confirmation.preview({ id: 'old' });
  const oldConfirmation = confirmation.confirm(oldToken);
  await Promise.resolve();

  const newToken = confirmation.preview({ id: 'new' });
  gate.resolve();
  assert.equal(await oldConfirmation, 'old');
  assert.equal(await confirmation.confirm(newToken), 'new');
  assert.deepEqual(applied, ['old', 'new']);
  await assert.rejects(confirmation.confirm(newToken), new RegExp(INVALID));
});

test('提交失败共享原错误，并保留原预览供下一次重试', async () => {
  const gate = deferred();
  const failure = Object.assign(new Error('synthetic ENOSPC'), { code: 'ENOSPC' });
  const committed = [];
  let attempts = 0;
  const confirmation = setup({ applyImport: async bundle => {
    attempts++;
    if (attempts === 1) { await gate.promise; throw failure; }
    committed.push(bundle.id);
    return { committed: bundle.id };
  } });
  const bundle = { id: 'retryable' };
  const token = confirmation.preview(bundle);
  const first = confirmation.confirm(token);
  const duplicate = confirmation.confirm(token);
  await Promise.resolve();
  assert.equal(attempts, 1);
  gate.resolve();
  const results = await Promise.allSettled([first, duplicate]);
  assert.equal(results[0].status, 'rejected');
  assert.strictEqual(results[0].reason, failure);
  assert.equal(results[1].status, 'rejected');
  assert.strictEqual(results[1].reason, failure);
  assert.deepEqual(await confirmation.confirm(token), { committed: 'retryable' });
  assert.equal(attempts, 2);
  assert.deepEqual(committed, ['retryable']);
});

test('仅当前预览 token 可确认，空、旧、伪造 token 都拒绝', async () => {
  const applyImport = async bundle => bundle.id;
  const confirmation = setup({ applyImport });
  await assert.rejects(confirmation.confirm('forged'), new RegExp(INVALID));
  const oldToken = confirmation.preview({ id: 'old' });
  const currentToken = confirmation.preview({ id: 'current' });
  assert.notEqual(currentToken, oldToken);
  await assert.rejects(confirmation.confirm(oldToken), new RegExp(INVALID));
  await assert.rejects(confirmation.confirm(''), new RegExp(INVALID));
  assert.equal(await confirmation.confirm(currentToken), 'current');
});

test('取消/未产生预览不需要协调器操作，下一次预览替换当前预览', async () => {
  const confirmation = setup();
  const token = confirmation.preview({ id: 'selected' });
  const next = confirmation.preview({ id: 'replacement' });
  assert.notEqual(next, token);
  await assert.rejects(confirmation.confirm(token), new RegExp(INVALID));
  assert.deepEqual(await confirmation.confirm(next), { committed: 'replacement' });
});
