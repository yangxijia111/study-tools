// Shared by the desktop hub and the four Vite renderers. No idle animation loop.
export function installAtmosphere(module) {
  const root = document.documentElement;
  if (root.dataset.uiModule) return;
  root.dataset.uiModule = module;

  let previousPath = location.hash.split('?')[0];
  window.addEventListener('hashchange', () => {
    const path = location.hash.split('?')[0];
    if (path === previousPath) return;
    // Switching workbench tabs and changing page filters retain the reading position.
    for (const container of document.querySelectorAll('.app-main, main.content')) container.scrollTop = 0;
    previousPath = path;
  });

  if (module === 'hub') installOverviewReflection();
}

function installOverviewReflection() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  let active = null;
  let pending = 0;
  let pointer = { x: 0, y: 0 };

  function reset() {
    cancelAnimationFrame(pending);
    pending = 0;
    if (!active) return;
    active.removeAttribute('data-glass-active');
    for (const name of ['--glass-x', '--glass-y', '--glass-rx', '--glass-ry']) active.style.removeProperty(name);
    active = null;
  }

  function paint() {
    pending = 0;
    if (!active?.isConnected || reduced.matches || document.hidden) { reset(); return; }
    const rect = active.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (pointer.x - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (pointer.y - rect.top) / rect.height));
    active.style.setProperty('--glass-x', `${x * 100}%`);
    active.style.setProperty('--glass-y', `${y * 100}%`);
    active.style.setProperty('--glass-rx', `${(0.5 - y) * 2.4}deg`);
    active.style.setProperty('--glass-ry', `${(x - 0.5) * 2.4}deg`);
  }

  document.addEventListener('pointermove', (event) => {
    if (reduced.matches || !finePointer.matches || event.pointerType === 'touch') return;
    const next = event.target instanceof Element ? event.target.closest('.module-card') : null;
    if (next !== active) {
      reset(); active = next;
      active?.setAttribute('data-glass-active', '');
    }
    if (!active) return;
    pointer = { x: event.clientX, y: event.clientY };
    if (!pending) pending = requestAnimationFrame(paint);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', reset);
  document.addEventListener('scroll', reset, { passive: true, capture: true });
  document.addEventListener('visibilitychange', reset);
  window.addEventListener('blur', reset);
  window.addEventListener('hashchange', reset);
  reduced.addEventListener('change', reset);
  finePointer.addEventListener('change', reset);
}
