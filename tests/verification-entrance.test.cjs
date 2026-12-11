'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const coreUrl = pathToFileURL(path.join(root, 'scripts', 'verification-core.mjs')).href;
const runnerUrl = pathToFileURL(path.join(root, 'scripts', 'run-tests.mjs')).href;
const reportUrl = pathToFileURL(path.join(root, 'scripts', 'report.mjs')).href;
const runnerPath = path.join(root, 'scripts', 'run-tests.mjs');

const relative = (file) => path.relative(root, file).split(path.sep).join('/');

test('根测试汇总拒绝截断 TAP、统计不一致及零用例进程', async () => {
  const { parseTapSummary } = await import(coreUrl);
  const summary = (tests, pass) => `1..1\n# tests ${tests}\n# pass ${pass}\n# fail 0\n# skipped 0\n# todo 0\n# cancelled 0\n`;
  assert.equal(parseTapSummary('1..1\n# tests 1\n'), null);
  assert.equal(parseTapSummary(summary(2, 1)), null);
  assert.equal(parseTapSummary(summary(0, 0)), null);
  assert.equal(parseTapSummary(summary(1, 1)).pass, 1);
  const { sourceFingerprintStable } = await import(coreUrl);
  assert.equal(sourceFingerprintStable('same', 'same'), true);
  assert.equal(sourceFingerprintStable('before', 'during'), false);
  assert.equal(sourceFingerprintStable('', ''), false);
});

test('完整 TAP 显示零失败时，子进程非零退出仍会阻断汇总', async () => {
  const { summarizeTestRun } = await import(runnerUrl);
  const file = path.join(root, 'tests', 'synthetic.test.cjs');
  const counts = { tests: 1, pass: 1, fail: 0, skipped: 0, todo: 0, cancelled: 0 };
  const result = summarizeTestRun([file], [{ file, status: 'fail', exitCode: 1, counts }], {});
  assert.equal(result.ok, false);
  assert.equal(result.counts.failedFiles, 1);
});

function tempDir() {
  const cache = path.join(root, '.cache', 'qa-verification');
  fs.mkdirSync(cache, { recursive: true });
  return fs.mkdtempSync(path.join(cache, 'gates-'));
}

function writeTest(file, body) {
  fs.writeFileSync(file, `'use strict';\nconst test = require('node:test');\nconst assert = require('node:assert/strict');\n${body}\n`);
}

test('回归① 新增测试不会漏跑：发现函数 / --list / 真实执行三者一致，且不递归子项目', async () => {
  const core = await import(coreUrl);
  const runner = await import(runnerUrl);
  const found = core.discoverTestFiles(path.join(root, 'tests'));
  assert.ok(found.length >= 23, `根 tests/ 至少应有 23 个测试文件，实际 ${found.length}`);
  assert.ok(found.some((file) => file.endsWith('verification-entrance.test.cjs')), '本回归文件自身必须被自动发现');

  const listed = spawnSync(process.execPath, [runnerPath, '--list'], { cwd: root, encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  const listedFiles = listed.stdout.trim().split(/\r?\n/).filter(Boolean).sort();
  assert.deepEqual(listedFiles, found.map(relative).sort(), '--list 必须与发现函数完全一致');

  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.test, /scripts\/run-tests\.mjs/);
  assert.doesNotMatch(pkg.scripts.test, /tests\/[\w.-]+\.test\./, 'npm test 不得再硬编码测试文件白名单');

  const tmp = tempDir();
  try {
    const probe = path.join(tmp, 'zz-probe.test.cjs');
    writeTest(probe, "test('probe', () => assert.ok(true));");
    assert.equal(core.discoverTestFiles(tmp).length, 1);
    fs.mkdirSync(path.join(tmp, 'nested'));
    writeTest(path.join(tmp, 'nested', 'other.test.cjs'), "test('other', () => assert.ok(true));");
    assert.equal(core.discoverTestFiles(tmp).length, 1, '递归发现会把子项目的其他测试框架混进来');

    const discovered = core.discoverTestFiles(tmp);
    const records = discovered.map((file) => runner.runTestFile(file, path.join(tmp, 'out')));
    const result = runner.summarizeTestRun(discovered, records, {
      runId: 'regression-discovery',
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
    });
    assert.equal(result.counts.testFiles, 1);
    assert.equal(result.counts.executedFiles, 1);
    assert.equal(result.counts.notVerifiedFiles, 0);
    assert.ok(result.counts.cases >= 1);
    assert.equal(result.counts.testFiles, result.counts.executedFiles, '新增测试必须被收录：收录数等于发现数');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('11 模块矩阵完整覆盖小游戏，未知模块仍拒绝静默跳过', async () => {
  const core = await import(coreUrl);
  const modules = JSON.parse(fs.readFileSync(path.join(root, 'modules.json'), 'utf8'));
  assert.equal(modules.length, 11, '本轮完整便携包包含 11 个模块');
  const matrix = core.buildCheckMatrix(modules, root);
  assert.equal(matrix.length, 33);
  assert.deepEqual([...new Set(matrix.map((entry) => entry.module))], modules.map((item) => item.id));
  const miniGames = matrix.filter((entry) => entry.module === 'mini-games');
  assert.deepEqual(miniGames.map((entry) => entry.task), core.CHECK_TASKS);
  assert(miniGames.every((entry) => !entry.required && entry.status === 'notApplicable'));
  assert(miniGames.every((entry) => entry.evidence.includes('tests/package-inputs.test.mjs')));
  assert.throws(() => core.buildCheckMatrix([{ id: 'future-module', directory: 'future' }], root), /未登记检查矩阵/);
});

test('回归② 失败检查会导致整体失败：真实失败用例 + 矩阵评估 + 缺日志反例', async () => {
  const core = await import(coreUrl);
  const runner = await import(runnerUrl);
  const report = await import(reportUrl);
  const tmp = tempDir();
  try {
    const failing = path.join(tmp, 'failing.test.cjs');
    writeTest(failing, "test('boom', () => assert.fail('regression injection'));");
    const record = runner.runTestFile(failing, path.join(tmp, 'out'));
    assert.equal(record.status, 'fail', JSON.stringify(record));
    assert.notEqual(record.exitCode, 0, '真实失败用例必须让进程非零退出');
    assert.ok(record.counts && record.counts.fail >= 1);

    const modules = JSON.parse(fs.readFileSync(path.join(root, 'modules.json'), 'utf8'));
    const matrix = core.buildCheckMatrix(modules, root);
    assert.equal(matrix.length, modules.length * core.CHECK_TASKS.length, '每个模块都保留全部检查项，包括 N/A');
    const injected = matrix.map((entry) => entry.required
      ? { ...entry, status: entry.module === 'planner' && entry.task === 'test' ? 'fail' : 'pass' }
      : entry);
    const evaluated = core.evaluateMatrix(injected);
    assert.equal(evaluated.ok, false, '注入一个失败检查后整体必须失败');
    assert.equal(evaluated.fail, 1);

    const now = Date.now();
    const run = {
      schema: core.SCHEMA, runId: 'regression-fail',
      startedAt: new Date(now - 1000).toISOString(),
      finishedAt: new Date(now + 60000).toISOString(),
      gitHead: 'regression-head',
    };
    const results = {
      schema: core.SCHEMA, runId: run.runId,
      startedAt: new Date(now).toISOString(), gitHead: run.gitHead,
      summary: { ...evaluated },
      rootTests: { testFiles: 1, executedFiles: 1, failed: 1, notVerifiedFiles: 0 },
    };
    const gates = report.evaluateReportGates({ verdict: { ok: true }, results, sourceInputs: [] });
    assert.ok(gates.some(([label, ok]) => label === '失败检查为 0' && ok === false), '报告门禁必须拦住失败检查');
    assert.equal(gates.every(([, ok]) => ok), false);

    // 有 ok:true 的结果但对应日志被删掉，也不能算通过。
    const missingLog = core.validateEvidence({
      run, results, nowHead: null,
      evidence: [{ path: path.join(tmp, 'missing.log'), sha256: '0'.repeat(64), label: 'planner:test' }],
    });
    assert.equal(missingLog.ok, false);
    assert.ok(missingLog.reasons.some((reason) => reason.includes('缺少证据文件')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('回归③ 旧证据不能冒充本次结果：旧 runId / 旧 HEAD / 旧 mtime / 哈希不符 / 源码指纹变化', async () => {
  const core = await import(coreUrl);
  const tmp = tempDir();
  try {
    const now = Date.now();
    const runId = core.createRunId();
    const head = core.gitHead(root) ?? 'regression-head';
    const run = {
      schema: core.SCHEMA, runId,
      startedAt: new Date(now - 1000).toISOString(),
      finishedAt: new Date(now + 60000).toISOString(),
      gitHead: head, codeHash: 'current-code',
    };
    const logFile = path.join(tmp, 'check.log');
    fs.writeFileSync(logFile, 'fresh evidence\n');
    const freshEvidence = () => [{ path: logFile, sha256: core.sha256File(logFile), label: 'planner:test' }];
    const fresh = {
      schema: core.SCHEMA, runId,
      startedAt: new Date(now).toISOString(),
      gitHead: head, codeHash: 'current-code',
    };
    const options = (overrides = {}) => ({
      run, results: fresh, nowHead: head,
      evidence: freshEvidence(), expectedCodeHash: 'current-code', ...overrides,
    });
    assert.equal(core.validateEvidence(options()).ok, true, '本次合法证据必须通过');

    assert.equal(core.validateEvidence(options({ results: { ...fresh, runId: 'previous-run' } })).ok, false, '旧 runId 必须被拒绝');
    assert.equal(core.validateEvidence(options({ results: { ...fresh, gitHead: 'old-head' }, nowHead: head })).ok, false, '旧 HEAD 必须被拒绝');
    assert.equal(core.validateEvidence(options({ expectedCodeHash: 'changed-code' })).ok, false, '源码指纹变化必须被拒绝');

    const historical = path.join(root, 'artifacts', 'verification', 'results.json');
    if (fs.existsSync(historical)) {
      const old = JSON.parse(fs.readFileSync(historical, 'utf8'));
      const verdict = core.validateEvidence(options({ results: old }));
      assert.equal(verdict.ok, false, '历史 results.json 不得冒充本次结果');
      assert.ok(verdict.reasons.length >= 2);
    }

    const oldTime = new Date(now - 30 * 24 * 3600 * 1000);
    fs.utimesSync(logFile, oldTime, oldTime);
    assert.ok(core.validateEvidence(options()).reasons.some((reason) => reason.includes('mtime')), '旧 mtime 必须被拒绝');

    const recordedHash = core.sha256File(logFile);
    fs.writeFileSync(logFile, 'tampered\n');
    fs.utimesSync(logFile, new Date(now), new Date(now));
    const tampered = core.validateEvidence(options({
      evidence: [{ path: logFile, sha256: recordedHash, label: 'planner:test' }],
    }));
    assert.ok(tampered.reasons.some((reason) => reason.includes('SHA-256')), '哈希不符必须被拒绝');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('回归④ 无硬编码路径反例：探测路径未命中记为未验证，环境变量确实到达子进程', async () => {
  const core = await import(coreUrl);
  const runner = await import(runnerUrl);
  const tmp = tempDir();
  try {
    // A machine without the hardcoded Dev-Cpp / w64devkit paths: inject
    // candidates that cannot exist. This is the portable evidence that the
    // local green run alone cannot provide.
    const missingProbe = core.probeToolchain('native-c-runtime.test.cjs', {
      gcc: ['/nonexistent/gcc'],
      gdb: ['/nonexistent/gdb'],
    });
    assert.equal(missingProbe.ok, false, '注入不存在的候选路径后探测必须失败');
    assert.deepEqual(missingProbe.missing.sort(), ['gcc', 'gdb']);
    assert.ok(missingProbe.probed.every((item) => item.attempted.length > 0), '诊断必须记录探测过的路径');

    const probeFile = path.join(tmp, 'zz-toolchain.test.cjs');
    writeTest(probeFile, "test('env', () => assert.equal(process.env.STUDY_TOOLS_GCC, 'sentinel-gcc'));");
    const unverified = runner.runTestFile(probeFile, path.join(tmp, 'out'), {}, missingProbe);
    assert.equal(unverified.status, 'notVerified', '探测路径未命中不得记为通过或跳过');
    assert.match(unverified.reason, /工具链/);
    const summarized = runner.summarizeTestRun([probeFile], [unverified], {
      runId: 'regression-toolchain', startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
    });
    assert.equal(summarized.counts.notVerifiedFiles, 1, '未验证必须占一格，不得从矩阵移除');
    assert.equal(summarized.ok, false, '存在未验证时整体不得通过');

    // The injection chain really reaches the child process, even though the
    // two legacy test files do not read the variable yet (listed as a
    // candidate item, deliberately not changed this round).
    const delivered = runner.runTestFile(probeFile, path.join(tmp, 'out'), { STUDY_TOOLS_GCC: 'sentinel-gcc' });
    assert.equal(delivered.status, 'pass', JSON.stringify(delivered));
    assert.ok(delivered.counts.pass >= 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('回归⑤ 工具链相关用例被跳过时升级为未验证，而非静默记为通过', async () => {
  const core = await import(coreUrl);
  const runner = await import(runnerUrl);
  const knownSkips = [
    '# tests 4', '# pass 3', '# fail 0', '# skipped 1', '# todo 0', '# cancelled 0',
  ].join('\n');
  assert.equal(core.parseTapSummary(`1..4\n${knownSkips}`).skipped, 1);
  assert.ok(core.TOOLCHAIN_REQUIREMENTS.includes('native-c-runtime.test.cjs'));
  assert.ok(core.TOOLCHAIN_REQUIREMENTS.includes('c-syntax-bridge.test.cjs'), 'c-syntax-bridge 缺编译器时靠 t.skip，必须登记探测');

  const tmp = tempDir();
  try {
    const file = path.join(tmp, 'c-syntax-bridge.test.cjs');
    // A synthetic file whose only assertion is skipped. The real GCC probe
    // still passes on this machine, so the skip-based upgrade is what protects
    // a machine where the bundled compiler is missing but PATH has one.
    writeTest(file, "test('compile', { skip: true }, () => assert.ok(true));");
    const record = runner.runTestFile(file, path.join(tmp, 'out'));
    assert.equal(record.status, 'notVerified', '工具链相关文件的 skipped 不得算作通过');
    assert.match(record.reason, /跳过不等于通过/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
