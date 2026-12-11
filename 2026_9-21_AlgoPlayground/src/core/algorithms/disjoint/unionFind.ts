/**
 * 并查集（Union-Find / Disjoint Set Union）：
 * find 沿父链上行找代表元 + 路径压缩（沿途节点直接挂到根）；
 * union 按大小合并（小树根挂到大树根下）。森林用 TreeFrame 快照渲染。
 */
import type { UnionFindInput } from '../../registry';
import type { ElementState, TreeFrame, TreeNodeView, TreeEdgeView } from '../../step/frame';
import type { VizStep } from '../../step/step';
import type { StepSemantic } from '../../step/semantic';

/** 并查集伪代码：
 * 0  procedure find(x)            // 找代表元（根）
 * 1    while x ≠ parent[x] do x ← parent[x]
 * 2    return x
 * 3  procedure compress(path, r)  // 路径压缩：沿途节点直接挂根
 * 4    for v ∈ path 且 parent[v] ≠ r do parent[v] ← r
 * 5  procedure union(a, b)        // 按大小合并
 * 6    ra ← find(a)；rb ← find(b)
 * 7    if ra = rb then return     // 已同根：再连会成环
 * 8    小树根挂到大树根下（size[root] 累加）
 */

export class UnionFindRef {
  readonly parent: number[] = [];
  readonly size: number[] = [];
  constructor(n: number) {
    for (let i = 0; i <= n; i++) {
      this.parent[i] = i;
      this.size[i] = 1;
    }
  }
  root(x: number): number {
    while (this.parent[x] !== x) x = this.parent[x];
    return x;
  }
  connected(a: number, b: number): boolean {
    return this.root(a) === this.root(b);
  }
  /** 合并两棵树（小挂大），返回是否真的合并 */
  unite(a: number, b: number): boolean {
    return this.uniteByRoot(this.root(a), this.root(b));
  }
  /** 已知两根时直接按大小合并（Kruskal 复用：find 之后避免二次上行）；平局时 ra 挂 rb（与生成器口径一致） */
  uniteByRoot(ra: number, rb: number): boolean {
    if (ra === rb) return false;
    if (this.size[ra]! <= this.size[rb]!) {
      this.parent[ra] = rb;
      this.size[rb]! += this.size[ra]!;
    } else {
      this.parent[rb] = ra;
      this.size[ra]! += this.size[rb]!;
    }
    return true;
  }
}

export function* unionFindGen(input: UnionFindInput): Generator<VizStep, void, void> {
  const n = input.n;
  const parent = Array.from({ length: n + 1 }, (_, i) => i);
  const size = Array.from({ length: n + 1 }, () => 1);
  const counters = { finds: 0, hops: 0, unions: 0 };

  /** 当前每个元素的深度（根为 0），用于森林布局的 y 坐标 */
  const depthOf = (x: number): number => {
    let d = 0;
    let cur = x;
    while (parent[cur] !== cur) {
      cur = parent[cur]!;
      d++;
    }
    return d;
  };

  const snapshot = (
    opts: {
      states?: Record<number, ElementState>;
      edgeStates?: Record<number, ElementState>;
      message: string;
      lines: number[];
      semantic?: StepSemantic;
    },
  ): VizStep => {
    const nodes: TreeNodeView[] = [];
    for (let x = 1; x <= n; x++) {
      nodes.push({
        id: x,
        value: x,
        x: (x - 0.5) / n,
        y: Math.min(0.85, 0.12 + depthOf(x) * 0.22),
        state: opts.states?.[x] ?? 'normal',
      });
    }
    const edges: TreeEdgeView[] = [];
    for (let x = 1; x <= n; x++) {
      if (parent[x] === x) continue;
      edges.push({ from: x, to: parent[x]!, state: opts.edgeStates?.[x] ?? 'normal' });
    }
    const frame: TreeFrame = { kind: 'tree', nodes, edges, highlight: [], output: [], message: opts.message };
    return {
      frame,
      description: opts.message,
      pseudocodeLines: opts.lines,
      counters: { ...counters },
      ...(opts.semantic ? { semantic: opts.semantic } : {}),
    };
  };

  const groupsText = (): string => {
    const groups = new Map<number, number[]>();
    for (let x = 1; x <= n; x++) {
      let cur = x;
      while (parent[cur] !== cur) cur = parent[cur]!;
      const list = groups.get(cur) ?? [];
      list.push(x);
      groups.set(cur, list);
    }
    return [...groups.values()].map((g) => `{${g.sort((a, b) => a - b).join(',')}}`).join('  ');
  };

  yield snapshot({ message: `初始：${n} 个元素各自成单元素集合 ${groupsText()}（parent[x] = x，自己就是根）`, lines: [0] });

  /** find + 路径压缩的逐步演示，返回根（作为生成器的 return 值） */
  function* findWithCompression(x: number, purpose: string): Generator<VizStep, number, void> {
    counters.finds++;
    const path: number[] = [];
    let cur = x;
    yield snapshot({
      states: { [cur]: 'active' },
      message: `find(${x})：从元素 ${x} 出发沿 parent 上行找代表元（${purpose}）`,
      lines: [0, 1],
    });
    while (parent[cur] !== cur) {
      const next = parent[cur]!;
      counters.hops++;
      path.push(cur);
      yield snapshot({
        states: { [cur]: 'active', [next]: 'special' },
        message: `${cur} 不是根（parent[${cur}] = ${next}），上行到 ${next}`,
        lines: [1],
        semantic: { type: 'uf-find-step', from: cur, to: next },
      });
      cur = next;
    }
    yield snapshot({
      states: { [cur]: 'success' },
      message: `到达根 ${cur}：find(${x}) = ${cur}，它就是这一集合的代表元`,
      lines: [2],
      semantic: { type: 'uf-root', element: x, root: cur, depth: path.length },
    });
    // 路径压缩：沿途节点（不含根）直接挂到根
    if (path.length > 0) {
      yield snapshot({
        states: { [cur]: 'success' },
        message: `路径压缩：把 find 走过的节点 ${path.join('、')} 全部直接挂到根 ${cur} 下，下次 find 一步到位`,
        lines: [3, 4],
      });
      for (const v of path) {
        if (parent[v] === cur) continue;
        const old = parent[v]!;
        parent[v] = cur;
        yield snapshot({
          states: { [v]: 'active', [cur]: 'success' },
          message: `压缩：parent[${v}] ${old} → ${cur}（树更扁，任何 find 至多几步）`,
          lines: [4],
          semantic: { type: 'uf-compress', element: v, oldParent: old, root: cur },
        });
      }
    }
    return cur;
  }

  for (const op of input.operations) {
    if (op.op === 'find') {
      const r = yield* findWithCompression(op.a, '查询');
      yield snapshot({
        states: { [op.a]: 'success', [r]: 'success' },
        message: `find(${op.a}) = ${r}：元素 ${op.a} 属于以 ${r} 为代表的集合 ${groupsText()}`,
        lines: [2],
      });
    } else {
      yield snapshot({
        states: { [op.a]: 'active', [op.b]: 'active' },
        message: `union(${op.a}, ${op.b})：分别找到两边的根，再把两棵树合并`,
        lines: [5, 6],
      });
      const ra = yield* findWithCompression(op.a, `union(${op.a},${op.b}) 左侧`);
      const rb = yield* findWithCompression(op.b, `union(${op.a},${op.b}) 右侧`);
      if (ra === rb) {
        yield snapshot({
          states: { [ra]: 'danger' },
          message: `两边根相同（都是 ${ra}）：${op.a} 与 ${op.b} 已在同一集合，union 无事发生（再连边会成环——Kruskal 据此弃边）`,
          lines: [7],
        });
      } else {
        const childRoot = size[ra]! <= size[rb]! ? ra : rb;
        const rootKeep = childRoot === ra ? rb : ra;
        const childSize = size[childRoot]!;
        const parentSize = size[rootKeep]!;
        parent[childRoot] = rootKeep;
        size[rootKeep]! += size[childRoot]!;
        counters.unions++;
        yield snapshot({
          states: { [rootKeep]: 'success' },
          message: `按大小合并：小树（根 ${childRoot}，${childSize} 个元素）挂到大树（根 ${rootKeep}，${parentSize} 个元素）下——树高始终保持 O(log n)。当前集合：${groupsText()}`,
          lines: [8],
          semantic: { type: 'uf-union', childRoot, parentRoot: rootKeep, childSize, parentSize },
        });
      }
    }
  }

  yield snapshot({ message: `操作序列完成。最终 ${n} 个元素分成这些集合：${groupsText()}`, lines: [5] });
}
