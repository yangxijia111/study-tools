import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root, inside } from './lib.mjs';
import { inspectReleaseArtifact } from './release-artifact.mjs';
import {
  SCHEMA, sha256File, gitHead, validateEvidence, relativePath,
  sourceCodeHash, discoverTestFiles, FINGERPRINT_INPUTS,
} from './verification-core.mjs';

export const LINE_ENDING_NORMALIZATION = 'CRLF→LF';
export const FINGERPRINT_ALGORITHM = 'sha256(named inputs + root test files + workspace state; source text normalized)';

// Portable E2E runs after source verification, so it owns a separate time
// window while retaining the source run id and fingerprint it verified.
export function validateReleaseEvidence({ run, portableResults, evidenceMtimeMs, exeSha256, manifestSha256 }) {
  const reasons = [];
  const portable = portableResults;
  if (!portable || typeof portable !== 'object') {
    return { ok: false, reasons: ['缺少便携版验收证据'], exeSha256, portableResults: portable };
  }
  if (portable.schema !== 'study-tools-portable-e2e/1') reasons.push('便携版证据 schema 缺失或不兼容，请重新运行 test:packaged');
  if (!run?.runId || portable.runId !== run.runId) reasons.push('便携版证据 runId 与本次源码验收不一致');
  if (!run?.codeHash || portable.codeHash !== run.codeHash) reasons.push('便携版证据源码指纹与本次源码验收不一致');
  const start = Date.parse(portable.startedAt ?? '');
  const finish = Date.parse(portable.finishedAt ?? '');
  const sourceFinish = Date.parse(run?.finishedAt ?? '');
  if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start || !Number.isFinite(sourceFinish) || start < sourceFinish - 2000) {
    reasons.push('便携版验收时间窗口无效，必须在源码验收完成后运行');
  }
  if (!Number.isFinite(evidenceMtimeMs) || !Number.isFinite(start) || !Number.isFinite(finish) ||
    evidenceMtimeMs < start - 2000 || evidenceMtimeMs > finish + 2000) {
    reasons.push('便携版证据 mtime 不在其独立验收时间窗口');
  }
  if (portable.ok !== true || portable.exitCode !== 0 || portable.error ||
    !Array.isArray(portable.results) || portable.results.length === 0 || portable.results.some((check) => check?.ok !== true) ||
    !Array.isArray(portable.pageErrors) || portable.pageErrors.length !== 0) {
    reasons.push('便携版验收存在失败、页面异常或没有完成检查');
  }
  const artifact = portable.artifact;
  if (!exeSha256 || artifact?.exeSha256 !== exeSha256) reasons.push('被测 exe 缺失或与便携版验收时的 SHA-256 不一致');
  if (!manifestSha256 || artifact?.manifestSha256 !== manifestSha256) reasons.push('发布清单缺失或与便携版验收时的 SHA-256 不一致');
  return { ok: reasons.length === 0, reasons, exeSha256, portableResults: portable };
}

// The release evidence chain is isolated here. Source verification never
// calls this function and never reads portable results or the exe.
export function checkReleaseEvidence(run, portableDir = 'release/StudyTools-win-x64') {
  const portable = inside('artifacts', 'e2e-packaged', 'results.json');
  if (!fs.existsSync(portable)) return { ok: false, reasons: ['缺少便携版验收证据 artifacts/e2e-packaged/results.json'], portableResults: null };
  let portableResults;
  try { portableResults = JSON.parse(fs.readFileSync(portable, 'utf8')); }
  catch (error) { return { ok: false, reasons: [`便携版验收证据无法读取：${error.message}`], portableResults: null }; }
  // Electron's exe can retain a 1980 DOS timestamp; compare content, not mtime.
  const artifact = inspectReleaseArtifact(inside(portableDir));
  const verdict = validateReleaseEvidence({
    run, portableResults, evidenceMtimeMs: fs.statSync(portable).mtimeMs,
    exeSha256: artifact.exeSha256, manifestSha256: artifact.manifestSha256,
  });
  return { ...verdict, ok: verdict.ok && artifact.ok, reasons: [...verdict.reasons, ...artifact.reasons] };
}

// The AND gate: every condition must hold before the words "全部通过" may
// appear anywhere in a generated report.
export function evaluateReportGates({ verdict, results, releaseMode = false, releaseVerdict = null, sourceInputs = [] }) {
  const summary = results?.summary ?? {};
  const rootTests = results?.rootTests ?? {};
  return [
    ['本次运行标识、HEAD 与源码指纹一致', Boolean(verdict?.ok)],
    ['本次运行覆盖全部检查（scope=all）', results?.scope === 'all'],
    ['检查矩阵无缺口', Array.isArray(summary.missingRequired) && summary.missingRequired.length === 0],
    ['失败检查为 0', summary.fail === 0 && rootTests.failed === 0 && rootTests.failedFiles === 0],
    ['未验证为 0', summary.notVerified === 0 && rootTests.notVerifiedFiles === 0],
    ['未运行为 0', summary.notRun === 0],
    ['源码验收期间指纹稳定', (results?.checks ?? []).some((entry) => entry.module === 'root' && entry.task === 'source-stability' && entry.status === 'pass')],
    ['发现数 = 收录数', typeof rootTests.testFiles === 'number' && rootTests.testFiles === rootTests.executedFiles],
    ['源码结论未引用便携版证据', !sourceInputs.some((item) => /e2e-packaged|release\/|\.exe/i.test(item))],
    ...(releaseMode ? [['便携版证据完整且属于本次运行', Boolean(releaseVerdict?.ok)]] : []),
  ];
}

export function main() {
  const releaseMode = process.argv.slice(2).includes('--release');
  const reportsDir = inside('artifacts', 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const nowHead = gitHead(root);
  const currentCodeHash = sourceCodeHash(root, discoverTestFiles(inside('tests')));
  const runFile = inside('artifacts', 'run.json');
  const reasons = [];
  let run = null;
  let results = null;
  let verdict = { ok: false, reasons: [] };
  let sourceInputs = [];
  let evidence = [];

  if (!fs.existsSync(runFile)) {
    reasons.push('缺少本次运行记录 artifacts/run.json，请先运行 npm run verify');
  } else {
    run = JSON.parse(fs.readFileSync(runFile, 'utf8'));
    if (!run.resultsPath) {
      reasons.push('本次运行记录缺少 resultsPath');
    } else {
      const resultsPath = inside(run.resultsPath);
      if (!fs.existsSync(resultsPath)) {
        reasons.push(`本次结果文件不存在：${run.resultsPath}`);
      } else {
        results = JSON.parse(fs.readFileSync(resultsPath, 'utf8'));
        evidence = [
          { path: resultsPath, sha256: run.resultsSha256, label: 'verification/results.json' },
          ...(results.evidence ?? []).map((item) => ({ ...item, path: inside(item.path) })),
        ];
        if (run.unitResultsPath) {
          evidence.push({ path: inside(run.unitResultsPath), sha256: run.unitResultsSha256, label: 'unit/results.json' });
        }
        verdict = validateEvidence({ run, results, nowHead, evidence, expectedCodeHash: currentCodeHash });
        sourceInputs = evidence.map((item) => relativePath(root, item.path));
        if (!verdict.ok) reasons.push(...verdict.reasons);
      }
    }
  }
  const portableDir = process.argv.find((arg) => arg.startsWith('--portable-dir='))?.slice('--portable-dir='.length)
    || 'release/StudyTools-win-x64';
  const releaseVerdict = releaseMode ? checkReleaseEvidence(run, portableDir) : null;
  if (releaseVerdict && !releaseVerdict.ok) reasons.push(...releaseVerdict.reasons);
  const gates = evaluateReportGates({ verdict, results, releaseMode, releaseVerdict, sourceInputs });
  for (const [label, ok] of gates) if (!ok) reasons.push(`门禁未通过：${label}`);
  const allPassed = reasons.length === 0;
  const runId = run?.runId ?? null;
  const slug = String(runId ?? 'no-run').replace(/[^A-Za-z0-9._-]/g, '-');
  const reportFile = path.join(reportsDir, `${releaseMode ? 'release' : 'source'}-${slug}.md`);
  const status = allPassed ? 'passed' : 'incomplete';

  const lines = [
    allPassed ? `# ${releaseMode ? '发布' : '源码'}验收报告：本次运行全部通过` : '# 验收未完成／部分验证（不代表交付通过）',
    '',
    `**运行标识**：\`${runId ?? '无'}\`　**状态**：${allPassed ? '全部通过' : '未完成／部分验证'}　**模式**：${releaseMode ? '发布证据链' : '源码证据链'}`,
    `**生成时间**：${new Date().toISOString()}　**代码版本**：提交基线 \`${run?.gitHead ?? nowHead ?? '未知'}\` + 工作树源码指纹 \`${currentCodeHash}\``,
    `**环境**：Node ${process.version} / ${process.platform} ${process.arch}`,
    `**指纹算法**：\`${FINGERPRINT_ALGORITHM}\`　**换行归一**：\`lineEndingNormalization: ${LINE_ENDING_NORMALIZATION}\`（源码文本归一后哈希；证据日志哈希仍按原始字节）`,
    '',
    '`gitHead` 只标识提交基线；本轮验收入口脚本与测试的改动尚未纳入提交基线，所以「这次验收跑的是哪份代码」由提交基线与 `codeHash`（源码指纹输入集 + 工作树状态快照）共同确定。仅按 `gitHead` 检出无法还原被验收的代码；两者任一变化都需要重跑 `npm run verify`。本仓库 `core.autocrlf=true`，checkout 会把 LF 转成 CRLF，文件字节可能变化；源码指纹按 CRLF→LF 归一化后计算，换行转换不会造成证据绑定假失败，但证据日志本身仍按原始字节计算 SHA-256。',
    '',
    `**源码指纹输入集**：${FINGERPRINT_INPUTS.map((file) => `\`${file}\``).join('、')}，加上根 \`tests/\` 顶层全部测试文件，以及工作树状态快照（\`git status\` 归一快照 + 单条 \`git diff HEAD --no-ext-diff\`，同时覆盖工作树与暂存区）。`,
    '',
    '本报告只依据本次运行的证据生成；不读取、不复用历史日志与便携版结果（发布模式除外）。',
    '',
    '## 门禁（全部满足才允许写「全部通过」）',
    '',
    '| 门禁 | 结果 |',
    '| --- | --- |',
    ...gates.map(([label, ok]) => `| ${label} | ${ok ? '通过' : '未通过'} |`),
    '',
  ];
  if (reasons.length > 0) {
    lines.push('## 未完成原因', '', ...reasons.map((reason) => `- ${reason}`), '');
  }
  if (results) {
    const c = results.rootTests ?? {};
    const s = results.summary ?? {};
    const unverifiedUnitFiles = (results.unitFiles ?? []).filter((entry) => entry.status === 'notVerified');
    const unverifiedChecks = (results.checks ?? []).filter((entry) => entry.status === 'notVerified' || entry.status === 'notRun');
    lines.push(
      '## 本次数字（各列分母不同，不写通过率）', '',
      '| 指标 | 数量 | 口径 |', '| --- | ---: | --- |',
      `| 测试文件发现数 | ${c.testFiles ?? '—'} | 根 tests/ 顶层、非递归自动发现 |`,
      `| 测试文件收录数 | ${c.executedFiles ?? '—'} | 本次产出完整 TAP 汇总且未被判未验证的文件 |`,
      `| 用例数 | ${c.cases ?? '—'} | TAP 汇总 # tests（含嵌套子测试） |`,
      `| 用例通过 | ${c.passed ?? '—'} | TAP 汇总 # pass |`,
      `| 用例失败 | ${c.failed ?? '—'} | # fail + # cancelled |`,
      `| 用例跳过 | ${c.skipped ?? '—'} | # skipped + # todo，未执行、不计通过 |`,
      `| 测试文件未验证 | ${c.notVerifiedFiles ?? '—'} | 发现数 − 收录数；含工具链探测路径未命中 |`,
      `| 检查矩阵项 | ${results.matrixSize ?? '—'} | 模块检查项，含 N/A |`,
      `| 检查通过 / 失败 / N/A / 未验证 / 未运行 | ${s.pass ?? 0} / ${s.fail ?? 0} / ${s.notApplicable ?? 0} / ${s.notVerified ?? 0} / ${s.notRun ?? 0} | 模块检查 + 根测试项 |`,
      '',
      '「文件发现/收录」描述覆盖入口，不影响用例通过数；两者分母不同，不可换算成同一个通过率。',
      '',
      '## 检查矩阵明细', '',
      '| 模块 | 检查 | 状态 | 是否必需 | 依据 / 结果 |', '| --- | --- | --- | --- | --- |',
      ...(results.checks ?? []).map((entry) => `| ${entry.module} | ${entry.task} | ${entry.status} | ${entry.required ? '必需' : '不适用'} | ${String(entry.reason ?? entry.error ?? (entry.log ? `日志 ${entry.log}` : '通过，见日志')).replace(/\|/g, '\\|')} |`),
      '',
      '## 未验证／跳过明细', '',
      ...unverifiedUnitFiles.map((entry) => {
        const detail = Array.isArray(entry.probed) && entry.probed.length > 0
          ? `；探测路径：${entry.probed.map((item) => `${item.tool}=${item.attempted.join(' / ')}`).join('，')}`
          : '';
        return `- \`${entry.file}\` — ${entry.reason}${detail}`;
      }),
      ...unverifiedChecks.map((entry) => `- \`${entry.module}:${entry.task}\` — ${entry.reason ?? '本次无证据'}`),
      ...(unverifiedUnitFiles.length === 0 && unverifiedChecks.length === 0 ? ['- 无未验证项'] : []),
      '',
      `用例跳过合计：${c.skipped ?? 0}（TAP \`# skipped\` + \`# todo\`；单列、不计通过、不冒充已验证）`,
      '',
      '## 不适用项依据（N/A 不是跳过，也不是通过）', '',
      ...(results.checks ?? []).filter((entry) => entry.status === 'notApplicable').map((entry) => `- \`${entry.module}:${entry.task}\` — ${entry.reason}；依据：${entry.evidence}。根级测试覆盖不等于该模块自身的 lint/typecheck 通过。`),
      '',
    );
  }
  lines.push(
    '## 验收范围声明', '',
    '- 源码验收的输入包括本次运行的结果文件、根测试 TAP 与检查日志。',
    releaseMode
      ? `- 发布模式同时核验便携版 E2E 的运行标识、独立时间窗口、检查结果，以及 ${portableDir} 的 exe、发布清单和清单列出的实际应用文件；本结论仅覆盖所列被测产物。`
      : '- GUI / E2E 与便携版验收是独立证据链，未纳入本源码结论；需以各自的运行记录为准。',
    '- 原生工具链测试支持 `STUDY_TOOLS_GCC` / `STUDY_TOOLS_GDB` 路径注入；工具链缺失会显式记为「未验证」。本机通过仅证明当前工具链组合，跨机器兼容性需独立验收。',
    '- 跳过、未验证、不适用均单独列示，任一必需项缺失时整体不通过。',
    '',
    '## 历史报告说明', '',
    '根目录 `INTEGRATION_REPORT.md` 是 2026-10-22 09:30、四模块版本、Windows + MSVC + Python 环境下的验收快照，保留当时的日期与版本背景，正文一字未改、未移动未改名。它未按当前 9 模块版本复验，不作为本次验收的输入或结论；本次也不因它今天无法复现而否定当时的记录。当前有效结论以 `artifacts/run.json` 的 `currentReport` 指针与根级 `REPORTS.md` 索引为准。',
    '',
    '## 本次证据清单', '',
    ...(evidence.length > 0
      ? evidence.map((item) => `- \`${relativePath(root, item.path)}\` — SHA-256 \`${item.sha256 ?? '未记录'}\``)
      : ['- 无（本次运行缺少证据）']),
    '',
    '> 本报告由验收入口脚本依据本次运行生成；关键决策请由工程负责人复核。',
  );
  fs.writeFileSync(reportFile, lines.join('\n'));

  const attemptFile = path.join(reportsDir, `attempt-${slug}.json`);
  fs.writeFileSync(attemptFile, JSON.stringify({
    schema: SCHEMA, runId, attemptedAt: new Date().toISOString(),
    status, gates: gates.map(([label, ok]) => ({ label, ok })), reasons,
    reportPath: relativePath(root, reportFile), reportSha256: sha256File(reportFile),
    lineEndingNormalization: LINE_ENDING_NORMALIZATION,
    fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
    releaseMode,
  }, null, 2));

  if (fs.existsSync(runFile)) {
    const pointer = JSON.parse(fs.readFileSync(runFile, 'utf8'));
    if (pointer.runId !== runId || pointer.currentStatus === 'running') {
      if (!allPassed) process.exitCode = 1;
      console.log(`报告：${relativePath(root, reportFile)}（未更新运行指针）`);
      return;
    }
    pointer.currentReport = relativePath(root, reportFile);
    pointer.currentStatus = status;
    pointer.currentReportSha256 = sha256File(reportFile);
    pointer.supersededReports = ['INTEGRATION_REPORT.md'];
    pointer.lineEndingNormalization = LINE_ENDING_NORMALIZATION;
    pointer.fingerprintAlgorithm = FINGERPRINT_ALGORITHM;
    fs.writeFileSync(runFile, JSON.stringify(pointer, null, 2));
  }

  if (!allPassed) {
    for (const reason of reasons) console.error(`未完成：${reason}`);
    process.exitCode = 1;
  }
  console.log(`报告：${relativePath(root, reportFile)}（${allPassed ? '本次运行全部通过' : '验收未完成／部分验证'}）`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
