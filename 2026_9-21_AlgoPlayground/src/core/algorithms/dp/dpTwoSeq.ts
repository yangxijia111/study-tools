/**
 * 双序列 DP：最长公共子序列（LCS）与编辑距离（Levenshtein）。
 * 共用「行=串 a 前缀、列=串 b 前缀」的二维网格：逐格填表后从右下角回溯，
 * 逐步标注答案路径（trace 字段增长），LCS 拼出公共子序列、编辑距离还原编辑脚本。
 */
import type { DPFrame } from '../../step/frame';
import type { VizStep } from '../../step/step';
import type { StepSemantic } from '../../step/semantic';

interface TwoSeqCtx {
  kind: 'lcs' | 'edit-distance';
  rowHeaders: string[];
  colHeaders: string[];
  counters: Record<string, number>;
  extras: { label: string; items: string[] };
}

function makeTwoSeqEmit(ctx: TwoSeqCtx) {
  return (
    cells: (number | null)[],
    current: number | null,
    dependencies: number[],
    message: string,
    lines: number[],
    trace: number[],
    transition?: DPFrame['transition'],
    semantic?: StepSemantic,
  ): VizStep => {
    const frame: DPFrame = {
      kind: 'dp',
      rowHeaders: ctx.rowHeaders,
      colHeaders: ctx.colHeaders,
      cells: [...cells],
      current,
      dependencies: [...dependencies],
      message,
      extras: { label: ctx.extras.label, items: [...ctx.extras.items] },
      ...(transition ? { transition } : {}),
      ...(trace.length > 0 ? { trace: [...trace] } : {}),
    };
    return {
      frame,
      description: message,
      pseudocodeLines: lines,
      counters: { ...ctx.counters },
      ...(semantic ? { semantic } : {}),
    };
  };
}

// ---------------------------------------------------------------------------
// LCS 伪代码：
// 0 procedure lcs(a, b)
// 1   dp[0][*] ← 0，dp[*][0] ← 0               // 空前缀与任何串的 LCS 长度为 0
// 2   for i ← 1 to n do
// 3     for j ← 1 to m do
// 4       if a[i] = b[j] then dp[i][j] ← dp[i-1][j-1] + 1   // 字符相等：纳入公共子序列
// 5       else dp[i][j] ← max(dp[i-1][j], dp[i][j-1])       // 不等：跳过 a[i] 或 b[j]
// 6   从 dp[n][m] 回溯：相等走对角（收集字符），否则走向值不减的邻居
// 7   return dp[n][m] 与回溯得到的公共子序列
// ---------------------------------------------------------------------------

export function* lcsGen(a: string, b: string): Generator<VizStep, void, void> {
  const n = a.length;
  const m = b.length;
  const colCount = m + 1;
  const counters = { fills: 0, comparisons: 0 };
  const rowHeaders = ['ε', ...[...a]];
  const colHeaders = ['ε', ...[...b]];
  const emit = makeTwoSeqEmit({ kind: 'lcs', rowHeaders, colHeaders, counters, extras: { label: '输入', items: [`a = ${a}`, `b = ${b}`] } });
  const cells: (number | null)[] = new Array((n + 1) * (m + 1)).fill(null);
  const idx = (i: number, j: number) => i * colCount + j;
  /** 回溯时每格选择的方向（先记录，回溯照走） */
  const via: Record<number, 'diag' | 'up' | 'left'> = {};

  yield emit(cells, null, [], `初始状态：${n + 1} × ${m + 1} 网格（行 = a 的前缀，列 = b 的前缀；ε 表示空前缀）`, [0], []);

  // 边界：第 0 行与第 0 列（LCS 长度恒为 0）
  for (let j = 0; j <= m; j++) cells[idx(0, j)] = 0;
  counters.fills += m + 1;
  yield emit(cells, idx(0, m), [], `边界：a 的空前缀与任何 b 前缀都没有公共字符，dp[0][*] = 0`, [1], [], undefined, {
    type: 'dp-fill',
    cell: idx(0, m),
    row: 0,
    col: m,
    dependencies: [],
    value: 0,
    choice: 'base',
  });
  for (let i = 1; i <= n; i++) cells[idx(i, 0)] = 0;
  counters.fills += n;
  yield emit(cells, idx(n, 0), [], `边界：b 的空前缀同理，dp[*][0] = 0`, [1], [], undefined, {
    type: 'dp-fill',
    cell: idx(n, 0),
    row: n,
    col: 0,
    dependencies: [],
    value: 0,
    choice: 'base',
  });

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      counters.comparisons++;
      if (a[i - 1] === b[j - 1]) {
        cells[idx(i, j)] = cells[idx(i - 1, j - 1)]! + 1;
        via[idx(i, j)] = 'diag';
        counters.fills++;
        yield emit(
          cells,
          idx(i, j),
          [idx(i - 1, j - 1)],
          `a[${i}]='${a[i - 1]}' 与 b[${j}]='${b[j - 1]}' 相等：把它纳入公共子序列，dp = dp[i-1][j-1] + 1 = ${cells[idx(i - 1, j - 1)]} + 1 = ${cells[idx(i, j)]}`,
          [4],
          [],
          {
            formula: "dp[i][j] = dp[i-1][j-1] + 1（字符相等）",
            candidates: [{ label: 'dp[i-1][j-1] + 1', value: cells[idx(i, j)]! }],
            chosen: `字符 '${a[i - 1]}' 匹配：左上角 + 1`,
          },
          { type: 'dp-fill', cell: idx(i, j), row: i, col: j, dependencies: [idx(i - 1, j - 1)], value: cells[idx(i, j)]!, choice: 'match', via: 'diag' },
        );
      } else {
        const up = cells[idx(i - 1, j)]!;
        const left = cells[idx(i, j - 1)]!;
        const best = Math.max(up, left);
        cells[idx(i, j)] = best;
        const dir = up >= left ? 'up' : 'left';
        via[idx(i, j)] = dir;
        counters.fills++;
        yield emit(
          cells,
          idx(i, j),
          [idx(i - 1, j), idx(i, j - 1)],
          `a[${i}]='${a[i - 1]}' ≠ b[${j}]='${b[j - 1]}'：跳过 a[${i}]（上=${up}）或跳过 b[${j}]（左=${left}），取较大者 dp = ${best}`,
          [5],
          [],
          {
            formula: 'dp[i][j] = max(dp[i-1][j], dp[i][j-1])（字符不等）',
            candidates: [
              { label: 'dp[i-1][j]（跳过 a[i]）', value: up },
              { label: 'dp[i][j-1]（跳过 b[j]）', value: left },
            ],
            chosen: up >= left ? '继承上方（跳过 a 的这个字符）' : '继承左方（跳过 b 的这个字符）',
          },
          { type: 'dp-fill', cell: idx(i, j), row: i, col: j, dependencies: [idx(i - 1, j), idx(i, j - 1)], value: best, choice: 'max', via: dir },
        );
      }
    }
  }

  const answer = cells[idx(n, m)] as number;
  yield emit(cells, idx(n, m), [], `填表完成：dp[${n}][${m}] = ${answer}，即 LCS 长度为 ${answer}。接下来从右下角回溯找出这条公共子序列本身`, [6], []);

  // ---- 回溯：相等走对角（收集字符），否则走向值不减的方向 ----
  const trace: number[] = [];
  let i = n;
  let j = m;
  const chars: string[] = [];
  while (i > 0 || j > 0) {
    trace.push(idx(i, j));
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      chars.push(a[i - 1]!);
      yield emit(
        cells,
        idx(i, j),
        [idx(i - 1, j - 1)],
        `回溯 (${i},${j})：两字符相等 '${a[i - 1]}'，它是公共子序列的一员——沿对角线走到 (${i - 1}, ${j - 1})`,
        [6],
        [...trace],
        undefined,
        { type: 'dp-trace', cell: idx(i, j), row: i, col: j, direction: 'diag' },
      );
      i--;
      j--;
    } else if (i > 0 && (j === 0 || cells[idx(i - 1, j)]! >= cells[idx(i, j - 1)]!)) {
      yield emit(
        cells,
        idx(i, j),
        [idx(i - 1, j)],
        `回溯 (${i},${j})：字符不等或已到边界，上方值不更小——跳过 a[${i}] '${a[i - 1]}'，上移到 (${i - 1}, ${j})`,
        [6],
        [...trace],
        undefined,
        { type: 'dp-trace', cell: idx(i, j), row: i, col: j, direction: 'up' },
      );
      i--;
    } else {
      yield emit(
        cells,
        idx(i, j),
        [idx(i, j - 1)],
        `回溯 (${i},${j})：左方值不更小——跳过 b[${j}] '${b[j - 1]}'，左移到 (${i}, ${j - 1})`,
        [6],
        [...trace],
        undefined,
        { type: 'dp-trace', cell: idx(i, j), row: i, col: j, direction: 'left' },
      );
      j--;
    }
  }
  trace.push(idx(0, 0));
  const lcsStr = chars.reverse().join('');
  yield emit(
    cells,
    idx(0, 0),
    [],
    `回溯完成：最长公共子序列为「${lcsStr}」（长度 ${answer}），高亮路径就是它在网格上的足迹`,
    [7],
    [...trace],
    undefined,
    { type: 'dp-trace', cell: idx(0, 0), row: 0, col: 0, direction: 'done' },
  );
}

// ---------------------------------------------------------------------------
// 编辑距离伪代码：
// 0 procedure editDist(a, b)
// 1   dp[i][0] ← i，dp[0][j] ← j              // 与空串互转：全是删除/插入
// 2   for i ← 1 to n do
// 3     for j ← 1 to m do
// 4       if a[i] = b[j] then dp[i][j] ← dp[i-1][j-1]        // 免费：字符已相同
// 5       else dp[i][j] ← 1 + min(替换=对角, 删除=上, 插入=左)
// 6   从 dp[n][m] 回溯：对角(相等=保留/不等=替换)、上=删除、左=插入
// 7   return dp[n][m] 与编辑脚本
// ---------------------------------------------------------------------------

export function* editDistanceGen(a: string, b: string): Generator<VizStep, void, void> {
  const n = a.length;
  const m = b.length;
  const colCount = m + 1;
  const counters = { fills: 0, comparisons: 0 };
  const rowHeaders = ['ε', ...[...a]];
  const colHeaders = ['ε', ...[...b]];
  const emit = makeTwoSeqEmit({ kind: 'edit-distance', rowHeaders, colHeaders, counters, extras: { label: '输入', items: [`a = ${a}`, `b = ${b}`] } });
  const cells: (number | null)[] = new Array((n + 1) * (m + 1)).fill(null);
  const idx = (i: number, j: number) => i * colCount + j;
  const via: Record<number, 'diag' | 'up' | 'left'> = {};

  yield emit(cells, null, [], `初始状态：${n + 1} × ${m + 1} 网格（dp[i][j] = a 前 i 个字符 变成 b 前 j 个字符 的最少操作数）`, [0], []);

  for (let j = 0; j <= m; j++) cells[idx(0, j)] = j;
  counters.fills += m + 1;
  yield emit(cells, idx(0, m), [], `边界：把空串变成 b 前 j 个字符需要 j 次插入，dp[0][j] = j`, [1], [], undefined, {
    type: 'dp-fill',
    cell: idx(0, m),
    row: 0,
    col: m,
    dependencies: [],
    value: m,
    choice: 'base',
  });
  for (let i = 1; i <= n; i++) cells[idx(i, 0)] = i;
  counters.fills += n;
  yield emit(cells, idx(n, 0), [], `边界：把 a 前 i 个字符变成空串需要 i 次删除，dp[i][0] = i`, [1], [], undefined, {
    type: 'dp-fill',
    cell: idx(n, 0),
    row: n,
    col: 0,
    dependencies: [],
    value: n,
    choice: 'base',
  });

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      counters.comparisons++;
      const diag = cells[idx(i - 1, j - 1)]!;
      const up = cells[idx(i - 1, j)]!;
      const left = cells[idx(i, j - 1)]!;
      if (a[i - 1] === b[j - 1]) {
        cells[idx(i, j)] = diag;
        via[idx(i, j)] = 'diag';
        counters.fills++;
        yield emit(
          cells,
          idx(i, j),
          [idx(i - 1, j - 1)],
          `a[${i}]='${a[i - 1]}' 与 b[${j}]='${b[j - 1]}' 相同：位置已对齐，无需操作，dp = dp[i-1][j-1] = ${diag}`,
          [4],
          [],
          {
            formula: 'dp[i][j] = dp[i-1][j-1]（字符相同，0 成本）',
            candidates: [{ label: 'dp[i-1][j-1]', value: diag }],
            chosen: `字符 '${a[i - 1]}' 已相同：免费继承左上角`,
          },
          { type: 'dp-fill', cell: idx(i, j), row: i, col: j, dependencies: [idx(i - 1, j - 1)], value: diag, choice: 'match', via: 'diag' },
        );
      } else {
        const cands: { label: string; value: number; dir: 'diag' | 'up' | 'left' }[] = [
          { label: `替换 '${a[i - 1]}'→'${b[j - 1]}'（对角+1）`, value: diag + 1, dir: 'diag' },
          { label: `删除 '${a[i - 1]}'（上+1）`, value: up + 1, dir: 'up' },
          { label: `插入 '${b[j - 1]}'（左+1）`, value: left + 1, dir: 'left' },
        ];
        // 平局顺序：替换 > 删除 > 插入（确定性）
        cands.sort((x, y) => x.value - y.value);
        const best = cands[0]!;
        cells[idx(i, j)] = best.value;
        via[idx(i, j)] = best.dir;
        counters.fills++;
        yield emit(
          cells,
          idx(i, j),
          [idx(i - 1, j - 1), idx(i - 1, j), idx(i, j - 1)],
          `a[${i}]='${a[i - 1]}' ≠ b[${j}]='${b[j - 1]}'：三种操作选最便宜——${best.label}，dp = ${best.value}`,
          [5],
          [],
          {
            formula: 'dp[i][j] = 1 + min(dp[i-1][j-1], dp[i-1][j], dp[i][j-1])',
            candidates: cands.map((c) => ({ label: c.label, value: c.value })),
            chosen: best.label,
          },
          { type: 'dp-fill', cell: idx(i, j), row: i, col: j, dependencies: [idx(i - 1, j - 1), idx(i - 1, j), idx(i, j - 1)], value: best.value, choice: 'min', via: best.dir },
        );
      }
    }
  }

  const answer = cells[idx(n, m)] as number;
  yield emit(cells, idx(n, m), [], `填表完成：dp[${n}][${m}] = ${answer}，即最少 ${answer} 步把 a 变成 b。回溯还原每一步操作`, [6], []);

  // ---- 回溯：还原编辑脚本 ----
  const trace: number[] = [];
  let i = n;
  let j = m;
  const script: string[] = [];
  while (i > 0 || j > 0) {
    trace.push(idx(i, j));
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      yield emit(cells, idx(i, j), [idx(i - 1, j - 1)], `回溯 (${i},${j})：字符相同 '${a[i - 1]}'，保留——沿对角线到 (${i - 1}, ${j - 1})`, [6], [...trace], undefined, {
        type: 'dp-trace',
        cell: idx(i, j),
        row: i,
        col: j,
        direction: 'diag',
      });
      script.push(`保留 ${a[i - 1]}`);
      i--;
      j--;
    } else if (i > 0 && j > 0 && via[idx(i, j)] === 'diag') {
      yield emit(
        cells,
        idx(i, j),
        [idx(i - 1, j - 1)],
        `回溯 (${i},${j})：dp 值来自对角线 +1——把 a 的 '${a[i - 1]}' 替换成 b 的 '${b[j - 1]}'，走到 (${i - 1}, ${j - 1})`,
        [6],
        [...trace],
        undefined,
        { type: 'dp-trace', cell: idx(i, j), row: i, col: j, direction: 'diag' },
      );
      script.push(`替换 ${a[i - 1]}→${b[j - 1]}`);
      i--;
      j--;
    } else if (i > 0 && (j === 0 || via[idx(i, j)] === 'up' || (via[idx(i, j)] === undefined && cells[idx(i, j)]! === cells[idx(i - 1, j)]! + 1))) {
      yield emit(cells, idx(i, j), [idx(i - 1, j)], `回溯 (${i},${j})：dp 值来自上方 +1——删除 a 的 '${a[i - 1]}'，上移到 (${i - 1}, ${j})`, [6], [...trace], undefined, {
        type: 'dp-trace',
        cell: idx(i, j),
        row: i,
        col: j,
        direction: 'up',
      });
      script.push(`删除 ${a[i - 1]}`);
      i--;
    } else {
      yield emit(cells, idx(i, j), [idx(i, j - 1)], `回溯 (${i},${j})：dp 值来自左方 +1——插入 b 的 '${b[j - 1]}'，左移到 (${i}, ${j - 1})`, [6], [...trace], undefined, {
        type: 'dp-trace',
        cell: idx(i, j),
        row: i,
        col: j,
        direction: 'left',
      });
      script.push(`插入 ${b[j - 1]}`);
      j--;
    }
  }
  trace.push(idx(0, 0));
  const scriptText = script.reverse().join('，');
  yield emit(
    cells,
    idx(0, 0),
    [],
    `回溯完成：共 ${answer} 次编辑——${scriptText}。高亮路径就是这条最省操作的变换路线`,
    [7],
    [...trace],
    undefined,
    { type: 'dp-trace', cell: idx(0, 0), row: 0, col: 0, direction: 'done' },
  );
}
