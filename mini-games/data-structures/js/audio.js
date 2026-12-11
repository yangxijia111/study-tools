"use strict";

G.Sfx = (() => {
  let context = null;
  let master = null;
  let volume = 0.45;
  let muted = false;
  const notes = {
    click: [[630, .075, 0, .10]],
    correct: [[523, .115, 0, .13], [784, .13, .045, .09]],
    combo: [[659, .11, 0, .13], [880, .125, .065, .1], [1047, .13, .12, .09]],
    wrong: [[210, .15, 0, .12], [156, .17, .06, .08]],
    win: [[523, .17, 0, .16], [659, .17, .08, .14], [784, .19, .16, .12], [1047, .28, .24, .12]]
  };

  function configure(settings) {
    volume = settings.volume / 100;
    muted = settings.muted;
    if (master) master.gain.setTargetAtTime(muted ? 0 : volume, context.currentTime, .018);
  }

  function play(name) {
    if (muted || volume === 0 || !Object.hasOwn(notes, name)) return;
    try {
      if (!context) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        context = new Audio();
        master = context.createGain();
        master.gain.value = volume;
        master.connect(context.destination);
      }
      // 播放只从用户交互调用，浏览器禁用音频时继续游玩。
      if (context.state === "suspended") void context.resume().catch(() => {});
      for (const [freq, duration, delay, gain] of notes[name]) {
        const t = context.currentTime + delay;
        const osc = context.createOscillator();
        const envelope = context.createGain();
        osc.type = name === "wrong" ? "sine" : "triangle";
        osc.frequency.value = freq;
        envelope.gain.setValueAtTime(.0001, t);
        envelope.gain.exponentialRampToValueAtTime(gain, t + .012);
        envelope.gain.exponentialRampToValueAtTime(.0001, t + duration);
        osc.connect(envelope).connect(master);
        osc.onended = () => { osc.disconnect(); envelope.disconnect(); };
        osc.start(t);
        osc.stop(t + duration + .015);
      }
    } catch { /* 音频设备不可用时保留静音体验。 */ }
  }

  return { configure, play };
})();
