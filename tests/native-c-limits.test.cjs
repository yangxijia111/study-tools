'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const gcc = process.env.STUDY_TOOLS_GCC || 'D:\\Develop\\Dev-Cpp\\MinGW64\\bin\\gcc.exe';
const limit = 128 * 1024;
const skip = process.platform !== 'win32' ? 'Windows launcher integration' : !fs.existsSync(gcc) ? 'MinGW gcc unavailable' : false;

// File-backed stdio avoids Node's captured-stdio named pipes in confined hosts.
function execute(program, args, dir, inputFile, logName, timeout = 20000) {
  const input = inputFile ? fs.openSync(inputFile, 'r') : null;
  const log = fs.openSync(path.join(dir, logName), 'w');
  try {
    const result = spawnSync(program, args, {
      cwd: dir,
      env: { ...process.env, TEMP: dir, TMP: dir, TMPDIR: dir },
      windowsHide: true,
      shell: false,
      timeout,
      stdio: [input ?? 'ignore', log, log],
    });
    if (result.error) throw result.error;
    return result;
  } finally {
    if (input !== null) fs.closeSync(input);
    fs.closeSync(log);
  }
}

const source = String.raw`
#define _WIN32_WINNT 0x0600
#include <windows.h>
#include <stdio.h>
#include <string.h>
static int emit(HANDLE stream, char byte, int blocks) {
  char data[8192]; memset(data, byte, sizeof(data));
  for (int i = 0; i < blocks; i++) {
    DWORD written = 0;
    if (!WriteFile(stream, data, sizeof(data), &written, NULL) || written != sizeof(data)) return 3;
  }
  return 0;
}
int main(void) {
  int mode = getchar();
  HANDLE out = GetStdHandle(STD_OUTPUT_HANDLE), err = GetStdHandle(STD_ERROR_HANDLE);
  if (mode == 's') { printf("small stdout\n"); fflush(stdout); fprintf(stderr, "small stderr\n"); return 0; }
  if (mode == 'j') {
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits; ZeroMemory(&limits, sizeof(limits));
    if (!QueryInformationJobObject(NULL, JobObjectExtendedLimitInformation, &limits, sizeof(limits), NULL)) return 4;
    DWORD needed = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_PROCESS_MEMORY | JOB_OBJECT_LIMIT_JOB_MEMORY;
    printf("flags=%lu processes=%lu processMemory=%lu jobMemory=%lu\n",
      limits.BasicLimitInformation.LimitFlags & needed, limits.BasicLimitInformation.ActiveProcessLimit,
      (unsigned long)limits.ProcessMemoryLimit, (unsigned long)limits.JobMemoryLimit);
    return (limits.BasicLimitInformation.LimitFlags & needed) == needed ? 0 : 5;
  }
  if (mode == 'e') { if (emit(out, 'A', 8)) return 3; return emit(err, 'B', 8); }
  if (mode == 'b') {
    DWORD written = 0;
    if (emit(out, 'A', 16)) return 3;
    WriteFile(err, "!", 1, &written, NULL);
    return 0;
  }
  if (mode == 'o') { if (emit(out, 'A', 17)) return 3; Sleep(5000); return 0; }
  if (mode == 't') { Sleep(5000); return 0; }
  if (mode == 'r') return 20;
  if (mode == 'q') return 10;
  return 6;
}
`;

test('native launcher enforces resource limits with real child processes', { skip }, async (t) => {
  const artifacts = path.join(root, 'artifacts', 'native-c-limits-tests');
  fs.mkdirSync(artifacts, { recursive: true });
  const dir = fs.mkdtempSync(path.join(artifacts, 'run-'));
  const launcher = path.join(dir, 'launcher.exe');
  const child = path.join(dir, 'main.exe');
  fs.writeFileSync(path.join(dir, 'main.c'), source);
  const compile = (args, log) => {
    const result = execute(gcc, args, dir, null, log);
    assert.equal(result.status, 0, fs.readFileSync(path.join(dir, log), 'utf8'));
  };
  compile(['-std=c99', '-Wall', '-Wextra', '-Werror', '-municode', path.join(root, 'desktop', 'native-c', 'launcher.c'), '-o', launcher, '-ladvapi32'], 'launcher-build.log');
  compile(['-std=c99', '-Wall', '-Wextra', '-Werror', path.join(dir, 'main.c'), '-o', child], 'child-build.log');

  function run(mode, timeout = 2000) {
    const caseDir = path.join(dir, mode);
    fs.mkdirSync(caseDir);
    fs.writeFileSync(path.join(caseDir, 'stdin.txt'), mode);
    const gate = path.join(caseDir, 'gate.txt');
    fs.writeFileSync(gate, 'g');
    const started = Date.now();
    const result = execute(launcher, [child, String(timeout)], caseDir, gate, 'launcher.log');
    const log = fs.readFileSync(path.join(caseDir, 'launcher.log'), 'utf8');
    const output = fs.readFileSync(path.join(caseDir, 'stdout.txt'));
    assert.match(log, /pid \d+/, `launcher did not start a child: exit=${result.status}; ${log}`);
    assert(output.length <= limit, `output file exceeded 128 KiB: ${output.length}`);
    return { code: result.status, output, log, elapsed: Date.now() - started };
  }

  await t.test('small stdout and stderr are preserved', () => {
    const result = run('s');
    assert.equal(result.code, 0, result.log);
    assert.equal(result.output.toString().replace(/\r\n/g, '\n'), 'small stdout\nsmall stderr\n');
    assert.doesNotMatch(result.log, /NATIVE_LIMIT:/);
  });
  await t.test('child observes 256 MiB job/process memory limits and one active process', () => {
    const result = run('j');
    assert.equal(result.code, 0, result.log);
    assert.match(result.output.toString(), /processes=1 processMemory=268435456 jobMemory=268435456/);
    assert.doesNotMatch(result.log, /NATIVE_LIMIT:/);
  });
  await t.test('exactly 128 KiB combined stdout/stderr succeeds without truncation', () => {
    const result = run('e');
    assert.equal(result.code, 0, result.log);
    assert.deepEqual(result.output, Buffer.concat([Buffer.alloc(limit / 2, 'A'), Buffer.alloc(limit / 2, 'B')]));
    assert.doesNotMatch(result.log, /NATIVE_LIMIT:/);
  });
  await t.test('one byte over the combined cap is reported even when the child exits immediately', () => {
    const result = run('b');
    assert.equal(result.code, 20, result.log);
    assert.deepEqual(result.output, Buffer.alloc(limit, 'A'));
    assert.match(result.log, /NATIVE_LIMIT:output-limit/);
  });
  await t.test('bounded 136 KiB writer is stopped before its sleep reaches the launcher timeout', () => {
    const result = run('o');
    assert.equal(result.code, 20, result.log);
    assert.equal(result.output.length, limit);
    assert.match(result.log, /NATIVE_LIMIT:output-limit/);
    assert.doesNotMatch(result.log, /NATIVE_LIMIT:timeout/);
    assert(result.elapsed < 4000, `limit handling took ${result.elapsed}ms`);
  });
  await t.test('real timeout has an explicit launcher marker', () => {
    const result = run('t', 100);
    assert.equal(result.code, 10, result.log);
    assert.match(result.log, /NATIVE_LIMIT:timeout/);
  });
  await t.test('ordinary user exit codes cannot impersonate output or timeout limits', () => {
    for (const [mode, code] of [['r', 20], ['q', 10]]) {
      const result = run(mode);
      assert.equal(result.code, code, result.log);
      assert.doesNotMatch(result.log, /NATIVE_LIMIT:/);
    }
  });
});
