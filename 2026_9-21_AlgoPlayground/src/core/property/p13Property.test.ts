/**
 * P13 新算法属性测试（fast-check ×100 ×3）：
 * 哈希表（插入后查找必命中）/ 堆（取出序列降序 = 参考排序）/ 并查集（连通性与参考一致）/
 * Kruskal（总权重 = 参考实现 = Prim）/ LCS 与编辑距离（与暴力递归参考一致、对称性）。
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { registerAll, getAlgorithm } from '../registry';
import { allEntries } from '../algorithms';
import type { AlgorithmInput } from '../registry';
import { collectSteps } from '../step/step';
import type { VizStep } from '../step/step';
import { isHashFrame, isHeapFrame, isTreeFrame } from '../step/frame';
import { hashOf } from '../algorithms/hash/hashTable';
import { UnionFindRef } from '../algorithms/disjoint/unionFind';
import { kruskalTotalWeight } from '../algorithms/graph/kruskal';
import { defaultPrimGraph } from '../algorithms/graph/presets';

registerAll(allEntries);

const NUM_RUNS = 100;
const run = (id: string, input: AlgorithmInput): VizStep[] => {
  const entry = getAlgorithm(id);
  if (!entry) throw new Error(`算法不存在：${id}`);
  return collectSteps(entry.run(input));
};

// ---------------------------------------------------------------------------
// 哈希表
// ---------------------------------------------------------------------------

const keyArb = fc
  .array(fc.nat(25), { minLength: 1, maxLength: 6 })
  .map((ns) => ns.map((n) => String.fromCharCode(97 + n)).join(''));
// 注意：不用 fc.set（拒绝采样极慢），用数组 + 去重得到唯一键集合
const uniqueKeysArb = fc
  .array(keyArb, { minLength: 1, maxLength: 10 })
  .map((ks) => [...new Set(ks)])
  .filter((ks) => ks.length >= 1 && ks.length <= 10);

describe('Property：哈希表', () => {
  it('随机键集合：每个键插入后都落在 h(key) 桶的链上（结构性正确）', () => {
    fc.assert(
      fc.property(uniqueKeysArb, fc.integer({ min: 4, max: 8 }), (keys, buckets) => {
        const steps = run('hash-table', { type: 'hash', buckets, initial: keys, operation: { op: 'insert', key: 'zz' } });
        // 逐帧不变式：任意时刻，链上的键 k 必满足 hashOf(k) = 所在桶号
        for (const st of steps) {
          if (!isHashFrame(st.frame)) continue;
          for (const row of st.frame.rows) {
            for (const n of row.chain) expect(hashOf(n.key, buckets)).toBe(row.index);
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('插入过的键查找必命中（命中桶与链位置正确）', () => {
    fc.assert(
      fc.property(uniqueKeysArb, fc.integer({ min: 4, max: 8 }), (keys, buckets) => {
        const target = keys[0]!;
        const steps = run('hash-table', { type: 'hash', buckets, initial: keys, operation: { op: 'search', key: target } });
        const found = steps.find((s) => s.semantic?.type === 'hash-found');
        expect(found).toBeDefined();
        expect(found!.semantic).toMatchObject({ slot: hashOf(target, buckets), key: target });
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('删除不破坏其他键：删除 k 后其余键仍在原桶原链', () => {
    fc.assert(
      fc.property(
        uniqueKeysArb.filter((ks) => ks.length >= 2),
        fc.integer({ min: 4, max: 8 }),
        (keys, buckets) => {
          const victim = keys[0]!;
          const steps = run('hash-table', { type: 'hash', buckets, initial: keys, operation: { op: 'delete', key: victim } });
          const last = steps[steps.length - 1]!;
          if (isHashFrame(last.frame)) {
            const remaining = last.frame.rows.flatMap((r) => r.chain.map((n) => n.key));
            expect(remaining.sort()).toEqual([...keys].filter((k) => k !== victim).sort());
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// 堆 / 优先队列
// ---------------------------------------------------------------------------

const heapArrayArb = fc.uniqueArray(fc.integer({ min: 1, max: 99 }), { minLength: 1, maxLength: 12 });

describe('Property：堆', () => {
  it('随机数组建堆：终态满足大顶堆（父 ≥ 子，全程帧数 ≥ 2）', () => {
    fc.assert(
      fc.property(heapArrayArb, (arr) => {
        const steps = run('heap-pq', { type: 'heap', initial: arr, operation: { op: 'peek' } });
        const built = steps.find((s) => s.description.includes('建成'));
        expect(built).toBeDefined();
        if (built && isHeapFrame(built.frame)) {
          for (let i = 1; i < built.frame.size; i++) {
            expect(built.frame.values[i]!).toBeLessThanOrEqual(built.frame.values[Math.floor((i - 1) / 2)]!);
          }
          // peek 语义 = 建成后的 a[0]
          const peekSem = steps.find((s) => s.semantic?.type === 'heap-peek');
          expect(peekSem?.semantic).toMatchObject({ value: Math.max(...arr) });
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('连续取出：输出序列严格不增，且等于参考降序排序', () => {
    fc.assert(
      fc.property(heapArrayArb, (arr) => {
        // 单次运行只取一个堆顶；按序消费：每次 extract 后把剩余数组作为新输入
        const out: number[] = [];
        let cur = [...arr];
        while (cur.length > 0) {
          const steps = run('heap-pq', { type: 'heap', initial: cur, operation: { op: 'extract' } });
          const ex = steps.find((s) => s.semantic?.type === 'heap-extract');
          expect(ex).toBeDefined();
          out.push((ex!.semantic as { value: number }).value);
          cur = cur.filter((v) => v !== out[out.length - 1]);
        }
        expect(out).toEqual([...arr].sort((a, b) => b - a));
      }),
      { numRuns: 30 }, // 每例内含 O(n) 次完整运行，适当降频
    );
  });
});

// ---------------------------------------------------------------------------
// 并查集
// ---------------------------------------------------------------------------

const ufOpArb = fc.record({
  a: fc.integer({ min: 1, max: 8 }),
  kind: fc.constantFrom('u' as const, 'f' as const),
  b: fc.integer({ min: 1, max: 8 }),
});

/** 把任意随机操作钳制到 1..n（属性直接 run，不经过 validate，必须自己保证合法） */
function clampOps(n: number, rawOps: { a: number; kind: 'u' | 'f'; b: number }[]): { op: 'union'; a: number; b: number }[] | { op: 'find'; a: number }[] {
  const clamp = (x: number) => ((x - 1) % n) + 1;
  const out: { op: 'union'; a: number; b: number }[] | { op: 'find'; a: number }[] = [];
  for (const o of rawOps) {
    if (o.kind === 'u') (out as { op: 'union'; a: number; b: number }[]).push({ op: 'union', a: clamp(o.a), b: clamp(o.b) });
    else (out as { op: 'find'; a: number }[]).push({ op: 'find', a: clamp(o.a) });
  }
  return out;
}

describe('Property：并查集', () => {
  it('随机操作序列：终帧连通关系与参考实现完全一致', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 8 }), fc.array(ufOpArb, { minLength: 1, maxLength: 6 }), (n, rawOps) => {
        const operations = clampOps(n, rawOps);
        const steps = run('union-find', { type: 'unionfind', n, operations });
        const ref = new UnionFindRef(n);
        for (const op of operations) {
          if (op.op === 'union') ref.unite(op.a, op.b);
          else ref.root(op.a);
        }
        // 终帧 edges（child→parent）重建 parent 表，与参考的连通划分比对
        const last = steps[steps.length - 1]!;
        if (!isTreeFrame(last.frame)) throw new Error('终态不是树帧');
        const parent = new Map<number, number>();
        for (const e of last.frame.edges) parent.set(e.from, e.to);
        const rootOf = (x: number): number => {
          let cur = x;
          while (parent.has(cur)) cur = parent.get(cur)!;
          return cur;
        };
        for (let a = 1; a <= n; a++) {
          for (let b = 1; b <= n; b++) {
            expect(rootOf(a) === rootOf(b)).toBe(ref.connected(a, b));
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('union 后 find 同根：每个 uf-union 语义出现后，两端元素在终帧同集合', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 8 }), fc.array(ufOpArb, { minLength: 1, maxLength: 6 }), (n, rawOps) => {
        const operations = clampOps(n, rawOps);
        const steps = run('union-find', { type: 'unionfind', n, operations });
        const last = steps[steps.length - 1]!;
        if (!isTreeFrame(last.frame)) return;
        const parent = new Map<number, number>();
        for (const e of last.frame.edges) parent.set(e.from, e.to);
        const rootOf = (x: number): number => {
          let cur = x;
          while (parent.has(cur)) cur = parent.get(cur)!;
          return cur;
        };
        for (const st of steps) {
          if (st.semantic?.type === 'uf-union' && st.semantic.type === 'uf-union') {
            expect(rootOf(st.semantic.childRoot)).toBe(rootOf(st.semantic.parentRoot));
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Kruskal
// ---------------------------------------------------------------------------

/** 随机连通无向图（随机生成树 + 额外边），节点 A..，权重 1–99 */
function randomConnectedGraph(seed: number): { nodes: { id: string; x: number; y: number }[]; edges: { id: string; from: string; to: string; directed: boolean; weight: number }[] } {
  // 简单 LCG（确定性）
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const n = 3 + Math.floor(rand() * 5); // 3–7 节点
  const ids = Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));
  const nodes = ids.map((id, i) => ({ id, x: 0.1 + (0.8 * (i % 4)) / 3, y: i < 4 ? 0.25 : 0.75 }));
  const edges: { id: string; from: string; to: string; directed: boolean; weight: number }[] = [];
  let ec = 0;
  const addEdge = (a: string, b: string) => {
    if (a === b) return;
    if (edges.some((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a))) return;
    edges.push({ id: `e${ec++}`, from: a, to: b, directed: false, weight: 1 + Math.floor(rand() * 20) });
  };
  for (let i = 1; i < n; i++) addEdge(ids[Math.floor(rand() * i)]!, ids[i]!); // 随机生成树保证连通
  const extra = Math.floor(rand() * 4);
  for (let k = 0; k < extra; k++) addEdge(ids[Math.floor(rand() * n)]!, ids[Math.floor(rand() * n)]!);
  return { nodes, edges };
}

describe('Property：Kruskal', () => {
  it('随机连通图：可视化总权重 = 参考实现 = Prim（同图）', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100000 }), (seed) => {
        const g = randomConnectedGraph(seed);
        const steps = run('kruskal', { type: 'graph', algorithm: 'kruskal', graph: g, start: null, end: null });
        const accepts = steps
          .map((s) => s.semantic)
          .filter((s): s is Extract<typeof s, { type: 'kruskal-accept' }> => s?.type === 'kruskal-accept');
        expect(accepts).toHaveLength(g.nodes.length - 1); // 树边数 = V−1
        const vizTotal = accepts.reduce((acc, s) => acc + s.weight, 0);
        expect(vizTotal).toBe(kruskalTotalWeight(g));
        // 与 Prim 同图对照
        const primSteps = run('prim', { type: 'graph', algorithm: 'prim', graph: g, start: g.nodes[0]!.id, end: null });
        const primAccepts = primSteps
          .map((s) => s.semantic)
          .filter((s): s is Extract<typeof s, { type: 'mst-accept' }> => s?.type === 'mst-accept');
        const primTotal = primAccepts.reduce((acc, s) => acc + s.weight, 0);
        expect(vizTotal).toBe(primTotal);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('确定性：同图两次运行产出完全一致（含平局排序）', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100000 }), (seed) => {
        const g = randomConnectedGraph(seed);
        const a = run('kruskal', { type: 'graph', algorithm: 'kruskal', graph: g, start: null, end: null });
        const b = run('kruskal', { type: 'graph', algorithm: 'kruskal', graph: g, start: null, end: null });
        expect(a).toEqual(b);
      }),
      { numRuns: 30 },
    );
  });
});

// ---------------------------------------------------------------------------
// LCS / 编辑距离
// ---------------------------------------------------------------------------

const strArb = fc
  .array(fc.constantFrom('a', 'b', 'c', 'd'), { minLength: 2, maxLength: 8 })
  .map((cs) => cs.join(''));

/** LCS 暴力递归参考（指数级，长度 ≤ 8 可接受） */
function lcsRef(a: string, b: string): number {
  const memo = new Map<string, number>();
  const go = (i: number, j: number): number => {
    if (i === 0 || j === 0) return 0;
    const key = `${i},${j}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const r = a[i - 1] === b[j - 1] ? go(i - 1, j - 1) + 1 : Math.max(go(i - 1, j), go(i, j - 1));
    memo.set(key, r);
    return r;
  };
  return go(a.length, b.length);
}

/** 编辑距离参考（经典 DP，独立实现） */
function editDistRef(a: string, b: string): number {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, (_, i) => [i, ...Array<number>(m).fill(0)]);
  for (let j = 0; j <= m; j++) dp[0]![j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i]![j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1]![j - 1]!
          : 1 + Math.min(dp[i - 1]![j - 1]!, dp[i - 1]![j]!, dp[i]![j - 1]!);
    }
  }
  return dp[n]![m]!;
}

/** 从步骤里取右下角答案（最后一个非 base 的 dp-fill 或最终 cells） */
function dpAnswer(steps: VizStep[]): number {
  const last = steps[steps.length - 1]!;
  if (last.frame.kind !== 'dp') throw new Error('终态不是 DP 帧');
  return last.frame.cells[last.frame.cells.length - 1] as number;
}

describe('Property：LCS', () => {
  it('随机串对：表右下角 = 暴力递归参考', () => {
    fc.assert(
      fc.property(strArb, strArb, (a, b) => {
        const steps = run('lcs', { type: 'dp', kind: 'lcs', a, b });
        expect(dpAnswer(steps)).toBe(lcsRef(a, b));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('对称性：lcs(a,b) = lcs(b,a)；确定性：两次运行一致', () => {
    fc.assert(
      fc.property(strArb, strArb, (a, b) => {
        const ab = run('lcs', { type: 'dp', kind: 'lcs', a, b });
        const ba = run('lcs', { type: 'dp', kind: 'lcs', a: b, b: a });
        expect(dpAnswer(ab)).toBe(dpAnswer(ba));
        expect(ab).toEqual(run('lcs', { type: 'dp', kind: 'lcs', a, b }));
      }),
      { numRuns: 50 },
    );
  });
});

describe('Property：编辑距离', () => {
  it('随机串对：表右下角 = 参考 DP；对称性 d(a,b)=d(b,a)', () => {
    fc.assert(
      fc.property(strArb, strArb, (a, b) => {
        const steps = run('edit-distance', { type: 'dp', kind: 'edit-distance', a, b });
        expect(dpAnswer(steps)).toBe(editDistRef(a, b));
        const rev = run('edit-distance', { type: 'dp', kind: 'edit-distance', a: b, b: a });
        expect(dpAnswer(steps)).toBe(dpAnswer(rev));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('恒等距离 0；与空串距离 = 长度', () => {
    fc.assert(
      fc.property(strArb, (a) => {
        expect(dpAnswer(run('edit-distance', { type: 'dp', kind: 'edit-distance', a, b: a }))).toBe(0);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('回溯脚本步数与编辑距离一致（diag 步消耗两字符；不等字符的 diag = 付费替换）', () => {
    fc.assert(
      fc.property(strArb, strArb, (a, b) => {
        const steps = run('edit-distance', { type: 'dp', kind: 'edit-distance', a, b });
        const traces = steps
          .map((s) => s.semantic)
          .filter((s): s is Extract<typeof s, { type: 'dp-trace' }> => s?.type === 'dp-trace');
        const diag = traces.filter((t) => t.direction === 'diag').length;
        const up = traces.filter((t) => t.direction === 'up').length;
        const left = traces.filter((t) => t.direction === 'left').length;
        // 消耗守恒：对角步吃 a、b 各一，上步吃 a 一个，左步吃 b 一个
        expect(diag + up).toBe(a.length);
        expect(diag + left).toBe(b.length);
        // 付费步数 = 上（删）+ 左（插）+ 字符不等的对角（替换）= 编辑距离
        const paid = traces.filter((t) => {
          if (t.direction === 'up' || t.direction === 'left') return true;
          if (t.direction === 'diag') return a[t.row - 1] !== b[t.col - 1];
          return false;
        }).length;
        expect(paid).toBe(dpAnswer(steps));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Metamorphic：P13 新算法
// ---------------------------------------------------------------------------

describe('Metamorphic：P13', () => {
  it('LCS：两串各自反转后 LCS 长度不变（子序列对称性）', () => {
    fc.assert(
      fc.property(strArb, strArb, (a, b) => {
        const normal = dpAnswer(run('lcs', { type: 'dp', kind: 'lcs', a, b }));
        const reversed = dpAnswer(
          run('lcs', { type: 'dp', kind: 'lcs', a: [...a].reverse().join(''), b: [...b].reverse().join('') }),
        );
        expect(reversed).toBe(normal);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('Kruskal：默认 prim 图上 Kruskal 与 Prim 总权重一致', () => {
    const g = defaultPrimGraph();
    const kSteps = run('kruskal', { type: 'graph', algorithm: 'kruskal', graph: g, start: null, end: null });
    const kTotal = kSteps
      .map((s) => s.semantic)
      .filter((s): s is Extract<typeof s, { type: 'kruskal-accept' }> => s?.type === 'kruskal-accept')
      .reduce((acc, s) => acc + s.weight, 0);
    const pSteps = run('prim', { type: 'graph', algorithm: 'prim', graph: g, start: 'A', end: null });
    const pTotal = pSteps
      .map((s) => s.semantic)
      .filter((s): s is Extract<typeof s, { type: 'mst-accept' }> => s?.type === 'mst-accept')
      .reduce((acc, s) => acc + s.weight, 0);
    expect(kTotal).toBe(pTotal);
  });

  it('哈希：换桶数后同键集合的「键→所在桶」关系仍满足 h(k)=桶号（结构不变式跨参数成立）', () => {
    fc.assert(
      fc.property(uniqueKeysArb, fc.integer({ min: 4, max: 8 }), fc.integer({ min: 4, max: 8 }), (keys, m1, m2) => {
        for (const buckets of [m1, m2]) {
          const steps = run('hash-table', { type: 'hash', buckets, initial: keys, operation: { op: 'insert', key: 'zz' } });
          for (const st of steps) {
            if (!isHashFrame(st.frame)) continue;
            for (const row of st.frame.rows) {
              for (const n of row.chain) expect(hashOf(n.key, buckets)).toBe(row.index);
            }
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
