import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { inside, localEnv, root } from './lib.mjs';

const nativeToolFiles = {
  'gcc-c': 'bin/gcc.exe',
  'gcc-cpp': 'bin/g++.exe',
  gdb: 'bin/gdborig.exe',
  python: 'opt/bin/python3.exe',
};

export function packagedE2eOptions() {
  const packaged = process.argv.includes('--packaged');
  const cleanPath = process.argv.includes('--clean-path');
  assert(!cleanPath || packaged, '--clean-path 需要与 --packaged 一起使用');
  const directoryArg = process.argv.find((arg) => arg.startsWith('--portable-dir='))?.slice('--portable-dir='.length);
  assert(!directoryArg || packaged, '--portable-dir 需要与 --packaged 一起使用');
  const portableDir = packaged ? inside(directoryArg || 'release/StudyTools-win-x64') : null;
  return { packaged, cleanPath, portableDir, cwd: portableDir ?? root };
}

export function packagedE2eEnv(cleanPath) {
  const env = localEnv();
  if (!cleanPath) return env;

  const systemRoot = env.SystemRoot || env.SYSTEMROOT || env.WINDIR;
  assert(systemRoot && path.isAbsolute(systemRoot), '缺少 Windows 系统路径');
  const overrides = new Set([
    'path', 'programfiles(x86)', 'include', 'lib', 'libpath', 'vcinstalldir', 'vsinstalldir',
    'visualstudioversion', 'windowssdkdir', 'windowssdkversion',
    'gcc_exec_prefix', 'compiler_path', 'library_path', 'c_include_path', 'cplus_include_path', 'cpath',
    'pythonhome', 'pythonpath', 'pythonuserbase', 'pythonstartup', 'virtual_env', 'conda_prefix',
  ]);
  for (const key of Object.keys(env)) {
    const name = key.toLowerCase();
    if (overrides.has(name) || name.startsWith('vscmd_') || name.startsWith('ccb_')) delete env[key];
  }
  env.PATH = [path.join(systemRoot, 'System32'), systemRoot].join(path.delimiter);
  return env;
}

export function packagedToolPath(portableDir, kind) {
  assert(Object.hasOwn(nativeToolFiles, kind), `未知工具链 ${kind}`);
  return inside(portableDir, 'resources/app/toolchains/native-c', nativeToolFiles[kind]);
}

export function assertPackagedTool(portableDir, kind, program) {
  assert(typeof program === 'string' && path.isAbsolute(program), `工具链 ${kind} 未返回绝对路径`);
  assert.equal(fs.realpathSync(program), fs.realpathSync(packagedToolPath(portableDir, kind)),
    `工具链 ${kind} 必须来自当前候选包`);
}

export async function assertPackagedApp(application, portableDir) {
  const actual = await application.evaluate(({ app }) => ({
    isPackaged: app.isPackaged,
    executable: app.getPath('exe'),
    appPath: app.getAppPath(),
  }));
  assert.equal(actual.isPackaged, true);
  assert.equal(fs.realpathSync(actual.executable), fs.realpathSync(inside(portableDir, 'StudyTools.exe')));
  assert.equal(fs.realpathSync(actual.appPath), fs.realpathSync(inside(portableDir, 'resources/app')));
}
