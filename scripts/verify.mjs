import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { root, modules, inside, localEnv } from './lib.mjs';
import {
  SCHEMA, discoverTestFiles, buildCheckMatrix, evaluateMatrix,
  sha256File, gitHead, createRunId, relativePath, sourceCodeHash, sourceFingerprintStable,
} from './verification-core.mjs';

const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
const only = onlyArg ? new Set(onlyArg.slice(7).split(',')) : null;
const runId = createRunId();
const startedAt = new Date().toISOString();
const head = gitHead(root);
const runDir = inside('artifacts', 'verification', runId);
const logDir = path.join(runDir, 'logs');
fs.mkdirSync(logDir, { recursive: true });
const pointerFile = inside('artifacts', 'run.json');
function writePointer(value) {
  const pending = path.join(runDir, 'pointer.json');
  fs.writeFileSync(pending, JSON.stringify(value, null, 2));
  fs.renameSync(pending, pointerFile);
}
writePointer({ schema: SCHEMA, runId, startedAt, gitHead: head,
  currentStatus: 'running', currentReport: null });
process.on('exit', (code) => {
  const pointer = JSON.parse(fs.readFileSync(pointerFile, 'utf8'));
  if (pointer.runId === runId && pointer.currentStatus === 'running') {
    writePointer({ ...pointer, currentStatus: 'incomplete', exitCode: code, finishedAt: new Date().toISOString() });
  }
});

const testFiles = discoverTestFiles(inside('tests'));
const codeHash = sourceCodeHash(root, testFiles);
// A static capability matrix, not a runtime probe: a module that is absent
// from the table throws instead of being silently skipped.
const matrix = buildCheckMatrix(modules, root);
const moduleDirs = new Map(modules.map((item) => [item.id, item.directory]));
const npmCli = process.env.npm_execpath
  || path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');

// Root unit tests belong to THIS run. The run id and output directory are
// passed explicitly so no previous results can ever be inherited.
const unitOut = path.join(runDir, 'unit');
const unitLogFile = path.join(logDir, 'root-unit-tests.log');
const unitStarted = new Date().toISOString();
const unitChild = spawnSync(process.execPath, [
  inside('scripts', 'run-tests.mjs'), `--run-id=${runId}`, `--out=${unitOut}`,
], {
  cwd: root, env: localEnv(), encoding: 'utf8', windowsHide: true,
  timeout: 20 * 60 * 1000, maxBuffer: 32 * 1024 * 1024,
});
fs.writeFileSync(unitLogFile, `${unitChild.stdout ?? ''}${unitChild.stderr ?? ''}`);
const unitResultsFile = path.join(unitOut, 'results.json');
if (!fs.existsSync(unitResultsFile)) {
  throw new Error('根测试没有产出本次结果文件，验收中止（不得以旧结果代替）');
}
const unitResults = JSON.parse(fs.readFileSync(unitResultsFile, 'utf8'));
if (unitResults.runId !== runId || unitResults.gitHead !== head) {
  throw new Error('根测试结果的 runId / gitHead 与本次运行不一致，验收中止');
}
const rootCheck = {
  module: 'root', task: 'unit-tests', required: true,
  status: unitChild.status === 0 && unitResults.ok ? 'pass' : 'fail',
  exitCode: unitChild.status,
  command: 'node scripts/run-tests.mjs',
  startedAt: unitStarted,
  durationMs: Date.now() - Date.parse(unitStarted),
  log: relativePath(root, unitLogFile),
  logSha256: sha256File(unitLogFile),
};
if (rootCheck.status === 'fail') {
  rootCheck.error = `根测试退出码 ${unitChild.status}；失败 ${unitResults.counts.failed}、未验证 ${unitResults.counts.notVerifiedFiles}`;
}
console.log(`${rootCheck.status === 'pass' ? 'PASS' : 'FAIL'} root:unit-tests`);

const checks = [rootCheck];
for (const entry of matrix) {
  const key = `${entry.module}:${entry.task}`;
  if (!entry.required) {
    checks.push({ ...entry });
    console.log(`N/A  ${key} — ${entry.reason}`);
    continue;
  }
  if (only && !only.has(key)) {
    checks.push({ ...entry, status: 'notRun', reason: `--only=${[...only].join(',')} 未选中该必需检查，本次无证据` });
    console.log(`NOT RUN ${key}`);
    continue;
  }
  const logFile = path.join(logDir, `${entry.module}-${entry.task}.log`);
  const taskStarted = new Date().toISOString();
  // planner's test script is node --test, which rejects --maxWorkers.
  const workers = entry.module === 'planner'
    ? []
    : entry.module === 'algorithms'
      ? ['--maxWorkers=2', '--minWorkers=1']
      : ['--maxWorkers=2'];
  const taskArgs = entry.task === 'test' ? ['--', ...workers] : [];
  const child = spawnSync(process.execPath, [npmCli, 'run', entry.task, ...taskArgs], {
    cwd: inside(moduleDirs.get(entry.module)), env: localEnv(), encoding: 'utf8', windowsHide: true,
    timeout: 15 * 60 * 1000, maxBuffer: 32 * 1024 * 1024,
  });
  fs.writeFileSync(logFile, `${child.stdout ?? ''}${child.stderr ?? ''}`);
  const record = {
    ...entry,
    status: child.status === 0 ? 'pass' : 'fail',
    exitCode: child.status,
    signal: child.signal,
    command: `npm run ${entry.task}`,
    startedAt: taskStarted,
    durationMs: Date.now() - Date.parse(taskStarted),
    log: relativePath(root, logFile),
    logSha256: sha256File(logFile),
  };
  if (child.status !== 0) record.error = child.error?.message ?? `退出码 ${child.status ?? child.signal}`;
  checks.push(record);
  console.log(`${record.status === 'pass' ? 'PASS' : 'FAIL'} ${key}`);
}

const finalCodeHash = sourceCodeHash(root, discoverTestFiles(inside('tests')));
const sourceStable = sourceFingerprintStable(codeHash, finalCodeHash);
checks.push({ module: 'root', task: 'source-stability', required: true,
  status: sourceStable ? 'pass' : 'fail',
  ...(sourceStable ? {} : { reason: '源码验收运行期间工作树指纹变化，本次证据作废' }),
});
console.log(`${sourceStable ? 'PASS' : 'FAIL'} root:source-stability`);
const finishedAt = new Date().toISOString();
const summary = evaluateMatrix(checks);
const evidence = [
  ...checks.filter((entry) => entry.log).map((entry) => ({
    path: inside(entry.log), sha256: entry.logSha256, label: `${entry.module}:${entry.task}`,
  })),
  ...unitResults.files.filter((entry) => entry.tap).map((entry) => ({
    path: inside(entry.tap), sha256: sha256File(inside(entry.tap)), label: `unit:${entry.file}`,
  })),
];
const results = {
  schema: SCHEMA, runId, startedAt, finishedAt, gitHead: head,
  node: process.version, platform: process.platform, arch: process.arch,
  codeHash,
  lineEndingNormalization: 'CRLF→LF',
  fingerprintAlgorithm: 'sha256(named inputs + root test files + workspace state; source text normalized)',
  scope: only ? [...only] : 'all',
  matrixSize: matrix.length,
  checks,
  rootTests: unitResults.counts,
  unitFiles: unitResults.files,
  summary,
  unitResultsPath: relativePath(root, unitResultsFile),
  unitResultsSha256: sha256File(unitResultsFile),
  evidence: evidence.map((item) => ({ ...item, path: relativePath(root, item.path) })),
};
const resultsFile = path.join(runDir, 'results.json');
fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));
if (JSON.parse(fs.readFileSync(pointerFile, 'utf8')).runId !== runId) {
  throw new Error('已有更新的验收运行，本次结果保留在独立目录。');
}
writePointer({
  schema: SCHEMA, runId, startedAt, finishedAt, gitHead: head,
  node: process.version, platform: process.platform, codeHash,
  lineEndingNormalization: 'CRLF→LF',
  fingerprintAlgorithm: 'sha256(named inputs + root test files + workspace state; source text normalized)',
  resultsPath: relativePath(root, resultsFile),
  resultsSha256: sha256File(resultsFile),
  unitResultsPath: results.unitResultsPath,
  unitResultsSha256: results.unitResultsSha256,
  currentReport: null,
  currentStatus: 'pending-report',
  supersededReports: ['INTEGRATION_REPORT.md'],
  note: '当前有效结论由 npm run report 依据本次 runId 生成；根目录 INTEGRATION_REPORT.md 为 2026-10-22 四模块版本历史快照，仅存档。',
});

const c = unitResults.counts;
console.log(`\n检查矩阵 ${matrix.length} 项（${modules.length} 模块，含 N/A）：通过 ${summary.pass} / 失败 ${summary.fail} / 不适用 ${summary.notApplicable} / 未验证 ${summary.notVerified} / 未运行 ${summary.notRun}`);
console.log(`根测试：发现 ${c.testFiles} / 收录 ${c.executedFiles} / 用例 ${c.cases} / 失败 ${c.failed} / 跳过 ${c.skipped} / 未验证 ${c.notVerifiedFiles}`);
console.log(`本次运行：${runId}  结果：${relativePath(root, resultsFile)}`);
if (!summary.ok) {
  console.error(`验收未完成：存在失败 ${summary.fail}、未验证 ${summary.notVerified}、未运行 ${summary.notRun} 项，不以旧结果补齐。`);
  process.exitCode = 1;
}
