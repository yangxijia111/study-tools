/**
 * 教材扩展算法测试：KMP / 哈夫曼 / AVL / 图算法 / 哈希 / 基数排序 / 新实验室装配。
 */
import { describe, expect, it } from 'vitest';
import type { GraphState, StringState, TreeState, VisualState } from '../src/core/types';
import { buildNext, buildNextval, bfSearchSteps, kmpSearchDirect, kmpSearchSteps } from '../src/core/algorithms/kmp';
import { huffmanDirect, treeWpl } from '../src/core/algorithms/huffman';
import { avlFrom, avlHeight, avlInorder, avlInsertSteps, emptyAvl } from '../src/core/algorithms/avl';
import { graphFrom } from '../src/core/data-structures/graph';
import {
  dijkstraDirect,
  floydDirect,
  kruskalMst,
  primMst,
  primSteps,
  topoDirect,
} from '../src/core/algorithms/graph-algorithms';
import {
  hashChainingInsertSteps,
  hashChainingSearchSteps,
  hashFrom,
  hashLinearInsertSteps,
  hashLinearSearchSteps,
  hashLoadFactor,
} from '../src/core/algorithms/hash';
import { sortDirect, sortWithSteps } from '../src/core/algorithms/sorting';
import { ADVANCED_LABS } from '../src/visualization/labs-advanced';
import type { LabDef } from '../src/visualization/labs';

function lastState<S>(steps: Array<{ afterState: S }>, fallback: S): S {
  return steps[steps.length - 1]?.afterState ?? fallback;
}

function initialStringState(text = '', pattern = ''): StringState {
  return {
    kind: 'string',
    text,
    pattern,
    textIndex: 0,
    patternIndex: 0,
    matched: 0,
    next: [],
    phase: 'idle',
    foundAt: null,
    algorithm: 'BF',
    seq: 1,
  };
}

function weightedGraph(directed = false): GraphState {
  const out = graphFrom(
    ['A', 'B', 'C', 'D', 'E'],
    [
      ['A', 'B', 2],
      ['A', 'C', 3],
      ['B', 'D', 4],
      ['C', 'D', 1],
      ['D', 'E', 5],
      ['B', 'E', 6],
    ],
    directed,
  );
  return out.steps[out.steps.length - 1]!.afterState;
}

describe('KMP / BF', () => {
  it('next 与 nextval 表符合定义', () => {
    expect(buildNext('ABABC')).toEqual([-1, 0, 0, 1, 2]);
    expect(buildNextval('ABABC')).toEqual([-1, 0, -1, 0, 2]);
  });

  it('BF / KMP / 直接版得到同一下标', () => {
    const cases: Array<[string, string, number]> = [
      ['ABABABC', 'ABABC', 2],
      ['AAAAAB', 'AAB', 3],
      ['ABC', 'D', -1],
      ['ABC', 'ABC', 0],
      ['', 'A', -1],
    ];
    for (const [text, pattern, expected] of cases) {
      expect(kmpSearchDirect(text, pattern), `${text}/${pattern}`).toBe(expected);
      const bf = lastState(bfSearchSteps(text, pattern).steps, initialStringState(text, pattern));
      expect(bf.foundAt, `BF ${text}/${pattern}`).toBe(expected === -1 ? null : expected);
      const kmp = lastState(kmpSearchSteps(text, pattern).steps, initialStringState(text, pattern));
      expect(kmp.foundAt, `KMP ${text}/${pattern}`).toBe(expected === -1 ? null : expected);
    }
  });

  it('KMP 步骤记录数据变化且主串不回退', () => {
    const r = kmpSearchSteps('ABABABC', 'ABABC');
    expect(r.ok).toBe(true);
    const last = r.steps[r.steps.length - 1]!;
    expect(last.afterState.phase).toBe('found');
    expect(last.afterState.foundAt).toBe(2);
    let prevTextIndex = -1;
    for (const step of r.steps) {
      if (step.afterState.phase === 'compare') {
        expect(step.afterState.textIndex).toBeGreaterThanOrEqual(prevTextIndex);
        prevTextIndex = step.afterState.textIndex;
      }
    }
  });
});

describe('哈夫曼树与编码', () => {
  const symbols = [
    { ch: 'A', weight: 5 },
    { ch: 'B', weight: 9 },
    { ch: 'C', weight: 12 },
    { ch: 'D', weight: 13 },
    { ch: 'E', weight: 16 },
    { ch: 'F', weight: 45 },
  ];

  it('WPL 与编码符合手算结果', () => {
    const r = huffmanDirect(symbols);
    expect(r.wpl).toBe(224);
    expect(r.codes).toEqual({ F: '0', C: '100', D: '101', A: '1100', B: '1101', E: '111' });
    expect(treeWpl(r.state)).toBe(r.wpl);
    expect(r.state.forest ?? []).toHaveLength(0);
  });

  it('编码前缀无关', () => {
    const r = huffmanDirect(symbols);
    const codes = Object.values(r.codes);
    for (const a of codes) {
      for (const b of codes) {
        if (a !== b) expect(b.startsWith(a), `${a} 是 ${b} 的前缀`).toBe(false);
      }
    }
  });

  it('非法输入给出错误而非抛异常', () => {
    const r = huffmanDirect([{ ch: 'A', weight: 1 }]);
    expect(r.codes).toEqual({});
    expect(r.wpl).toBe(0);
  });
});

describe('AVL 四种旋转', () => {
  const sequences: Array<[string, number[], number]> = [
    ['LL', [30, 20, 10], 20],
    ['RR', [10, 20, 30], 20],
    ['LR', [30, 10, 20], 20],
    ['RL', [10, 30, 20], 20],
  ];

  it('插入后根与中序正确，所有结点 |BF| ≤ 1', () => {
    for (const [name, values, expectedRoot] of sequences) {
      const state = avlFrom(values);
      expect(state.root, name).not.toBeNull();
      expect(state.nodes[state.root!]!.value, name).toBe(expectedRoot);
      expect(avlInorder(state), name).toEqual([...values].sort((a, b) => a - b));
      expect(avlHeight(state), name).toBe(2);
      for (const node of Object.values(state.nodes)) {
        expect(node.label, name).toMatch(/^BF=-?\d$/);
        const bf = Number(node.label!.slice(3));
        expect(Math.abs(bf), `${name} ${node.value}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('连续插入步骤版终态有序且平衡', () => {
    let state = emptyAvl();
    for (const value of [50, 30, 70, 20, 40, 60, 80, 55]) {
      const out = avlInsertSteps(state, value);
      expect(out.ok).toBe(true);
      state = lastState(out.steps, state);
    }
    expect(avlInorder(state)).toEqual([20, 30, 40, 50, 55, 60, 70, 80]);
    for (const node of Object.values(state.nodes)) {
      expect(Math.abs(Number(node.label!.slice(3)))).toBeLessThanOrEqual(1);
    }
  });

  it('重复值不改变树', () => {
    const base = avlFrom([10, 5, 20]);
    const out = avlInsertSteps(base, 10);
    expect(avlInorder(lastState(out.steps, base))).toEqual([5, 10, 20]);
    expect(Object.keys(lastState(out.steps, base).nodes)).toHaveLength(3);
  });
});

describe('图算法：MST / 最短路 / 拓扑', () => {
  it('Prim 与 Kruskal 得到相同最小权值', () => {
    const g = weightedGraph();
    const prim = primMst(g, 'A');
    const kruskal = kruskalMst(g);
    expect(prim.connected).toBe(true);
    expect(kruskal.connected).toBe(true);
    expect(prim.total).toBe(11);
    expect(kruskal.total).toBe(11);
    expect(prim.mst).toHaveLength(4);
    expect(kruskal.mst).toHaveLength(4);
  });

  it('Dijkstra 与 Floyd 距离一致', () => {
    const g = weightedGraph();
    const d = dijkstraDirect(g, 'A');
    expect(d.dist).toEqual({ A: 0, B: 2, C: 3, D: 4, E: 8 });
    const f = floydDirect(g);
    const iA = f.ids.indexOf('A');
    const row = f.matrix[iA]!;
    for (const [id, expected] of Object.entries(d.dist)) {
      const idx = f.ids.indexOf(id);
      expect(row[idx], id).toBe(expected);
    }
  });

  it('拓扑排序对有向无环图给出合法序列', () => {
    const out = graphFrom(
      ['A', 'B', 'C', 'D', 'E'],
      [
        ['A', 'B', 2],
        ['A', 'C', 4],
        ['B', 'C', 1],
        ['B', 'D', 7],
        ['C', 'D', 3],
        ['D', 'E', 1],
      ],
      true,
    );
    const g = lastState(out.steps, weightedGraph(true));
    const topo = topoDirect(g);
    expect(topo.ok).toBe(true);
    expect(topo.order).toEqual(['A', 'B', 'C', 'D', 'E']);
    const pos = new Map(topo.order.map((id, i) => [id, i]));
    for (const e of g.edges) {
      expect(pos.get(e.from)!, `${e.from}->${e.to}`).toBeLessThan(pos.get(e.to)!);
    }
  });

  it('Prim 步骤终态带 mstEdges 与权值显示', () => {
    const r = primSteps(weightedGraph(), 'A');
    expect(r.ok).toBe(true);
    const last = r.steps[r.steps.length - 1]!;
    expect(last.afterState.mstEdges).toHaveLength(4);
    expect(last.afterState.showWeights).toBe(true);
  });
});

describe('哈希表：拉链法与线性探测', () => {
  const keys = [22, 41, 53, 46, 30, 13, 1];

  it('拉链法初始化把同义词放进同一桶', () => {
    const h = hashFrom(keys, 11, 'chaining');
    expect(h.count).toBe(7);
    expect(h.buckets[8]!.keys).toEqual([41, 30]);
    expect(h.buckets[2]!.keys).toEqual([46, 13]);
    expect(hashLoadFactor(h)).toBeCloseTo(7 / 11);
  });

  it('线性探测插入避开占用槽且查找命中', () => {
    const h0 = hashFrom(keys, 11, 'linear');
    expect(h0.count).toBe(7);
    expect(h0.buckets[10]!.keys).toEqual([30]);
    expect(h0.buckets[3]!.keys).toEqual([13]);

    const search = hashLinearSearchSteps(h0, 30);
    const last = search.steps[search.steps.length - 1]!;
    expect(last.afterState.foundKey).toBe(30);
  });

  it('拉链法查找与插入步骤状态正确', () => {
    const h = hashFrom(keys, 11, 'chaining');
    const found = lastState(hashChainingSearchSteps(h, 46).steps, h);
    expect(found.foundKey).toBe(46);

    const inserted = lastState(hashChainingInsertSteps(h, 25).steps, h);
    expect(inserted.buckets[3]!.keys).toEqual([25]);
    expect(inserted.count).toBe(8);
  });

  it('线性探测插入重复关键字不增加元素', () => {
    const h = hashFrom(keys, 11, 'linear');
    const out = hashLinearInsertSteps(h, 46);
    expect(lastState(out.steps, h).count).toBe(7);
  });
});

describe('基数排序', () => {
  it('支持多位数与负数', () => {
    const arr = [170, 45, 75, -90, -802, 24, 2, 66];
    expect(sortDirect('radix', arr)).toEqual([...arr].sort((a, b) => a - b));
    const r = sortWithSteps('radix', arr);
    expect(r.sorted).toEqual([...arr].sort((a, b) => a - b));
    const last = r.steps[r.steps.length - 1]!;
    expect(last.metrics?.swaps).toBe(r.meta.swaps);
    for (const cell of last.afterState.cells) expect(cell.flags).toContain('sorted');
  });

  it('稳定地保留同值元素的相对顺序', () => {
    expect(sortDirect('radix', [21, 12, 21, 12])).toEqual([12, 12, 21, 21]);
    const r = sortWithSteps('radix', [21, 12, 21, 12]);
    expect(r.sorted).toEqual([12, 12, 21, 21]);
  });
});

describe('扩展实验室装配', () => {
  const ids = ADVANCED_LABS.map((l) => l.id);

  it('新实验室已注册且 id 唯一', () => {
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['avl', 'digraph', 'kmp', 'huffman', 'hash-chaining', 'hash-linear']) {
      expect(ids, id).toContain(id);
    }
  });

  it('每个实验室能用占位数据初始化，操作不抛异常', () => {
    const labs = ADVANCED_LABS as unknown as LabDef<VisualState>[];
    for (const lab of labs) {
      const state = lab.parseInit(lab.initPlaceholder);
      expect(state, lab.id).toBeTruthy();
      for (const op of lab.ops) {
        const params: Record<string, string> = {};
        for (const p of op.params) params[p.key] = p.default ?? '';
        expect(() => op.run(state, params), `${lab.id}/${op.id}`).not.toThrow();
      }
    }
  });

  it('哈夫曼实验室初态是一棵完整树', () => {
    const lab = ADVANCED_LABS.find((l) => l.id === 'huffman')!;
    const state = lab.parseInit(lab.initPlaceholder) as TreeState;
    expect(state.root).not.toBeNull();
    expect(Object.values(state.nodes).filter((n) => n.left === null && n.right === null)).toHaveLength(6);
    expect(state.forest ?? []).toHaveLength(0);
  });
});
