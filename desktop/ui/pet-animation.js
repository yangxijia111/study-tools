/* Gentle whole-image motion: no joint warping, sliced frames or eyelid patches.
 * Angles are radians; lift is measured on a virtual 256px stage.
 */
(function (root, factory) {
  const value = factory();
  if (typeof module === 'object') module.exports = value;
  else root.AgnesAnimation = value;
})(globalThis, function () {
  'use strict';
  const TAU = Math.PI * 2;
  const GESTURE_MS = 2400;
  const TRANSITION_MS = 360;
  const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));
  const ease = (x) => { const t = clamp(x); return t * t * t * (t * (t * 6 - 15) + 10); };
  const blend = (a, b, t) => a + (b - a) * ease(t);
  const keys = ['tilt', 'lift'];
  const neutral = () => ({ tilt: 0, lift: 0 });

  function gesture(action, elapsed) {
    const time = Math.max(0, elapsed);
    const pose = neutral();
    if (action === 'wave') {
      const envelope = ease(time / 520) * (1 - ease((time - 1820) / 580));
      pose.tilt = envelope * .018 * Math.sin(time / 1400 * TAU);
      pose.lift = envelope * .6 * (.5 - .5 * Math.cos(time / 1400 * TAU));
    } else if (action === 'think') {
      pose.tilt = -.012;
    } else if (action === 'talk') {
      pose.lift = .15 * (1 - Math.cos(time / 3200 * TAU));
    }
    return pose;
  }

  class Timeline {
    constructor(now = 0) { this.reset('idle', now); }
    reset(action = 'idle', now = 0) {
      this.epoch = now;
      this.action = 'idle';
      this.started = now;
      this.transition = { from: neutral(), started: now, duration: 0 };
      this.dragging = false;
      this.dragTween = { from: 0, to: 0, started: now };
      this.lastGreeting = -Infinity;
      if (action !== 'idle') this.set(action, now, true);
    }
    evaluate(now) {
      const target = gesture(this.action, now - this.started);
      const progress = this.transition.duration ? (now - this.transition.started) / this.transition.duration : 1;
      const result = neutral();
      for (const key of keys) result[key] = blend(this.transition.from[key], target[key], progress);
      return result;
    }
    set(action, now, force = false) {
      if (!['idle', 'wave', 'think', 'talk'].includes(action)) return false;
      this.advance(now);
      if (action === this.action) return false;
      if (action === 'wave' && !force && now - this.lastGreeting < 6000) {
        // A short answer can finish while the greeting is cooling down. It still
        // needs to leave its thinking/talking state and settle into idle.
        if (this.action === 'think' || this.action === 'talk') action = 'idle';
        else return false;
      }
      const from = this.evaluate(now);
      this.action = action;
      this.started = now;
      this.transition = { from, started: now, duration: TRANSITION_MS };
      if (action === 'wave') this.lastGreeting = now;
      return true;
    }
    advance(now) {
      if (this.action === 'wave' && now - this.started >= GESTURE_MS) {
        this.action = 'idle';
        this.started += GESTURE_MS;
        this.transition = { from: neutral(), started: this.started, duration: 0 };
      }
    }
    dragAngle(now) {
      return blend(this.dragTween.from, this.dragTween.to, (now - this.dragTween.started) / 280);
    }
    drag(velocity, now) {
      const angle = this.dragAngle(now);
      if (!this.dragging) this.set('idle', now);
      this.dragging = true;
      this.dragTween = { from: angle, to: clamp(-velocity / 600, -.035, .035), started: now };
    }
    release(now) {
      const angle = this.dragAngle(now);
      this.dragging = false;
      this.dragTween = { from: angle, to: 0, started: now };
    }
    sample(now, reduced = false) {
      this.advance(now);
      if (reduced) return { ...neutral(), breath: 0, drag: 0, action: this.action };
      const elapsed = Math.max(0, now - this.epoch);
      const pose = this.evaluate(now);
      return { ...pose, breath: .0018 * Math.sin(elapsed / 4200 * TAU),
        drag: this.dragAngle(now), action: this.action };
    }
  }
  return { Timeline, gesture, GESTURE_MS, TRANSITION_MS };
});
