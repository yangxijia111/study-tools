/**
 * 动态规划模块注册条目：斐波那契 DP、0/1 背包、最长公共子序列、编辑距离。
 */
import type { AlgorithmEntry, AlgorithmInput, DPInput } from '../../registry';
import { fibDPGen, knapsackGen } from './dpAlgos';
import { lcsGen, editDistanceGen } from './dpTwoSeq';

/** 双序列字符串的合法域（小写字母，2–10 位） */
const SEQ_RE = /^[a-z]{2,10}$/;

/** 校验工厂:DP 各条目共用输入类型,但 kind 必须与条目匹配(分享链接可注入错配组合) */
function validateDPInput(expected: DPInput['kind']): (input: AlgorithmInput) => string | null {
  return (input: AlgorithmInput) => {
    if (input.type !== 'dp') return '输入类型错误';
    if (input.kind !== expected) return `输入与算法条目不匹配(期望 ${expected})`;
    if (input.kind === 'fibonacci') {
      if (!Number.isInteger(input.n) || input.n < 3 || input.n > 12) return 'n 必须在 3–12 之间';
      return null;
    }
    if (input.kind === 'lcs' || input.kind === 'edit-distance') {
      if (!SEQ_RE.test(input.a)) return '串 a 只能由 2–10 个小写字母组成';
      if (!SEQ_RE.test(input.b)) return '串 b 只能由 2–10 个小写字母组成';
      return null;
    }
    if (input.items.length < 1 || input.items.length > 8) return '物品数量必须在 1–8 之间';
    if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 20) {
      return '背包容量必须在 1–20 之间';
    }
    for (const it of input.items) {
      if (it.name.trim() === '') return '物品名称不能为空';
      if (it.name.length > 6) return '物品名称不能超过 6 个字符';
      if (!Number.isInteger(it.weight) || it.weight < 1 || it.weight > 99) return `${it.name} 的重量必须是 1–99 的整数`;
      if (!Number.isInteger(it.value) || it.value < 1 || it.value > 99) return `${it.name} 的价值必须是 1–99 的整数`;
    }
    return null;
  };
}

const entries: AlgorithmEntry[] = [
  {
    meta: {
      id: 'fib-dp',
      name: '斐波那契 DP',
      enName: 'Fibonacci (DP)',
      category: 'dp',
      purpose: '用自底向上填表法计算斐波那契数，消除朴素递归的重复计算。',
      coreIdea: '从基准 dp[1]=dp[2]=1 出发，按 i 从小到大依次填 dp[i] = dp[i-1] + dp[i-2]；每个子问题只计算一次，把指数级调用降为线性填表。',
      timeComplexity: 'O(n)',
      spaceComplexity: 'O(n)（可优化到 O(1)）',
      pseudocode: [
        'procedure fibDP(n)',
        '  dp[1] ← 1，dp[2] ← 1        // 基准',
        '  for i ← 3 to n do',
        '    dp[i] ← dp[i-1] + dp[i-2]  // 自底向上填表',
        '  end for',
        '  return dp[n]',
        'end procedure',
      ],
    },
    defaultInput: { type: 'dp', kind: 'fibonacci', n: 8 },
    validate: validateDPInput('fibonacci'),
    run: (input) => fibDPGen((input as Extract<DPInput, { kind: 'fibonacci' }>).n),
  },
  {
    meta: {
      id: 'knapsack',
      name: '0/1 背包',
      enName: '0/1 Knapsack',
      category: 'dp',
      purpose: '在容量限制下选择物品使总价值最大（每件物品要么拿要么不拿）。',
      coreIdea: 'dp[i][w] 表示"只考虑前 i 件物品、容量为 w 时的最大价值"：不选第 i 件则 dp[i][w]=dp[i-1][w]；选则 dp[i-1][w-wt]+val（容量够时）。两者取大，逐格填满二维表。',
      timeComplexity: 'O(n × W)',
      spaceComplexity: 'O(n × W)（可滚动数组优化）',
      pseudocode: [
        'procedure knapsack(items, W)',
        '  dp[0][*] ← 0                          // 不放任何物品',
        '  for i ← 1 to n do                     // 逐个考虑物品 i',
        '    for w ← 0 to W do',
        '      dp[i][w] ← dp[i-1][w]              // 不选物品 i',
        '      if w ≥ wt[i] 且 dp[i-1][w-wt[i]] + val[i] > dp[i][w] then',
        '        dp[i][w] ← dp[i-1][w-wt[i]] + val[i]   // 选物品 i',
        '  return dp[n][W]',
        'end procedure',
      ],
    },
    defaultInput: {
      type: 'dp',
      kind: 'knapsack',
      capacity: 4,
      items: [
        { name: '物品A', weight: 1, value: 15 },
        { name: '物品B', weight: 3, value: 20 },
        { name: '物品C', weight: 4, value: 30 },
      ],
    },
    validate: validateDPInput('knapsack'),
    run: (input) => {
      const dp = input as DPInput;
      // validate 已保证 kind === 'knapsack';错配输入不可达,真到达时显式报错而非静默产出错误可视化
      if (dp.kind !== 'knapsack') throw new Error('knapsack 条目收到非背包输入');
      return knapsackGen(dp.items, dp.capacity);
    },
  },
  {
    meta: {
      id: 'lcs',
      name: '最长公共子序列',
      enName: 'Longest Common Subsequence',
      category: 'dp',
      purpose: '求两个序列共有的最长子序列（可跳过字符但保持相对顺序）：diff 对比、版本合并、相似度计算的核心。',
      coreIdea:
        'dp[i][j] = a 前 i 个与 b 前 j 个字符的 LCS 长度。字符相等：dp[i-1][j-1]+1（该字符纳入解）；不等：max(上, 左)（跳过 a[i] 或 b[j]）。填完表从右下角回溯，对角线步收集的字符就是 LCS 本身。',
      timeComplexity: 'O(n × m)',
      spaceComplexity: 'O(n × m)',
      pseudocode: [
        'procedure lcs(a, b)',
        '  dp[0][*] ← 0，dp[*][0] ← 0               // 空前缀与任何串的 LCS 长度为 0',
        '  for i ← 1 to n do',
        '    for j ← 1 to m do',
        '      if a[i] = b[j] then dp[i][j] ← dp[i-1][j-1] + 1  // 相等：纳入',
        '      else dp[i][j] ← max(dp[i-1][j], dp[i][j-1])      // 不等：跳过一个',
        '  从 dp[n][m] 回溯：相等走对角（收集字符），否则走向值不减的邻居',
        '  return dp[n][m] 与回溯得到的公共子序列',
        'end procedure',
      ],
    },
    defaultInput: { type: 'dp', kind: 'lcs', a: 'abcbdab', b: 'bdcaba' },
    validate: validateDPInput('lcs'),
    run: (input) => {
      const dp = input as DPInput;
      if (dp.kind !== 'lcs') throw new Error('lcs 条目收到非 LCS 输入');
      return lcsGen(dp.a, dp.b);
    },
  },
  {
    meta: {
      id: 'edit-distance',
      name: '编辑距离',
      enName: 'Edit Distance (Levenshtein)',
      category: 'dp',
      purpose: '求把一个字符串变成另一个的最少操作数（插入/删除/替换一次各计 1 步）：拼写检查、DNA 序列比对、模糊搜索的基础。',
      coreIdea:
        'dp[i][j] = a 前 i 个字符变成 b 前 j 个字符的最少操作数。字符相等：免费继承左上角；不等：1 + min(替换=对角, 删除=上, 插入=左)。填完表从右下角回溯，每步还原「保留/替换/删除/插入」的具体操作。',
      timeComplexity: 'O(n × m)',
      spaceComplexity: 'O(n × m)',
      pseudocode: [
        'procedure editDist(a, b)',
        '  dp[i][0] ← i，dp[0][j] ← j              // 与空串互转：全是删除/插入',
        '  for i ← 1 to n do',
        '    for j ← 1 to m do',
        '      if a[i] = b[j] then dp[i][j] ← dp[i-1][j-1]       // 已相同：免费',
        '      else dp[i][j] ← 1 + min(替换=对角, 删除=上, 插入=左)',
        '  从 dp[n][m] 回溯：对角(保留/替换)、上=删除、左=插入',
        '  return dp[n][m] 与编辑脚本',
        'end procedure',
      ],
    },
    defaultInput: { type: 'dp', kind: 'edit-distance', a: 'kitten', b: 'sitting' },
    validate: validateDPInput('edit-distance'),
    run: (input) => {
      const dp = input as DPInput;
      if (dp.kind !== 'edit-distance') throw new Error('edit-distance 条目收到非编辑距离输入');
      return editDistanceGen(dp.a, dp.b);
    },
  },
];

export default entries;
