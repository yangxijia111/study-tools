import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { root, inside } from './lib.mjs';
import {
  SCHEMA, discoverTestFiles, parseTapSummary, sha256File, gitHead,
  createRunId, probeToolchain, TOOLCHAIN_REQUIREMENTS, relativePath,
} from './verification-core.mjs';

function argument(name, fallback) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((item) => item.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

// Exported so the regression suite can exercise the real execution path
// against a synthetic failing test without touching the workspace tests/.
export function runTestFile(file, outDir, extraEnv = {}, probeOverride = null) {
  fs.mkdirSync(outDir, { recursive: true });
  const name = path.basename(file);
  const probe = probeOverride ?? probeToolchain(name);
  if (!probe.ok) {
    const pathDetail = probe.probed
      .map((item) => `${item.tool}: ${item.attempted.join(' / ')}`)
      .join('；');
    return {
      file, status: 'notVerified',
      reason: `缺少 ${probe.missing.join(', ')} 工具链，探测路径未命中（${pathDetail || '未记录'}），本次不执行、不计入通过`,
      sha256: sha256File(file),
      probed: probe.probed,
    };
  }
  const tapFile = path.join(outDir, `${name}.tap`);
  const specFile = path.join(outDir, `${name}.spec.log`);
  // node:test sets NODE_TEST_CONTEXT=child-v8 in its workers. A nested
  // `node --test` inheriting it silently skips all files and emits no TAP,
  // which would be misread as "no tests ran". Strip it for a real run.
  const childEnv = { ...process.env, ...probe.env, ...extraEnv };
  for (const key of Object.keys(childEnv)) {
    if (key.startsWith('NODE_TEST_')) delete childEnv[key];
  }
  const child = spawnSync(process.execPath, [
    '--test',
    '--test-reporter=tap', `--test-reporter-destination=${tapFile}`,
    '--test-reporter=spec', `--test-reporter-destination=${specFile}`,
    file,
  ], {
    cwd: root,
    env: childEnv,
    encoding: 'utf8', windowsHide: true, timeout: 10 * 60 * 1000,
  });
  const tapText = fs.existsSync(tapFile) ? fs.readFileSync(tapFile, 'utf8') : '';
  const counts = parseTapSummary(tapText);
  const record = {
    file,
    status: counts ? (child.status === 0 ? 'pass' : 'fail') : 'notVerified',
    exitCode: child.status,
    signal: child.signal,
    counts,
    sha256: sha256File(file),
    tap: fs.existsSync(tapFile) ? tapFile : null,
    spec: fs.existsSync(specFile) ? specFile : null,
  };
  if (!counts) record.reason = '本次运行没有产出完整 TAP 汇总（进程异常或无测试结果），计入未验证';
  if (record.status === 'pass' && counts && TOOLCHAIN_REQUIREMENTS.includes(name)) {
    const skippedCases = counts.skipped + counts.todo;
    if (skippedCases > 0) {
      // A toolchain-bound test that skips its real compile checks must not
      // be recorded as a passing file merely because TAP reported a skip.
      record.status = 'notVerified';
      record.reason = `该文件依赖工具链，本次有 ${skippedCases} 个用例被跳过；跳过不等于通过，按未验证处理`;
    }
  }
  return record;
}

export function summarizeTestRun(files, records, runMeta) {
  const counts = {
    testFiles: files.length, failedFiles: 0,
    executedFiles: 0,
    cases: 0, passed: 0, failed: 0, skipped: 0, notVerifiedFiles: 0,
  };
  for (const record of records) {
    if (record.status === 'fail' || (record.exitCode !== undefined && record.exitCode !== 0)) counts.failedFiles += 1;
    if (record.counts) {
      counts.cases += record.counts.tests;
      counts.passed += record.counts.pass;
      counts.failed += record.counts.fail + record.counts.cancelled;
      counts.skipped += record.counts.skipped + record.counts.todo;
    }
    if (!record.counts || record.status === 'notVerified') {
      counts.notVerifiedFiles += 1;
    } else {
      counts.executedFiles += 1;
    }
  }
  return {
    schema: SCHEMA,
    ...runMeta,
    command: 'npm test → node scripts/run-tests.mjs',
    counts,
    files: records.map((record) => ({
      ...record,
      file: relativePath(root, record.file),
      tap: record.tap ? relativePath(root, record.tap) : null,
      spec: record.spec ? relativePath(root, record.spec) : null,
    })),
    ok: counts.testFiles > 0 && counts.failedFiles === 0 && counts.failed === 0 &&
      counts.notVerifiedFiles === 0 && counts.executedFiles === counts.testFiles &&
      records.every((record) => record.status === 'pass'),
  };
}

export function main() {
  const args = process.argv.slice(2);
  const files = discoverTestFiles(inside('tests'));
  if (args.includes('--list')) {
    for (const file of files) console.log(relativePath(root, file));
    return;
  }
  const runId = argument('run-id', createRunId());
  const outDir = path.resolve(root, argument('out', path.join('artifacts', 'unit-tests', runId)));
  const resolvedRoot = path.resolve(root);
  if (outDir !== resolvedRoot && !outDir.startsWith(resolvedRoot + path.sep)) {
    throw new Error(`输出目录超出工作空间：${outDir}`);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const startedAt = new Date().toISOString();
  const records = [];
  for (const file of files) {
    const record = runTestFile(file, outDir);
    records.push(record);
    const label = relativePath(root, file);
    if (record.counts) {
      const c = record.counts;
      console.log(`${record.status === 'pass' ? 'PASS' : 'FAIL'} ${label} — tests=${c.tests} pass=${c.pass} fail=${c.fail} skipped=${c.skipped}`);
    } else {
      console.log(`UNVERIFIED ${label} — ${record.reason}`);
    }
  }
  const finishedAt = new Date().toISOString();
  const results = summarizeTestRun(files, records, {
    runId, startedAt, finishedAt, gitHead: gitHead(root),
    node: process.version, platform: process.platform, arch: process.arch,
  });
  const resultsFile = path.join(outDir, 'results.json');
  fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));
  if (!args.some((item) => item.startsWith('--run-id='))) {
    fs.writeFileSync(inside('artifacts', 'unit-tests', 'latest.json'), JSON.stringify({
      runId, resultsPath: relativePath(root, resultsFile), startedAt, gitHead: results.gitHead,
    }, null, 2));
  }
  const c = results.counts;
  console.log(`\n测试文件 ${c.testFiles} / 已执行 ${c.executedFiles} / 用例 ${c.cases} / 失败 ${c.failed} / 跳过 ${c.skipped} / 未验证 ${c.notVerifiedFiles}`);
  console.log(`结果：${relativePath(root, resultsFile)}`);
  if (!results.ok && (c.failed > 0 || c.failedFiles > 0 || c.testFiles === 0)) process.exitCode = 1;
  else if (c.notVerifiedFiles > 0) process.exitCode = 2;
  else if (!results.ok) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
