import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {inside, root, modules} from '../scripts/lib.mjs';
import {copyPackageInput, modulePackageInputs, verifyPackageInputs} from '../scripts/package-inputs.mjs';

test('无 out-suite 的静态模块可发布入口、脚本和嵌套内容，排除测试与私有文件', (t) => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), `study-package-${randomUUID()}-`));
  t.after(() => fs.rmSync(fixture, {recursive: true, force: true}));
  try {
    for (const name of ['index.html', 'app.js', 'style.css', 'LICENSE', 'debug.log', 'content/points.js', 'content/source.json', 'vendor/marked.umd.js', 'vendor/marked.LICENSE', 'app.test.js', '.env', 'notes.md', 'node_modules/private/data.json']) {
      const file = path.join(fixture, name);
      fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, name);
    }
    const resolveFixture = (_directory, ...parts) => path.join(fixture, ...parts);
    const inputs = modulePackageInputs({id: 'fixture', directory: 'fixture', entry: 'index.html'}, resolveFixture).map(file => file.replaceAll('\\', '/'));
    assert.deepEqual(inputs.sort(), [
      'LICENSE', 'app.js', 'content/points.js', 'content/source.json', 'index.html', 'style.css', 'vendor/marked.LICENSE', 'vendor/marked.umd.js',
    ]);
    assert.throws(() => modulePackageInputs({id: 'missing', directory: 'fixture', entry: 'absent.html'}, resolveFixture), /缺少模块入口/);
  } finally {
    // The isolated fixture lives outside the repository; resolver injection keeps production paths unchanged.
    fs.rmSync(fixture, {recursive: true, force: true});
  }
});

test('递归复制时许可证和嵌套运行文件均进入哈希清单，debug.log 完整排除', (t) => {
  const source = fs.mkdtempSync(path.join(os.tmpdir(), 'study-package-source-'));
  const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'study-package-app-'));
  t.after(() => { fs.rmSync(source, {recursive: true, force: true}); fs.rmSync(appDir, {recursive: true, force: true}); });
  const moduleDir = path.join(source, 'codebench');
  for (const name of ['LICENSE', 'resources/tool.json', 'native/bin/gcc.exe', 'debug.log']) {
    const file = path.join(moduleDir, name);
    fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, name);
  }
  const target = path.join(appDir, 'codebench');
  const copied = [];
  copyPackageInput(moduleDir, target, { recordFile: (from, to) => copied.push([from, to]) });
  const manifest = verifyPackageInputs(appDir, copied);
  assert.deepEqual(manifest.map(item => item.file).sort(), ['codebench/LICENSE', 'codebench/native/bin/gcc.exe', 'codebench/resources/tool.json']);
  assert.equal(fs.existsSync(path.join(target, 'debug.log')), false);
  fs.writeFileSync(path.join(target, 'resources/tool.json'), 'corrupted');
  assert.throws(() => verifyPackageInputs(appDir, copied), /发布文件不一致/);
});

test('小游戏大厅、英语、C 语言和数据结构入口进入发布输入', () => {
  const item = modules.find(module => module.id === 'mini-games');
  assert(item);
  const inputs = modulePackageInputs(item).map(file => file.replaceAll('\\', '/'));
  for (const entry of ['index.html', 'english.html', 'c/index.html', 'data-structures/index.html', 'data-structures/practice.html']) {
    assert(inputs.includes(entry), `小游戏发布缺少入口：${entry}`);
  }
  assert(inputs.some(file => file.startsWith('js/') && file.endsWith('.js')));
  assert(inputs.some(file => file.startsWith('c/') && file.endsWith('.js')));
  assert(inputs.some(file => file.startsWith('data-structures/') && file.endsWith('.js')));
});

test('静态模块使用源码目录，已构建模块保留 out-suite 发布布局', () => {
  for (const id of ['politics', 'english', 'notes', 'c-library']) {
    const item = modules.find(module => module.id === id);
    const inputs = modulePackageInputs(item);
    assert(inputs.includes('index.html')); assert(inputs.includes('app.js'));
    assert(!inputs.some(file => file.startsWith('out-suite')));
    if (id === 'politics') assert(inputs.includes(path.join('content', 'courses.js')));
    if (id === 'notes') {
      for (const file of ['marked.umd.js', 'purify.min.js', 'marked.LICENSE', 'dompurify.LICENSE']) {
        assert(inputs.includes(path.join('vendor', file)), `随心记发布缺少 Markdown 资源或许可：${file}`);
      }
    }
  }
  for (const item of modules.filter(item => item.entry.startsWith('out-suite/'))) {
    const inputs = modulePackageInputs(item).map(file => file.replaceAll('\\', '/'));
    const expected = ['out-suite'];
    if (item.id !== 'planner' || fs.existsSync(inside(item.directory, 'LICENSE'))) expected.push('LICENSE');
    if (item.id === 'codebench') {
      expected.push('resources');
      if (fs.existsSync(inside(item.directory, 'native/bin'))) expected.push('native/bin');
    }
    if (item.id === 'structures') expected.push('electron');
    assert.deepEqual(inputs.sort(), expected.sort(), item.id);
  }
});
