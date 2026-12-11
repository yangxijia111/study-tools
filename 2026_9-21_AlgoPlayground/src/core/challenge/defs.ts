/**
 * 首批 12 个挑战定义（docs/CHALLENGE_SPEC.md §3，P12 由 7 扩展）。
 * 全部复用现有 Generator 提取期望序列：排序取「可交互步」（比较/交换），
 * 结构类拼接多次单操作运行，树/图取「被访问节点」。
 * P11 起 extractAction 优先读 VizStep.semantic（semantic → ChallengeAction），
 * frame-diff 仅作兼容回退；期望序列永远来自真实 Generator。
 */
import type { AlgorithmInput } from './deps';
import type { ChallengeAction, ChallengeDef } from './types';
import type { VizStep } from './types';
import { collectSteps } from '../step/step';
import { getAlgorithm } from '../registry';
import { bfsDefaultInput } from './bfsPreset';
import { defaultGraph, defaultPrimGraph, defaultTopoGraph } from '../algorithms/graph/presets';

const run = (algoId: string, input: AlgorithmInput): VizStep[] => {
  const entry = getAlgorithm(algoId);
  if (!entry) throw new Error(`算法不存在：${algoId}`);
  return collectSteps(entry.run(input));
};

/** 数组帧：比较/交换动作提取（冒泡与选择共用；semantic-first） */
function extractSortAction(cur: VizStep): ChallengeAction | null {
  // semantic-only：无 semantic 的步骤（init/transition/完成）一律不提取，
  // 避免「高亮步(semantic) + 完成步(frame-diff)」重复计入同一操作
  const s = cur.semantic;
  if (!s) return null;
  if (s.type === 'swap') return { kind: 'swap', indices: [s.indices[0], s.indices[1]] };
  if (s.type === 'compare' && s.indices.length === 2) return { kind: 'compare', indices: [s.indices[0]!, s.indices[1]!] };
  return null;
}

export const CHALLENGE_DEFS: ChallengeDef[] = [
  {
    id: 'bubble-pass',
    algorithmId: 'bubble-sort',
    title: '冒泡一轮',
    goal: '对数组 [5, 2, 4, 1] 完成一轮完整的冒泡扫描：从左到右依次比较相邻元素，逆序就交换。',
    ui: 'sort',
    buildSteps: () => run('bubble-sort', { type: 'sort', array: [5, 2, 4, 1] }),
    extractAction: extractSortAction,
    takeActions: 6, // [5,2,4,1] 第一轮：3 次比较 + 3 次交换
  },
  {
    id: 'selection-round',
    algorithmId: 'selection-sort',
    title: '选择一轮',
    goal: '对数组 [7, 3, 5, 2] 完成选择排序的第一轮：在未排序区中找出最小值 2，换到队首。',
    ui: 'sort',
    buildSteps: () => run('selection-sort', { type: 'sort', array: [7, 3, 5, 2] }),
    extractAction: extractSortAction,
    takeActions: 4, // 比较(0,1) 比较(1,2) 比较(1,3) 交换(0,3)
  },
  {
    id: 'quick-partition',
    algorithmId: 'quick-sort',
    title: '快排分区一轮',
    goal: '对数组 [5, 3, 8, 1, 9, 2] 完成第一轮分区（pivot 取末元素 2）：按顺序点击每次比较，逆序搬运（交换）发生时也要点。',
    ui: 'sort',
    buildSteps: () => run('quick-sort', { type: 'sort', array: [5, 3, 8, 1, 9, 2] }),
    extractAction: extractSortAction,
    takeActions: 7, // 5 次比较（quick-scan）+ 2 次交换（搬运 0,3 与 pivot 落位 1,5）
  },
  {
    id: 'binary-search',
    algorithmId: 'binary-search',
    title: '二分定位',
    goal: '在有序数组 [1, 3, 5, 7, 9, 11] 中查找 9：每轮点击你认为的中点元素，看算法如何收缩区间。',
    ui: 'pick-array',
    buildSteps: () => run('binary-search', { type: 'search', variant: 'binary', array: [1, 3, 5, 7, 9, 11], target: 9 }),
    extractAction: (cur) => {
      const s = cur.semantic;
      if (!s || s.type !== 'compare' || s.purpose !== 'binary-mid') return null;
      const f = cur.frame;
      if (f.kind !== 'array') return null;
      const mid = f.pointers.mid;
      if (s.indices[0] === mid) return { kind: 'pick', value: String(s.values[0]) };
      return null;
    },
  },
  {
    id: 'stack-ops',
    algorithmId: 'stack',
    title: '栈操作序列',
    goal: '空栈出发，依次完成：push x、push y、pop。注意栈只能在顶部操作（LIFO）。',
    ui: 'structure',
    opButtons: [
      { kind: 'op', op: 'push', value: 'x' },
      { kind: 'op', op: 'push', value: 'y' },
      { kind: 'op', op: 'pop' },
    ],
    buildSteps: () => [
      ...run('stack', { type: 'linear', structure: 'stack', initial: [], operation: { op: 'push', value: 'x' } }),
      ...run('stack', { type: 'linear', structure: 'stack', initial: ['x'], operation: { op: 'push', value: 'y' } }),
      ...run('stack', { type: 'linear', structure: 'stack', initial: ['x', 'y'], operation: { op: 'pop' } }),
    ],
    extractAction: (cur) => {
      const s = cur.semantic;
      if (!s) return null;
      if (s.type === 'push' && !s.rejected) return { kind: 'op', op: 'push', value: s.value };
      if (s.type === 'pop' && !s.rejected && s.value !== null) return { kind: 'op', op: 'pop' };
      return null;
    },
  },
  {
    id: 'queue-ops',
    algorithmId: 'queue',
    title: '队列操作序列',
    goal: '空队列出发，依次完成：enqueue p、enqueue q、dequeue。注意队列从队尾进、队头出（FIFO）。',
    ui: 'structure',
    opButtons: [
      { kind: 'op', op: 'enqueue', value: 'p' },
      { kind: 'op', op: 'enqueue', value: 'q' },
      { kind: 'op', op: 'dequeue' },
    ],
    buildSteps: () => [
      ...run('queue', { type: 'linear', structure: 'queue', initial: [], operation: { op: 'enqueue', value: 'p' } }),
      ...run('queue', { type: 'linear', structure: 'queue', initial: ['p'], operation: { op: 'enqueue', value: 'q' } }),
      ...run('queue', { type: 'linear', structure: 'queue', initial: ['p', 'q'], operation: { op: 'dequeue' } }),
    ],
    extractAction: (cur) => {
      const s = cur.semantic;
      if (!s) return null;
      if (s.type === 'enqueue' && !s.rejected) return { kind: 'op', op: 'enqueue', value: s.value };
      if (s.type === 'dequeue' && !s.rejected && s.value !== null) return { kind: 'op', op: 'dequeue' };
      return null;
    },
  },
  {
    id: 'bst-search',
    algorithmId: 'bst-operations',
    title: 'BST 查找',
    goal: '在 BST 中查找 6：从根节点开始，点击「算法将走到」的节点，体会小往左、大往右。',
    ui: 'tree',
    buildSteps: () => run('bst-operations', { type: 'bst', startTree: [8, 3, 10, 1, 6, 14], operation: { op: 'search', value: 6 } }),
    extractAction: (cur) => {
      const s = cur.semantic;
      if (!s || s.type !== 'tree-descend') return null;
      return { kind: 'pick', value: String(s.nodeValue) };
    },
  },
  {
    id: 'bfs-order',
    algorithmId: 'bfs',
    title: 'BFS 访问顺序',
    goal: '从 A 出发对图做广度优先搜索：按 BFS 的访问顺序依次点击节点（邻居按字母序入队）。',
    ui: 'graph',
    buildSteps: () => run('bfs', bfsDefaultInput()),
    extractAction: (cur) => {
      const s = cur.semantic;
      if (!s || s.type !== 'visit-node') return null;
      return { kind: 'pick', value: s.nodeId };
    },
  },
  {
    id: 'dfs-order',
    algorithmId: 'dfs',
    title: 'DFS 访问顺序',
    goal: '从 A 出发对同一张图做深度优先搜索：按 DFS 的访问顺序依次点击节点（沿一条路走到底再回头，邻居按字母序）。',
    ui: 'graph',
    buildSteps: () => run('dfs', { type: 'graph', algorithm: 'dfs', graph: defaultGraph(), start: 'A', end: null }),
    extractAction: (cur) => {
      const s = cur.semantic;
      if (!s || s.type !== 'visit-node' || s.algorithm !== 'dfs') return null;
      return { kind: 'pick', value: s.nodeId };
    },
  },
  {
    id: 'topo-order',
    algorithmId: 'topo-sort',
    title: '拓扑排序顺序',
    goal: '对课程先修图做拓扑排序：只有「当前入度为 0」的节点才能输出。按算法的输出顺序依次点击节点（同时归零按字母序）。',
    ui: 'graph',
    buildSteps: () => run('topo-sort', { type: 'graph', algorithm: 'topo-sort', graph: defaultTopoGraph(), start: null, end: null }),
    extractAction: (cur) => {
      const s = cur.semantic;
      if (!s || s.type !== 'visit-node' || s.algorithm !== 'topo-sort') return null;
      return { kind: 'pick', value: s.nodeId };
    },
  },
  {
    id: 'prim-tree',
    algorithmId: 'prim',
    title: 'Prim 生长顺序',
    goal: '从 A 开始运行 Prim：每轮割边（树→非树）中权重最小的一条把新节点连入树。按节点连入树的顺序依次点击。',
    ui: 'graph',
    buildSteps: () => run('prim', { type: 'graph', algorithm: 'prim', graph: defaultPrimGraph(), start: 'A', end: null }),
    extractAction: (cur) => {
      const s = cur.semantic;
      if (!s || s.type !== 'mst-accept') return null;
      return { kind: 'pick', value: s.nodeId };
    },
  },
  {
    id: 'dijkstra-finalize',
    algorithmId: 'dijkstra',
    title: 'Dijkstra 定型顺序',
    goal: '从 A 运行 Dijkstra：每轮把「未确定集中距离最小」的节点定型。按定型顺序依次点击节点（同距按字母序）。',
    ui: 'graph',
    buildSteps: () => run('dijkstra', { type: 'graph', algorithm: 'dijkstra', graph: defaultGraph(), start: 'A', end: null }),
    extractAction: (cur) => {
      const s = cur.semantic;
      if (!s || s.type !== 'graph-finalize') return null;
      return { kind: 'pick', value: s.nodeId };
    },
  },
  {
    id: 'hash-ops',
    algorithmId: 'hash-table',
    title: '哈希表操作序列',
    goal: "8 桶哈希表（h = 字符码和 mod 8）依次执行：插入 cat、插入 act（与 cat 冲突！）、查找 act。注意先定位桶，再沿链操作。",
    ui: 'hash',
    opButtons: [
      { kind: 'op', op: 'insert', value: 'cat' },
      { kind: 'op', op: 'insert', value: 'act' },
      { kind: 'op', op: 'search', value: 'act' },
    ],
    buildSteps: () => [
      ...run('hash-table', { type: 'hash', buckets: 8, initial: [], operation: { op: 'insert', key: 'cat' } }),
      ...run('hash-table', { type: 'hash', buckets: 8, initial: ['cat'], operation: { op: 'insert', key: 'act' } }),
      ...run('hash-table', { type: 'hash', buckets: 8, initial: ['cat', 'act'], operation: { op: 'search', key: 'act' } }),
    ],
    extractAction: (cur) => {
      const s = cur.semantic;
      if (!s) return null;
      if (s.type === 'hash-insert') return { kind: 'op', op: 'insert', value: s.key };
      if (s.type === 'hash-found') return { kind: 'op', op: 'search', value: s.key };
      return null;
    },
  },
  {
    id: 'heap-siftup',
    algorithmId: 'heap-pq',
    title: '入堆上滤',
    goal: '对大顶堆 [9, 5, 7, 1] 插入 8：新值先落堆尾，再按「与父比较、子大则交换」一路上滤。点击每一步的比较与交换（比较对与父子无关顺序）。',
    ui: 'heap',
    buildSteps: () => run('heap-pq', { type: 'heap', initial: [9, 5, 7, 1], operation: { op: 'insert', value: 8 } }),
    extractAction: (cur) => {
      const s = cur.semantic;
      // 只取插入阶段（sift-up）的动作；建堆阶段（sift-down）的帧也带 heap-compare/swap，须过滤
      if (!s || (s.type !== 'heap-compare' && s.type !== 'heap-swap')) return null;
      if (s.phase !== 'sift-up') return null;
      if (s.type === 'heap-compare') return { kind: 'compare', indices: [s.parent, s.child] };
      return { kind: 'swap', indices: [s.parent, s.child] };
    },
  },
  {
    id: 'uf-roots',
    algorithmId: 'union-find',
    title: '并查集代表元',
    goal: '6 个元素（1–6）各自成集，依次执行 union(1,3)、union(4,2)、union(3,4)：每次合并后点击「继续作为代表元（根）的那个元素」（小树根挂到大树根下，同大小时后者的根保留）。',
    ui: 'tree',
    buildSteps: () =>
      run('union-find', {
        type: 'unionfind',
        n: 6,
        operations: [
          { op: 'union', a: 1, b: 3 },
          { op: 'union', a: 4, b: 2 },
          { op: 'union', a: 3, b: 4 },
        ],
      }),
    extractAction: (cur) => {
      const s = cur.semantic;
      if (!s || s.type !== 'uf-union') return null;
      return { kind: 'pick', value: String(s.parentRoot) };
    },
  },
];

export function getChallengeDef(id: string): ChallengeDef | undefined {
  return CHALLENGE_DEFS.find((d) => d.id === id);
}
