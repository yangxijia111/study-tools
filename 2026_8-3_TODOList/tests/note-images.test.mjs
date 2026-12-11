import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { readAppSource } from './helpers/app-source.mjs';

const source = fs.readFileSync(new URL('../src/storage/primary.js', import.meta.url), 'utf8') + '\n' + readAppSource();
const fixture = fs.readFileSync(new URL('./fixtures/note-image.png', import.meta.url));
const image = id => ({ id, name: '截图.png', data: 'data:image/png;base64,' + fixture.toString('base64') });
async function page(factory = new IDBFactory(), storage = new Map()) {
  const c = vm.createContext({ indexedDB: factory, crypto: webcrypto, console,
    document: { addEventListener() {}, getElementById() { return null; } },
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) } });
  vm.runInContext(source + '\nglobalThis.api={DB,NoteImages,PrimaryStore};showToast=()=>{};updateStorageNotice=()=>{};', c);
  await c.api.DB.loadPrimary();
  return { ...c.api, c, factory, storage };
}

test('task and DDL images survive transactional reload, JSON restore and task trash recovery', async () => {
  const p = await page();
  const task = await p.DB.write('addTask', { title: '任务', notes: 'https://example.com', noteImages: [image('task-img')] });
  await p.DB.write('addDeadline', { title: '目标', targetDate: '2099-11-20', noteImages: [image('ddl-img')] });
  const q = await page(p.factory, p.storage);
  const exported = q.DB.validateData(JSON.parse(await q.DB.currentRaw()));
  assert.equal(exported.tasks[0].noteImages[0].data, image('task-img').data);
  const restored = await page();
  await restored.DB.replace(exported, restored.DB._lastRaw);
  assert.equal(restored.DB.deadlines[0].noteImages[0].data, image('ddl-img').data);
  await q.DB.write('deleteTask', task.id);
  assert.equal(q.DB._data.deletedTasks[0].task.noteImages.length, 1);
  await q.DB.write('restoreTask', q.DB._data.deletedTasks[0].id);
  assert.equal(q.DB.tasks[0].noteImages[0].data, image('task-img').data);
});

test('two pages adding different images merge without losing either attachment', async () => {
  const p = await page();
  const task = await p.DB.write('addTask', { title: '并发图片' });
  const q = await page(p.factory, p.storage);
  await Promise.all([
    p.DB.write('updateTask', task.id, { noteImages: [image('from-p')] }),
    q.DB.write('updateTask', task.id, { noteImages: [image('from-q')] })
  ]);
  const r = await page(p.factory, p.storage);
  assert.deepEqual(Array.from(r.DB.tasks[0].noteImages, img => img.id).sort(), ['from-p', 'from-q']);
});

test('invalid image URLs, duplicate IDs, unsupported formats and excessive payloads reject restore atomically', async () => {
  const p = await page();
  await p.DB.write('addTask', { title: '原始数据' });
  const raw = await p.DB.currentRaw();
  for (const images of [
    [{ ...image('x'), data: 'https://example.com/image.png' }],
    [{ ...image('x'), data: 'data:image/svg+xml;base64,PHN2Zz4=' }],
    [image('same'), image('same')],
    Array.from({ length: 11 }, (_, i) => image(`image-${i}`)),
    [{ ...image('x'), data: 'data:image/png;base64,' + 'a'.repeat(4 * 1024 * 1024) }]
  ]) {
    const data = JSON.parse(raw); data.tasks[0].noteImages = images;
    await assert.rejects(p.DB.replace(data, p.DB._lastRaw));
    assert.equal(await p.DB.currentRaw(), raw);
  }
});

test('queued image processing cannot leak into another editor session or silently race Save', async () => {
  const p = await page();
  let completeRead;
  p.c.FileReader = class {
    readAsDataURL() { completeRead = () => { this.result = image('x').data; this.onload(); }; }
  };
  p.c.Image = class {
    naturalWidth = 640; naturalHeight = 360;
    set src(value) { this.onload(); }
  };
  const file = { type: 'image/png', size: fixture.length, name: 'test.png' };
  p.NoteImages.set('task');
  const adding = p.NoteImages.add('task', [file]);
  assert.equal(p.NoteImages.ready('task'), false);
  await new Promise(setImmediate);
  p.NoteImages.set('task', [image('another-task')]);
  completeRead(); await adding;
  assert.equal(p.NoteImages.get('task').length, 1);
  assert.equal(p.NoteImages.get('task')[0].id, 'another-task');
  assert.equal(p.NoteImages.ready('task'), true);
  const normal = p.NoteImages.add('task', [file]);
  await new Promise(setImmediate); completeRead(); await normal;
  assert.equal(p.NoteImages.get('task').length, 2);
});

test('file failures leave existing images intact and allow subsequent additions', async () => {
  const p = await page();
  p.NoteImages.set('task', [image('kept')]);
  await p.NoteImages.add('task', [{ type: 'text/plain', size: 4, name: 'text.txt' }, { type: 'image/png', size: 21 * 1024 * 1024, name: 'too-large.png' }]);
  assert.equal(p.NoteImages.get('task').length, 1);
  assert.equal(p.NoteImages.ready('task'), true);
});

test('paste and file-drop handlers add images, preserve text paste and prevent accidental navigation', async () => {
  const p = await page();
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {
      listeners: {}, classList: { add() {}, remove() {} },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      querySelector(selector) { return node(id + selector); },
      querySelectorAll() { return []; }
    });
    return nodes.get(id);
  };
  p.c.document.getElementById = node;
  const globalHandlers = {};
  p.c.document.addEventListener = (type, handler) => { globalHandlers[type] = handler; };
  p.c.FileReader = class {
    readAsDataURL() { this.result = image('x').data; this.onload(); }
  };
  p.c.Image = class { naturalWidth = 640; naturalHeight = 360; set src(value) { this.onload(); } };
  p.NoteImages.init();
  const el = node('task-note-images');
  let prevented = false;
  const preventDefault = () => { prevented = true; };
  el.listeners.paste({ clipboardData: { items: [] }, preventDefault });
  assert.equal(prevented, false, 'plain text uses browser paste');
  const file = { type: 'image/png', size: fixture.length, name: 'pasted.png' };
  el.listeners.paste({ clipboardData: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }], getData: () => '' }, target: {}, preventDefault });
  await new Promise(setImmediate);
  assert.equal(prevented, true);
  assert.equal(p.NoteImages.get('task').length, 1);
  prevented = false;
  node('deadline-note-images').listeners.drop({ dataTransfer: { types: ['Files'], files: [file, file] }, preventDefault });
  await new Promise(setImmediate);
  assert.equal(prevented, true);
  assert.equal(p.NoteImages.get('deadline').length, 2);
  prevented = false;
  globalHandlers.drop({ dataTransfer: { types: ['Files'] }, preventDefault });
  assert.equal(prevented, true, 'dropping outside the editor must not navigate away');
});

test('large static images resize locally and keep their aspect ratio', async () => {
  const p = await page();
  p.c.FileReader = class { readAsDataURL() { this.result = image('x').data; this.onload(); } };
  p.c.Image = class { naturalWidth = 4000; naturalHeight = 2400; set src(value) { this.onload(); } };
  let drawn = false;
  const canvas = { getContext() { return { drawImage() { drawn = true; } }; }, toDataURL(type, quality) {
    assert.equal(type, 'image/webp'); assert.equal(quality, .85); return image('x').data;
  } };
  p.c.document.createElement = () => canvas;
  await p.NoteImages.add('task', [{ type: 'image/png', size: 1024 * 1024, name: 'large.png' }]);
  assert.equal(drawn, true);
  assert.equal(canvas.width, 2000); assert.equal(canvas.height, 1200);
  assert.equal(p.NoteImages.get('task').length, 1);
});
