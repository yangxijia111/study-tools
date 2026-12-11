'use strict';

// Every module owns its CSS, including fixed pixel sizes. Preserve each original
// size and hierarchy instead of replacing everything with one body font size.
const typographyCss = `
  :root[data-workbench-text-enabled] [data-workbench-font] {
    font-size: calc(var(--workbench-font-base) * var(--workbench-text-scale)) !important;
  }
  :root[data-workbench-text-enabled] [data-workbench-line] {
    line-height: calc(var(--workbench-line-base) * var(--workbench-text-scale)) !important;
  }
`;

function installTypography() {
  const root = document.documentElement;
  let percent = 100;
  let scheduled = false;
  let full = false;
  const pending = new Set();
  const ignored = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'NOSCRIPT', 'CANVAS', 'VIDEO', 'AUDIO', 'IMG', 'IFRAME', 'OBJECT', 'EMBED', 'BR']);
  const candidate = node => node instanceof HTMLElement && !ignored.has(node.tagName);

  function measure(nodes) {
    // Disable the entire font rule while reading baselines. Otherwise inherited
    // sizes would be multiplied again on route changes and repeated adjustments.
    root.removeAttribute('data-workbench-text-enabled');
    const values = [];
    for (const node of nodes) {
      if (!candidate(node) || !node.isConnected) continue;
      const style = getComputedStyle(node);
      values.push([node, style.fontSize, style.lineHeight]);
    }
    for (const [node, font, line] of values) {
      node.style.setProperty('--workbench-font-base', font);
      node.setAttribute('data-workbench-font', '');
      if (line.endsWith('px')) {
        node.style.setProperty('--workbench-line-base', line);
        node.setAttribute('data-workbench-line', '');
      } else node.removeAttribute('data-workbench-line');
    }
    if (percent !== 100) root.setAttribute('data-workbench-text-enabled', '');
  }
  function all() { return document.querySelectorAll('body, body *'); }
  function schedule(nodes, remeasureAll = false) {
    if (percent === 100) return;
    if (remeasureAll) full = true;
    else for (const node of nodes) {
      if (!candidate(node)) continue;
      pending.add(node);
      for (const child of node.querySelectorAll('*')) if (candidate(child)) pending.add(child);
    }
    if (scheduled) return;
    if (!full && pending.size === 0) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      const nodes = full ? all() : [...pending];
      full = false; pending.clear();
      if (percent !== 100) measure(nodes);
    });
  }
  const observer = new MutationObserver(records => {
    const added = [];
    let stylesChanged = false;
    for (const record of records) {
      if (record.target instanceof HTMLStyleElement) stylesChanged = true;
      for (const node of record.addedNodes) {
        if (node instanceof HTMLStyleElement || node instanceof HTMLLinkElement) stylesChanged = true;
        else added.push(node);
      }
    }
    if (stylesChanged || added.length) schedule(added, stylesChanged);
  });
  observer.observe(document, { childList: true, subtree: true });
  const themeObserver = new MutationObserver(() => schedule([], true));
  themeObserver.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme'] });
  if (document.body) themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme'] });
  window.addEventListener('resize', () => schedule([], true));
  document.fonts?.ready.then(() => schedule([], true));
  window.__studyToolsTextSize = {
    set(value) {
      if (value === percent) return;
      percent = value;
      root.dataset.workbenchTextSize = String(value);
      root.style.setProperty('--workbench-text-scale', String(value / 100));
      if (value === 100) root.removeAttribute('data-workbench-text-enabled');
      else measure(all());
    },
  };
  root.dataset.workbenchTextSize = '100';
}

const installations = new WeakMap();
const watched = new WeakSet();
async function applyTextSize(wc, percent) {
  if (!Number.isInteger(percent) || percent < 80 || percent > 140 || percent % 10 !== 0) throw new Error('文字尺寸无效。');
  if (!wc || wc.isDestroyed()) return;
  if (!watched.has(wc)) {
    watched.add(wc);
    wc.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
      if (mainFrame && !inPlace) installations.delete(wc);
    });
  }
  let ready = installations.get(wc);
  if (!ready) {
    ready = (async () => {
      await wc.insertCSS(typographyCss, { cssOrigin: 'user' });
      await wc.executeJavaScript(`{
        if (!window.__studyToolsTextSize) (${installTypography.toString()})();
        window.__studyToolsTextSize.set(${percent});
      }`);
    })();
    installations.set(wc, ready);
    ready.catch(() => { if (installations.get(wc) === ready) installations.delete(wc); });
  }
  await ready;
  if (!wc.isDestroyed()) await wc.executeJavaScript(`window.__studyToolsTextSize?.set(${percent})`);
}

module.exports = { applyTextSize };
