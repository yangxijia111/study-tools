'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Timeline } = require('../desktop/ui/pet-performance.js');
const ui = path.resolve(__dirname, '../desktop/ui');
const read = file => fs.readFileSync(path.join(ui, file), 'utf8');

function element() {
  return { dataset: {}, style: { setProperty(key, value) { this[key] = value; } }, listeners: {}, attrs: {}, children: [],
    addEventListener(name, fn) { this.listeners[name] = fn; }, setAttribute(key, value) { this.attrs[key] = value; },
    removeAttribute(key) { delete this.attrs[key]; }, hasAttribute(key) { return key in this.attrs; },
    append(...items) { this.children.push(...items); }, querySelectorAll() { return []; },
    querySelector() { return this.fill ||= element(); }, pause() {}, load() {}, remove() {} };
}
async function settle() { for (let index = 0; index < 8; index++) await Promise.resolve(); }

function bootFixture({ ready = true, reduced = false } = {}) {
  let now = 0, sequence = 0;
  const frames = new Map(), timers = new Map(), calls = [];
  const elements = new Map();
  const document = { body: { dataset: {} }, getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); } };
  const window = { ...element(), matchMedia: () => ({ matches: reduced }), bootAnimation: {
    async readyToPlay() { calls.push('ready'); return ready; },
    async leaving() { calls.push('leaving'); }, async finish(reason) { calls.push(reason); },
  } };
  const context = vm.createContext({ window, document, AbortController, performance: { now: () => now },
    requestAnimationFrame(fn) { frames.set(++sequence, fn); return sequence; }, cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(fn, delay) { timers.set(++sequence, { fn, due: now + delay }); return sequence; }, clearTimeout(id) { timers.delete(id); },
  });
  vm.runInContext(read('boot.js'), context);
  async function step(time) {
    now = time;
    const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn(now));
    for (const [id, timer] of [...timers]) if (timer.due <= now) { timers.delete(id); timer.fn(); }
    await settle();
  }
  return { document, window, calls, frames, timers, step };
}

test('原创开屏调用宿主准备与正常完成，清理时钟且只完成一次', async () => {
  const f = bootFixture(); await settle();
  assert.deepEqual(f.calls, ['ready']);
  await f.step(0); assert.equal(f.document.body.dataset.phase, 'playing');
  await f.step(2000); assert.equal(f.document.getElementById('boot-progress').attrs['aria-valuenow'], '50');
  await f.step(4000); assert.equal(f.document.body.dataset.phase, 'leaving');
  await f.step(4320); assert.deepEqual(f.calls, ['ready', 'leaving', 'ended']);
  assert.equal(f.frames.size, 0); assert.equal(f.timers.size, 0);
  f.window.listeners.keydown({ code: 'Escape', preventDefault() {} }); await f.step(5000);
  assert.deepEqual(f.calls, ['ready', 'leaving', 'ended']);
});

test('开屏 Escape 与宿主准备失败都有确定退出路径', async () => {
  const skipped = bootFixture({ reduced: true }); await settle(); await skipped.step(0);
  skipped.window.listeners.keydown({ code: 'Escape', preventDefault() {} }); await skipped.step(160);
  assert.deepEqual(skipped.calls, ['ready', 'leaving', 'skipped']);
  const failed = bootFixture({ ready: false }); await settle(); await failed.step(320);
  assert.deepEqual(failed.calls, ['ready', 'leaving', 'error']);
  assert.equal(failed.timers.size, 0);
});

test('原创桌宠装载 SVG，保留动作、拖动、隐藏接口并能绘制表情', async () => {
  let now = 0;
  const images = [], manifest = JSON.parse(read('assets/agnes/manifest.json'));
  const document = { hidden: false, addEventListener() {} };
  const window = { AgnesAnimation: { Timeline }, devicePixelRatio: 1 };
  const context = vm.createContext({ window, document, URL, Math,
    location: { href: 'https://study.invalid/assistant.html' }, performance: { now: () => now },
    matchMedia: () => ({ matches: false }), requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    fetch: async () => ({ ok: true, json: async () => manifest }),
    Image: class { set src(value) { images.push(value); } async decode() {} },
  });
  vm.runInContext(read('pet-reference.js'), context); vm.runInContext(read('pet-motion.js'), context);
  const pet = new window.AgnesPet([{ getClientRects: () => [{}] }]); await pet.ready;
  assert.equal(pet.loaded, true); assert.equal(images.length, 1); assert.match(images[0], /study-bot\.svg$/);
  assert.equal(pet.video, undefined);
  const operations = [];
  const ctx = new Proxy({}, { get(_target, key) { return (...args) => { if (key === 'drawImage') operations.push(args); }; }, set() { return true; } });
  for (const action of ['idle', 'think', 'talk', 'wave', 'stretch', 'sleep', 'game', 'doze', 'icecream', 'shy']) {
    pet.reset(action, 0); pet.reference.draw(ctx, pet.poseAt(1200));
  }
  assert.equal(operations.length, 10);
  pet.reset('idle', 0); now = 100; pet.drag(140); assert.equal(pet.poseAt(300).action, 'lift');
  now = 350; pet.release(); assert.equal(pet.poseAt(350).action, 'land');
  pet.setVisible(false); assert.equal(pet.animationFrame, null);
});

test('壁纸保持既有偏好并在切换、失焦、设置和减少动态效果时正确同步', async () => {
  const nodes = new Map();
  for (const id of ['workspace-wallpaper', 'workspace-wallpaper-video', 'wallpaper-motion', 'wallpaper-dim', 'wallpaper-dim-value', 'wallpaper-status', 'wallpaper-choices', 'wallpaper-name']) nodes.set(id, element());
  let focused = true, stateListener, saved = JSON.stringify({ background: 'crimson-voyage', motion: true, darkness: 32 });
  const reduced = { ...element(), matches: false };
  const document = { ...element(), hidden: false, hasFocus: () => focused, documentElement: element(), getElementById: id => nodes.get(id), createElement: () => element() };
  const window = { ...element(), studyTools: { onState(fn) { stateListener = fn; }, async getState() { return { active: null, bootActive: false, settingsOpen: false }; } } };
  const source = read('design/wallpaper.js').replace(/^import[^\n]*\n/, '').replace('export function installWallpaper', 'function installWallpaper');
  const context = vm.createContext({ window, document, URLSearchParams, location: { search: '' }, matchMedia: () => reduced,
    localStorage: { getItem: () => saved, setItem(_key, value) { saved = value; } }, imageChangeKey: 'images',
    installImageUpload: () => ({ reportError(error) { throw error; } }), listImages: async () => [],
  });
  vm.runInContext(`${source}\ninstallWallpaper();`, context); await settle();
  const layer = nodes.get('workspace-wallpaper'), video = nodes.get('workspace-wallpaper-video');
  assert.equal(document.documentElement.dataset.wallpaper, 'crimson-voyage');
  assert.equal(layer.dataset.mode, 'animated'); assert.match(video.poster, /crimson-voyage\.svg$/);
  assert.equal(video.dataset.src, undefined);
  stateListener({ active: null, settingsOpen: true }); assert.equal(layer.dataset.mode, 'static');
  stateListener({ active: null, settingsOpen: false }); focused = false; window.listeners.blur(); assert.equal(layer.dataset.mode, 'static');
  focused = true; window.listeners.focus(); assert.equal(layer.dataset.mode, 'animated');
  reduced.matches = true; reduced.listeners.change(); assert.equal(layer.dataset.mode, 'static');
  nodes.get('wallpaper-choices').children[2].listeners.click(); assert.equal(document.documentElement.dataset.wallpaper, 'silver-mist');
  assert.match(saved, /silver-mist/);
});

test('公开内置媒体仅包含原创 SVG 与兼容 PNG，无旧视频和轮廓数据引用', () => {
  const walk = directory => fs.readdirSync(directory, { withFileTypes: true }).flatMap(item => item.isDirectory() ? walk(path.join(directory, item.name)) : [path.join(directory, item.name)]);
  const files = ['assets/agnes', 'assets/wallpapers', 'boot'].filter(folder => fs.existsSync(path.join(ui, folder))).flatMap(folder => walk(path.join(ui, folder)));
  assert(files.every(file => !/\.(?:mp4|webm|webp|jpg)$/i.test(file)));
  const manifest = JSON.parse(read('assets/agnes/manifest.json'));
  assert.equal(manifest.renderer, 'original-svg'); assert.deepEqual(manifest.videoActions, {});
  assert(fs.existsSync(path.join(ui, 'assets/agnes', manifest.image)));
  assert(fs.existsSync(path.join(ui, 'assets/agnes', manifest.fallback)));
  for (const file of ['boot.html', 'boot.js', 'boot.css', 'index.html', 'design/wallpaper.js', 'design/wallpaper.css', 'pet-flow.js']) {
    assert.doesNotMatch(read(file), /ScreenOn|motion-flow\.png|three-view\.png|\/(?:crimson-night|crimson-voyage|silver-mist)(?:-poster\.jpg|\.mp4)/, file);
  }
  const boot = read('boot.html'); assert.doesNotMatch(boot, /<video|<audio/); assert.match(boot, /study-bot\.svg/);
  for (const file of files.filter(file => file.endsWith('.svg'))) {
    const svg = fs.readFileSync(file, 'utf8'); assert.doesNotMatch(svg, /https?:\/\/(?!www\.w3\.org\/2000\/svg)|<image\b|<script\b|data:image/);
  }
});
