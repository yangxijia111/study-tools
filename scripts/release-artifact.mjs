import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { collectRuntimeFiles, assertRuntimeFilesMatch, assertRequiredRuntimeFiles } from './runtime-manifest.mjs';

// The manifest is relative to resources/app, not to the portable directory.
// Allow an injected filesystem so malformed manifests can be tested without I/O.
export function inspectReleaseArtifact(directory, io = fs) {
  const reasons = [];
  const digest = (file) => createHash('sha256').update(io.readFileSync(file)).digest('hex');
  const bytesFor = (name) => io.readFileSync(path.resolve(directory, 'resources/app', name));
  const result = { ok: false, reasons, exeSha256: null, manifestSha256: null };
  try {
    result.exeSha256 = digest(path.join(directory, 'StudyTools.exe'));
    const manifestFile = path.join(directory, 'release-manifest.json');
    const bytes = io.readFileSync(manifestFile);
    result.manifestSha256 = createHash('sha256').update(bytes).digest('hex');
    const manifest = JSON.parse(bytes.toString('utf8'));
    if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
      throw new Error('发布清单 files 缺失或为空');
    }
    const appDir = path.resolve(directory, 'resources/app');
    const realAppDir = io.realpathSync(appDir);
    const appRelative = path.relative(io.realpathSync(directory), realAppDir);
    if (!appRelative || appRelative === '..' || appRelative.startsWith(`..${path.sep}`) || path.isAbsolute(appRelative)) {
      throw new Error('发布应用目录路径越界');
    }
    const seen = new Set();
    for (const entry of manifest.files) {
      const name = entry?.file;
      // Reject both platform separators, drive paths, UNC and traversal.
      if (typeof name !== 'string' || !name || /[\\:\x00]/.test(name) ||
        path.posix.isAbsolute(name) || name.split('/').some((part) => !part || part === '.' || part === '..')) {
        throw new Error(`发布清单路径不安全：${String(name)}`);
      }
      if (seen.has(name)) throw new Error(`发布清单路径重复：${name}`);
      seen.add(name);
      if (typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(entry.sha256)) {
        throw new Error(`发布清单 SHA-256 无效：${name}`);
      }
      const file = path.resolve(appDir, ...name.split('/'));
      const realFile = io.realpathSync(file);
      const relative = path.relative(realAppDir, realFile);
      if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error(`发布文件路径越界：${name}`);
      }
      if (!io.statSync(file).isFile() || digest(file) !== entry.sha256.toLowerCase()) {
        throw new Error(`发布文件 SHA-256 不一致：${name}`);
      }
    }
    assertRequiredRuntimeFiles([...seen], bytesFor('modules.json').toString('utf8'));
    assertRuntimeFilesMatch([...seen], collectRuntimeFiles(appDir, io));
  } catch (error) {
    reasons.push(`发布文件校验失败：${error.message}`);
  }
  result.ok = reasons.length === 0;
  return result;
}
