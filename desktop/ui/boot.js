// 原创 CSS 开屏：独立时钟驱动进度，沿用宿主准备、离开与完成接口。
(() => {
  'use strict';
  const bridge = window.bootAnimation;
  const skip = document.getElementById('boot-skip');
  const progress = document.getElementById('boot-progress');
  const fill = progress.querySelector('.progress-fill');
  const percent = document.getElementById('boot-percent');
  const time = document.getElementById('boot-time');
  const status = document.getElementById('boot-status');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const events = new AbortController();
  const timers = new Set();
  const duration = 4000;
  let frame = 0;
  let started = null;
  let closing = false;
  let finished = false;
  const later = (callback, delay) => {
    const timer = setTimeout(() => { timers.delete(timer); callback(); }, delay);
    timers.add(timer); return timer;
  };
  function cleanup() {
    events.abort(); cancelAnimationFrame(frame);
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  }
  function finish(reason) {
    if (closing || finished) return;
    closing = true; skip.disabled = true;
    document.body.dataset.phase = 'leaving';
    if (bridge?.leaving) Promise.resolve().then(() => bridge.leaving()).catch(() => {});
    later(() => {
      if (finished) return;
      finished = true; cleanup(); document.body.dataset.phase = 'finished';
      if (bridge?.finish) Promise.resolve().then(() => bridge.finish(reason)).catch(() => {});
    }, reduced.matches ? 160 : 320);
  }
  function render(now) {
    if (closing) return;
    const elapsed = Math.max(0, now - started);
    const ratio = Math.min(1, elapsed / duration);
    const value = Math.round(ratio * 100);
    progress.setAttribute('aria-valuenow', String(value));
    fill.style.transform = `scaleX(${ratio})`;
    percent.textContent = `${value}%`;
    time.textContent = `00:0${Math.min(4, Math.floor(elapsed / 1000))} / 00:04`;
    status.textContent = ratio < .5 ? '正在准备学习空间' : '学习空间已就绪';
    if (ratio === 1) { finish('ended'); return; }
    frame = requestAnimationFrame(render);
  }
  skip.addEventListener('click', () => finish('skipped'), { signal: events.signal });
  window.addEventListener('keydown', event => {
    if (event.code === 'Escape') { event.preventDefault(); finish('skipped'); }
  }, { signal: events.signal });
  window.addEventListener('pagehide', () => { closing = true; cleanup(); }, { signal: events.signal });
  later(() => finish('timeout'), 20000);
  async function start() {
    // 不消费宿主窗口仍隐藏时的开场时间；宿主 IPC 失败也有确定的退出路径。
    if (bridge?.readyToPlay) {
      const ready = await Promise.resolve().then(() => bridge.readyToPlay()).catch(() => false);
      if (closing) return;
      if (!ready) { finish('error'); return; }
    }
    await new Promise(resolve => requestAnimationFrame(resolve));
    if (closing) return;
    started = performance.now();
    document.body.dataset.phase = 'playing';
    frame = requestAnimationFrame(render);
  }
  void start();
})();
