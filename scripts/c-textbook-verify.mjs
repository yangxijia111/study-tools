import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { root, benchDir, inside, localEnv } from './lib.mjs';
import { normalizeOutput } from '../2026_9-21_CuinCodeBench/src/main/judge/normalize.ts';

// 用法：node scripts/c-textbook-verify.mjs [--out=artifacts/本轮目录] [--compiler=编译器路径]
const defaultOutput = 'artifacts/c-textbook-expansion/20261204064608942';
const outputLimit = 256 * 1024;
const flags = ['-std=c11', '-Wall', '-Wextra', '-Werror', 'main.c', '-o', 'answer.exe', '-lm'];
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export function capture(program, args, { cwd, env, stdin = '', timeoutMs = 20_000 }) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const stdout = [];
    const stderr = [];
    let bytes = 0;
    let settled = false;
    let termination = null;
    let timer;
    const child = spawn(program, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const finish = (exitCode, error = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode, termination, error, stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'), durationMs: Date.now() - startedAt });
    };
    const stop = (reason) => {
      if (settled) return;
      termination = reason;
      // 编译器也可能带子进程；Windows 按进程树结束，避免超时后遗留任务。
      if (process.platform === 'win32' && child.pid) {
        spawnSync('taskkill.exe', ['/pid', String(child.pid), '/T', '/F'],
          { cwd, env, stdio: 'ignore', windowsHide: true, timeout: 5_000 });
      }
      child.kill('SIGKILL');
      finish(null);
    };
    const collect = (chunks, chunk) => {
      if (settled) return;
      const remaining = Math.max(0, outputLimit - bytes);
      chunks.push(chunk.subarray(0, remaining));
      bytes += chunk.length;
      if (bytes > outputLimit) stop('output_limit');
    };
    child.stdout.on('data', (chunk) => collect(stdout, chunk));
    child.stderr.on('data', (chunk) => collect(stderr, chunk));
    child.stdin.on('error', (error) => {
      if (error.code !== 'EPIPE' && error.code !== 'ERR_STREAM_DESTROYED') finish(null, error.message);
    });
    child.on('error', (error) => finish(null, error.message));
    child.on('close', (exitCode) => finish(exitCode));
    timer = setTimeout(() => stop('timeout'), timeoutMs);
    child.stdin.end(stdin);
  });
}

function findCompiler(env, cwd, override) {
  const portable = path.join(benchDir, '.tools', 'w64devkit', 'bin', 'gcc.exe');
  const candidates = override ? [path.resolve(root, override)] : [portable];
  if (!override) {
    for (const name of process.platform === 'win32' ? ['gcc.exe', 'clang.exe', 'cc.exe'] : ['gcc', 'clang', 'cc']) {
      const located = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', [name],
        { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 5_000 });
      if (located.status === 0) candidates.push(...located.stdout.trim().split(/\r?\n/u));
    }
  }
  for (const program of [...new Set(candidates)]) {
    if (!fs.existsSync(program)) continue;
    const result = spawnSync(program, ['--version'],
      { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 5_000 });
    if (result.status === 0) return { program, version: result.stdout.trim().split(/\r?\n/u)[0] };
  }
  throw new Error('缺少可用的 gcc/clang/cc；真实 C 验证不得跳过，也不会安装系统工具。');
}

// 独立期望值只由题面契约推导，不读取题包内的 expectedStdout 或参考程序。
export function independentChecks(problem) {
  const number = Number(/^谭浩强配套 (\d{2}) · /u.exec(problem.title)?.[1]);
  const make = (stdin, expected) => ({ stdin, expectedStdout: `${expected}\n` });
  if (number === 1) {
    const text = 'AZaz 09!? XYZ xyz';
    return [0, 1, 13, 25].map((shift) => make(`${shift}\n${text}\n`, [...text].map((char) => {
      const alphabet = /[A-Z]/u.test(char) ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' : /[a-z]/u.test(char) ? 'abcdefghijklmnopqrstuvwxyz' : null;
      return alphabet ? alphabet[(alphabet.indexOf(char) + shift) % 26] : char;
    }).join('')));
  }
  if (number === 5) return [-100000, 0, 1, 9, 10, 100000].map((x) => make(String(x), x < 1 ? x : x < 10 ? 2 * x - 1 : 3 * x - 11));
  if (number === 6) return ['0', '10000', '90900', '99999'].map((digits) => make(digits,
    [digits.length, [...digits].join(' '), [...digits].reverse().join(' ')].join('\n')));
  if (number === 7) {
    const arrays = [[-1000000, 0, 1000000, -1000000], [4, 4, 4, 4], [9, 8, 7, 6]];
    for (let seed = 1; seed <= 20; seed++) arrays.push(Array.from({ length: 4 }, (_, i) => ((seed * 7919 + i * 104729 + seed * i * i * 65537) % 2000001) - 1000000));
    return arrays.map((values) => make(values.join(' '), [...values].sort((a, b) => a - b).join(' ')));
  }
  if (number === 8) {
    const cases = [];
    // 对题面允许的所有整数坐标穷举，用到最近塔心的曼哈顿距离作独立等价判断。
    for (let x = -5; x <= 5; x++) for (let y = -5; y <= 5; y++) {
      const distance = Math.abs(Math.abs(x) - 2) + Math.abs(Math.abs(y) - 2);
      cases.push(make(`${x} ${y}`, distance <= 1 ? 10 : 0));
    }
    return cases;
  }
  if (number === 9) {
    const binaryGcd = (a, b) => {
      let shift = 0n;
      while (((a | b) & 1n) === 0n) { a >>= 1n; b >>= 1n; shift++; }
      while ((a & 1n) === 0n) a >>= 1n;
      while (b) {
        while ((b & 1n) === 0n) b >>= 1n;
        if (a > b) [a, b] = [b, a];
        b -= a;
      }
      return a << shift;
    };
    return [[1n, 1000000000n], [999999937n, 1000000000n], [1000000000n, 1000000000n], [1071n, 462n], [48n, 180n]].map(([a, b]) => {
      const gcd = binaryGcd(a, b);
      return make(`${a} ${b}`, `${gcd} ${a * b / gcd}`);
    });
  }
  if (number === 10) {
    const inputs = ['', '  \t09Az!?', Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32)).join(''), 'z'.repeat(200)];
    return inputs.map((text) => {
      const letters = (text.match(/[A-Za-z]/gu) ?? []).length;
      const digits = (text.match(/[0-9]/gu) ?? []).length;
      const spaces = (text.match(/ /gu) ?? []).length;
      return make(`${text}\n`, `${letters} ${digits} ${spaces} ${text.length - letters - digits - spaces}`);
    });
  }
  if (number === 11) return [[0, 9], [9, 9], [7, 8], [1, 1]].map(([digit, count]) => {
    const sum = Array.from({ length: count }, (_, i) => BigInt(String(digit).repeat(i + 1))).reduce((a, b) => a + b, 0n);
    return make(`${digit} ${count}`, sum);
  });
  if (number === 12) return [0, 1, 10, 19, 20].map((n) => {
    const factorial = (value) => value < 2n ? 1n : value * factorial(value - 1n);
    return make(String(n), Array.from({ length: n }, (_, i) => factorial(BigInt(i + 1))).reduce((a, b) => a + b, 0n));
  });
  if (number === 14) return [[100, 999], [371, 407], [154, 369], [407, 407], [998, 999]].map(([left, right]) =>
    make(`${left} ${right}`, [153, 370, 371, 407].filter((value) => value >= left && value <= right).join(' ') || 'NONE'));
  if (number === 15) return [[1, 1000], [2, 1], [30, 1000], [29, 999]].map(([days, remaining]) =>
    make(`${days} ${remaining}`, (BigInt(remaining) + 2n) * (2n ** BigInt(days - 1)) - 2n));
  if (number === 18) return [1, 2, 7, 10].map((n) => {
    const rows = [];
    for (let distance = 1 - n; distance < n; distance++) rows.push(' '.repeat(Math.abs(distance)) + '*'.repeat(2 * (n - Math.abs(distance)) - 1));
    return make(String(n), rows.join('\n'));
  });
  if (number === 19) {
    const limits = [0n, 100000n, 200000n, 400000n, 600000n, 1000000n, 10000000n];
    const rates = [100n, 75n, 50n, 30n, 15n, 10n];
    return [0n, 100000n, 100002n, 200000n, 200002n, 400000n, 400002n, 600000n, 600002n, 1000000n, 1000002n, 10000000n].map((profit) => {
      const units = rates.reduce((sum, rate, index) => {
        const upper = profit < limits[index + 1] ? profit : limits[index + 1];
        return sum + (upper > limits[index] ? upper - limits[index] : 0n) * rate;
      }, 0n);
      assert.equal(units % 10n, 0n, '独立金额校验避免半分舍入歧义');
      const cents = units / 10n;
      return make(String(profit), `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`);
    });
  }
  if (number === 20) return [[0, 1, 10], [100, 110, 10], [100, 10, 10], [1000000, 100001, 10], [1000000, 1, 0], [1000, 100, 1], [30, 11, 10]].map(([principal, payment, rate]) => {
    let balance = BigInt(principal);
    const paid = BigInt(payment);
    const interest = BigInt(rate);
    if (balance && paid * 100n <= balance * interest) return make(`${principal} ${payment} ${rate}`, 'IMPOSSIBLE');
    if (!interest) return make(`${principal} ${payment} ${rate}`, (balance + paid - 1n) / paid);
    let denominator = 1n;
    let months = 0;
    // 分子/分母用 BigInt 精确模拟逐月计息，与 C 程序的对数公式相互独立。
    while (balance > 0n) {
      balance = balance * (100n + interest) - paid * 100n * denominator;
      denominator *= 100n;
      months++;
      assert(months <= 5000, '独立月供校验必须在有限月份内结束');
    }
    return make(`${principal} ${payment} ${rate}`, months);
  });
  if (number >= 21) return advancedChecks(number, make);
  return [];
}

function advancedChecks(number, make) {
  const isPrime = (value) => {
    if (value < 2) return false;
    return !Array.from({ length: Math.max(0, Math.floor(Math.sqrt(value)) - 1) }, (_, i) => i + 2).some((divisor) => value % divisor === 0);
  };
  const matrixInput = (matrix) => `${matrix.length} ${matrix[0].length}\n${matrix.map((row) => row.join(' ')).join('\n')}\n`;
  const fixed = (value) => (Math.abs(value) < 0.0000005 ? 0 : value).toFixed(6);
  if (number === 21) return [-1000000000, -1, 0, 1, 2, 4, 561, 1000000000, 999999937, 999950884].map((value) => make(String(value), isPrime(value) ? 'YES' : 'NO'));
  if (number === 23) return [1, 3, 30].map((size) => {
    const matrix = Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => row === col ? (row % 2 ? -1000000000 : 1000000000) : 7));
    return make(`${size}\n${matrix.map((row) => row.join(' ')).join('\n')}`, matrix.reduce((sum, row, i) => sum + BigInt(row[i]), 0n));
  }).concat([make(`30\n${Array.from({ length: 30 }, () => Array(30).fill(1000000000).join(' ')).join('\n')}`, 30000000000n)]);
  if (number === 29) return [[1, 20], [20, 1], [3, 4], [20, 20]].map(([rows, cols]) => {
    const matrix = Array.from({ length: rows }, (_, row) => Array.from({ length: cols }, (_, col) => row * 100 - col));
    const result = Array.from({ length: cols }, (_, col) => matrix.map((row) => row[col]).join(' ')).join('\n');
    return make(matrixInput(matrix), result);
  });
  if (number === 31) return [0, 0.000001, 0.0001, 0.01, 1, 2, 3, 999999, 1000000000000].map((value) => make(String(value), fixed(Math.sqrt(value))));
  if (number === 32) return [[1, -3, 2], [1, 2, 1], [-1, 0, 4], [1, 0, 1], [-2, 4, -4], [1, 0, 0], [1000, -1000, 0], [-1000, 0, 1000]].map(([a, b, c]) => {
    const delta = b * b - 4 * a * c;
    if (delta < 0) return make(`${a} ${b} ${c}`, `COMPLEX ${fixed(-b / (2 * a))} ${fixed(Math.sqrt(-delta) / (2 * Math.abs(a)))}`);
    const roots = [(-b - Math.sqrt(delta)) / (2 * a), (-b + Math.sqrt(delta)) / (2 * a)].sort((left, right) => left - right);
    return make(`${a} ${b} ${c}`, `REAL ${roots.map(fixed).join(' ')}`);
  });
  if (number === 33) return [1, 2, 3, 4, 997, 1000].map((n) => make(String(n), Array.from({ length: n }, (_, i) => i + 1).filter(isPrime).join(' ') || 'NONE'));
  if (number === 34) return [1, 2, 5, 20].map((n) => {
    const rows = Array.from({ length: n }, (_, row) => Array.from({ length: row + 1 }, (_, col) => {
      let combination = 1n;
      for (let i = 1; i <= col; i++) combination = combination * BigInt(row - i + 1) / BigInt(i);
      return String(combination);
    }).join(' '));
    return make(String(n), rows.join('\n'));
  });
  if (number === 35) return [[[5]], [[7, 7, 7, 7], [7, 7, 7, 7], [7, 7, 7, 7]], [[1, 2], [2, 1]], [[-9, -3, -5], [-8, -2, -4]], [[1000000000, -1000000000]]].map((matrix) => {
    const points = [];
    matrix.forEach((row, r) => row.forEach((value, c) => {
      if (row.every((other) => value >= other) && matrix.every((other) => value <= other[c])) points.push(`${r + 1} ${c + 1} ${value}`);
    }));
    return make(matrixInput(matrix), points.join('\n') || 'NONE');
  });
  if (number === 36) return [1, 3, 5, 7, 9, 11, 13, 15].map((n) => {
    // 用奇数阶标准魔方阵的闭式公式核对，独立于参考程序的逐格移动与占用判断。
    const rows = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) =>
      n * ((r + c + (n + 1) / 2) % n) + (r + 2 * c + 1) % n + 1).join(' '));
    return make(String(n), rows.join('\n'));
  });
  if (number === 37 || number === 38) {
    const result = [];
    for (const rootValue of [-2, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3, 4]) {
      const constant = 2 * rootValue ** 3 - 4 * rootValue ** 2 + 3 * rootValue;
      // 先指定精确二进制分数根，再反推常数；不使用任何数值求根算法产生期望值。
      if (number === 37) for (const [left, right] of [[-20, 20], [rootValue, rootValue + 1], [rootValue - 1, rootValue]]) result.push(make(`${constant} ${left} ${right}`, fixed(rootValue)));
      else for (const initial of [-20, 0, 20]) result.push(make(`${constant} ${initial}`, fixed(rootValue)));
    }
    return result;
  }
  if (number === 39) {
    const cases = [[[], 3], [[1, 1, 1], 1], [[-1000000000, 0, 1000000000], 1000000000]];
    for (const target of [-11, -10, 0, 9, 10]) cases.push([Array.from({ length: 100 }, (_, i) => Math.floor(i / 5) - 10), target]);
    return cases.map(([values, target]) => make(`${values.length} ${target}\n${values.join(' ')}`, values.includes(target) ? values.indexOf(target) + 1 : -1));
  }
  if (number === 40) {
    const formatRational = (numerator, denominator) => {
      const rounded = (2n * numerator * 1000000n + denominator) / (2n * denominator);
      return `${rounded / 1000000n}.${String(rounded % 1000000n).padStart(6, '0')}`;
    };
    return [[[100]], [[0, 0, 0], [0, 0, 0]], [[10, 20, 30], [30, 40, 50]], [[100, 0, 100], [100, 0, 0]], Array.from({ length: 10 }, (_, row) => Array.from({ length: 5 }, (_, col) => row * 5 + col))].map((matrix) => {
      const n = BigInt(matrix.length), m = BigInt(matrix[0].length);
      const sums = matrix.map((row) => row.reduce((sum, value) => sum + BigInt(value), 0n));
      const total = sums.reduce((sum, value) => sum + value, 0n);
      const squares = sums.reduce((sum, value) => sum + value * value, 0n);
      const studentMeans = sums.map((sum) => formatRational(sum, m)).join(' ');
      const courseMeans = matrix[0].map((_, col) => formatRational(matrix.reduce((sum, row) => sum + BigInt(row[col]), 0n), n)).join(' ');
      const maximum = Math.max(...matrix.flat());
      const offset = matrix.flat().indexOf(maximum);
      const location = `${maximum} ${Math.floor(offset / Number(m)) + 1} ${offset % Number(m) + 1}`;
      const variance = formatRational(n * squares - total * total, n * n * m * m);
      return make(matrixInput(matrix), [studentMeans, courseMeans, location, variance].join('\n'));
    });
  }
  return [];
}

async function main() {
  const options = process.argv.slice(2);
  for (const option of options) assert(/^--(?:out|compiler)=.+$/u.test(option), `未知参数：${option}`);
  const output = inside(options.find((arg) => arg.startsWith('--out='))?.slice(6) ?? defaultOutput);
  const relativeOutput = path.relative(root, output);
  assert(relativeOutput.startsWith(`artifacts${path.sep}`) || relativeOutput.startsWith(`.cache${path.sep}`),
    '验证输出必须位于工作区 artifacts 或 .cache 子目录。');
  fs.mkdirSync(output, { recursive: true });
  const temporary = path.join(output, 'tmp');
  fs.mkdirSync(temporary, { recursive: true });
  const work = fs.mkdtempSync(path.join(temporary, 'c-reference-'));
  const env = localEnv({ TEMP: temporary, TMP: temporary, TMPDIR: temporary });
  const reportFile = path.join(output, 'c-reference-results.json');
  const report = { status: 'running', startedAt: new Date().toISOString(), compiler: null, flags,
    workDirectory: work, normalizationSource: '2026_9-21_CuinCodeBench/src/main/judge/normalize.ts',
    resources: [], expectedProblems: 40, compiledProblems: 0, successfulCompilations: 0, expectedCases: 0,
    executedCases: 0, passedCases: 0, oracleCases: 0, passedOracleCases: 0, problems: [], errors: [] };
  try {
    report.compiler = findCompiler(env, work, options.find((arg) => arg.startsWith('--compiler='))?.slice(11));
    env.PATH = [path.dirname(report.compiler.program), env.PATH].filter(Boolean).join(path.delimiter);
    console.log(`编译器：${report.compiler.version}`);
    const packs = ['tan-c-foundations.json', 'tan-c-advanced.json'].map((name) => {
      const file = path.join(benchDir, 'resources', name);
      const contents = fs.readFileSync(file, 'utf8');
      const raw = JSON.parse(contents);
      assert.equal(raw.format, 'cuincodebench.problems', `${name} 格式错误`);
      assert.equal(raw.version, 1, `${name} 版本错误`);
      assert(Array.isArray(raw.problems), `${name} 缺少 problems`);
      report.resources.push({ file, sha256: sha256(contents), problemCount: raw.problems.length });
      return raw.problems;
    });
    const problems = packs.flat();
    assert.equal(problems.length, 40, '必须完整验证冻结的 40 道题');
    assert.equal(new Set(problems.map((problem) => problem.title)).size, 40, '题目标题不能重复');
    report.expectedCases = problems.reduce((sum, problem) => sum + problem.testCases.length, 0);
    for (const [index, problem] of problems.entries()) {
      assert(typeof problem.referenceSolution?.c === 'string' && problem.referenceSolution.c.trim(),
        `${problem.title} 缺少 C 参考程序`);
      assert(problem.testCases.length >= 4, `${problem.title} 至少需要 4 个 cases`);
      const directory = path.join(work, String(index + 1).padStart(2, '0'));
      fs.mkdirSync(directory);
      fs.writeFileSync(path.join(directory, 'main.c'), problem.referenceSolution.c, 'utf8');
      const compile = await capture(report.compiler.program, flags, { cwd: directory, env });
      report.compiledProblems++;
      const result = { title: problem.title, referenceSha256: sha256(problem.referenceSolution.c),
        directory, compile, cases: [], oracleCases: [] };
      report.problems.push(result);
      if (compile.exitCode !== 0 || compile.error || compile.termination) {
        report.errors.push(`${problem.title} 编译失败：${compile.error ?? compile.termination ?? compile.stderr}`);
        console.log(`失败 ${problem.title}：编译未通过`);
        continue;
      }
      report.successfulCompilations++;
      const executable = path.join(directory, 'answer.exe');
      for (const [caseIndex, testCase] of problem.testCases.entries()) {
        const execution = await capture(executable, [], { cwd: directory, env,
          stdin: testCase.stdin, timeoutMs: testCase.timeoutMs });
        const accepted = execution.exitCode === 0 && !execution.error && !execution.termination &&
          normalizeOutput(execution.stdout) === normalizeOutput(testCase.expectedStdout);
        result.cases.push({ index: caseIndex + 1, stdin: testCase.stdin, expected: testCase.expectedStdout,
          ...execution, accepted });
        report.executedCases++;
        if (accepted) report.passedCases++;
        else report.errors.push(`${problem.title} case ${caseIndex + 1} 失败`);
      }
      for (const [caseIndex, testCase] of independentChecks(problem).entries()) {
        const execution = await capture(executable, [], { cwd: directory, env, stdin: testCase.stdin, timeoutMs: 2_000 });
        const accepted = execution.exitCode === 0 && !execution.error && !execution.termination &&
          normalizeOutput(execution.stdout) === normalizeOutput(testCase.expectedStdout);
        result.oracleCases.push({ index: caseIndex + 1, stdin: testCase.stdin, expected: testCase.expectedStdout,
          ...execution, accepted });
        report.oracleCases++;
        if (accepted) report.passedOracleCases++;
        else report.errors.push(`${problem.title} 独立校验 ${caseIndex + 1} 失败`);
      }
      const passed = result.cases.every((testCase) => testCase.accepted) && result.oracleCases.every((testCase) => testCase.accepted);
      console.log(`${passed ? '通过' : '失败'} ${problem.title}：${result.cases.filter((testCase) => testCase.accepted).length}/${result.cases.length} cases，独立校验 ${result.oracleCases.length}`);
    }
    for (const resource of report.resources) {
      assert.equal(sha256(fs.readFileSync(resource.file, 'utf8')), resource.sha256,
        `验证期间资源发生变化：${resource.file}`);
    }
    assert.equal(report.compiledProblems, report.expectedProblems, '必须编译全部题目，且每题仅一次');
    assert.equal(report.successfulCompilations, report.expectedProblems, '全部题目必须严格编译成功');
    assert.equal(report.executedCases, report.expectedCases, '必须执行全部 cases');
    assert.equal(report.passedCases, report.expectedCases, '全部 cases 必须通过');
    assert(report.oracleCases >= 200, '关键基础题的独立校验不得被静默跳过');
    assert.equal(report.passedOracleCases, report.oracleCases, '全部独立校验必须通过');
    assert.equal(report.errors.length, 0, '验证过程中不能有编译或执行错误');
    report.status = 'passed';
  } catch (error) {
    report.status = 'failed';
    report.errors.push(error.stack ?? error.message);
    process.exitCode = 1;
  } finally {
    report.finishedAt = new Date().toISOString();
    fs.writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(`结果：${report.status}；编译 ${report.compiledProblems}/40；cases ${report.passedCases}/${report.expectedCases}；独立校验 ${report.passedOracleCases}/${report.oracleCases}`);
    console.log(`证据：${reportFile}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
