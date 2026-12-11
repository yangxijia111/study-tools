'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { buildDebuggerEnvironment, buildLauncherEnvironment, createNativeRunner } = require('./runtime.cjs');
const { execFile } = require('node:child_process');

function registerNativeC({ ipcMain, root, runtimeRoot = root, dataDir, isTrusted, getToolchains }) {
  const jobs = new Map();
  const bundledToolchain = path.join(root, 'toolchains', 'native-c');
  let runner, key;

  async function getCandidates() {
    if (fs.existsSync(bundledToolchain)) return [path.join(bundledToolchain, 'bin')];
    const tools = await getToolchains();
    return [
      ...tools.filter((tool) => tool.kind === 'gcc-c').map((tool) => path.dirname(tool.program)),
      'D:\\Develop\\Dev-Cpp\\MinGW64\\bin',
      'C:\\Program Files (x86)\\Dev-Cpp\\MinGW64\\bin',
      'C:\\Dev-Cpp\\MinGW64\\bin',
      path.join(root, '2026_9-21_CuinCodeBench', '.tools', 'w64devkit', 'bin'),
    ];
  }

  async function getRunner() {
    for (const candidate of new Set(await getCandidates())) {
      const gcc = path.join(candidate, 'gcc.exe');
      // Invoke the real debugger directly because the MinGW-Builds wrapper
      // splits GDB command arguments containing spaces.
      const originalDebugger = path.join(candidate, 'gdborig.exe');
      const gdb = fs.existsSync(originalDebugger) ? originalDebugger : path.join(candidate, 'gdb.exe');
      if (!fs.existsSync(gcc) || !fs.existsSync(gdb)) continue;
      if (key === candidate && runner) return runner;

      const args = ['-nx', '-nh', '-batch', '-iex', 'set auto-load off', '-ex', "python import gdb, json; print('STUDY_NATIVE_PY')"];
      const baseEnv = buildLauncherEnvironment(process.env.SystemRoot || process.env.WINDIR, candidate, runtimeRoot);
      const env = buildDebuggerEnvironment(gdb, baseEnv);
      const usable = await new Promise((resolve) => {
        execFile(gdb, args, { cwd: runtimeRoot, env, windowsHide: true, timeout: 5000, maxBuffer: 16384 },
          (error, stdout) => resolve(!error && stdout.includes('STUDY_NATIVE_PY')));
      });
      if (!usable) continue;

      runner = createNativeRunner({ root: runtimeRoot, dataDir, gcc, gdb });
      key = candidate;
      return runner;
    }
    return null;
  }
  function trusted(event) { if (!isTrusted(event)) throw new Error('拒绝不可信的 C 执行请求'); }
  ipcMain.handle('c-native:run', async (event, request) => {
    trusted(event);
    if (!request || !Number.isSafeInteger(request.id) || request.id < 1 || typeof request.source !== 'string' || Buffer.byteLength(request.source) > 262144 || typeof request.input !== 'string' || Buffer.byteLength(request.input) > 65536) throw new Error('无效的 C 执行请求');
    const owner = event.sender.id;
    if (jobs.has(owner)) return { status: 'failed', message: '上一次 C 执行尚未结束，请稍后再试', steps: [], output: '' };
    const controller = new AbortController();
    jobs.set(owner, { id: request.id, controller });
    const destroyed = () => controller.abort();
    event.sender.once('destroyed', destroyed);
    try {
      const engine = await getRunner();
      if (!engine) {
        const message = fs.existsSync(bundledToolchain)
          ? '随包的 GCC 或 GDB 无法启动。请完整解压比赛包后重新打开工作台。'
          : '未找到配套的 GCC 和 GDB。可在编程练习的工具链设置中配置 GCC，GDB 应位于同一目录。';
        return { status: 'unavailable', message, steps: [], output: '' };
      }
      return await engine.run({ source: request.source, input: request.input, signal: controller.signal, checkOnly: request.checkOnly === true });
    } finally { jobs.delete(owner); event.sender.removeListener('destroyed', destroyed); }
  });
  ipcMain.handle('c-native:cancel', (event, id) => {
    trusted(event);
    const job = jobs.get(event.sender.id);
    if (job && job.id === id) job.controller.abort();
    return { ok: true };
  });
  return { stop: () => { for (const job of jobs.values()) job.controller.abort(); } };
}
module.exports = { registerNativeC };
