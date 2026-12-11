import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {inside, root} from './lib.mjs';

const runtimeExtensions = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.wasm', '.mp4', '.webm', '.mp3', '.wav', '.ogg', '.license']);
const excludedDirectories = new Set(['node_modules', 'artifacts', 'backup', 'backups', 'tests', 'test', 'out-suite']);

// Static modules are served from their source directory; compiled modules use out-suite.
export function modulePackageInputs(item, resolveInput = inside) {
  const directory = resolveInput(item.directory);
  const entryPoint = resolveInput(item.directory, item.entry);
  if (!fs.existsSync(entryPoint)) throw new Error(`发布缺少模块入口：${item.id}`);
  const compiled = item.entry.replaceAll('\\', '/').startsWith('out-suite/');
  const inputs = compiled ? ['out-suite'] : [];
  // The local planner has no standalone LICENSE; other compiled modules require one.
  if ((compiled && item.id !== 'planner') || fs.existsSync(resolveInput(item.directory, 'LICENSE'))) inputs.push('LICENSE');
  if (item.id === 'codebench') {
    inputs.push('resources');
    const nativeBin = path.join('native', 'bin');
    if (fs.existsSync(resolveInput(item.directory, nativeBin))) inputs.push(nativeBin);
  }
  if (item.id === 'structures') inputs.push('electron');
  if (compiled) return inputs;

  const wholeInputs = new Set(inputs);
  const walk = (relative = '') => {
    for (const entry of fs.readdirSync(resolveInput(item.directory, relative), {withFileTypes: true})) {
      const name = path.join(relative, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`发布输入不能包含目录链接：${name}`);
      if (entry.name.startsWith('.') || wholeInputs.has(name)) continue;
      if (entry.isDirectory()) {
        if (!excludedDirectories.has(entry.name)) walk(name);
      } else if (!/\.(?:test|spec)\./.test(entry.name) && runtimeExtensions.has(path.extname(entry.name).toLowerCase())) inputs.push(name);
    }
  };
  walk();
  const entry = path.relative(directory, entryPoint);
  if (!inputs.includes(entry) && ![...wholeInputs].some(input => entry.startsWith(input + path.sep))) {
    throw new Error(`模块入口不在发布资源中：${item.id}`);
  }
  return inputs.sort();
}

export const packageFileHash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

export function copyPackageInput(from, to, { resolveTarget = path.resolve, backup, recordFile } = {}) {
  resolveTarget(to);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true, dereference: false, filter: (source) => {
    const sourceInfo = fs.lstatSync(source);
    if (sourceInfo.isSymbolicLink()) throw new Error(`发布输入不能包含目录链接：${source}`);
    if (sourceInfo.isFile() && path.basename(source) === 'debug.log') return false;
    const target = resolveTarget(to, path.relative(from, source));
    if (sourceInfo.isFile()) {
      // Even byte-identical files skipped on update still belong in the manifest.
      recordFile?.(source, target);
      if (fs.existsSync(target)) {
        const targetInfo = fs.statSync(target);
        if (targetInfo.isFile() && sourceInfo.size === targetInfo.size &&
          fs.readFileSync(source).equals(fs.readFileSync(target))) return false;
        if (targetInfo.isFile()) backup?.(target);
      }
    }
    return true;
  } });
}

export function verifyPackageInputs(appDir, copiedInputs) {
  return copiedInputs.map(([source, target]) => {
    const sha256 = packageFileHash(source);
    if (!fs.existsSync(target) || sha256 !== packageFileHash(target)) {
      throw new Error(`发布文件不一致：${path.relative(root, source)}`);
    }
    return { file: path.relative(appDir, target).replaceAll('\\', '/'), sha256 };
  });
}
