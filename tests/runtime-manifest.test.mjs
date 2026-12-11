import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { assertRequiredRuntimeFiles, assertRuntimeFilesMatch, collectRuntimeFiles } from '../scripts/runtime-manifest.mjs';

const moduleList = JSON.stringify([
  { id: 'planner', directory: 'planner', entry: 'out-suite/index.html' },
  { id: 'notes', directory: 'notes', entry: 'index.html' },
]);

test('运行目录清单拒绝未验证文件、缺失文件与重复项', () => {
  assert.equal(assertRuntimeFilesMatch(['desktop/main.cjs', 'package.json'], ['desktop/main.cjs', 'package.json']), true);
  assert.throws(() => assertRuntimeFilesMatch(['desktop/main.cjs'], ['desktop/main.cjs', 'node_modules/zod/index.js']), /未验证.*node_modules/);
  assert.throws(() => assertRuntimeFilesMatch(['desktop/main.cjs', 'package.json'], ['desktop/main.cjs']), /缺失.*package.json/);
  assert.throws(() => assertRuntimeFilesMatch(['desktop/main.cjs', 'desktop/main.cjs'], ['desktop/main.cjs']), /清单与目录不一致/);
});

test('要求 app 元数据、主入口、所有模块入口与发布后端依赖', () => {
  const valid = [
    'package.json', 'modules.json', 'desktop/main.cjs',
    'planner/out-suite/index.html', 'notes/index.html',
    '2026_9-21_CuinCodeBench/node_modules/better-sqlite3/package.json',
    '2026_9-21_CuinCodeBench/node_modules/zod/package.json',
    '2026_9-21_CuinCodeBench/node_modules/pyright/package.json',
  ];
  assert.equal(assertRequiredRuntimeFiles(valid, moduleList), true);
  assert.throws(() => assertRequiredRuntimeFiles(valid.slice(0, -1), moduleList), /pyright/);
  assert.throws(() => assertRequiredRuntimeFiles(valid, JSON.stringify([{ directory: '../outside', entry: 'index.html' }])), /路径无效/);
});

test('递归文件收集保持相对 POSIX 路径与稳定顺序', () => {
  const root = path.resolve('synthetic-app');
  const dirs = new Map([
    [root, [
      { name: 'z.js', isDirectory: () => false, isFile: () => true },
      { name: 'desktop', isDirectory: () => true, isFile: () => false },
    ]],
    [path.join(root, 'desktop'), [{ name: 'main.cjs', isDirectory: () => false, isFile: () => true }]],
  ]);
  const io = { readdirSync: (directory) => dirs.get(directory) ?? [] };
  assert.deepEqual(collectRuntimeFiles(root, io), ['desktop/main.cjs', 'z.js']);
  const unknown = { readdirSync: () => [{ name: 'link', isDirectory: () => false, isFile: () => false }] };
  assert.throws(() => collectRuntimeFiles(root, unknown), /不支持的文件类型/);
});
