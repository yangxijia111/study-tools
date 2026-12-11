'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { parseDiagnostics } = require('../c-syntax-bridge.cjs');

function inside(root, target) {
  const rel = path.relative(root, target);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error('运行目录超出项目');
  let current = root;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) throw new Error('运行目录不能包含链接');
  }
  return target;
}

function capture(program, args, options, signal) {
  return new Promise((resolve) => {
    let text = '', failed, done = false;
    const child = spawn(program, args, { ...options, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const stop = (reason) => { failed = reason; child.kill(); };
    const abort = () => stop('cancelled');
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const timer = setTimeout(() => stop('timeout'), 15000);
    const collect = (data) => { text += data.toString(); if (text.length > 262144) stop('output-limit'); };
    child.stdout.on('data', collect); child.stderr.on('data', collect);
    const finish = (code, error) => {
      if (done) return; done = true;
      clearTimeout(timer); signal?.removeEventListener('abort', abort);
      resolve({ code, text: text.slice(0, 262144), failed: failed || (error && error.message) });
    };
    child.on('error', (error) => finish(null, error)); child.on('close', (code) => finish(code));
  });
}

function buildLauncherEnvironment(systemRoot, compilerDirectory, temporaryDirectory) {
  if (typeof systemRoot !== 'string' || !systemRoot || typeof compilerDirectory !== 'string' || !compilerDirectory ||
    typeof temporaryDirectory !== 'string' || !temporaryDirectory) throw new Error('原生启动器环境参数无效');
  const system32 = path.join(systemRoot, 'System32');
  return {
    SYSTEMROOT: systemRoot,
    WINDIR: systemRoot,
    PATH: `${compilerDirectory}${path.delimiter}${system32}`,
    TEMP: temporaryDirectory,
    TMP: temporaryDirectory,
    TMPDIR: temporaryDirectory,
    PYTHONDONTWRITEBYTECODE: '1',
  };
}

function buildDebuggerEnvironment(gdb, env) {
  if (path.basename(gdb).toLowerCase() !== 'gdborig.exe') return env;
  const toolchain = path.dirname(path.dirname(gdb));
  const python = path.join(toolchain, 'opt');
  // MinGW-Builds keeps its Python DLLs outside bin. Load GDB's Python modules
  // through the Windows environment so Python receives a Unicode path.
  return {
    ...env,
    PATH: `${path.join(python, 'bin')}${path.delimiter}${env.PATH}`,
    PYTHONHOME: python,
    PYTHONPATH: path.join(toolchain, 'share', 'gdb', 'python'),
    PYTHONUTF8: '1',
    STUDY_NATIVE_TRACE_DIR: env.TEMP,
  };
}

function createNativeRunner({ root, dataDir, gcc, gdb }) {
  root = fs.realpathSync(root);
  const base = inside(root, path.resolve(dataDir));
  fs.mkdirSync(base, { recursive: true });
  const mingwBuilds = path.basename(gdb).toLowerCase() === 'gdborig.exe';
  const compileArgs = mingwBuilds ? ['-std=c99', '-no-canonical-prefixes', '-save-temps=obj'] : ['-std=c99'];
  let active = false;
  return {
    async run({ source, input = '', signal, checkOnly = false }) {
      if (typeof source !== 'string' || Buffer.byteLength(source) > 262144 || typeof input !== 'string' || Buffer.byteLength(input) > 65536) throw new Error('源码或标准输入过大');
      if (active) return { status: 'failed', message: '已有 C 程序正在执行', steps: [], output: '' };
      active = true;
      let dir;
      try {
        inside(root, base);
        dir = fs.mkdtempSync(path.join(base, 'run-'));
        const compilerEnv = buildLauncherEnvironment(process.env.SystemRoot || process.env.WINDIR,
          path.dirname(gcc), dir);
        const launcherEnv = compilerEnv;
        const options = { cwd: dir, env: compilerEnv };
        // MinGW-Builds uses the invocation path to find its linker and libraries.
        if (mingwBuilds) options.argv0 = path.relative(dir, gcc);
        const launcherOptions = { cwd: dir, env: launcherEnv };
        const debuggerOptions = { cwd: dir, env: buildDebuggerEnvironment(gdb, compilerEnv) };
        const helper = path.join(dir, 'launcher.exe');
        // Relative source and intermediate paths avoid MinGW's system-code-page temp paths.
        fs.copyFileSync(path.join(__dirname, 'launcher.c'), path.join(dir, 'launcher.c'));
        let compiled = await capture(gcc, [...compileArgs, '-municode', 'launcher.c', '-o', 'launcher.exe', '-ladvapi32'], options, signal);
        if (compiled.failed || compiled.code !== 0) return { status: signal?.aborted ? 'cancelled' : 'failed', message: compiled.failed || compiled.text, steps: [], output: '' };
        fs.writeFileSync(path.join(dir, 'main.c'), source, 'utf8');
        fs.writeFileSync(path.join(dir, 'stdin.txt'), input, 'utf8');
        compiled = await capture(gcc, [...compileArgs, '-g', '-O0', '-fno-omit-frame-pointer', '-Wall', 'main.c', '-o', 'main.exe', '-lm'], options, signal);
        if (compiled.failed || compiled.code !== 0) return { status: signal?.aborted ? 'cancelled' : 'compile-error', diagnostics: parseDiagnostics(compiled.text), message: compiled.failed || compiled.text, steps: [], output: '' };
        if (checkOnly) return { status: 'checked', diagnostics: parseDiagnostics(compiled.text), steps: [], output: '' };
        if (signal?.aborted) return { status: 'cancelled', steps: [], output: '' };
        fs.copyFileSync(path.join(__dirname, 'trace.py'), path.join(dir, 'trace.py'));
        return await new Promise((resolve) => {
          const steps = [];
          let debuggerProcess, pid, partial = '', launcherText = '', launcherErrors = '', launcherStatus, log = '', end, reason, ready = false, settled = false, remaining = 1;
          const launcher = spawn(helper, [path.join(dir, 'main.exe'), '15000'], { ...launcherOptions, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
          const stop = (value) => { reason = reason || value; launcher.kill(); debuggerProcess?.kill(); };
          const stdinError = (error) => { if (settled) return; log += error.message; stop('launcher-error'); };
          launcher.stdin.on('error', stdinError);
          const abort = () => stop('cancelled');
          signal?.addEventListener('abort', abort, { once: true });
          const timer = setTimeout(() => stop('timeout'), 20000);
          const finish = () => {
            if (remaining || settled) return; settled = true;
            clearTimeout(timer); signal?.removeEventListener('abort', abort);
            let output = '', fd;
            try {
              fd = fs.openSync(path.join(dir, 'stdout.txt'), 'r');
              const bytes = Buffer.alloc(131073);
              const count = fs.readSync(fd, bytes, 0, bytes.length, 0);
              output = bytes.subarray(0, Math.min(count, 131072)).toString('utf8');
              if (count > 131072) reason = 'output-limit';
            } catch {} finally {
              if (fd !== undefined) { try { fs.closeSync(fd); } catch {} }
            }
            const diagnostics = [];
            try { fs.writeFileSync(path.join(dir, 'debugger.log'), log.slice(-262144), 'utf8'); }
            catch (error) { diagnostics.push({ severity: 'warning', message: `无法写入 debugger.log：${error.message}` }); }
            const status = reason === 'cancelled' ? reason : launcherStatus || reason || end?.status || 'failed';
            const messages = { 'output-limit': '程序输出超过 128 KiB，进程已结束。', 'memory-limit': '程序内存超过 256 MiB，进程已结束。', 'process-limit': '程序尝试创建额外进程，已结束执行。', timeout: '执行超时，进程已结束。', 'launcher-error': '原生执行器无法完成资源监控。' };
            resolve({ status, exitCode: end?.exitCode, message: messages[status] || end?.message || (!end && status !== 'cancelled' ? log.slice(-2000) : undefined), steps, output, pid, ...(diagnostics.length ? { diagnostics } : {}) });
          };
          const receive = (line) => {
            if (line.startsWith('NATIVE_EVENT:')) {
              try { const event = JSON.parse(line.slice(13)); if (event.type === 'step') steps.push(event); else if (event.type === 'end') end = event; } catch { stop('invalid-trace'); }
            }
            if (line.includes('ATTACHED_READY') && !ready) {
              ready = true;
              try { launcher.stdin.end('g'); } catch (error) { stdinError(error); }
            }
          };
          launcher.stdout.on('data', (data) => {
            launcherText += data.toString();
            const match = /pid (\d+)/.exec(launcherText);
            if (!match || debuggerProcess) return;
            pid = Number(match[1]); remaining++;
            debuggerProcess = spawn(gdb, ['-nx', '-nh', '-batch', '-iex', 'set auto-load off', '-ex', 'set confirm off', '-ex', `attach ${pid}`, '-ex', 'break main', '-ex', "python import sys; print('ATTACHED_READY'); sys.stdout.flush()", '-ex', 'source trace.py', '-ex', "python gdb.execute('kill', to_string=True) if gdb.selected_inferior().pid else None", 'main.exe'], { ...debuggerOptions, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
            debuggerProcess.stdout.on('data', (data) => {
              const text = data.toString(); log += text;
              if (log.length > 8388608) { stop('trace-limit'); return; }
              partial += text;
              const lines = partial.split(/\r?\n/); partial = lines.pop(); lines.forEach(receive);
            });
            debuggerProcess.stderr.on('data', (data) => { log += data.toString(); if (log.length > 8388608) stop('trace-limit'); });
            debuggerProcess.on('error', (error) => { log += error.message; stop('debugger-error'); });
            debuggerProcess.on('close', (code) => { if (partial) receive(partial); if (!end && !reason) stop('invalid-trace'); else if (code !== 0 && !reason) stop('debugger-error'); remaining--; finish(); });
          });
          launcher.stderr.on('data', (data) => {
            const text = data.toString();
            log += text;
            launcherErrors = (launcherErrors + text).slice(-4096);
            const match = /(?:^|\r?\n)NATIVE_LIMIT:(output-limit|memory-limit|process-limit|timeout|launcher-error)(?:\r?\n)/.exec(launcherErrors);
            if (match) launcherStatus = match[1];
          });
          launcher.on('error', (error) => { log += error.message; reason = 'launcher-error'; });
          launcher.on('close', (code) => {
            if (launcherStatus) stop(launcherStatus);
            else if (code !== 0 && !end && !reason) { log += launcherText; stop('runtime-error'); }
            remaining--; finish();
          });
          if (signal?.aborted) abort();
        });
      } catch (error) {
        return { status: signal?.aborted ? 'cancelled' : 'failed', message: error.message, steps: [], output: '' };
      } finally {
        active = false;
        // Keep this run's sources and diagnostics inside the project for review.
      }
    },
  };
}
module.exports = { buildDebuggerEnvironment, buildLauncherEnvironment, createNativeRunner };
