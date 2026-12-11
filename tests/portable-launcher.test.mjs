import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  createPortableLauncherFiles, writePortableLaunchers, writePortableIntegrity,
  portableScriptNames, electronRequiredFiles, portableUsage,
} from '../scripts/portable-launcher.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const modules = JSON.parse(fs.readFileSync(path.join(root, 'modules.json'), 'utf8'));
const require = createRequire(import.meta.url);
const { registerLabBridge } = require('../desktop/lab-bridge.cjs');
const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const psQuote = value => `'${value.replaceAll("'", "''")}'`;
const ps = path.join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');

function fixture(t) {
  const cache = path.join(root, '.cache/portable-launcher-tests');
  fs.mkdirSync(cache, { recursive: true });
  const base = fs.mkdtempSync(path.join(cache, 'case-'));
  const destination = path.join(base, "便携 中文 空格 & (单引号') ! % 目录");
  const runtimeDirectory = path.join(base, 'electron-source');
  fs.mkdirSync(destination, { recursive: true });
  fs.mkdirSync(runtimeDirectory, { recursive: true });
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const write = (directory, name, content = name) => {
    const file = path.join(directory, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  };
  for (const file of electronRequiredFiles) {
    write(destination, file);
    write(runtimeDirectory, file === 'StudyTools.exe' ? 'electron.exe' : file, file);
  }
  write(destination, '使用说明.txt', '\ufeff便携使用说明' + portableUsage);
  write(destination, 'THIRD_PARTY_NOTICES.md', '许可夹具');
  const appDir = path.join(destination, 'resources/app');
  const appFiles = ['package.json', 'desktop/main.cjs', 'desktop/ui/index.html',
    '2026_9-21_CuinCodeBench/out-suite/main/study-backend.js',
    '2026_9-21_CuinCodeBench/node_modules/better-sqlite3/package.json',
    '2026_9-21_CuinCodeBench/node_modules/better-sqlite3/prebuilds/win32-x64.node',
    '2026_9-21_CuinCodeBench/node_modules/zod/package.json',
    '2026_9-21_CuinCodeBench/node_modules/pyright/package.json',
    ...modules.map(item => `${item.directory}/${item.entry}`)];
  for (const file of appFiles) write(appDir, file);
  write(appDir, 'modules.json', JSON.stringify(modules));
  const files = [...appFiles, 'modules.json'].map(file => ({ file, sha256: digest(path.join(appDir, file)) }));
  const manifest = { modules: modules.map(({ id, name, entry }) => ({ id, name, entry })), files };
  write(destination, 'release-manifest.json', JSON.stringify(manifest));
  writePortableLaunchers(destination, { modules, withToolchains: false });
  const seal = () => writePortableIntegrity(destination, { runtimeDirectory });
  seal();
  return { destination, runtimeDirectory, appDir, manifest, write, seal };
}

function check(destination) {
  return spawnSync(ps, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(destination, 'study-tools-portable.ps1'), '-CheckOnly'], {
    cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30000,
    env: { ...process.env, TEMP: destination, TMP: destination },
  });
}

test('生成中文 CMD 与 PowerShell：编码、相对路径、系统 PowerShell、不依赖 Node', () => {
  const files = createPortableLauncherFiles({ modules, withToolchains: true });
  assert.deepEqual([...files.keys()], portableScriptNames);
  for (const name of portableScriptNames.slice(0, 2)) {
    const content = files.get(name).toString('utf8');
    assert.match(content, /DisableDelayedExpansion/);
    assert.match(content, /chcp 65001/);
    assert.match(content, /%~dp0study-tools-portable\.ps1/);
    assert.match(content, /%SystemRoot%\\System32\\WindowsPowerShell/);
    assert.doesNotMatch(content, /node(?:\.exe)?\s|npm\s/i);
    assert.doesNotMatch(content, /(?<!\r)\n/);
  }
  const script = files.get('study-tools-portable.ps1');
  assert.deepEqual([...script.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const content = script.toString('utf8');
  assert.match(content, /Start-Process -FilePath/);
  assert.match(content, /ELECTRON_RUN_AS_NODE/);
  assert.match(content, /Get-FileHash -LiteralPath/);
  assert.match(content, /gdborig\.exe/);
  assert.match(content, /'-I', '-B'/);
  assert.match(content, /CreateNew/);
  assert.doesNotMatch(content, /Invoke-WebRequest|npm install|Start-Process[^\n]+RunAs/i);
});

test('顶层完整性清单覆盖启动脚本、说明、运行时和应用清单；源运行时漂移拒绝通过', (t) => {
  const f = fixture(t);
  const integrity = f.seal();
  for (const name of [...portableScriptNames, ...electronRequiredFiles, '使用说明.txt', 'release-manifest.json']) {
    const record = integrity.files.find(item => item.file === name);
    assert.equal(record?.sha256, digest(path.join(f.destination, name)), name);
  }
  f.write(f.destination, 'ffmpeg.dll', '损坏');
  assert.throws(() => f.seal(), /源运行时不一致/);
  fs.rmSync(path.join(f.destination, 'ffmpeg.dll'));
  assert.throws(() => f.seal(), /缺少必要文件/);
});

test('Windows PowerShell 5.1 在中文、空格和特殊字符目录自检通过，保留已有数据且清理探针', { skip: process.platform !== 'win32' }, (t) => {
  const f = fixture(t);
  const privateFile = f.write(f.destination, '.study-tools-data/existing.txt', '既有数据不变');
  const before = digest(privateFile);
  const result = check(f.destination);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /全部 11 个模块/);
  assert.match(result.stdout, /运行环境检查通过/);
  assert.match(result.stdout, /未包含编译工具链/);
  assert.equal(digest(privateFile), before);
  assert.deepEqual(fs.readdirSync(path.dirname(privateFile)), ['existing.txt']);
});

test('SQLite 官方预编译与本机构建布局择一通过，两者都缺失时失败', { skip: process.platform !== 'win32' }, (t) => {
  const f = fixture(t);
  const nativeRoot = '2026_9-21_CuinCodeBench/node_modules/better-sqlite3';
  const prebuilt = `${nativeRoot}/prebuilds/win32-x64.node`;
  const built = `${nativeRoot}/build/Release/better_sqlite3.node`;
  let result = check(f.destination);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(fs.existsSync(path.join(f.appDir, built)), false);
  fs.rmSync(path.join(f.appDir, prebuilt));
  f.write(f.appDir, built);
  f.manifest.files = f.manifest.files.filter(item => item.file !== prebuilt);
  f.manifest.files.push({ file: built, sha256: digest(path.join(f.appDir, built)) });
  f.write(f.destination, 'release-manifest.json', JSON.stringify(f.manifest));
  f.seal();
  result = check(f.destination);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  fs.rmSync(path.join(f.appDir, built));
  result = check(f.destination);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /缺少 Windows x64 SQLite 原生模块/);
});

test('Windows 自检对缺失 DLL、缺失模块入口和哈希损坏均返回失败', { skip: process.platform !== 'win32' }, (t) => {
  const f = fixture(t);
  const dll = path.join(f.destination, 'ffmpeg.dll');
  fs.rmSync(dll);
  let result = check(f.destination);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /ffmpeg\.dll/);
  f.write(f.destination, 'ffmpeg.dll');
  const entry = `${modules[0].directory}/${modules[0].entry}`;
  const entryFile = path.join(f.appDir, entry);
  fs.rmSync(entryFile);
  result = check(f.destination);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /必要文件/);
  f.write(f.appDir, entry, '篡改的入口');
  result = check(f.destination);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /完整性校验失败/);
});

test('完整便携包缺少工具链时不会当作轻量包静默通过', { skip: process.platform !== 'win32' }, (t) => {
  const f = fixture(t);
  writePortableLaunchers(f.destination, { modules, withToolchains: true });
  const launcher = '2026_9-21_CuinCodeBench/native/bin/ccb-launcher.exe';
  f.write(f.appDir, launcher);
  f.manifest.files.push({ file: launcher, sha256: digest(path.join(f.appDir, launcher)) });
  f.manifest.toolchains = { gcc: '16.2.0', gdb: '17.2', python: '3.14.6' };
  f.write(f.destination, 'release-manifest.json', JSON.stringify(f.manifest));
  f.seal();
  const result = check(f.destination);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /内置工具链清单缺少/);
});

test('数据目录为文件时明确失败，不覆盖原内容', { skip: process.platform !== 'win32' }, (t) => {
  const f = fixture(t);
  const data = f.write(f.destination, '.study-tools-data', '不能覆盖');
  const before = digest(data);
  const result = check(f.destination);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /检查失败/);
  assert.equal(digest(data), before);
});

test('中文 CMD 自检入口不依赖当前目录和 Node PATH', { skip: process.platform !== 'win32' }, (t) => {
  const f = fixture(t);
  const result = spawnSync(process.env.ComSpec || 'C:/Windows/System32/cmd.exe', ['/d', '/c', '检查运行环境.cmd'], {
    cwd: f.destination, encoding: 'utf8', windowsHide: true, input: '\r\n', timeout: 30000,
    env: { ...process.env, PATH: path.join(process.env.SystemRoot, 'System32'), TEMP: f.destination, TMP: f.destination },
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /运行环境检查通过/);
});

test('一键启动使用系统进程夹具验证 Start-Process，缺 DLL 时停止启动', { skip: process.platform !== 'win32' }, (t) => {
  const f = fixture(t);
  const executable = fs.readFileSync(path.join(process.env.SystemRoot, 'System32/hostname.exe'));
  f.write(f.destination, 'StudyTools.exe', executable);
  f.write(f.runtimeDirectory, 'electron.exe', executable);
  f.seal();
  const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(f.destination, 'study-tools-portable.ps1')];
  let result = spawnSync(ps, args, { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30000, env: { ...process.env, TEMP: f.destination, TMP: f.destination } });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /已发送应用启动请求/);
  fs.rmSync(path.join(f.destination, 'ffmpeg.dll'));
  result = spawnSync(ps, args, { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30000, env: { ...process.env, TEMP: f.destination, TMP: f.destination } });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.doesNotMatch(result.stdout, /已发送应用启动请求/);
});

function labDetect(defaultCompiler, detectCompiler) {
  const handlers = new Map();
  registerLabBridge({ ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, runner: {
    LIMITS: { MAX_PATH_CHARS: 2048 }, detectCompiler,
  }, dataDir: root, isTrusted: () => true, defaultCompiler });
  return custom => handlers.get('runner:detect')({}, custom);
}

test('数据结构旧编译器路径不存在时优先有效包内编译器，保留有效手工文件', async (t) => {
  const f = fixture(t);
  const manual = f.write(f.destination, '有效 手工.exe');
  const calls = [];
  const detect = labDetect('bundled-gcc.exe', async program => {
    calls.push(program); return { available: true, compiler: { path: program } };
  });
  const old = path.join(f.destination, '不存在.exe');
  assert.equal((await detect(old)).compiler.path, 'bundled-gcc.exe');
  assert.deepEqual(calls, ['bundled-gcc.exe']);
  calls.length = 0;
  assert.equal((await detect(manual)).compiler.path, manual);
  assert.deepEqual(calls, [manual]);
});

test('数据结构包内编译器也不可用时保留原失败信息，不伪装可用', async (t) => {
  const f = fixture(t);
  const old = path.join(f.destination, '失效.exe');
  const calls = [];
  const detect = labDetect('bundled-gcc.exe', async program => {
    calls.push(program); return { available: false, reason: program };
  });
  assert.equal((await detect(old)).reason, old);
  assert.deepEqual(calls, ['bundled-gcc.exe', old]);
});

// 用 Node 自带类型转换运行服务，仅替换外部探测，避免依赖安装或真实机器环境影响。
function toolchainService(auto) {
  const filename = path.join(root, '2026_9-21_CuinCodeBench/src/main/services/toolchain-service.ts');
  const source = fs.readFileSync(filename, 'utf8').replace(/^import .*$/gm, '').replace('export class ToolchainService', 'class ToolchainService');
  const compiled = stripTypeScriptTypes(source, { mode: 'transform', sourceUrl: filename });
  const languages = { 'gcc-c': ['c'], 'gcc-cpp': ['cpp'], python: ['python'] };
  return new Function('statSync', 'detectAllToolchains', 'TOOLCHAIN_LANGUAGES', 'TOOLCHAIN_PRIORITY', compiled + '\nreturn ToolchainService;')(
    fs.statSync, async () => auto, languages, { 'gcc-c': 0, 'gcc-cpp': 0, python: 0 },
  );
}

test('CodeBench 失效手工路径回退包内工具链且不改原设置，有效手工配置保持优先', async (t) => {
  const f = fixture(t);
  const bundled = f.write(f.destination, '内置 python.exe');
  const valid = f.write(f.destination, '手工 python.exe');
  const auto = [{ id: 'python:bundled', kind: 'python', languageIds: ['python'], program: bundled, version: '3.14.6', source: 'path' }];
  const Service = toolchainService(auto);
  const manual = { python: path.join(f.destination, '旧电脑/python.exe') };
  const original = JSON.stringify(manual);
  let svc = new Service(() => manual, { python: bundled });
  assert.equal((await svc.select('python')).program, bundled);
  assert.equal(JSON.stringify(manual), original);
  svc = new Service(() => ({ python: valid }), { python: bundled });
  assert.equal((await svc.select('python')).program, valid);
  assert.equal((await svc.select('python')).source, 'manual');
  svc = new Service(() => ({ python: valid }));
  assert.equal((await svc.select('python')).program, valid);
  svc = new Service(() => manual);
  assert.equal((await svc.select('python')).program, manual.python);
});

test('源打包凭据检查保留，便携生成与完整性清单均已接入', () => {
  const source = fs.readFileSync(path.join(root, 'scripts/package.mjs'), 'utf8');
  assert.match(source, /checkAssistantSources\(inside\('desktop'\)\)/);
  assert.match(source, /writePortableLaunchers\(destination, \{ modules, withToolchains, backup \}\)/);
  assert.match(source, /writePortableIntegrity\(destination,/);
});
