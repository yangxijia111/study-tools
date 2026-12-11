/**
 * 加权图算法：Prim / Kruskal / Dijkstra / Floyd / 拓扑排序（教材第 11 章扩展）。
 * 复用 GraphState：mstEdges 显示生成树，dist 显示距离，topoOrder 显示拓扑序。
 */
import { StepRecorder } from '../recorder';
import type { GraphEdge, GraphState, VizOutcome } from '../types';

const INF = Number.POSITIVE_INFINITY;

export interface WeightedEdge {
  from: string;
  to: string;
  weight: number;
}

export function edgeWeight(edge: GraphEdge): number {
  return edge.weight !== undefined && Number.isFinite(edge.weight) ? edge.weight : 1;
}

/** 无向图边成对存储；这里去重成唯一无向边 */
export function uniqueEdges(state: GraphState): WeightedEdge[] {
  if (state.directed) return state.edges.map((e) => ({ from: e.from, to: e.to, weight: edgeWeight(e) }));
  const seen = new Set<string>();
  const out: WeightedEdge[] = [];
  for (const e of state.edges) {
    const key = e.from < e.to ? `${e.from}\u0000${e.to}` : `${e.to}\u0000${e.from}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ from: e.from, to: e.to, weight: edgeWeight(e) });
  }
  return out;
}

/** 出边（有向图按方向；无向图两个方向都可走） */
function outEdges(state: GraphState, u: string): WeightedEdge[] {
  if (state.directed) {
    return state.edges.filter((e) => e.from === u).map((e) => ({ from: e.from, to: e.to, weight: edgeWeight(e) }));
  }
  return uniqueEdges(state)
    .filter((e) => e.from === u || e.to === u)
    .map((e) => (e.from === u ? e : { from: u, to: e.from, weight: e.weight }));
}

/* ============ Prim ============ */

export interface MstResult {
  mst: Array<[string, string]>;
  total: number;
  visited: string[];
  connected: boolean;
}

export function primMst(state: GraphState, start: string): MstResult {
  const ids = Object.keys(state.nodes);
  if (!ids.includes(start)) return { mst: [], total: 0, visited: [], connected: false };
  const visited = new Set<string>();
  const keys = new Map<string, number>();
  const parent = new Map<string, string>();
  for (const id of ids) keys.set(id, INF);
  keys.set(start, 0);
  const mst: Array<[string, string]> = [];
  let total = 0;

  while (visited.size < ids.length) {
    let pick: string | null = null;
    let best = INF;
    for (const id of ids) {
      if (!visited.has(id) && (keys.get(id) ?? INF) < best) {
        best = keys.get(id) ?? INF;
        pick = id;
      }
    }
    if (pick === null) break;
    visited.add(pick);
    const p = parent.get(pick);
    if (p !== undefined) {
      mst.push([p, pick]);
      total += best;
    }
    for (const e of outEdges(state, pick)) {
      if (!visited.has(e.to) && e.weight < (keys.get(e.to) ?? INF)) {
        keys.set(e.to, e.weight);
        parent.set(e.to, pick);
      }
    }
  }
  return { mst, total, visited: [...visited], connected: visited.size === ids.length };
}

export function primSteps(state: GraphState, start: string): VizOutcome<GraphState> {
  const rec = new StepRecorder<GraphState>(state);
  if (state.nodes[start] === undefined) {
    rec.fail('起点不存在', `图中没有顶点 ${start}。`, 0);
    return rec.finish();
  }
  const ids = Object.keys(state.nodes);
  const visited = new Set<string>();
  const keys = new Map<string, number>();
  const parent = new Map<string, string>();
  for (const id of ids) keys.set(id, INF);
  keys.set(start, 0);
  const mst: Array<[string, string]> = [];
  let total = 0;

  const distView = (): Record<string, number | null> => {
    const out: Record<string, number | null> = {};
    for (const id of ids) {
      const k = keys.get(id) ?? INF;
      out[id] = Number.isFinite(k) ? k : null;
    }
    return out;
  };

  rec.record({
    type: 'init',
    title: `Prim 从 ${start} 开始：先让起点进树`,
    description: 'Prim 维护一棵不断长大的树：每步选一条连接树内与树外、权值最小的边，把新顶点拉进树里。',
    beginnerNote: 'key[v] 记录 v 到当前树的"最短一条边"的权值。每次选 key 最小的树外顶点——这和 Dijkstra 很像，但 key 是单条边，不是整条路径长度。',
    highlight: [start],
    mutate: (s) => {
      s.showWeights = true;
      s.mstEdges = [];
      s.visited = [];
      s.current = start;
      s.next = null;
      s.dist = distView();
    },
  });

  while (visited.size < ids.length) {
    let pick: string | null = null;
    let best = INF;
    for (const id of ids) {
      if (!visited.has(id) && (keys.get(id) ?? INF) < best) {
        best = keys.get(id) ?? INF;
        pick = id;
      }
    }
    if (pick === null) break;
    const selected = pick;
    visited.add(selected);
    const p = parent.get(selected);
    if (p !== undefined) {
      mst.push([p, selected]);
      total += best;
    }

    rec.record({
      type: 'visit',
      title: p === undefined ? `起点 ${selected} 进树` : `选最小边 ${p}-${selected}（权 ${best}），${selected} 进树`,
      description:
        p === undefined
          ? ''
          : `当前生成树总权值 ${total}。已进树的顶点：${[...visited].join('、')}。`,
      highlight: [selected, ...(p !== undefined ? [p] : [])],
      mutate: (s) => {
        s.visited = [...visited];
        s.current = selected;
        s.next = null;
        s.mstEdges = [...mst];
        s.dist = distView();
      },
    });

    for (const e of outEdges(state, selected)) {
      const known = keys.get(e.to) ?? INF;
      if (!visited.has(e.to) && e.weight < known) {
        keys.set(e.to, e.weight);
        parent.set(e.to, selected);
        rec.record({
          type: 'move',
          title: `更新 key[${e.to}]：${Number.isFinite(known) ? known : '∞'} → ${e.weight}（连到 ${selected}）`,
          description: `顶点 ${e.to} 找到了更便宜的接树方式。`,
          highlight: [selected, e.to],
          mutate: (s) => {
            s.next = e.to;
            s.dist = distView();
          },
        });
      } else if (!visited.has(e.to)) {
        rec.record({
          type: 'compare',
          title: `边 ${selected}-${e.to} 权 ${e.weight}，不优于 key[${e.to}] = ${Number.isFinite(known) ? known : '∞'}，保留原选择`,
          description: 'Prim 只关心到树的最近一条边。',
          highlight: [selected, e.to],
          mutate: (s) => {
            s.next = e.to;
            s.dist = distView();
          },
        });
      }
    }
  }

  rec.record({
    type: 'mark',
    title: visited.size === ids.length ? `Prim 完成：MST 总权值 ${total}` : 'Prim 结束：图不连通，得到最小生成森林',
    description: `生成树边：${mst.map(([u, v]) => `${u}-${v}`).join('、') || '（无）'}。`,
    variables: [{ name: 'MST 权值', kind: 'int', value: String(total) }],
    highlight: mst.flat(),
    mutate: (s) => {
      s.current = null;
      s.next = null;
      s.visited = [...visited];
      s.mstEdges = [...mst];
    },
  });

  return rec.finish();
}

/* ============ Kruskal ============ */

class UnionFind {
  private readonly parent = new Map<string, string>();

  constructor(ids: string[]) {
    for (const id of ids) this.parent.set(id, id);
  }

  find(x: string): string {
    const p = this.parent.get(x);
    if (p === undefined || p === x) return x;
    const root = this.find(p);
    this.parent.set(x, root);
    return root;
  }

  union(a: string, b: string): boolean {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return false;
    this.parent.set(ra, rb);
    return true;
  }
}

export function kruskalMst(state: GraphState): MstResult {
  const ids = Object.keys(state.nodes);
  const uf = new UnionFind(ids);
  const sorted = uniqueEdges(state).sort((a, b) => a.weight - b.weight);
  const mst: Array<[string, string]> = [];
  let total = 0;
  for (const e of sorted) {
    if (uf.union(e.from, e.to)) {
      mst.push([e.from, e.to]);
      total += e.weight;
    }
  }
  return { mst, total, visited: ids, connected: mst.length === Math.max(ids.length - 1, 0) };
}

export function kruskalSteps(state: GraphState): VizOutcome<GraphState> {
  const rec = new StepRecorder<GraphState>(state);
  const ids = Object.keys(state.nodes);
  if (ids.length === 0) {
    rec.fail('空图', '至少需要一个顶点。', 0);
    return rec.finish();
  }
  const uf = new UnionFind(ids);
  const sorted = uniqueEdges(state).sort((a, b) => a.weight - b.weight);
  const mst: Array<[string, string]> = [];
  let total = 0;

  rec.record({
    type: 'init',
    title: `Kruskal：把 ${sorted.length} 条边按权值从小到大排序`,
    description: `排序后：${sorted.map((e) => `${e.from}-${e.to}(${e.weight})`).join('、') || '（无边）'}。`,
    beginnerNote: 'Kruskal 是"加边"思路：每次拿当前最小的边，只要它不形成环就加入生成树。判环用并查集：两端已经在同一集合就会成环。',
    mutate: (s) => {
      s.showWeights = true;
      s.mstEdges = [];
      s.visited = [];
      s.current = null;
      s.next = null;
      s.frontier = [];
      s.frontierKind = null;
    },
  });

  for (const e of sorted) {
    const rootA = uf.find(e.from);
    const rootB = uf.find(e.to);
    if (rootA !== rootB) {
      uf.union(e.from, e.to);
      mst.push([e.from, e.to]);
      total += e.weight;
      rec.record({
        type: 'insert',
        title: `加入边 ${e.from}-${e.to}（权 ${e.weight}）：两端不在同一集合，不会成环`,
        description: `生成树总权值 ${total}，已有 ${mst.length} 条边。`,
        highlight: [e.from, e.to],
        mutate: (s) => {
          s.mstEdges = [...mst];
          s.current = e.from;
          s.next = e.to;
          s.visited = [...new Set(mst.flat())];
        },
      });
    } else {
      rec.record({
        type: 'compare',
        title: `跳过边 ${e.from}-${e.to}（权 ${e.weight}）：两端已连通，加入会成环`,
        description: '并查集判断两端是否已在同一棵树中。',
        highlight: [e.from, e.to],
        mutate: (s) => {
          s.current = e.from;
          s.next = e.to;
        },
      });
    }
    if (mst.length === Math.max(ids.length - 1, 0)) break;
  }

  rec.record({
    type: 'mark',
    title: mst.length === Math.max(ids.length - 1, 0) ? `Kruskal 完成：MST 总权值 ${total}` : 'Kruskal 结束：图不连通，得到最小生成森林',
    description: `生成树边：${mst.map(([u, v]) => `${u}-${v}`).join('、') || '（无）'}。`,
    highlight: mst.flat(),
    mutate: (s) => {
      s.current = null;
      s.next = null;
      s.mstEdges = [...mst];
      s.visited = [...new Set(mst.flat())];
    },
  });

  return rec.finish();
}

/* ============ Dijkstra ============ */

export interface DijkstraResult {
  dist: Record<string, number | null>;
  parent: Record<string, string | null>;
  order: string[];
}

export function dijkstraDirect(state: GraphState, start: string): DijkstraResult {
  const ids = Object.keys(state.nodes);
  const dist: Record<string, number | null> = {};
  const parent: Record<string, string | null> = {};
  const done = new Set<string>();
  for (const id of ids) {
    dist[id] = null;
    parent[id] = null;
  }
  if (!ids.includes(start)) return { dist, parent, order: [] };
  dist[start] = 0;
  const order: string[] = [];
  while (done.size < ids.length) {
    let pick: string | null = null;
    let best = INF;
    for (const id of ids) {
      const d = dist[id];
      if (!done.has(id) && d !== null && d !== undefined && d < best) {
        best = d;
        pick = id;
      }
    }
    if (pick === null) break;
    done.add(pick);
    order.push(pick);
    for (const e of outEdges(state, pick)) {
      if (done.has(e.to)) continue;
      const old = dist[e.to];
      const candidate = best + e.weight;
      if (old === null || old === undefined || candidate < old) {
        dist[e.to] = candidate;
        parent[e.to] = pick;
      }
    }
  }
  return { dist, parent, order };
}

export function dijkstraSteps(state: GraphState, start: string): VizOutcome<GraphState> {
  const rec = new StepRecorder<GraphState>(state);
  if (state.nodes[start] === undefined) {
    rec.fail('起点不存在', `图中没有顶点 ${start}。`, 0);
    return rec.finish();
  }
  const ids = Object.keys(state.nodes);
  const dist: Record<string, number | null> = {};
  const parent: Record<string, string | null> = {};
  const done = new Set<string>();
  for (const id of ids) {
    dist[id] = null;
    parent[id] = null;
  }
  dist[start] = 0;
  const order: string[] = [];

  rec.record({
    type: 'init',
    title: `Dijkstra 从 ${start} 出发：dist[${start}] = 0，其余为 ∞`,
    description: '每轮从未确定的顶点中选 dist 最小的，把它"确定"下来，再用它松弛邻居。',
    beginnerNote: '为什么 dist 最小的顶点可以立刻确定？因为所有边权非负，绕别的路只会更长。这就是贪心选择成立的原因。',
    highlight: [start],
    mutate: (s) => {
      s.showWeights = true;
      s.dist = { ...dist };
      s.visited = [];
      s.current = start;
      s.next = null;
    },
  });

  while (done.size < ids.length) {
    let pick: string | null = null;
    let best = INF;
    for (const id of ids) {
      const d = dist[id];
      if (!done.has(id) && d !== null && d !== undefined && d < best) {
        best = d;
        pick = id;
      }
    }
    if (pick === null) break;
    const u = pick;
    done.add(u);
    order.push(u);
    rec.record({
      type: 'visit',
      title: `确定 ${u}：dist[${u}] = ${best}`,
      description: `这是从 ${start} 到 ${u} 的最短距离。接下来用它更新邻居。`,
      highlight: [u],
      mutate: (s) => {
        s.visited = [...done];
        s.current = u;
        s.next = null;
        s.dist = { ...dist };
      },
    });

    for (const e of outEdges(state, u)) {
      if (done.has(e.to)) continue;
      const old = dist[e.to];
      const candidate = best + e.weight;
      if (old === null || old === undefined || candidate < old) {
        dist[e.to] = candidate;
        parent[e.to] = u;
        rec.record({
          type: 'move',
          title: `松弛 ${u}→${e.to}：dist[${e.to}] ${old === null || old === undefined ? '∞' : old} → ${candidate}`,
          description: `经过 ${u} 的路径更短：${best} + ${e.weight} = ${candidate}。`,
          highlight: [u, e.to],
          mutate: (s) => {
            s.next = e.to;
            s.dist = { ...dist };
          },
        });
      } else {
        rec.record({
          type: 'compare',
          title: `比较 ${u}→${e.to}：${best} + ${e.weight} = ${candidate} ≥ dist[${e.to}] = ${old}`,
          description: '经过当前顶点不会更短，保留原距离。',
          highlight: [u, e.to],
          mutate: (s) => {
            s.next = e.to;
            s.dist = { ...dist };
          },
        });
      }
    }
  }

  const distText = order.map((id) => `${id}=${dist[id] ?? '∞'}`).join('，');
  rec.record({
    type: 'mark',
    title: `Dijkstra 完成：${distText}`,
    description: `确定顺序：${order.join(' → ')}。不可达顶点保持 ∞。`,
    highlight: order,
    mutate: (s) => {
      s.current = null;
      s.next = null;
      s.visited = [...done];
      s.dist = { ...dist };
    },
  });

  return rec.finish();
}

/* ============ Floyd ============ */

export interface FloydResult {
  ids: string[];
  matrix: Array<Array<number | null>>;
}

export function floydDirect(state: GraphState): FloydResult {
  const ids = Object.keys(state.nodes);
  const index = new Map(ids.map((id, i) => [id, i]));
  const matrix: number[][] = ids.map((_, i) => ids.map((__, j) => (i === j ? 0 : INF)));
  for (const e of state.edges) {
    const i = index.get(e.from);
    const j = index.get(e.to);
    if (i === undefined || j === undefined) continue;
    matrix[i]![j] = Math.min(matrix[i]![j]!, edgeWeight(e));
    if (!state.directed) matrix[j]![i] = Math.min(matrix[j]![i]!, edgeWeight(e));
  }
  for (let k = 0; k < ids.length; k++) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = 0; j < ids.length; j++) {
        const via = matrix[i]![k]! + matrix[k]![j]!;
        if (via < matrix[i]![j]!) matrix[i]![j] = via;
      }
    }
  }
  return {
    ids,
    matrix: matrix.map((row) => row.map((v) => (Number.isFinite(v) ? v : null))),
  };
}

export function floydSteps(state: GraphState): VizOutcome<GraphState> {
  const rec = new StepRecorder<GraphState>(state);
  const ids = Object.keys(state.nodes);
  if (ids.length === 0) {
    rec.fail('空图', '至少需要一个顶点。', 0);
    return rec.finish();
  }
  const index = new Map(ids.map((id, i) => [id, i]));
  const matrix: number[][] = ids.map((_, i) => ids.map((__, j) => (i === j ? 0 : INF)));
  for (const e of state.edges) {
    const i = index.get(e.from);
    const j = index.get(e.to);
    if (i === undefined || j === undefined) continue;
    matrix[i]![j] = Math.min(matrix[i]![j]!, edgeWeight(e));
    if (!state.directed) matrix[j]![i] = Math.min(matrix[j]![i]!, edgeWeight(e));
  }
  const fmt = (m: number[][]): string =>
    ids.map((id, i) => `${id}: [${m[i]!.map((v) => (Number.isFinite(v) ? String(v) : '∞')).join(', ')}]`).join('；');

  rec.record({
    type: 'init',
    title: 'Floyd：初始距离矩阵 = 直接边的权值',
    description: `${fmt(matrix)}。对角线为 0，无边为 ∞。`,
    beginnerNote: 'Floyd 是动态规划：dp[i][j] 表示只允许经过前 k 个顶点时的最短路。逐个放开中转顶点 k，尝试用 i→k→j 更新 i→j。',
    mutate: (s) => {
      s.showWeights = true;
      s.current = null;
      s.next = null;
      s.dist = Object.fromEntries(ids.map((id) => [id, null]));
    },
  });

  for (let k = 0; k < ids.length; k++) {
    let updates = 0;
    for (let i = 0; i < ids.length; i++) {
      for (let j = 0; j < ids.length; j++) {
        const via = matrix[i]![k]! + matrix[k]![j]!;
        if (via < matrix[i]![j]!) {
          matrix[i]![j] = via;
          updates += 1;
        }
      }
    }
    const row: Record<string, number | null> = {};
    for (let j = 0; j < ids.length; j++) {
      const v = matrix[k]![j]!;
      row[ids[j]!] = Number.isFinite(v) ? v : null;
    }
    rec.record({
      type: updates > 0 ? 'assign' : 'compare',
      title: `以 ${ids[k]} 为中转：更新 ${updates} 个距离`,
      description: `${updates > 0 ? '本轮有更短路径。' : '没有路径能因它变短。'}当前矩阵：${fmt(matrix)}。`,
      highlight: [ids[k]!],
      mutate: (s) => {
        s.current = ids[k]!;
        s.next = null;
        s.dist = row;
      },
    });
  }

  const result = matrix.map((row) => row.map((v) => (Number.isFinite(v) ? v : null)));
  rec.record({
    type: 'mark',
    title: 'Floyd 完成：任意两点间最短距离',
    description: `${ids.map((id, i) => `${id}: [${result[i]!.map((v) => (v === null ? '∞' : String(v))).join(', ')}]`).join('；')}。时间复杂度 O(n³)，空间 O(n²)。`,
    mutate: (s) => {
      s.current = null;
      s.dist = Object.fromEntries(ids.map((id, i) => [id, result[0]?.[i] ?? null]));
    },
  });

  return rec.finish();
}

/* ============ 拓扑排序 ============ */

export interface TopoResult {
  order: string[];
  ok: boolean;
}

export function topoDirect(state: GraphState): TopoResult {
  const ids = Object.keys(state.nodes);
  const indeg = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const e of state.edges) {
    if (indeg.has(e.to)) indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  }
  const queue = ids.filter((id) => (indeg.get(id) ?? 0) === 0);
  const order: string[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    order.push(u);
    for (const e of state.edges) {
      if (e.from !== u) continue;
      const d = (indeg.get(e.to) ?? 0) - 1;
      indeg.set(e.to, d);
      if (d === 0) queue.push(e.to);
    }
  }
  return { order, ok: order.length === ids.length };
}

export function topoSteps(state: GraphState): VizOutcome<GraphState> {
  const rec = new StepRecorder<GraphState>(state);
  if (!state.directed) {
    rec.fail('拓扑排序要求有向图', '无向图没有"入度"概念。请使用有向图实验室（顶点 ; A->B B->C）。', 0);
    return rec.finish();
  }
  const ids = Object.keys(state.nodes);
  if (ids.length === 0) {
    rec.fail('空图', '至少需要一个顶点。', 0);
    return rec.finish();
  }
  const indeg = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const e of state.edges) {
    if (indeg.has(e.to)) indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  }
  const queue = ids.filter((id) => (indeg.get(id) ?? 0) === 0);
  const order: string[] = [];

  rec.record({
    type: 'init',
    title: `拓扑排序：先找入度为 0 的顶点`,
    description: `入度：${ids.map((id) => `${id}:${indeg.get(id)}`).join('，')}。入度 0 表示没有前置依赖。`,
    highlight: queue,
    mutate: (s) => {
      s.frontier = [...queue];
      s.frontierKind = 'queue';
      s.topoOrder = [];
      s.current = null;
      s.next = null;
    },
  });

  while (queue.length > 0) {
    const u = queue.shift()!;
    order.push(u);
    rec.record({
      type: 'visit',
      title: `输出 ${u}（当前入度 0）`,
      description: `拓扑序：${order.join(' → ')}。队列中还有：${queue.join('、') || '空'}。`,
      highlight: [u],
      mutate: (s) => {
        s.current = u;
        s.topoOrder = [...order];
        s.frontier = [...queue];
      },
    });
    for (const e of state.edges) {
      if (e.from !== u) continue;
      const before = indeg.get(e.to) ?? 0;
      const after = before - 1;
      indeg.set(e.to, after);
      if (after === 0) queue.push(e.to);
      rec.record({
        type: 'move',
        title: `删除边 ${u}→${e.to}：入度 ${before} → ${after}${after === 0 ? '，入队' : ''}`,
        description: after === 0 ? `${e.to} 的前置任务全部完成，可以处理了。` : `${e.to} 还有前置依赖。`,
        highlight: [u, e.to],
        mutate: (s) => {
          s.next = e.to;
          s.current = u;
          s.frontier = [...queue];
        },
      });
    }
  }

  const ok = order.length === ids.length;
  if (!ok) {
    rec.record({
      type: 'error',
      title: '拓扑排序失败：图中存在环',
      description: `只输出了 ${order.length}/${ids.length} 个顶点。剩下顶点互相依赖，永远等不到入度 0。`,
      mutate: (s) => {
        s.current = null;
        s.next = null;
        s.frontier = [];
        s.topoOrder = [...order];
      },
    });
    return rec.finish();
  }

  rec.record({
    type: 'mark',
    title: `拓扑排序完成：${order.join(' → ')}`,
    description: '所有顶点都输出了，图中无环，是一个 DAG（有向无环图）。',
    highlight: order,
    mutate: (s) => {
      s.current = null;
      s.next = null;
      s.frontier = [];
      s.frontierKind = null;
      s.topoOrder = [...order];
    },
  });

  return rec.finish();
}
