'use strict';

const PRESENCE_DEFAULTS = Object.freeze({
  idleAfterMs: 5 * 60 * 1000,
  cooldownMs: 15 * 60 * 1000,
  studyAfterMs: 25 * 60 * 1000,
  gapResetMs: 60 * 1000,
});

const PRESENCE_TEXTS = Object.freeze({
  idle: Object.freeze([
    '你是不是丢下我去玩了？我还在这里等你呢。',
    '偷偷探个头，你还在吗？回来以后我们再一起学。',
    '你先忙，我在这里等你。回来记得叫我一声呀。',
  ]),
  return: Object.freeze([
    '你回来啦！我们接着把刚才的问题想明白吧。',
    '欢迎回来，我已经准备好陪你继续学啦。',
  ]),
  study: Object.freeze([
    '已经认真学了好一会儿啦，伸个懒腰、看看远处，再继续吧。',
    '陪你学了这么久，记得喝口水、放松一下眼睛呀。',
  ]),
});

/**
 * Native idle time is supplied by the host. This policy owns no timers or I/O.
 * Only adjacent foreground samples count toward study time. Suppression starts
 * a fresh focus period and consumes the current idle episode until activity.
 */
function createPetPresence({
  now = () => Date.now(),
  idleAfterMs = PRESENCE_DEFAULTS.idleAfterMs,
  cooldownMs = PRESENCE_DEFAULTS.cooldownMs,
  studyAfterMs = PRESENCE_DEFAULTS.studyAfterMs,
  gapResetMs = PRESENCE_DEFAULTS.gapResetMs,
} = {}) {
  if (typeof now !== 'function') throw new TypeError('now must be a function');
  for (const [name, value] of Object.entries({ idleAfterMs, cooldownMs, studyAfterMs, gapResetMs })) {
    if (!Number.isFinite(value) || value < 0 || (name !== 'cooldownMs' && value === 0)) {
      throw new TypeError(`${name} must be a finite ${name === 'cooldownMs' ? 'non-negative' : 'positive'} number`);
    }
  }

  let lastTime = null;
  let lastIdleMs = null;
  let previousEligible = false;
  // Do not nag on launch if the computer was already idle.
  let idleConsumed = true;
  let awaitingReturn = false;
  let activeStudyMs = 0;
  let lastProactiveAt = null;
  const counts = { idle: 0, return: 0, study: 0 };

  function discardPeriod() {
    idleConsumed = true;
    awaitingReturn = false;
    activeStudyMs = 0;
    previousEligible = false;
    lastIdleMs = null;
  }

  function suppress() {
    discardPeriod();
    lastTime = null;
  }

  function message(kind) {
    const choices = PRESENCE_TEXTS[kind];
    const text = choices[counts[kind] % choices.length];
    counts[kind] += 1;
    return { kind, text };
  }

  function sample({ eligible = false, idleSeconds, busy = false } = {}) {
    const time = now();
    const elapsed = lastTime === null ? null : time - lastTime;
    lastTime = Number.isFinite(time) ? time : null;

    if (!Number.isFinite(time) || !Number.isFinite(idleSeconds) || idleSeconds < 0) {
      discardPeriod();
      return null;
    }

    if (elapsed !== null && elapsed < 0) {
      // A wall-clock rollback must not bypass an existing cooldown.
      if (lastProactiveAt !== null) lastProactiveAt = time;
    }
    if (!eligible || busy || (elapsed !== null && (elapsed < 0 || elapsed > gapResetMs))) {
      discardPeriod();
      return null;
    }

    const idleMs = idleSeconds * 1000;
    const active = idleMs < idleAfterMs;
    const canPrompt = lastProactiveAt === null || time - lastProactiveAt >= cooldownMs;

    if (active) {
      const returned = awaitingReturn;
      awaitingReturn = false;
      idleConsumed = false;
      if (previousEligible && lastIdleMs < idleAfterMs && elapsed !== null) {
        activeStudyMs += elapsed;
      }
      previousEligible = true;
      lastIdleMs = idleMs;

      // A welcome is relevant only after this policy actually showed an idle
      // prompt. It bypasses the proactive cooldown once, without resetting it.
      if (returned) return message('return');
      if (activeStudyMs >= studyAfterMs && canPrompt) {
        activeStudyMs = 0;
        lastProactiveAt = time;
        return message('study');
      }
      return null;
    }

    previousEligible = true;
    lastIdleMs = idleMs;
    if (idleConsumed) return null;
    // Consume even when cooling down, so an old idle episode is never queued.
    idleConsumed = true;
    if (!canPrompt) return null;
    awaitingReturn = true;
    lastProactiveAt = time;
    return message('idle');
  }

  return { sample, suppress };
}

module.exports = { createPetPresence, PRESENCE_DEFAULTS, PRESENCE_TEXTS };
