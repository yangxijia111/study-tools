import fs from 'node:fs';
import path from 'node:path';
import { inside, run } from './lib.mjs';
import { packageFileHash } from './package-inputs.mjs';
import { prepareBundledClangd } from './package-clangd.mjs';

const tag = '16.2.0-rt_v14-rev1';
const source = `https://github.com/niXman/mingw-builds-binaries/releases/download/${tag}/x86_64-16.2.0-release-posix-seh-ucrt-rt_v14-rev1.7z`;
const sha256 = '26788998d615856a915e1eeacb0854fce87bc608fa9a0c16f96bcbfdcf3415c0';
const required = [
  'bin/gcc.exe', 'bin/g++.exe', 'bin/gdborig.exe',
  'opt/bin/python3.exe', 'opt/bin/libpython3.14.dll', 'opt/lib/python3.14/encodings/__init__.py',
  'licenses/gcc/COPYING3', 'licenses/gdb/COPYING3', 'licenses/python/LICENSE.txt', 'build-info.txt',
];

export async function prepareBundledToolchains() {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('内置编程工具链的发布包需要在 Windows x64 构建。');
  }
  const cache = inside('.cache', 'competition-native-16.2.0');
  fs.mkdirSync(cache, { recursive: true });
  const archive = inside(cache, 'mingw.7z');
  if (!fs.existsSync(archive)) {
    const downloadDir = fs.mkdtempSync(inside(cache, 'download-'));
    const download = inside(downloadDir, 'mingw.7z');
    await run('curl.exe', ['--fail', '--location', '--retry', '2', '--output', download, source]);
    if (packageFileHash(download) !== sha256) throw new Error('下载的工具链存档 SHA-256 校验失败。');
    if (!fs.existsSync(archive)) fs.renameSync(download, archive);
  }
  if (packageFileHash(archive) !== sha256) throw new Error(`工具链存档 SHA-256 校验失败：${archive}`);
  const extraction = fs.mkdtempSync(inside(cache, 'verified-'));
  await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', archive, '-C', extraction]);
  const directory = inside(extraction, 'mingw64');
  for (const file of required) {
    if (!fs.statSync(inside(directory, file), { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`随包工具链缺少必要文件：${file}`);
    }
  }
  const clangd = await prepareBundledClangd(directory);
  return { directory, source, sha256, gcc: '16.2.0', gdb: '17.2', python: '3.14.6', clangd };
}
