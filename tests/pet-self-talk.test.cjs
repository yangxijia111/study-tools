'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSelfTalk, normalizeSelfTalk } = require('../desktop/pet-self-talk.cjs');

test('碎碎念按设置间隔触发，不连续重复同一句', () => {
  let time = 0;
  const talk = createSelfTalk({ now: () => time, random: () => 0 });
  const options = { minSeconds: 5, maxSeconds: 5, texts: ['第一句', '第二句'], durationSeconds: 6 };
  const sample = () => talk.sample({ allowed: true, options });
  assert.equal(sample(), null);
  time = 4999; assert.equal(sample(), null);
  time = 5000; assert.deepEqual(sample(), { kind: 'self-talk', text: '第一句', durationMs: 6000 });
  time = 10000; assert.equal(sample().text, '第二句');
});

test('后台、聊天和已有气泡期间暂停，恢复后重新等待完整间隔', () => {
  let time = 0;
  const talk = createSelfTalk({ now: () => time, random: () => 0 });
  const options = { minSeconds: 5, maxSeconds: 5 };
  talk.sample({ allowed: true, options });
  time = 5000; assert.equal(talk.sample({ allowed: false, options }), null);
  time = 6000; assert.equal(talk.sample({ allowed: true, options }), null);
  time = 11000; assert.equal(talk.sample({ allowed: true, blocked: true, options }), null);
  time = 12000; assert.equal(talk.sample({ allowed: true, options }), null);
  time = 17000; assert(talk.sample({ allowed: true, options }));
});

test('休眠、时钟回退和设置变更不会补发过期碎碎念', () => {
  let time = 0;
  const talk = createSelfTalk({ now: () => time, random: () => 0 });
  let options = { minSeconds: 5, maxSeconds: 5 };
  const sample = () => talk.sample({ allowed: true, options });
  sample(); time = 60000; assert.equal(sample(), null);
  time = 61000; options = { minSeconds: 10, maxSeconds: 10 }; assert.equal(sample(), null);
  time = 70000; assert.equal(sample(), null);
  time = 100; assert.equal(sample(), null);
  time = 10100; assert(sample());
});

test('关闭定时碎碎念仍可手动说一句，错误设置被拒绝', () => {
  const options = { enabled: false, texts: ['<b>按原文显示</b>'] };
  const talk = createSelfTalk();
  assert.equal(talk.sample({ allowed: true, options }), null);
  assert.equal(talk.speak(options).text, '<b>按原文显示</b>');
  for (const value of [{ minSeconds: 4 }, { minSeconds: 60, maxSeconds: 5 }, { texts: [] }, { durationSeconds: Infinity }, { enabled: 'yes' }]) {
    assert.throws(() => normalizeSelfTalk(value, true), /碎碎念设置无效/);
  }
});
test('旧设置缺少 mode 字段时保持本地台词模式，显式选择才走模型', () => {
  assert.equal(normalizeSelfTalk({}).mode, 'local');
  assert.equal(normalizeSelfTalk({ mode: 'model' }).mode, 'model');
  assert.equal(normalizeSelfTalk({ mode: 'local' }).mode, 'local');
});
test('模型冷却通过 defer 推迟下一次触发而不是吞掉这句', () => {
  let time = 0;
  const talk = createSelfTalk({ now: () => time, random: () => 0 });
  const options = { minSeconds: 5, maxSeconds: 5 };
  talk.sample({ allowed: true, options });
  time = 5000; assert(talk.sample({ allowed: true, options }));
  talk.defer(8000);
  time = 10000; assert.equal(talk.sample({ allowed: true, options }), null);
  time = 13000; assert(talk.sample({ allowed: true, options }));
  talk.suppress(); talk.defer(5000);
  time = 14000; assert.equal(talk.sample({ allowed: true, options }), null);
});
test('缺少文字长度默认中模式，已保存选择保留，非法长度不能保存', () => {
  assert.equal(normalizeSelfTalk().length, 'medium');
  assert.equal(normalizeSelfTalk({ length: 'invalid' }).length, 'medium');
  for (const length of ['short', 'medium', 'long']) assert.equal(normalizeSelfTalk({ length }, true).length, length);
  for (const length of ['invalid', ['short'], 15, null]) assert.throws(() => normalizeSelfTalk({ length }, true), /文字长度/);
});
test('本地短、中气泡遵守长度而不改原台词，长模式完整保留，表情不切半', () => {
  const text = '哈'.repeat(118) + '😀';
  const talk = createSelfTalk();
  for (const [length, max] of [['short', 15], ['medium', 30]]) {
    const result = talk.speak({ length, texts: [text] }); assert.equal(Array.from(result.text).length, max); assert(result.text.endsWith('…'));
  }
  assert.equal(talk.speak({ length: 'long', texts: [text] }).text, text);
  assert.equal(talk.speak({ length: 'short', texts: ['😀'.repeat(8)] }).text, '😀'.repeat(8));
});
