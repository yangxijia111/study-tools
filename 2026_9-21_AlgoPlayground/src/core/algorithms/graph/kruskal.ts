/**
 * Kruskal 最小生成树：边按权重升序逐条考察，两端不连通（并查集判环）就接入，
 * 直到选满 V−1 条边。与 Prim 对照：Prim 从节点生长（贪心扩点），Kruskal 从边生长（贪心选边）。
 * frontier 徽标列显示排序后的待定边；接入边标 success。
 */
import type { GraphInput, GraphModel } from '../../registry';
import type { ElementState } from '../../step/frame';
import type { VizStep } from '../../step/step';
import type { StepSemantic } from '../../step/semantic';
import { UnionFindRef } from '../disjoint/unionFind';

/** kruskal 伪代码：
 * 0  procedure kruskal(G)
 * 1    把全部边按权重升序排序（平局按端点字母序）
 * 2    T ← ∅；uf ← 每个节点各自成集
 * 3    for 每条边 e=(u,v,w) ∈ 升序边表 do
 * 4      if find(u) ≠ find(v) then   // 两端不连通：接入不成环
 * 5        T ← T ∪ {e}；union(u, v)
 * 6      else 弃边（会成环）
 * 7    直到 T 有 V−1 条边（提前完成）
 * 8  end procedure
 */
export function* kruskalGen(input: GraphInput): Generator<VizStep, void, void> {
  const graph = input.graph;
  const counters = { examines: 0, accepts: 0 };

  /** 权重升序，平局按 (from,to) 字母序——确定性可测 */
  const sortedEdges = [...graph.edges].sort((a, b) => a.weight - b.weight || `${a.from}-${a.to}`.localeCompare(`${b.from}-${b.to}`));

  const emit = (
    opts: {
      activeEdges?: Set<string>;
      treeEdges: Set<string>;
      rejectedEdges?: Set<string>;
      message: string;
      lines: number[];
      frontier: string[];
      semantic?: StepSemantic;
    },
  ): VizStep => {
    const nodes = graph.nodes.map((n) => ({
      id: n.id,
      x: n.x,
      y: n.y,
      state: 'normal' as ElementState,
      distance: null,
      predecessor: null,
    }));
    const edges = graph.edges.map((e) => {
      let state: ElementState = 'normal';
      if (opts.activeEdges?.has(e.id)) state = 'active';
      if (opts.rejectedEdges?.has(e.id)) state = 'muted';
      if (opts.treeEdges.has(e.id)) state = 'success';
      return { id: e.id, from: e.from, to: e.to, directed: e.directed, weight: e.weight, state };
    });
    return {
      frame: {
        kind: 'graph',
        nodes,
        edges,
        current: null,
        frontier: opts.frontier.map((id) => ({ id, state: 'special' as ElementState })),
        frontierKind: 'set',
        message: opts.message,
      },
      description: opts.message,
      pseudocodeLines: opts.lines,
      counters: { ...counters },
      ...(opts.semantic ? { semantic: opts.semantic } : {}),
    };
  };

  const treeEdges = new Set<string>();
  const rejectedEdges = new Set<string>();
  // 并查集内部状态与图解耦：用节点 id → 连续下标映射
  const indexOf = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const uf = new UnionFindRef(graph.nodes.length);
  const find = (id: string): number => uf.root(indexOf.get(id)!);

  const orderText = sortedEdges.map((e) => `${e.id}(${e.from}-${e.to},w=${e.weight})`).join(' < ');
  yield emit({
    treeEdges,
    frontier: sortedEdges.map((e) => e.id),
    message: `把 ${graph.edges.length} 条边按权重升序排列：${orderText}`,
    lines: [1],
    semantic: { type: 'edge-sort', order: sortedEdges.map((e) => e.id) },
  });

  let totalWeight = 0;
  const target = graph.nodes.length - 1;
  for (const e of sortedEdges) {
    if (treeEdges.size >= target) break;
    counters.examines++;
    const ra = find(e.from);
    const rb = find(e.to);
    const createsCycle = ra === rb;
    yield emit({
      activeEdges: new Set([e.id]),
      treeEdges,
      rejectedEdges,
      frontier: sortedEdges.filter((x) => !treeEdges.has(x.id) && !rejectedEdges.has(x.id) && x.id !== e.id).map((x) => x.id),
      message: `考察最便宜的未定边 ${e.id}（${e.from}—${e.to}，w=${e.weight}）：并查集显示两端${createsCycle ? '已连通，接入会成环' : '不连通，接入安全'}`,
      lines: [3, 4],
      semantic: { type: 'kruskal-examine', edgeId: e.id, from: e.from, to: e.to, weight: e.weight, createsCycle },
    });
    if (createsCycle) {
      rejectedEdges.add(e.id);
      yield emit({
        treeEdges,
        rejectedEdges,
        frontier: sortedEdges.filter((x) => !treeEdges.has(x.id) && !rejectedEdges.has(x.id)).map((x) => x.id),
        message: `弃边 ${e.id}：${e.from} 与 ${e.to} 已在同一连通分量，再连必成环（树不允许环）`,
        lines: [6],
        semantic: { type: 'kruskal-reject', edgeId: e.id, from: e.from, to: e.to, weight: e.weight },
      });
    } else {
      uf.uniteByRoot(ra, rb);
      treeEdges.add(e.id);
      totalWeight += e.weight;
      counters.accepts++;
      yield emit({
        activeEdges: new Set([e.id]),
        treeEdges,
        rejectedEdges,
        frontier: sortedEdges.filter((x) => !treeEdges.has(x.id) && !rejectedEdges.has(x.id)).map((x) => x.id),
        message: `接入 ${e.id}（${e.from}—${e.to}，w=${e.weight}）：已选 ${treeEdges.size}/${target} 条边，总权重 ${totalWeight}`,
        lines: [5],
        semantic: { type: 'kruskal-accept', edgeId: e.id, from: e.from, to: e.to, weight: e.weight, totalWeight },
      });
    }
  }

  if (treeEdges.size === target) {
    yield emit({
      treeEdges,
      rejectedEdges,
      frontier: [],
      message: `Kruskal 完成：最小生成树含 ${target} 条边，总权重 = ${totalWeight}（满 V−1 条边即提前结束，剩余边无需考察）`,
      lines: [7],
    });
  } else {
    yield emit({
      treeEdges,
      rejectedEdges,
      frontier: [],
      message: `图不连通：只能选出 ${treeEdges.size}/${target} 条边（总权重 ${totalWeight}），剩余节点间无边可连`,
      lines: [7],
    });
  }
}

/** 供属性测试复用：对无向图计算 Kruskal 总权重（与可视化无关的参考实现） */
export function kruskalTotalWeight(graph: GraphModel): number {
  const sorted = [...graph.edges].sort((a, b) => a.weight - b.weight || `${a.from}-${a.to}`.localeCompare(`${b.from}-${b.to}`));
  const indexOf = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const uf = new UnionFindRef(graph.nodes.length);
  let total = 0;
  let picked = 0;
  for (const e of sorted) {
    if (picked === graph.nodes.length - 1) break;
    if (!uf.connected(indexOf.get(e.from)!, indexOf.get(e.to)!)) {
      uf.unite(indexOf.get(e.from)!, indexOf.get(e.to)!);
      total += e.weight;
      picked++;
    }
  }
  return total;
}
