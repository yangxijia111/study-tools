'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createSyntaxChecker, parseDiagnostics, registerCSyntaxBridge } = require('../desktop/c-syntax-bridge.cjs');

const root = path.resolve(__dirname, '..');
const testParent = path.join(root, 'artifacts', 'c-syntax-test');
const { mkdirSync, mkdtempSync } = require('node:fs');
mkdirSync(testParent, { recursive: true });
const testData = mkdtempSync(path.join(testParent, 'run-'));
const gcc = process.env.STUDY_TOOLS_GCC || path.join(root, '2026_9-21_CuinCodeBench', '.tools', 'w64devkit', 'bin', 'gcc.exe');

test('GCC 和 MSVC 诊断定位到源文件，头文件错误只保留在原始输出', () => {
  const found = parseDiagnostics('main.c:4:7: error: expected ;\nC:\\project\\main.c(6,3): warning C4101: unused\nheader.h:2:1: error: broken');
  assert.deepEqual(found, [
    { line: 4, column: 7, severity: 'error', message: 'expected ;' },
    { line: 6, column: 3, severity: 'warning', message: 'C4101: unused' },
  ]);
});

test('未安装编译器、启动失败及无效输入明确区分', async () => {
  const missing = createSyntaxChecker({ dataDir: testData, getToolchains: async () => [] });
  assert.equal((await missing('int main(void) { return 0; }')).status, 'unavailable');
  await assert.rejects(missing('x'.repeat(512 * 1024 + 1)), /512 KB/);
  const broken = createSyntaxChecker({ dataDir: testData, getToolchains: async () => [{ kind: 'gcc-c', program: path.join(testData, 'missing-compiler.exe') }] });
  assert.equal((await broken('int main(void) { return 0; }')).status, 'failed');
});

test('IPC 只接受受信任来源', async () => {
  let handler;
  registerCSyntaxBridge({ ipcMain: { handle: (_name, fn) => { handler = fn; } }, isTrusted: (event) => event.trusted, dataDir: testData, getToolchains: async () => [] });
  assert.throws(() => handler({ trusted: false }, 'int main() {}'), /不可信/);
  assert.equal((await handler({ trusted: true }, 'int main() {}')).status, 'unavailable');
});

test('真实 GCC 检查标准头文件与错误，并清理本次隔离目录', async (t) => {
  if (path.isAbsolute(gcc)) {
    try { await fs.access(gcc); } catch { t.skip('本工作区没有用于测试的 GCC'); return; }
  }
  const check = createSyntaxChecker({ dataDir: testData, getToolchains: async () => [{ kind: 'gcc-c', program: gcc }] });
  const good = await check('#include <stdio.h>\nint main(void) { printf("hello\\n"); return 0; }\n');
  assert.equal(good.status, 'ok', good.output || good.message);
  const bad = await check('#include <stdio.h>\nint main(void) { int a = ; return 0; }\n');
  assert.equal(bad.status, 'errors');
  assert(bad.diagnostics.some((d) => d.line === 2 && d.severity === 'error'), bad.output);
  const dirs = await fs.readdir(path.join(testData, 'tmp'));
  assert.equal(dirs.filter((name) => name.startsWith('c-syntax-')).length, 0);
});
