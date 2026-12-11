'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const runtimePath = path.resolve(__dirname, '../desktop/native-c/runtime.cjs');
const runtimeSource = fs.readFileSync(runtimePath, 'utf8');

// Execute the production module with synthetic files and children only: no compiler,
// debugger, launcher, or untrusted program is started by these regression tests.
function harness({ logError, readError, closeError, endError, env } = {}) {
  const root = path.resolve(__dirname, '..');
  const gcc = path.join(root, 'synthetic-toolchain', 'gcc.exe');
  const gdb = path.join(root, 'synthetic-toolchain', 'gdb.exe');
  const calls = [], writes = [], closed = [], timers = new Set();
  const output = Buffer.from('synthetic output\n');
  let sequence = 0, timerId = 0;
  const environment = env || {
    SystemRoot: path.join(root, 'synthetic-windows'),
    STUDY_TOOLS_SYNTHETIC_SECRET: 'synthetic-value-do-not-inherit',
    NODE_OPTIONS: 'synthetic-node-options',
    PYTHONPATH: 'synthetic-python-path',
  };
  const mockedFs = {
    realpathSync: (value) => value,
    existsSync: () => false,
    mkdirSync() {},
    mkdtempSync: (prefix) => `${prefix}${++sequence}`,
    copyFileSync() {},
    writeFileSync(file, text) {
      writes.push({ file, text });
      if (path.basename(file) === 'debugger.log' && logError) throw logError;
    },
    openSync: () => 0,
    readSync(_fd, bytes) {
      if (readError) throw readError;
      return output.copy(bytes);
    },
    closeSync(fd) {
      closed.push(fd);
      if (closeError) throw closeError;
    },
  };
  const spawn = (program, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = new EventEmitter();
    child.stdin.writes = [];
    child.stdin.end = (text) => {
      child.stdin.writes.push(text);
      if (endError) throw endError;
    };
    child.kills = 0;
    child.kill = () => { child.kills++; return true; };
    calls.push({ program, args, options, child });
    if (program === gcc) queueMicrotask(() => child.emit('close', 0));
    return child;
  };
  const module = { exports: {} };
  vm.runInNewContext(runtimeSource, {
    module, exports: module.exports, __dirname: path.dirname(runtimePath), Buffer,
    process: { env: environment },
    require(name) {
      if (name === 'node:fs') return mockedFs;
      if (name === 'node:path') return path;
      if (name === 'node:child_process') return { spawn };
      if (name === '../c-syntax-bridge.cjs') return { parseDiagnostics: () => [] };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    setTimeout() { const id = ++timerId; timers.add(id); return id; },
    clearTimeout(id) { timers.delete(id); },
  }, { filename: runtimePath });
  const runner = module.exports.createNativeRunner({ root, dataDir: path.join(root, 'synthetic-runs'), gcc, gdb });
  return { runner, calls, writes, closed, timers, environment, output, gcc, gdb };
}

async function start(h) {
  const result = h.runner.run({ source: 'int main(void) { return 0; }' });
  // Both compiler captures settle through the real production Promise callbacks.
  await new Promise((resolve) => setImmediate(resolve));
  const launcher = h.calls.find((call) => path.basename(call.program) === 'launcher.exe')?.child;
  assert.ok(launcher, 'the production path must reach the mocked launcher');
  launcher.stdout.emit('data', Buffer.from('pid 4242\n'));
  const debuggerProcess = h.calls.find((call) => call.program === h.gdb)?.child;
  assert.ok(debuggerProcess, 'the production path must attach the mocked debugger');
  return { result, launcher, debuggerProcess };
}

function trace(child) {
  child.stdout.emit('data', Buffer.from([
    'ATTACHED_READY',
    'NATIVE_EVENT:{"type":"step","line":1,"frames":[]}',
    'NATIVE_EVENT:{"type":"end","status":"completed","exitCode":0,"message":"synthetic completion"}',
    '',
  ].join('\n')));
}

function complete(session) {
  session.debuggerProcess.emit('close', 0);
  session.launcher.emit('close', 0);
}

test('正常收尾保留执行结果、输出和日志，并清理定时器', async () => {
  const h = harness();
  const session = await start(h);
  trace(session.debuggerProcess);
  complete(session);
  const result = await session.result;
  assert.equal(result.status, 'completed');
  assert.equal(result.exitCode, 0);
  assert.equal(result.output, h.output.toString());
  assert.equal(result.steps.length, 1);
  assert.equal(result.pid, 4242);
  assert.deepEqual(session.launcher.stdin.writes, ['g']);
  assert.deepEqual(h.closed, [0]);
  assert.equal(h.timers.size, 0);
  assert.match(h.writes.find((write) => path.basename(write.file) === 'debugger.log').text, /synthetic completion/);
  assert.doesNotThrow(() => session.launcher.stdin.emit('error', new Error('synthetic late stdin failure')));
  assert.equal(session.launcher.kills, 0, 'late stdin errors must not disturb a settled run');
  assert.equal(session.debuggerProcess.kills, 0);
});

test('异步收尾中的日志写失败返回诊断，已完成的执行结果不变且 runner 可复用', async () => {
  const h = harness({ logError: new Error('synthetic log-write failure') });
  const session = await start(h);
  trace(session.debuggerProcess);
  assert.doesNotThrow(() => complete(session), 'log persistence errors must not escape child close callbacks');
  const result = await session.result;
  assert.equal(result.status, 'completed');
  assert.equal(result.exitCode, 0);
  assert.equal(result.message, 'synthetic completion');
  assert.equal(result.output, h.output.toString());
  assert.equal(result.steps.length, 1);
  assert.ok(result.diagnostics.some((item) => item.severity === 'warning' && /debugger\.log.*synthetic log-write failure/.test(item.message)));
  assert.equal(h.timers.size, 0);
  session.launcher.emit('close', 0);
  assert.equal(h.writes.filter((write) => path.basename(write.file) === 'debugger.log').length, 1);
  const again = await h.runner.run({ source: 'int main(void) { return 0; }', checkOnly: true });
  assert.equal(again.status, 'checked', 'failed log persistence must release the active-run guard');
});

test('stdout 读取失败仍在 finally 关闭已打开的 fd（包括 fd 0）', async () => {
  const h = harness({ readError: new Error('synthetic read failure') });
  const session = await start(h);
  trace(session.debuggerProcess);
  complete(session);
  const result = await session.result;
  assert.deepEqual(h.closed, [0]);
  assert.equal(result.status, 'completed');
  assert.equal(result.output, '');
  assert.equal(h.timers.size, 0);
});

test('stdout 关闭失败不丢失已读取的输出，也不打断收尾', async () => {
  const h = harness({ closeError: new Error('synthetic close failure') });
  const session = await start(h);
  trace(session.debuggerProcess);
  assert.doesNotThrow(() => complete(session));
  const result = await session.result;
  assert.equal(result.status, 'completed');
  assert.equal(result.output, h.output.toString());
  assert.deepEqual(h.closed, [0]);
});

test('launcher stdin 握手后的 EPIPE 被消费、终止两个子进程并返回 launcher-error', async () => {
  const h = harness();
  const session = await start(h);
  session.debuggerProcess.stdout.emit('data', Buffer.from('ATTACHED_READY\n'));
  assert.deepEqual(session.launcher.stdin.writes, ['g']);
  const error = Object.assign(new Error('synthetic stdin EPIPE'), { code: 'EPIPE' });
  assert.doesNotThrow(() => session.launcher.stdin.emit('error', error), 'stdin error events must have a production listener');
  assert.equal(session.launcher.kills, 1);
  assert.equal(session.debuggerProcess.kills, 1);
  complete(session);
  const result = await session.result;
  assert.equal(result.status, 'launcher-error');
  assert.match(result.message, /原生执行器/);
  assert.equal(h.timers.size, 0);
  assert.match(h.writes.find((write) => path.basename(write.file) === 'debugger.log').text, /synthetic stdin EPIPE/);
});

test('launcher stdin.end 同步失败也转为受控终止', async () => {
  const h = harness({ endError: Object.assign(new Error('synthetic synchronous EPIPE'), { code: 'EPIPE' }) });
  const session = await start(h);
  assert.doesNotThrow(() => session.debuggerProcess.stdout.emit('data', Buffer.from('ATTACHED_READY\n')));
  assert.equal(session.launcher.kills, 1);
  assert.equal(session.debuggerProcess.kills, 1);
  complete(session);
  assert.equal((await session.result).status, 'launcher-error');
});

test('编译、launcher 与调试器都只使用最小 Windows 环境，不继承合成宿主变量', async () => {
  const h = harness();
  const session = await start(h);
  trace(session.debuggerProcess);
  complete(session);
  assert.equal((await session.result).status, 'completed');
  assert.equal(h.calls.length, 4);
  const dir = h.calls[0].options.cwd;
  const expected = {
    SYSTEMROOT: h.environment.SystemRoot,
    WINDIR: h.environment.SystemRoot,
    PATH: `${path.dirname(h.gcc)}${path.delimiter}${path.join(h.environment.SystemRoot, 'System32')}`,
    TEMP: dir, TMP: dir, TMPDIR: dir, PYTHONDONTWRITEBYTECODE: '1',
  };
  for (const call of h.calls) {
    assert.deepEqual({ ...call.options.env }, expected, `${path.basename(call.program)} environment`);
    assert.equal(call.options.shell, false);
  }
  assert.equal(h.environment.STUDY_TOOLS_SYNTHETIC_SECRET, 'synthetic-value-do-not-inherit');
});

test('最小编译环境保留 WINDIR 回退以及运行目录下的临时变量', async () => {
  const h = harness({ env: { WINDIR: path.resolve('synthetic-windows-fallback'), SYNTHETIC_PARENT_ONLY: 'synthetic-value' } });
  const result = await h.runner.run({ source: 'int main(void) { return 0; }', checkOnly: true });
  assert.equal(result.status, 'checked');
  assert.equal(h.calls.length, 2);
  for (const call of h.calls) {
    assert.equal(call.options.env.SYSTEMROOT, h.environment.WINDIR);
    assert.equal(call.options.env.WINDIR, h.environment.WINDIR);
    assert.equal(call.options.env.TEMP, call.options.cwd);
    assert.equal(Object.hasOwn(call.options.env, 'SYNTHETIC_PARENT_ONLY'), false);
  }
});
