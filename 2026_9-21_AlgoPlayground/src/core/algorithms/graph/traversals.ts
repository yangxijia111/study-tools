/**
 * BFS 与 DFS 的可视化生成器（邻居按字母序，访问序确定）。
 */
import type { GraphInput } from '../../registry';
import { makeGraphEmit, outNeighbors } from './common';
import type { ElementState } from '../../step/frame';
import type { VizStep } from '../../step/step';

/** BFS 伪代码：
 * 0 procedure bfs(G, s)
 * 1   s 入队并标记已发现
 * 2   while 队列非空 do
 * 3     u ← 出队
 * 4     访问 u
 * 5     for v ∈ u 的未发现邻居 do
 * 6       v 入队并标记已发现（dist[v] ← dist[u]+1，pred[v] ← u）
 * 7 end procedure
 */
export function* bfsGen(input: GraphInput): Generator<VizStep, void, void> {
  const graph = input.graph;
  const start = input.start!;
  const ctx = {
    dist: Object.fromEntries(graph.nodes.map((n) => [n.id, null])) as Record<string, number | null>,
    pred: Object.fromEntries(graph.nodes.map((n) => [n.id, null])) as Record<string, string | null>,
    counters: { visits: 0, comparisons: 0 },
  };
  const emit = makeGraphEmit(graph, 'bfs', ctx);
  const discovered = new Set<string>([start]);
  const visited: string[] = [];
  ctx.dist[start] = 0;

  const frontierOf = (queue: string[]): { id: string; state: ElementState }[] =>
    queue.map((id) => ({ id, state: 'special' as ElementState }));

  yield emit({}, null, frontierOf([start]), 'queue', new Set(), new Set(), `初始：起点 ${start} 入队，dist[${start}]=0`, [1]);

  const queue: string[] = [start];
  while (queue.length > 0) {
    const u = queue.shift()!;
    ctx.counters.visits++;
    visited.push(u);
    yield emit(
      { [u]: 'active' },
      u,
      frontierOf(queue),
      'queue',
      new Set(),
      new Set(),
      `节点 ${u} 出队并访问（访问序第 ${visited.length} 个）`,
      [3, 4],
      { type: 'visit-node', nodeId: u, algorithm: 'bfs' },
    );
    for (const nb of outNeighbors(graph, u)) {
      if (discovered.has(nb.to)) continue;
      discovered.add(nb.to);
      queue.push(nb.to);
      ctx.dist[nb.to] = (ctx.dist[u] ?? 0) + 1;
      ctx.pred[nb.to] = u;
      ctx.counters.comparisons++;
      const edges = new Set([nb.edgeId]);
      yield emit(
        { [u]: 'active', [nb.to]: 'special' },
        u,
        frontierOf(queue),
        'queue',
        edges,
        new Set(),
        `邻居 ${nb.to} 未发现：入队，dist[${nb.to}]=${ctx.dist[nb.to]}，pred[${nb.to}]=${u}，队列：[${queue.join(', ')}]`,
        [5, 6],
        { type: 'frontier-add', nodeIds: [nb.to], container: 'queue' },
      );
    }
  }
  const okStates: Record<string, ElementState> = {};
  for (const v of visited) okStates[v] = 'success';
  const unreachable = graph.nodes.filter((n) => !discovered.has(n.id)).map((n) => n.id);
  const note = unreachable.length > 0 ? `；不可达节点：${unreachable.join(', ')}` : '';
  yield emit(okStates, null, [], 'none', new Set(), new Set(), `BFS 完成：访问序 [ ${visited.join(' → ')} ]${note}`, [2]);
}

/** DFS 伪代码（显式栈；弹出时才判定访问，允许栈中重复项——与递归 DFS 的访问序一致）：
 * 0 procedure dfs(G, s)
 * 1   s 入栈
 * 2   while 栈非空 do
 * 3     u ← 出栈
 * 4     if u 未访问 then 访问 u
 * 5     for v ∈ u 的未访问邻居（逆序）do
 * 6       v 入栈
 * 7 end procedure
 */
export function* dfsGen(input: GraphInput): Generator<VizStep, void, void> {
  const graph = input.graph;
  const start = input.start!;
  const ctx = {
    dist: Object.fromEntries(graph.nodes.map((n) => [n.id, null])) as Record<string, number | null>,
    pred: Object.fromEntries(graph.nodes.map((n) => [n.id, null])) as Record<string, string | null>,
    counters: { visits: 0, comparisons: 0 },
  };
  const emit = makeGraphEmit(graph, 'dfs', ctx);
  const visited = new Set<string>();
  const order: string[] = [];

  /** 栈项：(发现者 from, 目标 to)；渲染 frontier 用目标 id（栈可含重复目标，如实展示栈内容） */
  const frontierOf = (stack: { to: string }[]): { id: string; state: ElementState }[] =>
    stack.map((e) => ({ id: e.to, state: 'special' as ElementState }));

  yield emit({}, null, frontierOf([{ to: start }]), 'stack', new Set(), new Set(), `初始：起点 ${start} 入栈`, [1]);

  // 关键：入栈不预标记「已发现」。预标记版的访问序在大量图上与递归 DFS 不同
  //（邻居被过早标记，回溯后无法从更近的路径访问）；允许重复入栈、弹出已访问则跳过，
  // 才能复现递归版「深入第一个未访问邻居、回溯后继续」的顺序（与教科书一致）。
  const stack: { from: string; to: string }[] = [{ from: start, to: start }];
  while (stack.length > 0) {
    const { from, to: u } = stack.pop()!;
    if (visited.has(u)) continue;
    visited.add(u);
    order.push(u);
    ctx.counters.visits++;
    if (u === start) {
      ctx.dist[u] = 0;
    } else {
      // from 已访问、dist 已知：dist[u] = DFS 树深度（此前恒为 null，已访问节点也顶着 ∞ 徽标误导学习者）
      ctx.pred[u] = from;
      ctx.dist[u] = (ctx.dist[from] ?? 0) + 1;
    }
    yield emit(
      { [u]: 'active' },
      u,
      frontierOf(stack),
      'stack',
      new Set(),
      new Set(),
      `节点 ${u} 出栈并访问（访问序第 ${order.length} 个${u === start ? '' : `，DFS 树深度 ${ctx.dist[u]}`}）`,
      [3, 4],
      { type: 'visit-node', nodeId: u, algorithm: 'dfs' },
    );
    const nbs = outNeighbors(graph, u).filter((nb) => !visited.has(nb.to));
    if (nbs.length > 0) {
      ctx.counters.comparisons += nbs.length;
      // 逆序压栈：字母序小的最后压入、最先弹出（深入字母序最小的未访问邻居）
      for (const nb of [...nbs].reverse()) {
        stack.push({ from: u, to: nb.to });
      }
      const edges = new Set(nbs.map((nb) => nb.edgeId));
      const states: Record<string, ElementState> = { [u]: 'active' };
      for (const nb of nbs) states[nb.to] = 'special';
      yield emit(
        states,
        u,
        frontierOf(stack),
        'stack',
        edges,
        new Set(),
        `${u} 的未访问邻居 ${nbs.map((nb) => nb.to).join(', ')} 按逆序压栈（保证按字母序深入），栈：[${stack.map((e) => e.to).join(', ')}]`,
        [5, 6],
        { type: 'frontier-add', nodeIds: nbs.map((nb) => nb.to), container: 'stack' },
      );
    }
  }
  const okStates: Record<string, ElementState> = {};
  for (const v of order) okStates[v] = 'success';
  const unreachable = graph.nodes.filter((n) => !visited.has(n.id)).map((n) => n.id);
  const note = unreachable.length > 0 ? `；不可达节点：${unreachable.join(', ')}` : '';
  yield emit(okStates, null, [], 'none', new Set(), new Set(), `DFS 完成：访问序 [ ${order.join(' → ')} ]${note}`, [2]);
}
