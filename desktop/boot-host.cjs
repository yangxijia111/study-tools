'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { WebContentsView } = require('electron');

function mountBootAnimation({ win, ipcMain, dataDir, onChange, restoreFocus }) {
  const filename = path.join(dataDir, 'boot-animation.json');
  const defaults = { enabled: true, muted: false };
  let settings = { ...defaults };
  let view = null;
  let leaving = false;
  let watchdog;
  let lastReason = null;
  const safeSettingsFile = () => {
    for (const file of [filename, `${filename}.tmp`]) {
      if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw new Error('开屏设置路径不能包含链接。');
    }
  };
  try {
    safeSettingsFile();
    const value = JSON.parse(fs.readFileSync(filename, 'utf8'));
    for (const key of Object.keys(defaults)) if (typeof value?.[key] === 'boolean') settings[key] = value[key];
  } catch { /* A missing or damaged preference cannot prevent app startup. */ }

  function saveSettings(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
      Object.keys(patch).some((key) => !Object.hasOwn(defaults, key) || typeof patch[key] !== 'boolean')) {
      throw new Error('开屏设置无效。');
    }
    safeSettingsFile();
    const next = { ...settings, ...patch };
    fs.writeFileSync(`${filename}.tmp`, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(`${filename}.tmp`, filename);
    settings = next;
    onChange();
    return { ...settings };
  }
  function finish(reason = 'error') {
    if (!view) return;
    const previous = view;
    view = null;
    leaving = false;
    lastReason = reason;
    clearTimeout(watchdog);
    if (!win.isDestroyed()) win.contentView.removeChildView(previous);
    if (!previous.webContents.isDestroyed()) previous.webContents.close();
    onChange();
    if (reason !== 'closed' && !win.isDestroyed()) restoreFocus();
  }
  const layout = () => {
    if (!view || win.isDestroyed()) return;
    const [width, height] = win.getContentSize();
    view.setBounds({ x: 0, y: 0, width: Math.max(1, width), height: Math.max(1, height) });
    win.contentView.addChildView(view);
  };
  function start({ force = false } = {}) {
    if (view || (!force && !settings.enabled)) return { ok: true, playing: Boolean(view) };
    lastReason = null;
    leaving = false;
    const current = new WebContentsView({ webPreferences: {
      preload: path.join(__dirname, 'boot-preload.cjs'), contextIsolation: true,
      nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false,
      backgroundThrottling: false,
    } });
    current.setBackgroundColor('#00000000');
    view = current;
    layout();
    const wc = current.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (event, url) => { if (url !== 'study://hub/boot.html') event.preventDefault(); });
    wc.on('will-redirect', (event) => event.preventDefault());
    wc.on('will-attach-webview', (event) => event.preventDefault());
    wc.on('render-process-gone', () => { if (view === current) finish('error'); });
    wc.on('destroyed', () => { if (view === current) finish('error'); });
    wc.on('did-fail-load', (_event, code, _message, _url, mainFrame) => {
      if (mainFrame && code !== -3 && view === current) finish('error');
    });
    watchdog = setTimeout(() => { if (view === current) finish('timeout'); }, 24000);
    void wc.loadURL('study://hub/boot.html').then(() => {
      if (view === current) wc.focus();
    }).catch(() => { if (view === current) finish('error'); });
    onChange();
    return { ok: true, playing: true };
  }
  const handle = (name, callback) => ipcMain.handle(`boot:${name}`, (event, ...args) => {
    const wc = view?.webContents;
    if (!wc || wc.isDestroyed() || event.sender !== wc || event.senderFrame !== wc.mainFrame ||
      event.senderFrame.url !== 'study://hub/boot.html') throw new Error('拒绝不可信的开屏请求。');
    return callback(...args);
  });
  handle('settings', () => ({ ...settings }));
  handle('ready', () => {
    if (win.isVisible()) return true;
    const current = view;
    return new Promise((resolve) => {
      let timer;
      const done = () => {
        clearTimeout(timer);
        win.removeListener('show', done);
        current?.webContents.removeListener('destroyed', done);
        resolve(!win.isDestroyed() && win.isVisible() && view === current);
      };
      win.once('show', done);
      current?.webContents.once('destroyed', done);
      timer = setTimeout(done, 8000);
    });
  });
  handle('muted', (muted) => saveSettings({ muted }));
  handle('leaving', () => {
    if (!leaving) {
      leaving = true;
      onChange();
    }
    return { ok: true };
  });
  handle('finish', (reason) => {
    if (!['ended', 'skipped', 'error', 'timeout'].includes(reason)) throw new Error('开屏状态无效。');
    const current = view;
    setImmediate(() => { if (view === current) finish(reason); });
    return { ok: true };
  });
  return { start, layout, raise: layout, saveSettings, getSettings: () => ({ ...settings }),
    isActive: () => Boolean(view), isLeaving: () => Boolean(view) && leaving, lastReason: () => lastReason, close: () => finish('closed') };
}
module.exports = { mountBootAnimation };
