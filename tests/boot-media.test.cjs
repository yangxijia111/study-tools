'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { bootMediaResponse } = require('../desktop/boot-media.cjs');
// 合成字节夹具只验证 range 响应，不依赖被移除的第三方开屏视频。
const cacheRoot = path.resolve(__dirname, '../.cache');
fs.mkdirSync(cacheRoot, { recursive: true });
const fixtureDir = fs.mkdtempSync(path.join(cacheRoot, 'boot-media-test-'));
const filename = path.join(fixtureDir, 'synthetic.mp4');
const bytes = Buffer.alloc(512);
bytes.writeUInt32BE(24, 0); bytes.write('ftypisom', 4, 'ascii');
for (let index = 24; index < bytes.length; index++) bytes[index] = index % 251;
fs.writeFileSync(filename, bytes);
after(() => fs.rmSync(fixtureDir, { recursive: true, force: true }));
const size = bytes.length;
const request = (range, method = 'GET') => new Request('https://study.invalid/boot.mp4', {
  method, headers: range ? { range } : {},
});

test('开屏媒体 HEAD 公布精确大小且不创建响应体', () => {
  const response = bootMediaResponse(request(null, 'HEAD'), filename);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'video/mp4');
  assert.equal(response.headers.get('content-length'), String(size));
  assert.equal(response.body, null);
});

test('开屏媒体实际响应正确的起始、后缀和开区间字节', async () => {
  const file = fs.openSync(filename, 'r');
  try {
    for (const [range, start, end] of [
      ['bytes=0-63', 0, 63], ['bytes=-16', size - 16, size - 1],
      [`bytes=${size - 8}-`, size - 8, size - 1], [`bytes=${size - 4}-${size + 99}`, size - 4, size - 1],
    ]) {
      const response = bootMediaResponse(request(range), filename);
      assert.equal(response.status, 206);
      assert.equal(response.headers.get('content-range'), `bytes ${start}-${end}/${size}`);
      const expected = Buffer.alloc(end - start + 1);
      fs.readSync(file, expected, 0, expected.length, start);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
    }
  } finally { fs.closeSync(file); }
});

test('开屏媒体拒绝无效范围，失败不可缓存', () => {
  for (const range of ['bytes=-', 'bytes=-0', 'bytes=4-2', `bytes=${size}-`, 'bytes=0-2,5-8', 'bytes=NaN-4', 'bytes=999999999999999999999-']) {
    const response = bootMediaResponse(request(range), filename);
    assert.equal(response.status, 416, range);
    assert.equal(response.headers.get('content-range'), `bytes */${size}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal(bootMediaResponse(request(null, 'POST'), filename).status, 405);
  assert.equal(bootMediaResponse(request(null), `${filename}.missing`).status, 404);
});
