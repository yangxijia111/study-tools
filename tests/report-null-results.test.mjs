import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReportGates } from '../scripts/report.mjs';

const stabilityGate = '源码验收期间指纹稳定';
const otherwisePassingResults = {
  scope: 'all',
  summary: { missingRequired: [], fail: 0, notVerified: 0, notRun: 0 },
  rootTests: { failed: 0, failedFiles: 0, notVerifiedFiles: 0, testFiles: 1, executedFiles: 1 },
};

test('缺少本次结果时，报告门禁返回失败', () => {
  const gates = new Map(evaluateReportGates({ verdict: { ok: false }, results: null }));

  assert.equal(gates.get('本次运行覆盖全部检查（scope=all）'), false);
  assert.equal(gates.get(stabilityGate), false);
});

for (const [description, results] of [
  ['缺少 checks', otherwisePassingResults],
  ['checks 中缺少 source-stability', {
    ...otherwisePassingResults,
    checks: [{ module: 'root', task: 'unit-tests', status: 'pass' }],
  }],
]) {
  test(`${description}时，指纹稳定性门禁失败`, () => {
    const gates = evaluateReportGates({ verdict: { ok: true }, results });
    const failedGates = gates.filter(([, ok]) => !ok);

    assert.deepEqual(failedGates, [[stabilityGate, false]]);
  });
}
