import fs from 'node:fs';
import path from 'node:path';
import { inside, run } from './lib.mjs';
import { packageFileHash } from './package-inputs.mjs';

export const clangdRelease = Object.freeze({
  version: '23.1.0',
  source: 'https://github.com/clangd/clangd/releases/download/23.1.0/clangd-windows-23.1.0.zip',
  sha256: '23412a240756a162e7b98a282f36aa2a23a88db5ce16a0cbc4fef7253768c810',
  license: 'Apache-2.0 WITH LLVM-exception',
});

const required = ['bin/clangd.exe', 'lib/clang/23/include/stddef.h', 'lib/clang/23/include/stdarg.h', 'LICENSE.TXT'];

export function verifyClangdArchive(archive) {
  if (packageFileHash(archive) !== clangdRelease.sha256) throw new Error('clangd 存档 SHA-256 校验失败。');
}

export function installBundledClangd(distribution, directory) {
  for (const file of required) {
    if (!fs.statSync(inside(distribution, file), { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`clangd 发行包缺少必要文件：${file}`);
    }
  }
  const files = [];
  const copy = (relative, targetRelative = relative) => {
    const source = inside(distribution, relative);
    const target = inside(directory, targetRelative);
    if (fs.lstatSync(source).isSymbolicLink()) throw new Error(`clangd 发行包不能包含目录链接：${relative}`);
    if (fs.statSync(source).isDirectory()) {
      for (const name of fs.readdirSync(source)) copy(path.join(relative, name), path.join(targetRelative, name));
    } else {
      // 不覆盖 MinGW 自带资源；冲突应显式处理。
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
      files.push({ file: targetRelative.replaceAll('\\', '/'), sha256: packageFileHash(target) });
    }
  };
  copy('bin/clangd.exe');
  copy('lib/clang/23/include');
  copy('LICENSE.TXT', 'licenses/clangd/LICENSE.TXT');
  const manifest = { ...clangdRelease, files: files.sort((a, b) => a.file.localeCompare(b.file)) };
  fs.writeFileSync(inside(directory, 'licenses/clangd/source.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  return manifest;
}

export async function prepareBundledClangd(directory) {
  const cache = inside('.cache', `clangd-${clangdRelease.version}`);
  fs.mkdirSync(cache, { recursive: true });
  const archive = inside(cache, `clangd-windows-${clangdRelease.version}.zip`);
  if (!fs.existsSync(archive)) {
    const download = inside(fs.mkdtempSync(inside(cache, 'download-')), path.basename(archive));
    await run('curl.exe', ['--fail', '--location', '--retry', '2', '--output', download, clangdRelease.source]);
    verifyClangdArchive(download);
    if (!fs.existsSync(archive)) fs.renameSync(download, archive);
  }
  verifyClangdArchive(archive);
  const extraction = fs.mkdtempSync(inside(cache, 'verified-'));
  await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', archive, '-C', extraction]);
  return installBundledClangd(inside(extraction, `clangd_${clangdRelease.version}`), directory);
}
