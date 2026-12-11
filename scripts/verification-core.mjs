import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const SCHEMA = 'study-tools-verification/1';
export const CHECK_TASKS = ['lint', 'typecheck', 'test'];
export const TEST_FILE_RE = /^.+\.test\.(cjs|mjs|js)$/;

// Only the top level of the root tests/ directory. Recursive discovery would
// pull in the sub-projects' vitest/jest suites, which are separate gates.
export function discoverTestFiles(testsDir) {
  if (!fs.existsSync(testsDir)) throw new Error(`测试目录不存在：${testsDir}`);
  return fs.readdirSync(testsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && TEST_FILE_RE.test(entry.name))
    .map((entry) => path.join(testsDir, entry.name))
    .sort((a, b) => path.basename(a).localeCompare(path.basename(b), 'en'));
}

export function parseTapSummary(text) {
  if (typeof text !== 'string' || !/^1\.\.\d+\s*$/m.test(text)) return null;
  const pick = (key) => {
    const match = new RegExp(`^#\\s+${key}\\s+(\\d+)\\s*$`, 'm').exec(text);
    return match ? Number(match[1]) : null;
  };
  const fields = ['tests', 'pass', 'fail', 'skipped', 'todo', 'cancelled'];
  const summary = Object.fromEntries(fields.map((field) => [field, pick(field)]));
  if (!Object.values(summary).every(Number.isSafeInteger)) return null;
  const { tests, pass, fail, skipped, todo, cancelled } = summary;
  if (tests === 0 || tests !== pass + fail + skipped + todo + cancelled) return null;
  return summary;
}

export function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function sha256Text(text) {
  return createHash('sha256').update(text).digest('hex');
}

export function gitHead(rootDir) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
    }).trim();
  } catch {
    return null;
  }
}

// gitHead only sees committed state. Uncommitted edits must also invalidate
// evidence, otherwise an old result could be reused after a source change.
export function workspaceStateHash(rootDir) {
  const hash = createHash('sha256');
  // Untracked source files are hashed separately. Keep every tracked change
  // bound to this run, while untracked fixtures/reports/backups stay inert.
  hash.update(execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
    cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
  }));
  // diff HEAD covers both the working tree and the index, so `git add`
  // during the commit flow cannot hide a changed evidence producer.
  hash.update(execFileSync('git', ['diff', 'HEAD', '--no-ext-diff'], {
    cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true, maxBuffer: 64 * 1024 * 1024,
  }));
  return hash.digest('hex');
}

export function createRunId() {
  return `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
}

export function relativePath(rootDir, file) {
  return path.relative(rootDir, file).split(path.sep).join('/');
}

// Declared capability matrix. A module missing from this table is rejected
// rather than silently skipped, so adding a module cannot bypass the gate.
const DECLARED_CHECKS = {
  algorithms: ['lint', 'typecheck', 'test'],
  'c-visualizer': ['lint', 'typecheck', 'test'],
  codebench: ['lint', 'typecheck', 'test'],
  structures: ['lint', 'typecheck', 'test'],
  math: ['lint', 'typecheck', 'test'],
  planner: ['test'],
  notes: [],
  english: [],
  politics: [],
  'c-library': [],
  'mini-games': [],
};

const STATIC_MODULE_EVIDENCE = {
  notes: ['notes-store.test.cjs'],
  english: ['english-store.test.cjs', 'english-ai.test.cjs'],
  politics: ['politics-store.test.cjs', 'politics-content.test.cjs'],
  'c-library': ['package-inputs.test.mjs'],
  'mini-games': ['package-inputs.test.mjs'],
};

export function buildCheckMatrix(modulesList, rootDir) {
  const rows = [];
  for (const item of modulesList) {
    if (!Object.hasOwn(DECLARED_CHECKS, item.id)) {
      throw new Error(`模块 ${item.id} 未登记检查矩阵，禁止静默跳过：请在 DECLARED_CHECKS 中声明其能力`);
    }
    const pkgFile = path.join(rootDir, item.directory, 'package.json');
    const pkgExists = fs.existsSync(pkgFile);
    const pkg = pkgExists ? JSON.parse(fs.readFileSync(pkgFile, 'utf8')) : null;
    const scripts = pkg?.scripts ?? {};
    const declared = DECLARED_CHECKS[item.id];
    for (const task of CHECK_TASKS) {
      if (declared.includes(task)) {
        if (!Object.hasOwn(scripts, task)) {
          throw new Error(`模块 ${item.id} 的必需检查 ${task} 缺失：${relativePath(rootDir, pkgFile)} 未声明该 npm script`);
        }
        rows.push({ module: item.id, task, required: true, status: 'notRun' });
        continue;
      }
      const evidenceFiles = STATIC_MODULE_EVIDENCE[item.id] ?? [];
      for (const file of evidenceFiles) {
        if (!fs.existsSync(path.join(rootDir, 'tests', file))) {
          throw new Error(`模块 ${item.id} 的不适用依据缺失：tests/${file} 不存在`);
        }
      }
      rows.push({
        module: item.id,
        task,
        required: false,
        status: 'notApplicable',
        reason: pkgExists
          ? `${relativePath(rootDir, pkgFile)} 未声明 ${task} 脚本，模块无对应构建配置`
          : '静态模块无 package.json，不由模块级 npm 命令检查',
        evidence: pkgExists
          ? `${relativePath(rootDir, pkgFile)} 的 scripts 中没有 ${task}`
          : evidenceFiles.map((file) => `tests/${file}`).join(', '),
      });
    }
  }
  return rows;
}

export function evaluateMatrix(checks) {
  const counts = { pass: 0, fail: 0, notApplicable: 0, notVerified: 0, notRun: 0 };
  for (const entry of checks) {
    if (!Object.hasOwn(counts, entry.status)) throw new Error(`未知检查状态：${entry.status}`);
    counts[entry.status] += 1;
  }
  const missingRequired = checks
    .filter((entry) => entry.required && entry.status !== 'pass' && entry.status !== 'fail')
    .map((entry) => `${entry.module}:${entry.task}`);
  return {
    ...counts,
    missingRequired,
    ok: counts.fail === 0 && counts.notVerified === 0 && counts.notRun === 0 && missingRequired.length === 0,
  };
}

// Toolchain capability probes. Missing tools produce an explicit
// notVerified entry: never a pass, never a swallowed exception.
const W64DEVKIT_GCC = fileURLToPath(new URL(
  '../2026_9-21_CuinCodeBench/.tools/w64devkit/bin/gcc.exe', import.meta.url,
));

const TOOLCHAIN_CANDIDATES = {
  'native-c-runtime.test.cjs': {
    gcc: [process.env.STUDY_TOOLS_GCC, 'D:/Develop/Dev-Cpp/MinGW64/bin/gcc.exe', 'gcc'],
    gdb: [process.env.STUDY_TOOLS_GDB, 'D:/Develop/Dev-Cpp/MinGW64/bin/gdb.exe', 'gdb'],
  },
  'native-c-limits.test.cjs': {
    gcc: [process.env.STUDY_TOOLS_GCC, 'D:/Develop/Dev-Cpp/MinGW64/bin/gcc.exe', 'gcc'],
  },
  // This file uses t.skip when its compiler is absent. Without a probe it
  // would produce a TAP "skipped" and could be counted as a passing run, so
  // the entrance declares the dependency and turns absence into notVerified.
  'c-syntax-bridge.test.cjs': {
    gcc: [process.env.STUDY_TOOLS_GCC, W64DEVKIT_GCC, 'gcc'],
  },
};

export const TOOLCHAIN_REQUIREMENTS = Object.freeze(Object.keys(TOOLCHAIN_CANDIDATES));

export function probeToolchain(fileName, candidatesOverride = null) {
  const candidates = candidatesOverride ?? TOOLCHAIN_CANDIDATES[fileName];
  if (!candidates) return { ok: true, missing: [], env: {}, probed: [] };
  const missing = [];
  const env = {};
  const probed = [];
  for (const [tool, options] of Object.entries(candidates)) {
    const attempted = options.filter(Boolean);
    const found = attempted.find((candidate) => {
      if (path.isAbsolute(candidate)) return fs.existsSync(candidate);
      const probe = spawnSync(candidate, ['--version'], { stdio: 'ignore', windowsHide: true });
      return !probe.error && probe.status === 0;
    });
    probed.push({ tool, attempted });
    if (!found) missing.push(tool);
    else env[`STUDY_TOOLS_${tool.toUpperCase()}`] = found;
  }
  return { ok: missing.length === 0, missing, env, probed };
}

// Only discover source candidates below these owned application roots. Avoid a
// repository-wide scan: it could hash private materials, other workspaces, or
// generated output that happens to be ignored by Git.
const FINGERPRINT_SOURCE_ROOTS = Object.freeze([
  'scripts', 'desktop',
  '2026_9-21_AlgoPlayground',
  '2026_9-21_C-Visualizer',
  '2026_9-21_CuinCodeBench',
  '2026_9-21_CuinCStructLab',
  '2026_9-11_Math-Visualizer/mathviz-codex-docs',
  '2026_8-3_TODOList',
  '2026_10-24_QuickNotes',
  '2026_10-24_FlashEnglish',
  '2026_10_25_Politics',
  'c-library', 'mini-games',
]);
const SOURCE_EXTENSIONS = new Set([
  '.c', '.cc', '.cpp', '.cxx', '.css', '.cjs', '.h', '.html', '.js', '.jsx',
  '.mjs', '.py', '.pyi', '.sh', '.ts', '.tsx',
]);
const SOURCE_CONFIG_NAMES = new Set([
  '.gitignore', 'package.json', 'jsconfig.json', 'tsconfig.json',
]);
const GENERATED_SOURCE_DIRS = new Set([
  '.audit-tmp', '.audit-tmp-runner', '.backup-artifacts', '.cache', '.e2e-data',
  '.git', '.next', '.npm-cache', '.study-tools-data', '.test-tmp', '.tmp',
  '.tools', '.verify-v14', '.vite', '.zcode', 'artifacts', 'backup', 'backups',
  'blob-report', 'build', 'Class_Docs', 'coverage', 'dev-data', 'dist',
  'dist-electron', 'docs', 'logs', 'node_modules', 'out', 'out-suite',
  'playwright-report', 'projects', 'ppt-master', 'release', 'reports',
  'test-results', 'tmp', 'temp',
]);

function isFingerprintSource(relative) {
  const parts = relative.split('/');
  if (parts.some((part) => GENERATED_SOURCE_DIRS.has(part) || part.startsWith('.ccb-ws-test-'))) return false;
  const name = parts.at(-1);
  if (name.includes('.timestamp-') || name.endsWith('.tmp') || name.endsWith('.temp')) return false;
  return SOURCE_EXTENSIONS.has(path.posix.extname(name)) || SOURCE_CONFIG_NAMES.has(name);
}

function fingerprintSourceFiles(rootDir) {
  const sourcePathspecs = [
    ...FINGERPRINT_SOURCE_ROOTS,
    ...[...GENERATED_SOURCE_DIRS].map((directory) => `:(exclude,glob)**/${directory}/**`),
    ':(exclude,glob)**/.ccb-ws-test-*/**',
    ':(exclude,glob)**/*.timestamp-*',
    ':(exclude,glob)**/*.tmp',
    ':(exclude,glob)**/*.temp',
  ];
  const listed = [
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    ['ls-files', '--others', '--ignored', '--exclude-standard', '-z'],
  ].map((args) => execFileSync('git', [...args, '--', ...sourcePathspecs], {
    cwd: rootDir, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  }).toString('utf8')).join('\0');
  return [...new Set(listed.split('\0').filter(Boolean))]
    .filter(isFingerprintSource)
    .sort((a, b) => a.localeCompare(b, 'en'));
}

function hashSourceFile(hash, rootDir, relative) {
  hash.update(relative);
  hash.update('\\0');
  const target = path.resolve(rootDir, ...relative.split('/'));
  const relFromRoot = path.relative(rootDir, target);
  if (relFromRoot === '..' || relFromRoot.startsWith(`..${path.sep}`) || path.isAbsolute(relFromRoot)) {
    hash.update('OUTSIDE_ROOT');
  } else if (!fs.existsSync(target)) {
    hash.update('MISSING');
  } else {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) hash.update(`SYMLINK:${fs.readlinkSync(target)}`);
    else if (stat.isFile()) hash.update(normalized(fs.readFileSync(target)));
    else hash.update('NOT_A_FILE');
  }
  hash.update('\\0');
}

// Bind evidence to this run. A stale results.json, a changed HEAD, a log
// written outside the run window, or a tampered hash all fail this check.
export function validateEvidence({ run, results, nowHead, evidence = [], toleranceMs = 2000, expectedCodeHash = null }) {
  const reasons = [];
  const windowStart = Date.parse(run?.startedAt ?? '');
  const windowFinish = Date.parse(run?.finishedAt ?? '');
  if (!Number.isFinite(windowStart) || !Number.isFinite(windowFinish)) {
    reasons.push('本次运行的时间窗口无效');
  }
  if (!results || typeof results !== 'object') {
    reasons.push('结果文件缺失或不是对象');
  } else {
    if (results.schema !== SCHEMA) reasons.push(`结果 schema 不一致：期望 ${SCHEMA}，实际 ${results.schema ?? '缺失'}`);
    if (results.runId !== run.runId) reasons.push(`结果 runId 与本次运行不一致：${results.runId ?? '缺失'}`);
    if (!results.gitHead || results.gitHead !== run.gitHead) reasons.push('结果 gitHead 与本次运行不一致');
    if (nowHead && results.gitHead !== nowHead) reasons.push('结果 gitHead 与当前仓库 HEAD 不一致（代码已变更）');
    const started = Date.parse(results.startedAt ?? '');
    if (!Number.isFinite(started) || started < windowStart - toleranceMs || started > windowFinish + toleranceMs) {
      reasons.push('结果 startedAt 不在本次运行窗口内');
    }
    if (expectedCodeHash) {
      if (!results.codeHash) reasons.push('结果缺少源码指纹 codeHash');
      else if (results.codeHash !== expectedCodeHash) {
        reasons.push('结果 codeHash 与当前源码不一致（代码已变更，或证据来自旧版本）');
      }
    }
  }
  for (const item of evidence) {
    const file = item.path;
    const label = item.label ?? path.basename(file);
    if (!fs.existsSync(file)) {
      reasons.push(`缺少证据文件：${label}`);
      continue;
    }
    const stat = fs.statSync(file);
    if (Number.isFinite(windowStart) && Number.isFinite(windowFinish) &&
      (stat.mtimeMs < windowStart - toleranceMs || stat.mtimeMs > windowFinish + toleranceMs)) {
      reasons.push(`证据 mtime 不在本次运行窗口：${label}`);
    }
    if (item.sha256 && sha256File(file) !== item.sha256) {
      reasons.push(`证据 SHA-256 不符：${label}`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}

// core.autocrlf=true converts LF to CRLF on checkout. Hash normalized text
// so the same source keeps the same fingerprint across platforms. Evidence
// file hashes stay byte-exact (validateEvidence uses sha256File).
function normalized(buffer) {
  return Buffer.from(buffer.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
}

// Explicit content-hash whitelist. Evidence-producing scripts are included so
// that changing the producer invalidates evidence from the previous producer.
export const FINGERPRINT_INPUTS = Object.freeze([
  'modules.json', 'package.json', 'scripts/lib.mjs',
  'scripts/verify.mjs', 'scripts/report.mjs',
  'scripts/run-tests.mjs', 'scripts/verification-core.mjs',
  'scripts/e2e.mjs', 'scripts/package.mjs', 'scripts/build.mjs', 'scripts/release-artifact.mjs', 'scripts/runtime-manifest.mjs',
]);

export function sourceFingerprintStable(startFingerprint, endFingerprint) {
  return typeof startFingerprint === 'string' && startFingerprint.length > 0 && startFingerprint === endFingerprint;
}

export function sourceCodeHash(rootDir, testFiles) {
  const hash = createHash('sha256');
  for (const file of FINGERPRINT_INPUTS) {
    const target = path.join(rootDir, file);
    hash.update(file);
    hash.update(normalized(fs.existsSync(target) ? fs.readFileSync(target) : Buffer.from('MISSING')));
  }
  for (const file of testFiles) {
    hash.update(relativePath(rootDir, file));
    hash.update(normalized(fs.readFileSync(file)));
  }
  for (const file of fingerprintSourceFiles(rootDir)) hashSourceFile(hash, rootDir, file);
  hash.update(normalized(Buffer.from(workspaceStateHash(rootDir), 'utf8')));
  return hash.digest('hex');
}
