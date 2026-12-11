/* Original Electron implementation of start / loop / end choreography.
 * Design reference: LorisYounger/VPet, MainDisplay.cs and GraphInfo.cs.
 * This uses independent rigid art layers, not VPet's character art or WPF code.
 */
(function (root, factory) {
  const value = factory();
  if (typeof module === 'object') module.exports = value;
  else root.AgnesAnimation = value;
})(globalThis, function () {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const ease = (x) => { const t = clamp(x); return t * t * t * (t * (t * 6 - 15) + 10); };
  const mix = (a, b, t) => a + (b - a) * ease(t);
  const definitions = {
    idle: { start: 480 }, wave: { start: 440, duration: 3000, end: 650 },
    think: { start: 600 }, talk: { start: 420 },
    pet: { start: 380, duration: 3400, end: 650 },
    sleep: { start: 1400 }, lift: { start: 220 },
    land: { start: 180, duration: 900, end: 400 },
    // 玩游戏机：单次状态，时长与游戏视频一致，结束时经 end 段回到待机。
    game: { start: 480, duration: 10041.667, end: 400 },
    // 打瞌睡：单次状态，时长与视频一致；闲置超过 1 分钟由调度自动触发一次。
    doze: { start: 480, duration: 10041.667, end: 400 },
    // 伸懒腰：单次状态，时长与视频一致；闲置变化与菜单都会触发。
    stretch: { start: 650, duration: 10041.667, end: 850 },
    // 害羞：单次状态，时长与视频一致。
    shy: { start: 480, duration: 10041.667, end: 400 },
    // 吃冰淇淋：单次状态，时长与视频一致。
    icecream: { start: 480, duration: 10041.667, end: 400 },
  };
  const neutral = () => ({ head: 0, headY: 0, leftArm: 0, rightArm: 0,
    leftLeg: 0, rightLeg: 0, tail: 0, tilt: 0, lift: 0, blink: 0, mouth: 0 });
  const keys = Object.keys(neutral());
  const intervals = [4300, 5700, 6400, 4800, 7100];
  const blinkPeriod = intervals.reduce((a, b) => a + b, 0);
  function blinkAt(time) {
    let t = Math.max(0, time) % blinkPeriod;
    for (const interval of intervals) {
      if (t < interval) {
        const age = t - interval + 180;
        return age < 0 ? 0 : age < 55 ? ease(age / 55) : 1 - ease((age - 75) / 105);
      }
      t -= interval;
    }
    return 0;
  }
  function gesture(action, t) {
    const p = neutral(), sec = Math.max(0, t) / 1000;
    if (action === 'wave') {
      p.head = -.065; p.tail = .12 * Math.sin(sec * TAU / 1.5);
      p.lift = 2 * Math.sin(sec * TAU / 1.5);
    } else if (action === 'pet') {
      p.head = .065 * Math.sin(sec * TAU / 1.8); p.headY = 6;
      p.blink = 1; p.tail = .16 * Math.sin(sec * TAU / 1.1);
    } else if (action === 'think') {
      p.head = .085; p.tail = -.04;
    } else if (action === 'talk') {
      p.head = .025 * Math.sin(sec * TAU / 2.2);
      p.mouth = .5 - .5 * Math.cos(sec * TAU / .36);
    } else if (action === 'stretch') {
      p.head = -.035; p.headY = -4; p.lift = 7; p.blink = 1;
      p.tail = .12;
    } else if (action === 'sleep') {
      p.head = .15; p.headY = 9; p.blink = 1;
      p.tail = -.08;
    } else if (action === 'lift') {
      p.lift = 20; p.head = .025 * Math.sin(sec * TAU / 2.1);
      p.leftLeg = .12 + .10 * Math.sin(sec * TAU / .9);
      p.rightLeg = -.12 + .10 * Math.sin(sec * TAU / .9 + .8);
      p.tail = .12 * Math.sin(sec * TAU / 1.3);
    } else if (action === 'land') {
      const pulse = Math.sin(Math.PI * clamp(t / 500));
      p.lift = -8 * pulse; p.headY = 4 * pulse;
    } else if (action === 'game') {
      // 视频缺失时的骨架回退：轻微低头盯手柄的姿态，不做夸张动作。
      p.head = .02 + .015 * Math.sin(sec * TAU / 3.4); p.headY = 2;
      p.tail = .06 * Math.sin(sec * TAU / 2.2);
    } else if (action === 'doze') {
      // 视频缺失时的骨架回退：低头打盹，随呼吸轻轻起伏。
      p.head = .1 + .012 * Math.sin(sec * TAU / 2.8); p.headY = 5;
      p.tail = -.05;
    } else if (action === 'icecream') {
      // 视频缺失时的骨架回退：捧在胸前的姿态，轻轻晃头。
      p.head = .015 * Math.sin(sec * TAU / 3.2); p.headY = 1;
      p.tail = .08 * Math.sin(sec * TAU / 2.4);
    } else if (action === 'shy') {
      // 视频缺失时的骨架回退：低头搓手的害羞姿态。
      p.head = .08 + .01 * Math.sin(sec * TAU / 2.6); p.headY = 3;
      p.tail = .04 * Math.sin(sec * TAU / 2.0);
    }
    return p;
  }
  class Timeline {
    constructor(now = 0) { this.reset('idle', now); }
    reset(action = 'idle', now = 0) {
      this.epoch = now; this.action = 'idle'; this.started = now;
      this.from = neutral(); this.transitionMs = 0;
      this.resumeAction = 'idle'; this.dragging = false;
      this.dragTween = { from: 0, to: 0, started: now };
      this.lastGreeting = -Infinity;
      if (action === 'lift') this.drag(0, now);
      else if (action === 'land') { this.drag(0, now); this.release(now); }
      else if (action !== 'idle') this.set(action, now, true);
    }
    phase(now) {
      const d = definitions[this.action], t = now - this.started;
      if (t < this.transitionMs) return 'start';
      if (d.duration && t >= d.duration - d.end) return 'end';
      return 'loop';
    }
    evaluate(now) {
      const d = definitions[this.action], t = Math.max(0, now - this.started);
      const target = gesture(this.action, t);
      const end = d.duration ? ease((t - d.duration + d.end) / d.end) : 0;
      const p = neutral();
      for (const key of keys) {
        const value = target[key] * (1 - end);
        p[key] = this.transitionMs ? mix(this.from[key], value, t / this.transitionMs) : value;
      }
      return p;
    }
    switchTo(action, now) {
      this.from = this.evaluate(now); this.action = action;
      this.started = now; this.transitionMs = definitions[action].start;
    }
    advance(now) {
      const d = definitions[this.action];
      if (d.duration && now - this.started >= d.duration) {
        this.switchTo(this.resumeAction, this.started + d.duration);
      }
    }
    set(action, now, force = false) {
      if (!definitions[action] || action === 'land' || action === 'lift') return false;
      this.advance(now);
      if (['idle', 'think', 'talk'].includes(action)) this.resumeAction = action;
      // A completed answer requests a greeting; it must also clear the busy state.
      if (action === 'wave') this.resumeAction = 'idle';
      if (this.dragging || this.action === 'land') return false;
      if (action === this.action) return false;
      if (action === 'wave' && !force && now - this.lastGreeting < 6000) {
        if (this.action === 'think' || this.action === 'talk') action = 'idle';
        else return false;
      }
      this.switchTo(action, now);
      if (action === 'wave') this.lastGreeting = now;
      return true;
    }
    interact(action, now) {
      if (this.resumeAction !== 'idle' || this.dragging) return false;
      if (!['wave', 'pet', 'stretch', 'sleep', 'game', 'doze', 'icecream', 'shy', 'idle'].includes(action)) return false;
      // 落地缓冲只是拖拽后的短暂过渡：用户从菜单明确选择的动作优先于它，
      // 否则拖完桌宠立刻选动作会被静默拒绝，只剩气泡文字。
      if (this.action === 'land') {
        this.switchTo(action, now);
        if (action === 'wave') this.lastGreeting = now;
        return true;
      }
      if (action === this.action) {
        // 单次动作（玩游戏机/打瞌睡等）播放中再次选择：从头重播，而不是静默忽略。
        if (definitions[action].duration) this.switchTo(action, now);
        return true;
      }
      return this.set(action, now, true);
    }
    dragAngle(now) { return mix(this.dragTween.from, this.dragTween.to, (now - this.dragTween.started) / 260); }
    drag(velocity, now) {
      this.advance(now);
      const angle = this.dragAngle(now);
      if (!this.dragging) this.switchTo('lift', now);
      this.dragging = true;
      this.dragTween = { from: angle, to: clamp(-velocity / 220, -.12, .12), started: now };
    }
    release(now) {
      if (!this.dragging) return;
      const angle = this.dragAngle(now);
      this.dragging = false;
      this.switchTo('land', now);
      this.dragTween = { from: angle, to: 0, started: now };
    }
    sample(now, reduced = false) {
      this.advance(now);
      const state = { action: this.action, phase: this.phase(now) };
      if (reduced) return { ...neutral(), breath: 0, drag: 0, ...state };
      const p = this.evaluate(now), t = Math.max(0, now - this.epoch);
      p.blink = Math.max(p.blink, blinkAt(t));
      p.tail += .035 * Math.sin(t * TAU / 4300);
      return { ...p, breath: .0028 * Math.sin(t * TAU / 3800), drag: this.dragAngle(now), ...state };
    }
  }
  return { Timeline, definitions, neutral, keys, gesture, blinkAt, BLINK_INTERVALS: intervals, BLINK_PERIOD: blinkPeriod };
});
