'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');

function createDesktopPet({ appRoot, dataDir, packaged = false }) {
  const workspace = packaged ? path.resolve(appRoot, '../..') : appRoot;
  const profile = path.join(dataDir, 'desktop-pet');
  const preferences = path.join(dataDir, 'desktop-pet-mode.json');
  const bundled = path.resolve(appRoot, '../companion/AgnesDesktop/AgnesDesktop.exe');
  const python = path.join(appRoot, '.cache/pet-runtime/venv/Scripts/python.exe');
  const commands = path.join(profile, 'commands');
  let starting;
  function state() {
    let runtime;
    try {
      runtime = JSON.parse(fs.readFileSync(path.join(profile, 'runtime.json'), 'utf8'));
      process.kill(runtime.pid, 0);
    } catch { runtime = null; }
    return { available: fs.existsSync(packaged ? bundled : python), running: Boolean(runtime), profile, runtime };
  }
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function command(action, extra = {}) {
    if (!['status', 'talk', 'settings', 'chat', 'quit', 'snapshot'].includes(action)) throw new Error('桌宠命令无效。');
    if (!state().running) throw new Error('请先启动完整桌面模式。');
    fs.mkdirSync(commands, { recursive: true });
    const request = path.join(commands, randomUUID());
    fs.writeFileSync(request + '.tmp', JSON.stringify({ ...extra, action }));
    fs.renameSync(request + '.tmp', request + '.json');
    const timeout = Date.now() + 15000;
    while (Date.now() < timeout) {
      if (fs.existsSync(request + '.reply')) {
        const result = JSON.parse(fs.readFileSync(request + '.reply', 'utf8'));
        fs.unlinkSync(request + '.reply');
        if (!result.ok) throw new Error(result.error);
        return result.result;
      }
      await sleep(80);
    }
    throw new Error('桌宠尚未响应，请查看桌宠日志。');
  }
  async function launch() {
    if (state().running) return state();
    if (!state().available) throw new Error('桌宠运行环境尚未准备，请运行 node scripts/setup-desktop-pet.mjs。');
    const temp = path.join(profile, 'tmp');
    fs.mkdirSync(temp, { recursive: true });
    const env = { ...process.env, STUDY_PET_ROOT: workspace, STUDY_PET_DATA: profile,
      STUDY_PET_ART: path.join(appRoot, 'desktop/ui/assets/agnes/agnes-hd.png'),
      TEMP: temp, TMP: temp, TMPDIR: temp, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' };
    if (!packaged) env.PYTHONPATH = [path.join(appRoot, 'desktop/companion'), path.join(appRoot, 'vendor/dsh-pet-indesktop')].join(path.delimiter);
    const logfile = fs.openSync(path.join(profile, 'launcher.log'), 'a');
    const child = spawn(packaged ? bundled : python,
      packaged ? [] : [path.join(appRoot, 'desktop/companion/bootstrap.py')],
      { cwd: workspace, env, windowsHide: true, detached: true, stdio: ['ignore', logfile, logfile] });
    fs.closeSync(logfile);
    let failure;
    child.on('error', error => { failure = error; });
    child.on('exit', code => { if (code) failure = new Error('桌宠启动失败，请查看 launcher.log。'); });
    child.unref();
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      if (failure) throw failure;
      if (state().running) {
        fs.writeFileSync(preferences, JSON.stringify({ enabled: true }, null, 2));
        return state();
      }
      await sleep(150);
    }
    throw new Error('桌宠启动超时，请查看桌宠日志。');
  }
  async function start() {
    if (!starting) starting = launch().finally(() => { starting = null; });
    return starting;
  }
  async function stop() {
    if (state().running) {
      await command('quit');
      const deadline = Date.now() + 10000;
      while (state().running && Date.now() < deadline) await sleep(100);
      if (state().running) throw new Error('请先处理桌宠设置中的保存提示，再退出桌面模式。');
    }
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(preferences, JSON.stringify({ enabled: false }, null, 2));
    return { stopped: true };
  }
  function shouldStart() {
    try { return JSON.parse(fs.readFileSync(preferences, 'utf8')).enabled === true; }
    catch { return false; }
  }
  return { start, stop, state, command, shouldStart };
}
module.exports = { createDesktopPet };
