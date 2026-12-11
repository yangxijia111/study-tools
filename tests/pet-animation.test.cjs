'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Timeline, definitions, keys } = require('../desktop/ui/pet-performance.js');

const joints = [...keys.filter((key) => key !== 'blink'), 'drag'];
const close = (actual, expected, label, tolerance = 1e-9) => {
  assert(Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} should be close to ${expected}`);
};

test('切换问候、思考、说话和待机时，整图从当前姿势连续过渡', () => {
  for (const next of ['wave', 'think', 'talk', 'idle']) {
    const motion = new Timeline(0);
    motion.set(next === 'talk' ? 'think' : 'talk', 0);
    const before = motion.sample(1100);
    assert(motion.set(next, 1100));
    const after = motion.sample(1100);
    for (const key of joints) close(after[key], before[key], `${next}/${key}`);
    const moving = motion.sample(1100.1);
    for (const key of joints) close(moving[key], after[key], `${next}/${key} after switch`, .0001);
  }
});

test('问候三段动作在 3000 毫秒结束，衔接待机时没有位置和角度跳变', () => {
  const motion = new Timeline(0);
  motion.set('wave', 0);
  assert.equal(motion.sample(200).phase, 'start');
  assert.equal(motion.sample(1200).phase, 'loop');
  assert.equal(motion.sample(2600).phase, 'end');
  const before = motion.sample(2999.9);
  const end = motion.sample(3000);
  const after = motion.sample(3000.1);
  assert.equal(before.action, 'wave');
  assert.equal(end.action, 'idle');
  assert.equal(after.action, 'idle');
  for (const key of joints) {
    close(end[key], before[key], `${key} before end`, .0001);
    close(after[key], end[key], `${key} after end`, .0001);
  }
});

test('拖动改变方向及释放时角度连续，松手后平稳回正', () => {
  const motion = new Timeline(0);
  motion.drag(300, 0);
  const tilted = motion.sample(300).drag;
  assert(tilted < 0);
  motion.drag(-300, 300);
  close(motion.sample(300).drag, tilted, 'drag direction change');
  const beforeRelease = motion.sample(450).drag;
  assert.notEqual(beforeRelease, 0);
  motion.release(450);
  close(motion.sample(450).drag, beforeRelease, 'release');
  const settling = motion.sample(550).drag;
  assert(Math.abs(settling) < Math.abs(beforeRelease));
  assert.equal(Math.sign(settling), Math.sign(beforeRelease));
  close(motion.sample(900).drag, 0, 'settled');
});

test('流式回答重复发出说话事件时，已经开始的节奏继续前进', () => {
  const uninterrupted = new Timeline(0);
  const streamed = new Timeline(0);
  uninterrupted.set('talk', 100);
  streamed.set('talk', 100);
  for (const time of [600, 950, 1300, 1850, 2600]) {
    streamed.set('talk', time);
    const expected = uninterrupted.sample(time);
    const actual = streamed.sample(time);
    assert.equal(actual.action, 'talk');
    for (const key of joints) close(actual[key], expected[key], `${time}/${key}`);
  }
});

test('动作不重启独立呼吸，所有姿势数据有限并保持受控幅度', () => {
  const idle = new Timeline(0);
  const active = new Timeline(0);
  for (let time = 0; time <= 60000; time += 5) {
    if (time === 3800) active.set('think', time);
    if (time === 4040) active.set('talk', time);
    if (time === 4060) active.drag(200, time);
    if (time === 4130) active.release(time);
    if (time === 6000) active.set('wave', time);
    const pose = active.sample(time);
    close(pose.breath, idle.sample(time).breath, `independent breathing at ${time}`);
    assert(Math.abs(pose.tilt) <= .15);
    assert(Math.abs(pose.lift) <= 20);
    assert(Math.abs(pose.breath) <= .0028);
    for (const key of joints) assert(Number.isFinite(pose[key]), key);
  }
});

test('拖动提起优先于回答事件，松手落地后恢复最新回答状态', () => {
  const motion = new Timeline(0);
  motion.set('think', 0);
  motion.drag(30, 800);
  motion.set('talk', 1000);
  assert.equal(motion.sample(1300).action, 'lift');
  assert.equal(motion.resumeAction, 'talk');
  const before = motion.sample(1400);
  motion.release(1400);
  const after = motion.sample(1400);
  assert.equal(after.action, 'land');
  for (const key of joints) close(before[key], after[key], key);
  motion.set('idle', 1600);
  assert.equal(motion.sample(1700).action, 'land');
  assert.equal(motion.sample(2500).action, 'idle');
});

test('摸头和伸懒腰有完整收尾，困倦可唤醒，互动不打断回答', () => {
  for (const action of ['pet', 'stretch']) {
    const motion = new Timeline(0);
    assert(motion.interact(action, 0));
    assert(motion.interact(action, 100), 'a repeated long press is consumed instead of opening chat');
    assert.equal(motion.sample(100).phase, 'start');
    assert.equal(motion.sample(1600).phase, 'loop');
    assert.equal(motion.sample(definitions[action].duration + 100).action, 'idle');
  }
  const motion = new Timeline(0);
  motion.interact('sleep', 0);
  assert.equal(motion.sample(10000).blink, 1);
  assert(motion.interact('idle', 10000));
  assert.equal(motion.sample(11000).action, 'idle');
  motion.set('think', 12000);
  assert.equal(motion.interact('pet', 13000), false);
  assert.equal(motion.sample(14000).action, 'think');
});

test('高低采样频率得到相同姿势，所有动作边界连续', () => {
  for (const action of Object.keys(definitions)) {
    const dense = new Timeline(0), sparse = new Timeline(0);
    dense.reset(action, 0); sparse.reset(action, 0);
    for (let t = 0; t <= 4000; t += 16) dense.sample(t);
    const a = dense.sample(4016), b = sparse.sample(4016);
    for (const key of [...keys, 'drag', 'breath']) close(a[key], b[key], action + '/' + key);
  }
});

test('减少动态效果时，所有可见运动静止', () => {
  const motion = new Timeline(0);
  motion.set('think', 0);
  motion.drag(400, 0);
  for (const time of [400, 4100, 12000]) {
    const pose = motion.sample(time, true);
    for (const key of [...joints, 'breath']) close(pose[key], 0, `${time}/${key}`);
  }
});

test('短时间完成回答触发问候冷却后，思考或说话仍然能退出到待机', () => {
  for (const answering of ['think', 'talk']) {
    const motion = new Timeline(0);
    motion.set('wave', 0);
    motion.set('think', 300);
    if (answering === 'talk') motion.set('talk', 1000);
    // A quick answer completes during the greeting cooldown and asks for a farewell wave.
    motion.set('wave', 1700);
    const settled = motion.sample(8000);
    assert.equal(settled.action, 'idle', `${answering} must finish even if a new wave is suppressed`);
    const idle = new Timeline(0).sample(8000);
    for (const key of joints) close(settled[key], idle[key], `${answering}/${key}`);
  }
});

test('拖拽落地缓冲期间，菜单选择的动作与唤醒不会被静默拒绝', () => {
  const motion = new Timeline(0);
  motion.drag(200, 0);
  motion.release(300);
  assert.equal(motion.sample(400).action, 'land');
  // 落地 900 毫秒内右键选择动作：应直接切入目标动作，而不是被 land 拦截。
  assert(motion.interact('game', 500));
  assert.equal(motion.sample(600).action, 'game');
  const wake = new Timeline(0);
  wake.drag(200, 0);
  wake.release(300);
  assert(wake.interact('idle', 500));
  assert.equal(wake.sample(600).action, 'idle');
});

test('单次动作播放中再次选择同一动作时从头重播', () => {
  const motion = new Timeline(0);
  motion.interact('game', 0);
  const playing = motion.sample(4000);
  assert.equal(playing.action, 'game');
  assert.equal(playing.phase, 'loop');
  assert(motion.interact('game', 5000));
  // 重播把起点重置到 5000，从当前姿势平滑过渡回起段，而不是继续停留在 loop 段。
  const replay = motion.sample(5000);
  assert.equal(replay.action, 'game');
  assert.equal(replay.phase, 'start');
  assert.equal(motion.sample(5100).phase, 'start');
  assert.equal(motion.sample(6500).phase, 'loop');
  // 循环状态（无 duration 的 sleep/idle）重复选择仍只确认、不重置。
  const sleeper = new Timeline(0);
  sleeper.interact('sleep', 0);
  assert(sleeper.interact('sleep', 100));
  assert.equal(sleeper.sample(200).action, 'sleep');
});
