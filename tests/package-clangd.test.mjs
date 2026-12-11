import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { inside } from '../scripts/lib.mjs';
import { clangdRelease, installBundledClangd, verifyClangdArchive } from '../scripts/package-clangd.mjs';

const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function fixture(t) {
  const base = inside('.cache', 'clangd-package-tests');
  fs.mkdirSync(base, { recursive: true });
  const directory = fs.mkdtempSync(path.join(base, 'case-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const distribution = path.join(directory, 'distribution');
  for (const [file, content] of Object.entries({
    'bin/clangd.exe': 'fixture exe', 'lib/clang/23/include/stddef.h': 'fixture header',
    'lib/clang/23/include/stdarg.h': 'fixture header', 'LICENSE.TXT': 'fixture license',
  })) {
    fs.mkdirSync(path.dirname(path.join(distribution, file)), { recursive: true });
    fs.writeFileSync(path.join(distribution, file), content);
  }
  return { directory, distribution, target: path.join(directory, 'target') };
}

test('clangd 来源和官方资产校验值固定，不跟随 latest', () => {
  assert.equal(clangdRelease.version, '23.1.0');
  assert.equal(clangdRelease.sha256, '23412a240756a162e7b98a282f36aa2a23a88db5ce16a0cbc4fef7253768c810');
  assert.match(clangdRelease.source, /github.com\/clangd\/clangd\/releases\/download\/23\.1\.0\/clangd-windows-23\.1\.0\.zip$/);
});

test('保留二进制、内建头、许可及所有复制文件的 SHA256', (t) => {
  const f = fixture(t);
  const result = installBundledClangd(f.distribution, f.target);
  assert.equal(result.files.length, 4);
  const manifest = JSON.parse(fs.readFileSync(path.join(f.target, 'licenses/clangd/source.json'), 'utf8'));
  assert.equal(manifest.source, clangdRelease.source);
  assert.equal(manifest.sha256, clangdRelease.sha256);
  for (const item of manifest.files) assert.equal(hash(path.join(f.target, item.file)), item.sha256);
});

test('缺失必要文件拒绝制作，不能静默省略语言服务', (t) => {
  const f = fixture(t);
  fs.unlinkSync(path.join(f.distribution, 'lib/clang/23/include/stddef.h'));
  assert.throws(() => installBundledClangd(f.distribution, f.target), /缺少必要文件/);
  assert.equal(fs.existsSync(f.target), false);
});

test('坏存档哈希拒绝复用', (t) => {
  const f = fixture(t);
  const archive = path.join(f.directory, 'corrupt.zip');
  fs.writeFileSync(archive, 'corrupt archive');
  assert.throws(() => verifyClangdArchive(archive), /SHA-256/);
});

test('拒绝覆盖已存在的工具链文件', (t) => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.target, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(f.target, 'bin/clangd.exe'), 'existing');
  assert.throws(() => installBundledClangd(f.distribution, f.target), /EEXIST/);
  assert.equal(fs.readFileSync(path.join(f.target, 'bin/clangd.exe'), 'utf8'), 'existing');
});
