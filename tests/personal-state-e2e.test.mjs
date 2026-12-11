import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';

// 与生产 evaluate/toString 路径相同，直接执行渲染器函数；不加载 GUI 或磁盘数据。
const source = fs.readFileSync(new URL('../scripts/personal-state-e2e.mjs', import.meta.url), 'utf8');
const start = source.indexOf('async function storageSnapshot(');
const end = source.indexOf('\nasync function frozenStorage(', start);
assert(start >= 0 && end > start, '渲染器快照 seam 必须存在');
const snapshotSource = source.slice(start, end);
const id = 'custom-00000000-0000-4000-8000-000000000001';
const otherId = 'custom-00000000-0000-4000-8000-000000000002';
const dataUrl = value => `data:image/jpeg;base64,${Buffer.from(value).toString('base64')}`;
const crop = dataUrl('合成裁剪内容');
const oldCrop = dataUrl('旧合成裁剪内容');
const original = dataUrl('合成原图内容');
const preset = (name, video = false) => `study://hub/assets/wallpapers/${name}${video ? '.mp4' : '-poster.jpg'}`;
const sha256 = value => createHash('sha256').update(value).digest('hex');
const image = (imageId = id, content = crop) => ({ id: imageId, source: new Blob(['合成原图内容'], { type: 'image/jpeg' }), image: content, crop: { x: 0, y: 0, zoom: 1 } });

function harness({ selected = id, dataset = selected, images = [image()], background = `url("${crop}")`, inlineBackground = background,
  poster = crop, videoSource = '', videoOpacity = '0', mode = 'static', missingLayer = false, missingVideo = false, frozen = false,
  resources = new Map(), unavailable = false } = {}) {
  const reads = [];
  const layer = { dataset: { mode }, style: { backgroundImage: inlineBackground } };
  const video = { poster, src: videoSource, currentSrc: videoSource, dataset: {}, getAttribute: name => name === 'src' ? videoSource : name === 'poster' ? poster : null };
  const database = {
    objectStoreNames: { contains: name => name === 'images' }, close() {},
    transaction(store, access) {
      assert.equal(store, 'images'); assert.equal(access, 'readonly');
      const transaction = { objectStore: () => ({ getAll: () => {
        const request = {};
        queueMicrotask(() => { request.result = images; request.onsuccess(); transaction.oncomplete(); });
        return request;
      } }) };
      return transaction;
    },
  };
  const context = {
    options: { kind: 'wallpaper', dom: !frozen }, Blob, TextEncoder, Uint8Array, URL, atob, crypto: webcrypto,
    localStorage: { getItem: key => { assert.equal(key, 'studyTools.wallpaper.v1'); return selected === null ? null : JSON.stringify({ background: selected, motion: false }); } },
    indexedDB: { databases: async () => [{ name: 'studyTools.wallpaper.images.v1', version: 1 }], open: () => {
      const request = {};
      queueMicrotask(() => { request.result = database; request.onsuccess(); });
      return request;
    } },
    createImageBitmap: async () => ({ width: 16, height: 9, close() {} }),
    document: { baseURI: 'study://hub/index.html', documentElement: { dataset: { wallpaper: dataset } }, getElementById: name => {
      assert.equal(frozen, false, '冻结快照不得读取渲染层');
      return name === 'workspace-wallpaper' ? (missingLayer ? null : layer) : name === 'workspace-wallpaper-video' ? (missingVideo ? null : video) : null;
    } },
    getComputedStyle: element => element === layer ? { backgroundImage: background } : { opacity: videoOpacity, display: 'block', visibility: 'visible' },
    fetch: async url => {
      reads.push(String(url));
      if (unavailable) return new Response(null, { status: 404 });
      if (resources.has(String(url))) return new Response(resources.get(String(url)));
      if (String(url).startsWith('data:')) return fetch(url);
      if (String(url).startsWith('study://hub/assets/wallpapers/')) return new Response(new Blob(['合成预设海报内容'], { type: 'image/jpeg' }));
      throw new Error('测试禁止外部资源');
    },
  };
  return { run: () => vm.runInNewContext(`(${snapshotSource})(options)`, context), reads };
}

test('首次与第二次快照均拒绝 dataset 正确但仍显示旧裁剪的假阳性', async () => {
  for (let pass = 0; pass < 2; pass++) {
    assert.equal((await harness().run()).applied, true);
    for (const options of [{ background: `url("${oldCrop}")` }, { poster: oldCrop }]) {
      assert.equal((await harness(options).run()).applied, false, `第 ${pass + 1} 次启动不能仅凭 dataset 接受错误裁剪绑定`);
    }
  }
});

test('自定义图片必须同时绑定实际计算背景和 video poster', async () => {
  for (const options of [
    { background: `url("${oldCrop}")` },
    { poster: oldCrop },
    { background: `url("${original}")`, poster: original },
    { background: `url("${preset('crimson-night')}")`, poster: preset('crimson-night') },
    { inlineBackground: `url("${crop}")`, background: `url("${oldCrop}")` },
    { background: 'none' }, { poster: '' }, { missingLayer: true }, { missingVideo: true },
    { videoSource: preset('crimson-night', true), videoOpacity: '1', mode: 'video' },
    { images: [image(otherId)] },
  ]) assert.equal((await harness(options).run()).applied, false);
});

test('裁剪内容哈希可匹配 blob URL，证据不泄露图片、选择 ID 或 URL', async () => {
  const url = 'blob:study://hub/00000000-0000-4000-8000-000000000003';
  const blob = new Blob([Buffer.from('合成裁剪内容')], { type: 'image/jpeg' });
  const result = await harness({ background: `url("${url}")`, poster: url, resources: new Map([[url, blob]]) }).run();
  assert.equal(result.applied, true);
  assert.equal(result.rendered.background.sha256, sha256(Buffer.from('合成裁剪内容')));
  assert.equal(result.rendered.poster.sha256, result.rendered.background.sha256);
  assert.equal(result.rendered.background.bytes, blob.size);
  assert.doesNotMatch(JSON.stringify(result), /data:|blob:|study:|custom-|合成|base64/);
});

test('错误 dataset、缺失裁剪和不同 Blob 内容均不得通过', async () => {
  assert.equal((await harness({ dataset: otherId }).run()).applied, false);
  assert.equal((await harness({ images: [] }).run()).applied, false);
  const url = 'blob:study://hub/00000000-0000-4000-8000-000000000004';
  assert.equal((await harness({ background: `url("${url}")`, poster: url, resources: new Map([[url, new Blob(['错误内容'])]]) }).run()).applied, false);
});

test('预设按选择逐项校验海报 URL 和实际激活的视频源', async () => {
  for (const selected of ['crimson-night', 'crimson-voyage', 'silver-mist']) {
    const options = { selected, images: [], background: `url("${preset(selected)}")`, poster: preset(selected) };
    assert.equal((await harness(options).run()).applied, true);
    assert.equal((await harness({ ...options, poster: preset('wrong') }).run()).applied, false);
    assert.equal((await harness({ ...options, background: `url("${preset('wrong')}")` }).run()).applied, false);
    assert.equal((await harness({ ...options, videoSource: preset(selected, true), videoOpacity: '1', mode: 'video' }).run()).applied, true);
    assert.equal((await harness({ ...options, videoSource: preset('wrong', true), videoOpacity: '1', mode: 'video' }).run()).applied, false);
    assert.equal((await harness({ ...options, unavailable: true }).run()).applied, false);
  }
});

test('无持久化选择也必须验证默认预设的实际资源，未知选择拒绝通过', async () => {
  const options = { selected: null, dataset: 'crimson-night', images: [], background: `url("${preset('crimson-night')}")`, poster: preset('crimson-night') };
  assert.equal((await harness(options).run()).applied, true);
  assert.equal((await harness({ ...options, background: 'none' }).run()).applied, false);
  assert.equal((await harness({ selected: 'unknown', dataset: 'unknown', images: [] }).run()).applied, false);
});

test('渐变分支必须具有实际渐变，不能用图片或激活的视频冒充', async () => {
  const options = { selected: 'gradient', images: [], background: 'linear-gradient(90deg, rgb(1, 2, 3), rgb(4, 5, 6))', poster: '' };
  assert.equal((await harness(options).run()).applied, true);
  assert.equal((await harness({ ...options, background: 'none' }).run()).applied, false);
  assert.equal((await harness({ ...options, background: `url("${crop}")` }).run()).applied, false);
  assert.equal((await harness({ ...options, videoSource: preset('crimson-night', true), videoOpacity: '1' }).run()).applied, false);
});

test('拒绝外部图片 URL 且不尝试联网；冻结快照只保留持久化哈希', async () => {
  const probe = harness({ background: 'url("https://private.invalid/image.jpg")', poster: 'https://private.invalid/image.jpg' });
  assert.equal((await probe.run()).applied, false);
  assert.deepEqual(probe.reads, []);
  const result = await harness({ frozen: true }).run();
  assert.equal(result.applied, null);
  assert.equal(result.persisted.images.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /data:|study:|custom-|合成/);
});
