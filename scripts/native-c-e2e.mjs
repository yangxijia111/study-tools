import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { root, benchDir, inside } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
import { packagedE2eEnv, packagedE2eOptions, assertPackagedApp, assertPackagedTool, packagedToolPath } from './packaged-e2e-options.mjs';

const { packaged, cleanPath, portableDir, cwd } = packagedE2eOptions();
const require = createRequire(path.join(root, '2026_9-21_AlgoPlayground', 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const electron = packaged ? inside(portableDir, 'StudyTools.exe') : createRequire(path.join(benchDir, 'package.json'))('electron');
const runId = `${Date.now()}-${process.pid}`;
const profileArgument = packaged ? `.nc-${runId}` : `artifacts/native-c-e2e/profile-${runId}`;
const profile = inside(cwd, profileArgument);
const reportArg = process.argv.find((arg) => arg.startsWith('--report-dir='))?.slice('--report-dir='.length);
const report = inside(reportArg || (packaged ? 'artifacts/native-c-e2e-packaged' : 'artifacts/native-c-e2e'));
const env = packagedE2eEnv(cleanPath);
fs.mkdirSync(report, { recursive: true });
if (cleanPath) {
  const debuggerPath = packagedToolPath(portableDir, 'gdb');
  const { buildDebuggerEnvironment, buildLauncherEnvironment } = require(inside(portableDir, 'resources/app/desktop/native-c/runtime.cjs'));
  const compilerBin = path.dirname(packagedToolPath(portableDir, 'gcc-c'));
  const debuggerEnv = buildDebuggerEnvironment(debuggerPath,
    buildLauncherEnvironment(env.SystemRoot || env.SYSTEMROOT || env.WINDIR, compilerBin, env.TEMP));
  const probe = execFileSync(debuggerPath, ['-nx', '-nh', '-batch', '-iex', 'set auto-load off', '-ex', "python import gdb, json; print('STUDY_PACKAGED_GDB_PYTHON')"], {
    cwd, env: debuggerEnv, windowsHide: true, timeout: 15000, encoding: 'utf8',
  });
  assert(probe.includes('STUDY_PACKAGED_GDB_PYTHON'), '候选包中的 GDB 缺少 Python 调试支持');
  console.log(`PASS: bundled GDB with Python (${debuggerPath})`);
}

const args = packaged ? [`--study-data=${profileArgument}`] : [root, `--study-data=${profileArgument}`];
const app = await _electron.launch({ executablePath: electron, args, cwd, env, timeout: 30000 });
const errors = [];
app.context().on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
try {
  const hub = await waitForBoot(app);
  await hub.waitForSelector('.module-card');
  const state = await hub.evaluate(() => window.studyTools.getState());
  assert.equal(path.resolve(state.dataDir), profile, '实际试验数据目录须隔离');
  assert.equal(state.backendError, null, state.backendError);
  if (packaged) await assertPackagedApp(app, portableDir);
  if (cleanPath) {
    const readCompilerPath = () => hub.evaluate(async () => (await window.studyTools.getState())
      .toolchains.find((tool) => tool.compiler === 'gcc-c')?.path);
    await expect.poll(readCompilerPath, { timeout: 15000 }).toBeTruthy();
    assertPackagedTool(portableDir, 'gcc-c', await readCompilerPath());
  }
  await hub.evaluate(() => window.studyTools.open('c-visualizer'));
  await expect.poll(() => app.context().pages().some((p) => p.url().startsWith('study://c-visualizer/'))).toBe(true);
  const page = app.context().pages().find((p) => p.url().startsWith('study://c-visualizer/'));
  const editor = page.locator('.cm-content');
  await editor.waitFor();
  await expect(page.getByText('GCC · GDB 真实执行', { exact: true })).toBeVisible();
  const source = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
struct Item { int value; char name[8]; };
int add(int x, int y) {
  return x + y;
}
int main(void) {
  int a[] = {3,2,1};
  int n = sizeof(a) / sizeof(a[0]);
  int input = 0;
  scanf("%d", &input);
  struct Item *p = malloc(sizeof(*p));
  if (!p) return 1;
  *p = (struct Item){0};
  p->value = add(n, input);
  strcpy(p->name, "sample");
  struct Item item = *p;
  printf("RESULT=%d %s %.1f\\n", item.value, item.name, sqrt(9.0));
  free(p);
  return 0;
}`;
  await editor.fill(source);
  await page.getByLabel('标准输入', { exact: true }).fill('5\n');
  await page.getByRole('button', { name: '🐞 调试', exact: true }).click();
  await expect(page.locator('.native-status')).toContainText('执行完成', { timeout: 30000 });
  await expect(page.locator('.native-step')).toHaveText(/^1 \/ \d+$/);
  await expect(page.locator('.cm-current-line')).toHaveCount(1);
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await expect(page.locator('.native-step')).toHaveText(/^2 \/ \d+$/);
  await page.getByLabel('执行时间轴', { exact: true }).focus();
  await page.getByLabel('执行时间轴', { exact: true }).press('End');
  await expect(page.locator('.native-output')).toContainText('RESULT=8 sample 3.0');
  await expect(page.locator('.native-values')).toContainText(['item', 'sample']);
  await page.screenshot({ path: path.join(report, 'native-run.png') });
  await editor.fill('int main(void) { int a = ; return 0; }');
  await page.getByRole('button', { name: '语法检查', exact: true }).click();
  await expect(page.locator('.error-banner')).toContainText('编译失败', { timeout: 30000 });
  await expect(page.locator('.cm-error-line')).toHaveCount(1);
  await editor.fill('#include <windows.h>\nint main(void) { Sleep(10000); return 0; }');
  await page.getByRole('button', { name: '▶ 运行', exact: true }).click();
  await expect(page.getByRole('button', { name: '■ 停止', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '■ 停止', exact: true }).click();
  await expect(page.locator('.native-status')).toContainText('已停止', { timeout: 10000 });
  assert.deepEqual(errors, []);
  console.log('PASS: native C UI, standard input, sizeof, struct, malloc, libc/math, replay, compiler diagnostics, cancellation, no page errors');
} finally { await app.close(); }
