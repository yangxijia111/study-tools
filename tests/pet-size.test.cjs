'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PET_SCALES, petLayout } = require('../desktop/pet-size.cjs');
const { createAssistant } = require('../desktop/assistant.cjs');

test('桌宠尺寸保存后重建服务仍保留，非法值不覆盖已有配置，旧配置使用默认尺寸', () => {
  const parent = path.resolve(__dirname, '../.cache/pet-size-tests');
  fs.mkdirSync(parent, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(parent, 'case-'));
  const create = () => createAssistant({ dataDir, safeStorage: { decryptString: () => '' }, nativeImage: {}, emit() {} });
  let service = create();
  try {
    assert.equal(service.getSettings().petScale, 1);
    service.saveSettings({ petScale: 1.75 });
    for (const invalid of [0, 3, 1.1, '1.5', null, NaN, Infinity, {}, true]) {
      assert.throws(() => service.saveSettings({ petScale: invalid }), /桌宠尺寸无效/);
      assert.equal(service.getSettings().petScale, 1.75);
    }
    service.shutdown(); service = create();
    assert.equal(service.getSettings().petScale, 1.75);
    service.saveSettings({ petBubblesEnabled: false });
    assert.equal(service.getSettings().petScale, 1.75, '其他偏好保存不重置尺寸');
    service.shutdown();
    const file = path.join(dataDir, 'assistant/settings.json');
    const saved = JSON.parse(fs.readFileSync(file));
    saved.petScale = 'broken'; fs.writeFileSync(file, JSON.stringify(saved));
    service = create();
    assert.equal(service.getSettings().petScale, 1, '损坏的尺寸偏好安全回退');
  } finally { service.shutdown(); }
});

test('全部尺寸及边缘位置下，桌宠和气泡均位于工作台内容区域，气泡不改变角色大小', () => {
  for (const [width, height, top] of [[1500, 960, 82], [1120, 761, 82], [600, 450, 123]]) {
    for (const scale of PET_SCALES) {
      for (const position of [undefined, { x: -1000, y: -1000 }, { x: 10000, y: 10000 }, { x: 300, y: 200 }]) {
        const normal = petLayout({ width, height, top, scale, position });
        for (const bubble of [false, true]) {
          const layout = petLayout({ width, height, top, scale, position, bubble });
          const b = layout.bounds;
          assert(b.x >= 0 && b.y >= top && b.x + b.width <= width && b.y + b.height <= height,
            JSON.stringify({ width, height, scale, position, bubble, layout }));
          assert.equal(layout.petWidth, normal.petWidth);
          assert.equal(layout.canvasHeight, normal.canvasHeight);
          assert(layout.petLeft >= 0 && layout.petLeft + layout.petWidth <= b.width);
          assert.equal(b.y + b.height - layout.petBottom, layout.anchor.y + normal.bounds.height - Math.round(8 * normal.petWidth / 184));
        }
      }
    }
  }
});

test('回答期间允许单独调整尺寸，不中断请求或放开其他设置修改', async () => {
  const parent = path.resolve(__dirname, '../.cache/pet-size-tests');
  fs.mkdirSync(parent, { recursive: true });
  const service = createAssistant({ dataDir: fs.mkdtempSync(path.join(parent, 'busy-')),
    safeStorage: { isEncryptionAvailable: () => true, encryptString: key => Buffer.from(key), decryptString: data => data.toString() },
    nativeImage: {}, emit() {},
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })),
  });
  try {
    service.saveSettings({ apiKey: 'offline-test-only' });
    const request = service.ask({ text: '测试尺寸调整', attachmentIds: [] });
    assert.equal(service.getSettings().busy, true);
    assert.equal(service.saveSettings({ petScale: 1.5 }).petScale, 1.5);
    assert.equal(service.getSettings().busy, true);
    assert.throws(() => service.saveSettings({ petScale: 2, memoryEnabled: false }), /等待当前回答/);
    service.cancel();
    assert.equal((await request).cancelled, true);
  } finally { service.shutdown(); }
});
