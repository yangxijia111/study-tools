'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

const MAX_SOURCE_BYTES = 512 * 1024;
const MAX_OUTPUT_BYTES = 256 * 1024;
const TIMEOUT_MS = 15000;
const PRIORITY = { 'gcc-c': 0, 'clang-c': 1, 'msvc-c': 2 };

function parseDiagnostics(output) {
  const diagnostics = [];
  for (const line of output.split(/\r?\n/)) {
    // Only place markers on main.c; errors from headers remain in the raw compiler output.
    let match = line.match(/(?:^|[\\/])main\.c:(\d+):(\d+):\s*(fatal error|error|warning|note):\s*(.*)/i);
    if (match) {
      diagnostics.push({ line: Number(match[1]), column: Number(match[2]), severity: /error/i.test(match[3]) ? 'error' : match[3].toLowerCase(), message: match[4] });
      continue;
    }
    match = line.match(/(?:^|[\\/])main\.c\((\d+)(?:,(\d+))?\)\s*:\s*(fatal error|error|warning|note)\s*([^:]*):\s*(.*)/i);
    if (match) diagnostics.push({ line: Number(match[1]), column: Number(match[2] || 1), severity: /error/i.test(match[3]) ? 'error' : match[3].toLowerCase(), message: `${match[4]}: ${match[5]}`.replace(/^:\s*/, '') });
  }
  return diagnostics;
}

function decodeOutput(chunks) {
  const bytes = Buffer.concat(chunks);
  const utf8 = bytes.toString('utf8');
  // MSVC diagnostics follow the Windows code page on Chinese Windows.
  return utf8.includes('\ufffd') ? new TextDecoder('gbk').decode(bytes) : utf8;
}

function runCompiler(toolchain, dir) {
  const args = toolchain.kind === 'msvc-c'
    ? ['/nologo', '/Zs', '/TC', '/std:c11', '/W3', '/utf-8', 'main.c']
    : ['-fsyntax-only', '-std=c11', '-Wall', '-fdiagnostics-color=never', 'main.c'];
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(toolchain.program, args, {
        cwd: dir, windowsHide: true, shell: false,
        env: { ...process.env, ...(toolchain.env || {}), TEMP: dir, TMP: dir, TMPDIR: dir },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({ failed: true, message: `无法启动编译器：${error.message}` });
      return;
    }
    const chunks = [];
    let size = 0;
    let reason = '';
    let settled = false;
    const timer = setTimeout(() => { reason = '语法检查超时'; child.kill(); }, TIMEOUT_MS);
    const collect = (chunk) => {
      if (size >= MAX_OUTPUT_BYTES) return;
      size += chunk.length;
      chunks.push(chunk.subarray(0, Math.max(0, MAX_OUTPUT_BYTES - (size - chunk.length))));
      if (size > MAX_OUTPUT_BYTES) { reason = '编译器输出超过限制'; child.kill(); }
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (error) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      resolve({ failed: true, message: `无法启动编译器：${error.message}` });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      const output = decodeOutput(chunks);
      if (reason) resolve({ failed: true, message: reason, output });
      else if (code === null) resolve({ failed: true, message: '编译器异常退出', output });
      else resolve({ code, output });
    });
  });
}

function createSyntaxChecker({ dataDir, getToolchains }) {
  let active = 0;
  return async function check(source) {
    if (typeof source !== 'string' || Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) throw new Error('源码必须是 512 KB 以内的文本');
    if (active >= 2) return { status: 'failed', diagnostics: [], message: '语法检查正在进行，请稍后重试。' };
    active++;
    let dir;
    try {
      const all = await getToolchains();
      const toolchain = all.filter((t) => Object.hasOwn(PRIORITY, t.kind) && typeof t.program === 'string' && t.program)
        .sort((a, b) => (a.source === 'manual' ? -1 : 0) - (b.source === 'manual' ? -1 : 0) || PRIORITY[a.kind] - PRIORITY[b.kind])[0];
      if (!toolchain) return { status: 'unavailable', diagnostics: [], message: '未检测到 C 编译器。请安装 GCC、Clang 或 MSVC，或在编程练习的设置中指定编译器路径。' };
      const temp = path.join(dataDir, 'tmp');
      await fs.mkdir(temp, { recursive: true });
      if ((await fs.lstat(temp)).isSymbolicLink()) throw new Error('语法检查临时目录不能是链接');
      dir = await fs.mkdtemp(path.join(temp, 'c-syntax-'));
      await fs.writeFile(path.join(dir, 'main.c'), source, { encoding: 'utf8', flag: 'wx' });
      const result = await runCompiler(toolchain, dir);
      const output = (result.output || '').split(dir).join('');
      const diagnostics = parseDiagnostics(output);
      const compiler = toolchain.kind === 'msvc-c' ? 'MSVC' : toolchain.kind === 'clang-c' ? 'Clang' : 'GCC';
      if (result.failed) return { status: 'failed', compiler, diagnostics, output, message: result.message };
      return { status: result.code === 0 ? 'ok' : 'errors', compiler, diagnostics, output };
    } catch (error) {
      return { status: 'failed', diagnostics: [], message: `语法检查失败：${error.message}` };
    } finally {
      // mkdtemp created this unique directory under the verified task data directory.
      if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      active--;
    }
  };
}

function registerCSyntaxBridge({ ipcMain, isTrusted, dataDir, getToolchains }) {
  const check = createSyntaxChecker({ dataDir, getToolchains });
  ipcMain.handle('c-syntax:check', (event, source) => {
    if (!isTrusted(event)) throw new Error('C 执行可视化拒绝了不可信请求');
    return check(source);
  });
}

module.exports = { createSyntaxChecker, parseDiagnostics, registerCSyntaxBridge };
