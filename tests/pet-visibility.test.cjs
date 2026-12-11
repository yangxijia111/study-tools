'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Timeline } = require('../desktop/ui/pet-performance.js');

function fixture() {
  const frames = new Map(), listeners = new Map();
  let id = 0;
  const document = { hidden: false, addEventListener: (name, fn) => listeners.set(name, fn) };
  const window = { AgnesAnimation: { Timeline } };
  const context = vm.createContext({ window, document, performance: { now: () => 0 },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (fn) => { frames.set(++id, fn); return id; },
    cancelAnimationFrame: (key) => frames.delete(key),
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../desktop/ui/pet-motion.js'), 'utf8'), context);
  // Asset I/O is unrelated to the visibility seam. Exercise the actual constructor/draw/setVisible.
  window.AgnesPet.prototype.load = async function () { this.loaded = true; };
  const pet = new window.AgnesPet([{ getClientRects: () => [{}] }]);
  let renders = 0;
  pet.render = () => { renders++; };
  const videos = Array.from({ length: 7 }, () => ({ active: false, ready: true, setActive(value) { this.active = value; } }));
  [pet.video, pet.dragVideo, pet.gameVideo, pet.dozeVideo, pet.icecreamVideo, pet.stretchVideo, pet.shyVideo] = videos;
  const step = (time) => {
    const callbacks = [...frames.values()]; frames.clear();
    callbacks.forEach((fn) => fn(time));
  };
  return { pet, frames, document, listeners, videos, step, renders: () => renders };
}

test('host hidden pauses every video and cancels all drawing work until shown', async () => {
  const f = fixture();
  await f.pet.ready;
  f.step(1000);
  assert.equal(f.renders(), 1);
  f.videos.forEach((video) => { video.active = true; });
  f.pet.setVisible(false);
  assert.equal(f.frames.size, 0);
  assert(f.videos.every((video) => !video.active));
  f.pet.draw(2000); // A callback already in flight cannot restart the loop.
  assert.equal(f.renders(), 1);
  assert.equal(f.frames.size, 0);
  f.pet.setVisible(true);
  f.pet.setVisible(true);
  assert.equal(f.frames.size, 1);
  f.step(3000);
  assert.equal(f.renders(), 2);
  assert.equal(f.frames.size, 1);
});
test('document visibility and host visibility jointly control the animation loop', async () => {
  const f = fixture();
  await f.pet.ready;
  f.document.hidden = true;
  f.listeners.get('visibilitychange')();
  assert.equal(f.frames.size, 0);
  f.pet.setVisible(false);
  f.document.hidden = false;
  f.listeners.get('visibilitychange')();
  assert.equal(f.frames.size, 0);
  f.pet.setVisible(true);
  assert.equal(f.frames.size, 1);
  f.step(1000);
  assert.equal(f.renders(), 1);
});
