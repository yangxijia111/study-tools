'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createPetPresence, PRESENCE_DEFAULTS, PRESENCE_TEXTS } = require('../desktop/pet-presence.cjs');

function clock(options = {}) {
  let time = 0;
  const policy = createPetPresence({ now: () => time, ...options });
  return {
    ...policy,
    tick(milliseconds, idleSeconds = 0, values = {}) {
      time += milliseconds;
      return policy.sample({ eligible: true, idleSeconds, ...values });
    },
    active(milliseconds, interval = 2000) {
      const messages = [];
      for (let elapsed = 0; elapsed < milliseconds;) {
        const step = Math.min(interval, milliseconds - elapsed);
        elapsed += step;
        const value = this.tick(step);
        if (value) messages.push(value);
      }
      return messages;
    },
  };
}

test('默认阈值是五分钟空闲、十五分钟冷却和二十五分钟学习', () => {
  assert.equal(PRESENCE_DEFAULTS.idleAfterMs, 300000);
  assert.equal(PRESENCE_DEFAULTS.cooldownMs, 900000);
  assert.equal(PRESENCE_DEFAULTS.studyAfterMs, 1500000);
});

test('启动时已有的空闲不触发；观察到活动后才开始新的空闲周期', () => {
  const p = clock();
  assert.equal(p.tick(0, 900), null);
  assert.equal(p.tick(2000, 902), null);
  assert.equal(p.tick(2000, 0), null);
  for (let idle = 2; idle < 300; idle += 2) assert.equal(p.tick(2000, idle), null);
  assert.deepEqual(p.tick(2000, 300), {
    kind: 'idle', text: '你是不是丢下我去玩了？我还在这里等你呢。',
  });
});

test('一次空闲只说一次，即使冷却早已过去；返回只欢迎一次', () => {
  const p = clock();
  p.tick(0);
  assert.equal(p.tick(2000, 300)?.kind, 'idle');
  for (let idle = 302; idle < 1800; idle += 2) assert.equal(p.tick(2000, idle), null);
  assert.equal(p.tick(2000, 0)?.kind, 'return');
  assert.equal(p.tick(2000, 0), null);
  assert.equal(p.tick(2000, 300)?.kind, 'idle');
});

test('主动消息共享冷却，冷却中的旧空闲不会延迟补发或触发欢迎', () => {
  const p = clock({ idleAfterMs: 1000, cooldownMs: 10000, studyAfterMs: 2000 });
  p.tick(0);
  assert.equal(p.tick(1000, 1)?.kind, 'idle');
  assert.equal(p.tick(1000, 0)?.kind, 'return');
  assert.equal(p.tick(1000, 1), null);
  assert.equal(p.tick(10000, 11), null);
  assert.equal(p.tick(1000, 0), null);
  assert.equal(p.tick(1000, 1)?.kind, 'idle');
});

test('手动关闭或禁用会丢弃欢迎并静默当前空闲周期', () => {
  const p = clock({ cooldownMs: 0 });
  p.tick(0);
  assert.equal(p.tick(2000, 300)?.kind, 'idle');
  p.suppress();
  assert.equal(p.tick(2000, 302), null);
  assert.equal(p.tick(2000, 304), null);
  assert.equal(p.tick(2000, 0), null);
  assert.equal(p.tick(2000, 300)?.kind, 'idle');
});

test('后台和回答期间不显示、不累积学习、不补发旧空闲欢迎', () => {
  for (const values of [{ eligible: false }, { busy: true }]) {
    const p = clock({ cooldownMs: 0, studyAfterMs: 6000 });
    p.tick(0);
    assert.equal(p.tick(2000), null);
    assert.equal(p.tick(2000, 300, values), null);
    assert.equal(p.tick(2000, 302), null);
    assert.equal(p.tick(2000, 0), null);
    assert.equal(p.tick(2000), null);
    assert.equal(p.tick(2000), null);
    assert.equal(p.tick(2000)?.kind, 'study');

    const shown = clock({ cooldownMs: 0 });
    shown.tick(0);
    assert.equal(shown.tick(2000, 300)?.kind, 'idle');
    assert.equal(shown.tick(2000, 302, values), null);
    assert.equal(shown.tick(2000, 0), null);
  }
});

test('学习建议需要二十五分钟有效前台时间，随后重新计时', () => {
  const p = clock();
  p.tick(0);
  assert.deepEqual(p.active(1498000), []);
  assert.deepEqual(p.tick(2000), { kind: 'study', text: PRESENCE_TEXTS.study[0] });
  assert.equal(p.tick(2000), null);
  assert.deepEqual(p.active(1496000), []);
  assert.deepEqual(p.tick(2000), { kind: 'study', text: PRESENCE_TEXTS.study[1] });
});

test('被动阅读计入学习，已达到五分钟的空闲间隔不计入', () => {
  const p = clock({ studyAfterMs: 10000, cooldownMs: 0 });
  p.tick(0, 10);
  assert.equal(p.tick(2000, 12), null);
  assert.equal(p.tick(2000, 14), null);
  assert.equal(p.tick(2000, 300)?.kind, 'idle');
  assert.equal(p.tick(2000, 302), null);
  assert.equal(p.tick(2000, 0)?.kind, 'return');
  assert.equal(p.tick(2000, 0), null);
  assert.equal(p.tick(2000, 0), null);
  assert.equal(p.tick(2000, 0)?.kind, 'study');
});

test('长轮询缺口和时钟回退清除旧状态，不会突发提醒或欢迎', () => {
  for (const jump of [61000, -5000]) {
    const p = clock({ studyAfterMs: 6000, cooldownMs: 0 });
    p.tick(0);
    p.tick(2000);
    p.tick(2000);
    assert.equal(p.tick(jump, 900), null);
    assert.equal(p.tick(2000, 902), null);
    assert.equal(p.tick(2000, 0), null);
    assert.equal(p.tick(2000), null);
    assert.equal(p.tick(2000), null);
    assert.equal(p.tick(2000)?.kind, 'study');

    const shown = clock();
    shown.tick(0);
    assert.equal(shown.tick(2000, 300)?.kind, 'idle');
    assert.equal(shown.tick(jump, 900), null);
    assert.equal(shown.tick(2000, 0), null);
  }
});

test('时钟回退不能绕过主动提醒冷却', () => {
  const p = clock({ idleAfterMs: 1000, cooldownMs: 10000 });
  p.tick(0);
  assert.equal(p.tick(1000, 1)?.kind, 'idle');
  assert.equal(p.tick(-1000, 0), null);
  assert.equal(p.tick(1000, 0), null);
  assert.equal(p.tick(1000, 1), null);
  assert.equal(p.tick(8000, 9), null);
  assert.equal(p.tick(1000, 0), null);
  assert.equal(p.tick(1000, 1)?.kind, 'idle');
});

test('无效的监测输入只会静默，配置参数需要有效范围', () => {
  const p = clock();
  p.tick(0);
  assert.equal(p.tick(2000, NaN), null);
  assert.equal(p.tick(2000, -1), null);
  assert.equal(p.tick(2000, Infinity), null);
  assert.equal(p.tick(2000, 900), null);
  for (const options of [{ now: 1 }, { idleAfterMs: 0 }, { cooldownMs: -1 }, { studyAfterMs: Infinity }, { gapResetMs: 0 }]) {
    assert.throws(() => createPetPresence(options), TypeError);
  }
});
