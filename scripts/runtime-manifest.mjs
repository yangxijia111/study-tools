import fs from 'node:fs';
import path from 'node:path';

export function collectRuntimeFiles(directory, io = fs) {
  const root = path.resolve(directory);
  const files = [];
  function walk(current, relative = '') {
    for (const entry of io.readdirSync(current, { withFileTypes: true })) {
      const name = path.posix.join(relative.replaceAll('\\', '/'), entry.name);
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full, name);
      else if (entry.isFile()) files.push(name);
      else throw new Error(`运行目录包含不支持的文件类型：${name}`);
    }
  }
  walk(root);
  return files.sort((a, b) => a.localeCompare(b, 'en'));
}

export function assertRuntimeFilesMatch(manifestFiles, actualFiles) {
  const expected = new Set(manifestFiles);
  const actual = new Set(actualFiles);
  const unverified = [...actual].filter((name) => !expected.has(name));
  const missing = [...expected].filter((name) => !actual.has(name));
  if (unverified.length || missing.length || expected.size !== manifestFiles.length) {
    throw new Error(`运行文件清单与目录不一致；未验证：${unverified.slice(0, 8).join(', ') || '无'}；缺失：${missing.slice(0, 8).join(', ') || '无'}`);
  }
  return true;
}

export function assertRequiredRuntimeFiles(manifestFiles, modulesText) {
  const required = new Set(['package.json', 'modules.json', 'desktop/main.cjs']);
  const modules = JSON.parse(modulesText);
  if (!Array.isArray(modules) || modules.length === 0) throw new Error('模块清单无效');
  for (const module of modules) {
    const safePath = (value) => typeof value === 'string' && value && !value.includes('\\') &&
      !value.startsWith('/') && value.split('/').every((part) => part && part !== '.' && part !== '..');
    if (!module || !safePath(module.directory) || !safePath(module.entry)) throw new Error('模块或入口路径无效');
    required.add(`${module.directory}/${module.entry}`);
  }
  for (const dependency of ['better-sqlite3', 'zod', 'pyright']) {
    required.add(`2026_9-21_CuinCodeBench/node_modules/${dependency}/package.json`);
  }
  const files = new Set(manifestFiles);
  const missing = [...required].filter((name) => !files.has(name));
  if (missing.length) throw new Error(`发布清单缺少运行必需文件：${missing.join(', ')}`);
  return true;
}
