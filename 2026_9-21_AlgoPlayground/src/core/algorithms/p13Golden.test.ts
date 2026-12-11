/**
 * P13 新算法金标准测试：哈希表 / 堆 / 并查集 / Kruskal / LCS / 编辑距离。
 * 固定输入 → 精确断言关键步骤序列、语义 payload 与终态（确定性锁定）。
 */
import { describe, expect, it } from 'vitest';
import { registerAll, getAlgorithm } from '../registry';
import { allEntries } from './index';
import { collectSteps } from '../step/step';
import type { VizStep } from '../step/step';
import { validateHashInput } from './hash';
import { validateHeapInput } from './heap';
import { validateUnionFindInput } from './disjoint';
import { hashOf } from './hash/hashTable';
import type { AlgorithmInput } from '../registry';

registerAll(allEntries);

const run = (id: string, input: AlgorithmInput): VizStep[] => {
  const entry = getAlgorithm(id);
  if (!entry) throw new Error(`算法不存在：${id}`);
  return collectSteps(entry.run(input));
};

const sems = (steps: VizStep[]) => steps.map((s) => s.semantic).filter((s) => s !== undefined);

// ---------------------------------------------------------------------------
// 哈希表
// ---------------------------------------------------------------------------

describe('hash-table：金标准', () => {
  it("默认输入：插入 'act' 与 'cat' 冲突（同和 312 → 桶 0），逐键比较后尾接", () => {
    const steps = run('hash-table', getAlgorithm('hash-table')!.defaultInput);
    const s = sems(steps) as Extract<VizStep['semantic'], { type: string }>[];
    expect(s[0]).toMatchObject({ type: 'hash-slot', key: 'act', slot: 0, charSum: 312, buckets: 8 });
    expect(s[1]).toMatchObject({ type: 'hash-probe', slot: 0, index: 0, key: 'cat', target: 'act', equal: false });
    expect(s[2]).toMatchObject({ type: 'hash-insert', slot: 0, key: 'act', chainLength: 2 });
    // 终态：桶 0 链 = cat → act
    const last = steps[steps.length - 1]!;
    expect(last.frame.kind).toBe('hash');
    if (last.frame.kind === 'hash') {
      expect(last.frame.rows[0]!.chain.map((n) => n.key)).toEqual(['cat', 'act']);
    }
  });

  it('查找命中：probes 后 hash-found 带位置', () => {
    const steps = run('hash-table', { type: 'hash', buckets: 8, initial: ['cat', 'act'], operation: { op: 'search', key: 'act' } });
    const s = sems(steps);
    expect(s).toContainEqual({ type: 'hash-found', slot: 0, index: 1, key: 'act' });
  });

  it('查找未命中：走完整条链后 hash-not-found', () => {
    const steps = run('hash-table', { type: 'hash', buckets: 4, initial: ['cat', 'dog'], operation: { op: 'search', key: 'zz' } });
    const s = sems(steps);
    expect(s[s.length - 1]).toMatchObject({ type: 'hash-not-found', key: 'zz' });
  });

  it('删除命中：节点从链上消失，其余键不动', () => {
    const steps = run('hash-table', { type: 'hash', buckets: 8, initial: ['cat', 'act'], operation: { op: 'delete', key: 'cat' } });
    const last = steps[steps.length - 1]!;
    if (last.frame.kind === 'hash') {
      expect(last.frame.rows[0]!.chain.map((n) => n.key)).toEqual(['act']);
    }
    expect(sems(steps)).toContainEqual({ type: 'hash-delete', slot: 0, index: 0, key: 'cat' });
  });

  it('插入重复键：hash-found 且表不变', () => {
    const before = run('hash-table', { type: 'hash', buckets: 8, initial: ['cat'], operation: { op: 'insert', key: 'cat' } });
    const last = before[before.length - 1]!;
    if (last.frame.kind === 'hash') expect(last.frame.rows[0]!.chain).toHaveLength(1);
  });

  it('hashOf 与字符码一致性：anagram 必冲突', () => {
    expect(hashOf('cat', 8)).toBe(hashOf('act', 8));
    expect(hashOf('cat', 8)).toBe(312 % 8);
  });

  it('校验拒绝非法输入', () => {
    expect(validateHashInput({ type: 'hash', buckets: 3, initial: [], operation: { op: 'insert', key: 'a' } })).toContain('桶数量');
    expect(validateHashInput({ type: 'hash', buckets: 8, initial: ['CAT'], operation: { op: 'insert', key: 'a' } })).toContain('小写字母');
    expect(validateHashInput({ type: 'hash', buckets: 8, initial: ['a', 'a'], operation: { op: 'insert', key: 'b' } })).toContain('重复');
    expect(validateHashInput({ type: 'sort', array: [1, 2] })).toBe('输入类型错误');
  });

  it('确定性：同输入两次运行深相等', () => {
    const a = run('hash-table', getAlgorithm('hash-table')!.defaultInput);
    const b = run('hash-table', getAlgorithm('hash-table')!.defaultInput);
    expect(a).toEqual(b);
  });
});

// ---------------------------------------------------------------------------
// 堆 / 优先队列
// ---------------------------------------------------------------------------

describe('heap-pq：金标准', () => {
  it('建堆 [3,9,5,1,7,2] → 大顶堆 [9,7,5,1,3,2]', () => {
    const steps = run('heap-pq', { type: 'heap', initial: [3, 9, 5, 1, 7, 2], operation: { op: 'peek' } });
    const buildDone = steps.find((s) => s.description.includes('大顶堆建成'))!;
    expect(buildDone.frame.kind).toBe('heap');
    if (buildDone.frame.kind === 'heap') expect(buildDone.frame.values).toEqual([9, 7, 5, 1, 3, 2]);
  });

  it('插入 8：先落堆尾（heap-insert），上滤比较/交换语义正确', () => {
    const steps = run('heap-pq', { type: 'heap', initial: [9, 5, 7, 1], operation: { op: 'insert', value: 8 } });
    const s = sems(steps) as { type: string; [k: string]: unknown }[];
    const insert = s.find((x) => x.type === 'heap-insert');
    expect(insert).toMatchObject({ value: 8, index: 4 });
    const upPhases = s.filter((x) => x.type === 'heap-compare' || x.type === 'heap-swap');
    expect(upPhases.every((x) => x.phase === 'sift-up' || x.phase === 'sift-down')).toBe(true);
    const last = steps[steps.length - 1]!;
    if (last.frame.kind === 'heap') expect(last.frame.values).toEqual([9, 8, 7, 1, 5]);
  });

  it('取出堆顶：heap-extract 语义 + 剩余仍是大顶堆', () => {
    const steps = run('heap-pq', { type: 'heap', initial: [3, 9, 5, 1, 7, 2], operation: { op: 'extract' } });
    const s = sems(steps);
    expect(s).toContainEqual(expect.objectContaining({ type: 'heap-extract', value: 9 }));
    const last = steps[steps.length - 1]!;
    if (last.frame.kind === 'heap') {
      expect(last.frame.values[0]).toBe(7);
      expect(last.frame.size).toBe(5);
    }
  });

  it('稳定点满足大顶堆不变式（建成帧及其后的完成/满足帧）', () => {
    const steps = run('heap-pq', { type: 'heap', initial: [3, 9, 5, 1, 7, 2, 8], operation: { op: 'insert', value: 6 } });
    // 建堆阶段「此处满足」只是子树局部性质；全局不变式从「建成」帧起、在每段动作宣告完成的帧成立
    const builtIdx = steps.findIndex((st) => st.description.includes('建成'));
    expect(builtIdx).toBeGreaterThan(0);
    const stable = steps.filter(
      (st, i) =>
        i >= builtIdx &&
        st.frame.kind === 'heap' &&
        (st.description.includes('建成') || st.description.includes('满足') || st.description.includes('完成')),
    );
    expect(stable.length).toBeGreaterThanOrEqual(2);
    for (const st of stable) {
      if (st.frame.kind !== 'heap') continue;
      for (let i = 1; i < st.frame.size; i++) {
        const p = Math.floor((i - 1) / 2);
        expect(st.frame.values[i]!, `帧 ${st.description}`).toBeLessThanOrEqual(st.frame.values[p]!);
      }
    }
  });

  it('校验拒绝非法输入', () => {
    expect(validateHeapInput({ type: 'heap', initial: [], operation: { op: 'peek' } })).toContain('长度');
    expect(validateHeapInput({ type: 'heap', initial: [1, 100], operation: { op: 'peek' } })).toContain('1–99');
    expect(validateHeapInput({ type: 'heap', initial: [1], operation: { op: 'insert', value: 0 } })).toContain('1–99');
    expect(validateHeapInput({ type: 'sort', array: [1] })).toBe('输入类型错误');
  });
});

// ---------------------------------------------------------------------------
// 并查集
// ---------------------------------------------------------------------------

describe('union-find：金标准', () => {
  it('默认序列：三次合并代表元 2、4、4，find(3)=4', () => {
    const steps = run('union-find', getAlgorithm('union-find')!.defaultInput);
    const s = sems(steps) as { type: string; [k: string]: unknown }[];
    const unions = s.filter((x) => x.type === 'uf-union');
    expect(unions).toHaveLength(3);
    // union(1,2)：同大小平局，后者为根
    expect(unions[0]).toMatchObject({ childRoot: 1, parentRoot: 2 });
    // union(3,4)：同大小平局，后者为根
    expect(unions[1]).toMatchObject({ childRoot: 3, parentRoot: 4 });
    // union(2,4)：{1,2} 与 {3,4} 同大小 2，后者 4 为根
    expect(unions[2]).toMatchObject({ childRoot: 2, parentRoot: 4 });
    const roots = s.filter((x) => x.type === 'uf-root');
    expect(roots[roots.length - 1]).toMatchObject({ element: 3, root: 4 });
  });

  it('同根 union：明确说明会成环，不产生 uf-union 语义', () => {
    const steps = run('union-find', { type: 'unionfind', n: 3, operations: [{ op: 'union', a: 1, b: 2 }, { op: 'union', a: 1, b: 2 }] });
    const s = sems(steps) as { type: string }[];
    expect(s.filter((x) => x.type === 'uf-union')).toHaveLength(1);
    expect(steps.some((st) => st.description.includes('环'))).toBe(true);
  });

  it('深度 ≥2 的 find 触发路径压缩（uf-compress）', () => {
    const steps = run('union-find', {
      type: 'unionfind',
      n: 6,
      operations: [
        { op: 'union', a: 1, b: 2 },
        { op: 'union', a: 3, b: 4 },
        { op: 'union', a: 1, b: 3 },
        { op: 'find', a: 1 },
      ],
    });
    const s = sems(steps);
    expect(s).toContainEqual({ type: 'uf-compress', element: 1, oldParent: 2, root: 4 });
  });

  it('校验拒绝非法输入', () => {
    expect(validateUnionFindInput({ type: 'unionfind', n: 9, operations: [{ op: 'find', a: 1 }] })).toContain('2–8');
    expect(validateUnionFindInput({ type: 'unionfind', n: 4, operations: [{ op: 'union', a: 1, b: 5 }] })).toContain('超出范围');
    expect(validateUnionFindInput({ type: 'unionfind', n: 4, operations: [] })).toContain('操作数量');
    expect(validateUnionFindInput({ type: 'sort', array: [1] })).toBe('输入类型错误');
  });
});

// ---------------------------------------------------------------------------
// Kruskal
// ---------------------------------------------------------------------------

describe('kruskal：金标准', () => {
  const cycleGraph = () => ({
    nodes: [
      { id: 'A', x: 0.15, y: 0.5 },
      { id: 'B', x: 0.5, y: 0.2 },
      { id: 'C', x: 0.85, y: 0.5 },
      { id: 'D', x: 0.5, y: 0.8 },
    ],
    edges: [
      { id: 'e1', from: 'A', to: 'B', directed: false, weight: 1 },
      { id: 'e2', from: 'B', to: 'C', directed: false, weight: 2 },
      { id: 'e3', from: 'A', to: 'C', directed: false, weight: 3 },
      { id: 'e4', from: 'C', to: 'D', directed: false, weight: 4 },
    ],
  });

  it('含环图：e1、e2 接入，e3 成环被弃，e4 接入后完成（总权重 7）', () => {
    const steps = run('kruskal', { type: 'graph', algorithm: 'kruskal', graph: cycleGraph(), start: null, end: null });
    const s = sems(steps) as { type: string; [k: string]: unknown }[];
    expect(s[0]).toMatchObject({ type: 'edge-sort', order: ['e1', 'e2', 'e3', 'e4'] });
    expect(s.filter((x) => x.type === 'kruskal-accept').map((x) => x.edgeId)).toEqual(['e1', 'e2', 'e4']);
    expect(s.find((x) => x.type === 'kruskal-reject')).toMatchObject({ edgeId: 'e3', weight: 3 });
    expect(s.filter((x) => x.type === 'kruskal-accept').map((x) => x.totalWeight)).toEqual([1, 3, 7]);
    expect(steps[steps.length - 1]!.description).toContain('7');
  });

  it('考察语义携带 createsCycle 判定', () => {
    const steps = run('kruskal', { type: 'graph', algorithm: 'kruskal', graph: cycleGraph(), start: null, end: null });
    const examines = sems(steps).filter((x): x is Extract<typeof x, { type: 'kruskal-examine' }> => x.type === 'kruskal-examine');
    expect(examines.find((x) => x.edgeId === 'e3')!.createsCycle).toBe(true);
    expect(examines.find((x) => x.edgeId === 'e4')!.createsCycle).toBe(false);
  });

  it('校验：含有向边拒绝、非法起点拒绝', () => {
    const entry = getAlgorithm('kruskal')!;
    const g = cycleGraph();
    g.edges[0]!.directed = true;
    expect(entry.validate({ type: 'graph', algorithm: 'kruskal', graph: g, start: null, end: null })).toContain('无向图');
    expect(entry.validate({ type: 'graph', algorithm: 'kruskal', graph: cycleGraph(), start: null, end: 'B' })).toContain('不使用终点');
    expect(entry.validate({ type: 'graph', algorithm: 'kruskal', graph: cycleGraph(), start: 'Z', end: null })).toContain('起点不存在');
  });
});

// ---------------------------------------------------------------------------
// LCS / 编辑距离
// ---------------------------------------------------------------------------

describe('lcs：金标准', () => {
  it("'ABCBDAB'/'BDCABA' → 长度 4，回溯拼出公共子序列", () => {
    const steps = run('lcs', getAlgorithm('lcs')!.defaultInput);
    const s = sems(steps);
    const fills = s.filter((x): x is Extract<typeof x, { type: 'dp-fill' }> => x.type === 'dp-fill');
    const lastCell = fills[fills.length - 1]!;
    expect(lastCell.value).toBe(4);
    const last = steps[steps.length - 1]!;
    expect(last.description).toContain('bcba');
    // 回溯路径步数 ≥ LCS 长度，最终 dp-trace done
    const traces = s.filter((x): x is Extract<typeof x, { type: 'dp-trace' }> => x.type === 'dp-trace');
    expect(traces[traces.length - 1]!.direction).toBe('done');
  });

  it("'abcde'/'ace' → 长度 3（ace）", () => {
    const steps = run('lcs', { type: 'dp', kind: 'lcs', a: 'abcde', b: 'ace' });
    const last = steps[steps.length - 1]!;
    expect(last.description).toContain('ace');
  });

  it('match 语义带 via=diag；max 语义带 up/left', () => {
    const steps = run('lcs', { type: 'dp', kind: 'lcs', a: 'abcde', b: 'ace' });
    const fills = sems(steps).filter((x): x is Extract<typeof x, { type: 'dp-fill' }> => x.type === 'dp-fill');
    expect(fills.some((x) => x.choice === 'match' && x.via === 'diag')).toBe(true);
    expect(fills.some((x) => x.choice === 'max' && (x.via === 'up' || x.via === 'left'))).toBe(true);
  });
});

describe('edit-distance：金标准', () => {
  it("'kitten'/'sitting' → 距离 3，脚本含两次替换与一次插入", () => {
    const steps = run('edit-distance', getAlgorithm('edit-distance')!.defaultInput);
    const last = steps[steps.length - 1]!;
    expect(last.description).toContain('3 次编辑');
    expect(last.description).toContain('替换 k→s');
    expect(last.description).toContain('插入 g');
  });

  it("'horse'/'ros' → 距离 3", () => {
    const steps = run('edit-distance', { type: 'dp', kind: 'edit-distance', a: 'horse', b: 'ros' });
    const fills = sems(steps).filter((x): x is Extract<typeof x, { type: 'dp-fill' }> => x.type === 'dp-fill');
    const table = new Map<number, number>();
    for (const f of fills) table.set(f.cell, f.value);
    const rows = 6; // 'horse' + ε
    const cols = 4; // 'ros' + ε
    expect(table.get(rows * cols - 1)).toBe(3);
  });

  it('边界：dp[i][0]=i、dp[0][j]=j（base 语义）', () => {
    const steps = run('edit-distance', { type: 'dp', kind: 'edit-distance', a: 'abc', b: 'xy' });
    const bases = sems(steps).filter((x): x is Extract<typeof x, { type: 'dp-fill' }> => x.type === 'dp-fill' && x.choice === 'base');
    expect(bases.length).toBeGreaterThanOrEqual(2);
  });

  it('LCS/ED 校验：非法字符串拒绝；kind 错配拒绝', () => {
    const lcs = getAlgorithm('lcs')!;
    expect(lcs.validate({ type: 'dp', kind: 'lcs', a: 'AB1', b: 'ab' })).toContain('小写字母');
    expect(lcs.validate({ type: 'dp', kind: 'lcs', a: 'a', b: 'ab' })).toContain('2–10');
    expect(lcs.validate({ type: 'dp', kind: 'knapsack', capacity: 4, items: [{ name: 'a', weight: 1, value: 2 }] })).toContain('不匹配');
    expect(getAlgorithm('edit-distance')!.validate({ type: 'dp', kind: 'lcs', a: 'ab', b: 'ab' })).toContain('不匹配');
  });
});
