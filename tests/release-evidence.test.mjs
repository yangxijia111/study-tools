import test from 'node:test';
import assert from 'node:assert/strict';
import { validateReleaseEvidence, evaluateReportGates } from '../scripts/report.mjs';

function fixture() {
  return {
    run: {
      runId: 'source-run', codeHash: 'source-code',
      startedAt: '2026-01-01T10:00:00.000Z', finishedAt: '2026-01-01T10:10:00.000Z',
    },
    portableResults: {
      schema: 'study-tools-portable-e2e/1',
      runId: 'source-run', codeHash: 'source-code', e2eRunId: 'portable-run',
      startedAt: '2026-01-01T10:20:00.000Z', finishedAt: '2026-01-01T10:30:00.000Z',
      ok: true, exitCode: 0, error: null,
      artifact: { exeSha256: 'exe-a', manifestSha256: 'manifest-a' },
      results: [{ name: 'load modules', ok: true }], pageErrors: [],
    },
    evidenceMtimeMs: Date.parse('2026-01-01T10:30:00.100Z'),
    exeSha256: 'exe-a', manifestSha256: 'manifest-a',
  };
}

test('发布验收可在源码验收结束后运行，使用自身时间窗口', () => {
  const input = fixture();
  assert.ok(input.evidenceMtimeMs > Date.parse(input.run.finishedAt) + 2000);
  assert.equal(validateReleaseEvidence(input).ok, true);
});

test('旧生产者缺少运行绑定的输出不能冒充发布验收', () => {
  const input = fixture();
  input.portableResults = { date: input.portableResults.finishedAt, results: [{ ok: true }], pageErrors: [] };
  const result = validateReleaseEvidence(input);
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some((reason) => reason.includes('runId')));
});

for (const [name, mutate] of [
  ['另一次源码运行', (input) => { input.portableResults.runId = 'old-run'; }],
  ['源码指纹变化', (input) => { input.portableResults.codeHash = 'old-code'; }],
  ['顶层运行失败', (input) => { input.portableResults.ok = false; }],
  ['非零退出码', (input) => { input.portableResults.exitCode = 1; }],
  ['异常发生在首个 check 之前', (input) => { input.portableResults.error = 'launch failed'; }],
  ['失败的检查', (input) => { input.portableResults.results = [{ ok: false, error: 'assertion failed' }]; }],
  ['没有执行检查', (input) => { input.portableResults.results = []; }],
  ['页面异常', (input) => { input.portableResults.pageErrors = [{ message: 'renderer crashed' }]; }],
  ['替换了 exe', (input) => { input.exeSha256 = 'exe-b'; }],
  ['替换了应用发布清单', (input) => { input.manifestSha256 = 'manifest-b'; }],
  ['缺少发布清单', (input) => { input.manifestSha256 = null; }],
  ['证据时间早于便携版验收', (input) => { input.evidenceMtimeMs = Date.parse('2026-01-01T10:15:00.000Z'); }],
  ['证据时间晚于便携版验收', (input) => { input.evidenceMtimeMs = Date.parse('2026-01-01T11:00:00.000Z'); }],
  ['便携版验收早于源码验收完成', (input) => { input.portableResults.startedAt = '2026-01-01T10:05:00.000Z'; }],
  ['验收终点早于起点', (input) => { input.portableResults.finishedAt = '2026-01-01T10:00:00.000Z'; }],
]) {
  test(`拒绝发布证据：${name}`, () => {
    const input = fixture();
    mutate(input);
    const result = validateReleaseEvidence(input);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.length > 0);
  });
}

test('发布失败会阻止报告通过，源码模式仍独立', () => {
  const input = fixture();
  input.portableResults.results[0].ok = false;
  const releaseVerdict = validateReleaseEvidence(input);
  const common = {
    verdict: { ok: true },
    results: {
      scope: 'all', summary: { missingRequired: [], fail: 0, notVerified: 0, notRun: 0 },
      rootTests: { failed: 0, failedFiles: 0, notVerifiedFiles: 0, testFiles: 1, executedFiles: 1 },
      checks: [{ module: 'root', task: 'source-stability', status: 'pass' }],
    },
    sourceInputs: [], releaseVerdict,
  };
  assert.equal(evaluateReportGates({ ...common, releaseMode: true }).every(([, ok]) => ok), false);
  assert.equal(evaluateReportGates({ ...common, releaseMode: false }).every(([, ok]) => ok), true);
});
