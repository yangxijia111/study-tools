import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceFingerprintStable } from '../scripts/verification-core.mjs';
import { evaluateReportGates } from '../scripts/report.mjs';

const results = (status) => ({
  scope: 'all',
  summary: { missingRequired: [], fail: 0, notVerified: 0, notRun: 0 },
  checks: [{ module: 'root', task: 'source-stability', status }],
  rootTests: { failed: 0, failedFiles: 0, notVerifiedFiles: 0, testFiles: 1, executedFiles: 1 },
});

test('源码验收首尾指纹不同则判不稳定，缺失指纹也不能通过', () => {
  assert.equal(sourceFingerprintStable('stable', 'stable'), true);
  assert.equal(sourceFingerprintStable('before', 'changed'), false);
  assert.equal(sourceFingerprintStable('', ''), false);
});

test('报告 AND 门禁必须有 source-stability 通过记录', () => {
  const common = { verdict: { ok: true }, sourceInputs: [] };
  assert.equal(evaluateReportGates({ ...common, results: results('pass') }).every(([, ok]) => ok), true);
  assert.equal(evaluateReportGates({ ...common, results: results('fail') }).every(([, ok]) => ok), false);
  assert.equal(evaluateReportGates({ ...common, results: { ...results('pass'), checks: [] } }).every(([, ok]) => ok), false);
});
