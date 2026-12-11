/**
 * 并查集分类注册条目：Union-Find（按大小合并 + 路径压缩）。
 */
import type { AlgorithmEntry, AlgorithmInput, UnionFindInput, UnionFindOp } from '../../registry';
import { unionFindGen } from './unionFind';

export function validateUnionFindInput(input: AlgorithmInput): string | null {
  if (input.type !== 'unionfind') return '输入类型错误';
  if (!Number.isInteger(input.n) || input.n < 2 || input.n > 8) return '元素个数必须在 2–8 之间';
  if (input.operations.length < 1 || input.operations.length > 6) return '操作数量必须在 1–6 之间';
  for (const op of input.operations) {
    if (!Number.isInteger(op.a) || op.a < 1 || op.a > input.n) return `元素 ${op.a} 超出范围（1–${input.n}）`;
    if (op.op === 'union' && (!Number.isInteger(op.b) || op.b < 1 || op.b > input.n)) {
      return `元素 ${op.b} 超出范围（1–${input.n}）`;
    }
  }
  return null;
}

/** 操作序列的紧凑文本（编辑器与挑战共用格式），如 "u:1,2 f:3" */
export function unionFindOpsText(ops: UnionFindOp[]): string {
  return ops.map((o) => (o.op === 'union' ? `u:${o.a},${o.b}` : `f:${o.a}`)).join(' ');
}

const entry: AlgorithmEntry = {
  meta: {
    id: 'union-find',
    name: '并查集',
    enName: 'Union-Find (Disjoint Set)',
    category: 'disjoint',
    purpose: '维护「哪些元素属于同一组」并支持快速合并与查询：连通性判断、Kruskal 最小生成树、朋友圈/网络分组的通用工具。',
    coreIdea:
      '每个集合是一棵树，用 parent 数组记录父指针，根即集合代表元。find(x) 沿父链上行到根即知分组；union 把小树的根挂到大树根下（按大小合并，树高 O(log n)）。find 顺带做路径压缩——沿途节点直接挂到根，树越来越扁，单次操作均摊接近 O(1)。',
    timeComplexity: '均摊 O(α(n))（近似 O(1)）；最坏单次 O(log n)',
    spaceComplexity: 'O(n)',
    pseudocode: [
      'procedure find(x)            // 找代表元（根）',
      '  while x ≠ parent[x] do x ← parent[x]',
      '  return x',
      'procedure compress(path, r)  // 路径压缩：沿途节点直接挂根',
      '  for v ∈ path 且 parent[v] ≠ r do parent[v] ← r',
      'procedure union(a, b)        // 按大小合并',
      '  ra ← find(a)；rb ← find(b)',
      '  if ra = rb then return     // 已同根：再连会成环',
      '  小树根挂到大树根下（size[root] 累加）',
    ],
  },
  defaultInput: {
    type: 'unionfind',
    n: 6,
    operations: [
      { op: 'union', a: 1, b: 2 },
      { op: 'union', a: 3, b: 4 },
      { op: 'union', a: 2, b: 4 },
      { op: 'find', a: 3 },
    ],
  },
  validate: validateUnionFindInput,
  run: (input) => {
    // validate 已保证 type === 'unionfind'；错配输入不可达，真到达时显式报错
    if (input.type !== 'unionfind') throw new Error('union-find 条目收到非并查集输入');
    return unionFindGen(input as UnionFindInput);
  },
};

export default [entry];
