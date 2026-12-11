'use strict';
const fs = require('node:fs');
const path = require('node:path');

function createWorkbenchSettings({ dataDir, moduleIds }) {
  const defaults = { theme: 'dark', uiOpacity: 80, zoom: 100, textSize: 100, alwaysOnTop: false, startupPage: 'home' };
  const validPage = (value) => ['home', 'last', ...moduleIds].includes(value);
  const valid = (key, value) => {
    if (key === 'theme') return value === 'dark' || value === 'light';
    if (key === 'uiOpacity') return Number.isInteger(value) && value >= 30 && value <= 100 && value % 5 === 0;
    if (key === 'zoom') return Number.isInteger(value) && value >= 90 && value <= 125 && value % 5 === 0;
    if (key === 'textSize') return Number.isInteger(value) && value >= 80 && value <= 140 && value % 10 === 0;
    if (key === 'alwaysOnTop') return typeof value === 'boolean';
    if (key === 'startupPage') return typeof value === 'string' && validPage(value);
    return false;
  };
  const filename = path.join(dataDir, 'workbench-settings.json');
  const safeFile = () => {
    for (const file of [filename, `${filename}.tmp`]) {
      if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw new Error('工作台设置路径不能包含链接。');
    }
  };
  let settings = { ...defaults };
  let lastModule = null;
  let loadError = null;
  try {
    safeFile();
    const saved = JSON.parse(fs.readFileSync(filename, 'utf8'));
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('配置格式无效');
    for (const key of Object.keys(defaults)) if (valid(key, saved[key])) settings[key] = saved[key];
    if (moduleIds.includes(saved.lastModule)) lastModule = saved.lastModule;
  } catch (error) {
    if (error.code !== 'ENOENT') loadError = new Error(`工作台设置读取失败：${error.message}`);
  }

  function write(next, last) {
    safeFile();
    const temp = `${filename}.tmp`;
    try {
      fs.writeFileSync(temp, JSON.stringify({ ...next, lastModule: last }, null, 2), 'utf8');
      fs.renameSync(temp, filename);
    } catch (error) {
      try { fs.rmSync(temp, { force: true }); } catch { /* preserve the original write error */ }
      throw error;
    }
    settings = next;
    lastModule = last;
    loadError = null;
  }
  return {
    get: () => ({ ...settings }),
    status: () => ({ ok: loadError === null, error: loadError?.message ?? null }),
    defaults: () => ({ ...defaults }),
    save(patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
        Object.keys(patch).some(key => !Object.hasOwn(defaults, key) || !valid(key, patch[key]))) {
        throw new Error('工作台设置无效。');
      }
      write({ ...settings, ...patch }, lastModule);
      return { ...settings };
    },
    remember(id) {
      if (id === lastModule || !moduleIds.includes(id)) return { ok: true };
      if (loadError) throw loadError;
      write({ ...settings }, id);
      return { ok: true };
    },
    startupModule: () => settings.startupPage === 'last' ? lastModule
      : settings.startupPage === 'home' ? null : settings.startupPage,
  };
}
module.exports = { createWorkbenchSettings };
