'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { buildLauncherEnvironment, createNativeRunner } = require('../desktop/native-c/runtime.cjs');
const root = path.resolve(__dirname, '..');
const gcc = process.env.STUDY_TOOLS_GCC || 'D:\\Develop\\Dev-Cpp\\MinGW64\\bin\\gcc.exe';
const gdb = process.env.STUDY_TOOLS_GDB || 'D:\\Develop\\Dev-Cpp\\MinGW64\\bin\\gdb.exe';
const dataDir = path.join(root, 'artifacts', 'native-c-runtime-tests');
const runner = createNativeRunner({ root, dataDir, gcc, gdb });
test('启动器环境只暴露操作系统、编译器搜索路径和运行临时目录', () => {
  const env = buildLauncherEnvironment('C:\\Windows', 'C:\\Dev\\MinGW\\bin', 'D:\\temp\\run-1');
  assert.deepEqual(env, {
    SYSTEMROOT: 'C:\\Windows', WINDIR: 'C:\\Windows',
    PATH: `C:\\Dev\\MinGW\\bin${path.delimiter}C:\\Windows\\System32`,
    TEMP: 'D:\\temp\\run-1', TMP: 'D:\\temp\\run-1', TMPDIR: 'D:\\temp\\run-1',
    PYTHONDONTWRITEBYTECODE: '1',
  });
  assert.equal(Object.hasOwn(env, 'STUDY_TOOLS_SYNTHETIC_SECRET'), false);
});

test('真实 C 编译、输入、标准库、结构体与调用栈', async () => {
  const r = await runner.run({ input: '5\n', source: `
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
struct Item { int value; char name[8]; };
int add(int x, int y) {
  return x + y;
}
int main(void) {
  int a[] = {3,2,1};
  int n = sizeof(a) / sizeof(a[0]);
  int v;
  if (scanf("%d", &v) != 1) return 3;
  struct Item *p = malloc(sizeof(*p));
  p->value = add(n, v);
  strcpy(p->name, "sample");
  struct Item item = *p;
  printf("RESULT=%d %s\\n", item.value, item.name);
  free(p);
  return 0;
}` });
  assert.equal(r.status, 'completed', JSON.stringify(r));
  assert.equal(r.exitCode, 0);
  assert.equal(r.output.replace(/\r\n/g, '\n'), 'RESULT=8 sample\n');
  assert(r.steps.some((s) => s.frames.some((f) => f.function === 'add') && s.frames.some((f) => f.function === 'main')));
  assert(r.steps.some((s) => s.frames.some((f) => f.variables.some((v) => v.name === 'item' && v.value.includes('sample')))));
});

test('编译错误直接返回真实诊断', async () => {
  const r = await runner.run({ source: 'int main(void) { int a = ; return 0; }' });
  assert.equal(r.status, 'compile-error');
  assert(r.diagnostics.some((d) => d.line === 1 && d.severity === 'error'));
});

test('编译检查不执行程序，真实输出保留中文', async () => {
  const source = '#include <stdio.h>\nint main(void) { printf("你好，C\\n"); return 0; }';
  const check = await runner.run({ source, checkOnly: true });
  assert.equal(check.status, 'checked', check.message);
  assert.equal(check.steps.length, 0);
  assert.equal(check.pid, undefined);
  const run = await runner.run({ source });
  assert.equal(run.status, 'completed', run.message);
  assert.equal(run.output.replace(/\r\n/g, '\n'), '你好，C\n');
});

test('原生 C 子进程不会继承主进程环境变量中的合成密钥', async () => {
  const name = 'STUDY_TOOLS_SYNTHETIC_SECRET';
  const previous = process.env[name];
  process.env[name] = 'synthetic-secret-should-not-cross';
  try {
    const r = await runner.run({ source: `#include <stdio.h>\n#include <stdlib.h>\nint main(void) { const char *value = getenv("${name}"); puts(value ? value : "<absent>"); return 0; }` });
    assert.equal(r.status, 'completed', r.message);
    assert.equal(r.output.trim(), '<absent>');
  } finally {
    if (previous === undefined) delete process.env[name]; else process.env[name] = previous;
  }
});

test('原生执行拒绝模拟外部写入与获取普通父进程令牌', async () => {
  const sentinel = path.join(dataDir, 'sentinel.txt');
  fs.writeFileSync(sentinel, 'unchanged');
  const r = await runner.run({ source: `
#define _WIN32_WINNT 0x0600
#include <windows.h>
#include <stdio.h>
int main(void) {
  HANDLE file = CreateFileW(L"..\\\\sentinel.txt", GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL);
  if(file != INVALID_HANDLE_VALUE) { CloseHandle(file); return 1; }
  HANDLE parent = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, ${process.pid});
  HANDLE token = NULL;
  int opened = parent && OpenProcessToken(parent, TOKEN_DUPLICATE|TOKEN_IMPERSONATE|TOKEN_QUERY, &token);
  if(token) CloseHandle(token);
  if(parent) CloseHandle(parent);
  printf("denied=%d\\n", !opened);
  return opened ? 2 : 0;
}` });
  assert.equal(r.status, 'completed', r.message);
  assert.equal(r.exitCode, 0, r.output);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'unchanged');
  assert.match(r.output, /denied=1/);
});

test('运行异常不会伪装成成功', async () => {
  const r = await runner.run({ source: 'int main(void) { int *p = 0; return *p; }' });
  assert.equal(r.status, 'runtime-error', r.message);
});

test('执行器限额状态传到真实Runner，普通退出码10或20不冒充限额', async () => {
  const limited = await runner.run({ source: '#include <stdio.h>\n#include <string.h>\nint main(void) { static char output[131073]; memset(output, 65, sizeof(output)); fwrite(output, 1, sizeof(output), stdout); fflush(stdout); return 0; }' });
  assert.equal(limited.status, 'output-limit', JSON.stringify({ status: limited.status, message: limited.message }));
  assert.equal(Buffer.byteLength(limited.output), 131072);
  for (const code of [10, 20]) {
    const result = await runner.run({ source: `int main(void) { return ${code}; }` });
    assert.equal(result.status, 'completed', result.message);
    assert.equal(result.exitCode, code);
  }
});

test('取消真实调试会结束进程', async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  const r = await runner.run({ source: '#include <windows.h>\nint main(void) { Sleep(10000); return 0; }', signal: controller.signal });
  clearTimeout(timer);
  assert.equal(r.status, 'cancelled', r.message);
  if (r.pid) {
    let running = true;
    for (let i = 0; i < 20; i++) {
      try { process.kill(r.pid, 0); } catch (error) { if (error.code === 'ESRCH') { running = false; break; } throw error; }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(running, false);
  }
});
