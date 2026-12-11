'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { moduleUrl, allowedNavigation } = require('../desktop/module-routing.cjs');
const { resolveAsset } = require('../desktop/paths.cjs');
const modules = require('../modules.json');
const math = modules.find((item) => item.id === 'math');
const root = path.resolve(__dirname, '..');

test('数学入口使用独立页面，原编程模块继续使用原有 hash 路由', () => {
  assert.equal(moduleUrl(root, math), 'study://math/lab');
  assert.equal(moduleUrl(root, math, '/space?shape=saddle'), 'study://math/space?shape=saddle');
  assert.equal(moduleUrl(root, modules[0], '/learn'), 'study://algorithms/index.html#/learn');
  for (const route of ['/unknown', '/_next/code.js', '/index.html', '//other/space', 'https://example.com', '/space\\bad']) {
    assert.throws(() => moduleUrl(root, math, route), undefined, route);
  }
});

test('数学只允许本模块二维、三维页面跳转，其他宿主维持原有导航限制', () => {
  const entry = moduleUrl(root, math);
  for (const url of ['study://math/lab#workspace', 'study://math/space?shape=plane']) {
    assert(allowedNavigation(entry, url, math.routes), url);
  }
  for (const url of ['study://hub/index.html', 'study://math/unknown', 'study://other/space', 'https://math/space', 'file:///space', 'study://user:pass@math/space']) {
    assert(!allowedNavigation(entry, url, math.routes), url);
  }
  assert(!allowedNavigation('study://algorithms/index.html', 'study://algorithms/space'));
  assert(allowedNavigation('study://algorithms/index.html', 'study://algorithms/index.html#/learn'));
});

test('静态页面解析支持 clean URL，资源与安全边界保持一致', () => {
  const parent = path.join(root, '.cache', 'routing-tests');
  fs.mkdirSync(parent, { recursive: true });
  const fixture = fs.mkdtempSync(path.join(parent, 'export-'));
  try {
    fs.writeFileSync(path.join(fixture, 'lab.html'), '<main>math</main>');
    // Next also emits an RSC payload directory named "lab" beside lab.html.
    fs.mkdirSync(path.join(fixture, 'lab'));
    fs.writeFileSync(path.join(fixture, 'chunk.js'), '');
    assert.equal(resolveAsset(fixture, '/lab', { cleanUrls: true }), path.join(fixture, 'lab.html'));
    assert.equal(resolveAsset(fixture, '/lab'), null);
    assert.equal(resolveAsset(fixture, '/chunk.js', { cleanUrls: true }), path.join(fixture, 'chunk.js'));
    for (const route of ['/missing', '/%2e%2e/lab', '/%5clab', '/%00', '/%zz']) {
      assert.equal(resolveAsset(fixture, route, { cleanUrls: true }), null, route);
    }
  } finally { fs.rmSync(fixture, { recursive: true, force: true }); }
});
