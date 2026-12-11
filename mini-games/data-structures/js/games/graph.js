(function () {
  "use strict";

  const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  // 在入队时登记距离与前驱，同一站点即使被多条道路发现也只入队一次。
  function bfs(adjacency, start) {
    if (!owns(adjacency, start)) return { order: [], distance: {}, parent: {} };
    const queue = [start];
    const distance = new Map([[start, 0]]);
    const parent = new Map([[start, null]]);
    for (let front = 0; front < queue.length; front++) {
      const current = queue[front];
      for (const neighbor of adjacency[current]) {
        if (!owns(adjacency, neighbor) || distance.has(neighbor)) continue;
        distance.set(neighbor, distance.get(current) + 1);
        parent.set(neighbor, current);
        queue.push(neighbor);
      }
    }
    return { order: queue, distance: Object.fromEntries(distance), parent: Object.fromEntries(parent) };
  }

  function shortestPath(parent, start, target) {
    if (!owns(parent, start) || !owns(parent, target)) return [];
    const path = [];
    const visited = new Set();
    let current = target;
    while (current !== null && current !== undefined && owns(parent, current) && !visited.has(current)) {
      visited.add(current);
      path.push(current);
      if (current === start) return path.reverse();
      current = parent[current];
    }
    return [];
  }

  function create({ preset = 0, random = Math.random, mode = "adventure" } = {}) {
    const experiment = preset === 1 ? 1 : 0;
    const draw = count => Math.min(count - 1, Math.max(0, Math.floor(random() * count)));
    const variant = draw(3);
    const mirror = draw(2) === 1;
    const places = ["水闸", "钟楼", "药房", "泵站"];
    for (let i = places.length - 1; i > 0; i--) {
      const j = draw(i + 1);
      [places[i], places[j]] = [places[j], places[i]];
    }
    const targetName = ["避难所", "诊疗站", "安置点"][draw(3)];
    const nodes = [
      { id: "s", label: "起", name: "指挥所", x: 50, y: 10 },
      { id: "a", label: "甲", name: places[0], x: 22, y: 31 },
      { id: "b", label: "乙", name: places[1], x: 78, y: 31 },
      { id: "c", label: "丙", name: places[2], x: 22, y: 63 },
      { id: "d", label: "丁", name: places[3], x: 78, y: 63 },
      { id: "t", label: "终", name: targetName, x: 50, y: 89 }
    ];
    if (experiment) nodes.push({ id: "m", label: "中", name: "救援桥", x: 50, y: 47 });
    if (mirror) nodes.forEach(node => { node.x = 100 - node.x; });
    // 两条主路线始终存在；交叉道路改变去重时机，不破坏连通性。
    const edges = [["s", "a"], ["s", "b"], ["a", "c"], ["b", "d"], ["c", "t"], ["d", "t"]];
    edges.push([["a", "d"], ["b", "c"], ["c", "d"]][variant]);
    if (experiment) edges.push(["a", "m"], ["b", "m"], ["m", variant === 1 ? "d" : "c"]);
    const adjacency = Object.fromEntries(nodes.map(node => [node.id, []]));
    edges.forEach(([a, b]) => { adjacency[a].push(b); adjacency[b].push(a); });
    const result = bfs(adjacency, "s");
    const pathLength = shortestPath(result.parent, "s", "t").length;
    return {
      preset: experiment, mode, variant, nodes, edges, adjacency, start: "s", target: "t",
      phase: "start", queue: [], current: null, distance: {}, parent: {}, expanded: [], route: [],
      progress: 0, total: nodes.length * 3 + pathLength
    };
  }

  const pendingNeighbors = state => state.current === null ? [] : state.adjacency[state.current].filter(id => !owns(state.distance, id));
  const nameOf = (state, id) => {
    const node = state.nodes.find(item => item.id === id);
    return node ? `${node.label}·${node.name}` : "未知站点";
  };

  function act(state, id) {
    if (state.phase === "done") return { kind: "idle", message: "救援网络与最短路线已确认，终态已保留。" };
    if (typeof id !== "string") return { kind: "idle", message: "请选择救援站点或队列操作。" };
    const nodeId = id.startsWith("graph:node:") ? id.slice("graph:node:".length) : null;
    if (nodeId !== null && !owns(state.adjacency, nodeId)) return { kind: "idle", message: "城市中没有这个站点。" };
    if (id === "graph:start" || (state.phase === "start" && nodeId === state.start)) {
      if (state.phase !== "start") return { kind: "idle", message: "起点已入队，不要再次初始化。" };
      return { kind: "ok", state: { ...state, phase: "dequeue", queue: [state.start], distance: { [state.start]: 0 }, parent: { [state.start]: null }, progress: state.progress + 1 }, message: "起点标记为已发现，距离为 0，然后入队。下一步先从队头出队。" };
    }
    if (id === "graph:dequeue") {
      if (state.phase !== "dequeue") return { kind: "bad", message: state.phase === "expand" ? "当前站点尚在扩展，请先加入全部未发现邻居，再结束扩展。" : "现在不是出队阶段，请按当前子任务操作。" };
      const current = state.queue[0];
      if (current === undefined) return { kind: "idle", message: "队列为空，没有站点可出队。" };
      return { kind: "ok", state: { ...state, queue: state.queue.slice(1), current, phase: "expand", progress: state.progress + 1 }, message: `${nameOf(state, current)} 从队头出队。现在只扩展它的邻接表。` };
    }
    if (id === "graph:finish") {
      if (state.phase !== "expand") return { kind: "idle", message: "请先显式出队，才能结束该站点的扩展。" };
      const pending = pendingNeighbors(state);
      if (pending.length) return { kind: "bad", message: `${nameOf(state, state.current)} 还有 ${pending.length} 个未发现邻居，请先逐个入队。` };
      const phase = state.queue.length ? "dequeue" : "route";
      return { kind: "ok", state: { ...state, expanded: state.expanded.concat(state.current), current: null, phase, progress: state.progress + 1 }, message: phase === "dequeue" ? "当前邻接表已处理完。下一站必须从队头取出。" : "所有站点已扩展，队列清空。请从终点沿前驱回溯最短路线。" };
    }
    if (nodeId === null) return { kind: "idle", message: "这不是救援网络的操作。" };
    if (state.phase === "start") return { kind: "bad", message: "BFS 从指挥所开始，先把起点标记并入队。" };
    if (state.phase === "dequeue") return { kind: "bad", message: "先点击“队头出队”，不能直接挑选地图站点开始扩展。" };
    if (state.phase === "expand") {
      if (owns(state.distance, nodeId)) return { kind: "bad", message: "这个站点已在首次入队时标记，不管另一条路是否连到它，都不能重复入队。" };
      if (!state.adjacency[state.current].includes(nodeId)) return { kind: "bad", message: `${nameOf(state, nodeId)} 不在当前 ${nameOf(state, state.current)} 的邻接表里；不能从整片已亮区域任意跳站。` };
      const distance = state.distance[state.current] + 1;
      return { kind: "ok", state: { ...state, queue: state.queue.concat(nodeId), distance: { ...state.distance, [nodeId]: distance }, parent: { ...state.parent, [nodeId]: state.current }, progress: state.progress + 1 }, message: `${nameOf(state, nodeId)} 首次发现并入队：距离 ${distance}，前驱是 ${nameOf(state, state.current)}。` };
    }
    if (state.phase === "route") {
      const expected = state.route.length ? state.parent[state.route[state.route.length - 1]] : state.target;
      if (nodeId !== expected) return { kind: "bad", message: state.route.length ? `沿首次发现的前驱回退：下一站是 ${nameOf(state, expected)}；已确认的路径保留。` : "先点击终点，再沿前驱逐站回到起点。" };
      const route = state.route.concat(nodeId);
      const finished = nodeId === state.start;
      return { kind: "ok", state: { ...state, route, phase: finished ? "done" : "route", progress: state.progress + 1 }, message: finished ? `路线确认！从起点到终点最少 ${state.distance[state.target]} 条道路。` : `已回溯 ${nameOf(state, nodeId)}，继续找它的前驱。` };
    }
    return { kind: "idle", message: "当前无需执行该操作。" };
  }

  const code = `#include <stddef.h>
#define MAXV 7
typedef struct Edge {
    int to;
    struct Edge *next;
} Edge;
void bfs(Edge *adj[], int n, int start,
         int dist[], int parent[]) {
    int queue[MAXV], front = 0, rear = 0;
    for (int i = 0; i < n; ++i) {
        dist[i] = -1; parent[i] = -1;
    }
    dist[start] = 0; // 入队时标记，而非出队时
    queue[rear++] = start;
    while (front < rear) {
        int u = queue[front++]; // 先从队头出队
        for (const Edge *e = adj[u]; e != NULL; e = e->next) {
            int v = e->to;
            if (dist[v] != -1) continue; // 去重
            dist[v] = dist[u] + 1;
            parent[v] = u;
            queue[rear++] = v;
        } // 所有邻居处理完，才结束本次扩展
    }
}
int route_back(int target, const int parent[], int out[]) {
    int count = 0;
    for (int v = target; v != -1; v = parent[v]) {
        out[count++] = v; // 终点沿前驱回溯至起点
    }
    return count; // 逆序读取 out 即起点到终点的路线
}`;

  function view(state) {
    const finished = state.phase === "done";
    const discovered = Object.keys(state.distance);
    const pending = pendingNeighbors(state);
    let title, task, hint, guide, lines;
    if (state.phase === "start") {
      title = "发出第一支救援队";
      task = "通信恢复：每条道路均需一程。先将指挥所标记并入队，寻找通往终点的最短路线。";
      hint = "BFS 使用先进先出队列。起点距离为 0，入队时立即标记，避免多条道路重复发现。";
      guide = "graph:start"; lines = [13, 14];
    } else if (state.phase === "dequeue") {
      title = "从队头出队";
      task = `下一站是队头的 ${nameOf(state, state.queue[0])}。点击“队头出队”，打开它的邻接表。`;
      hint = "不能随意从地图挑站点扩展。只有显式出队后，才能为当前站点发现邻居。";
      guide = "graph:dequeue"; lines = [15, 16];
    } else if (state.phase === "expand") {
      title = `扩展 ${nameOf(state, state.current)}`;
      task = pending.length ? `点击当前站点的未发现邻居入队，还有 ${pending.length} 个。邻居之间可以任选顺序。` : "当前站点已无未发现邻居。点击“结束本次扩展”，之后才能取下一位队头。";
      hint = pending.length ? `只查看 ${nameOf(state, state.current)} 的邻接表：${state.adjacency[state.current].map(id => nameOf(state, id)).join("、")}。已发现的站点要跳过。` : "重复道路不是新站点。每站首次入队就已标记，所以只能入队一次。";
      guide = pending.length ? `graph:node:${pending[0]}` : "graph:finish";
      lines = pending.length ? [17, 19, 20, 21, 22] : [23, 24];
    } else if (state.phase === "route") {
      title = "沿前驱找回最短路线";
      const next = state.route.length ? state.parent[state.route[state.route.length - 1]] : state.target;
      task = state.route.length ? `当前回溯到 ${nameOf(state, state.route[state.route.length - 1])}，请点击其前驱 ${nameOf(state, next)}。` : `先点击终点 ${nameOf(state, state.target)}，再沿首次发现的前驱回到起点。`;
      hint = `无权图中，BFS 首次发现终点时距离已最短：${state.distance[state.target]} 条道路。若有等长路线，首次入队时选定一条即可。`;
      guide = `graph:node:${next}`; lines = [26, 28, 29];
    } else {
      title = "救援通路已打通";
      task = `所有站点完成分层搜索；已确认通往 ${nameOf(state, state.target)} 的一条最短路线。`;
      hint = "每条道路权重相同，首次发现时得到最短距离；并行路线可以等长，前驱只保留首次发现。";
      lines = [31];
    }
    const byId = Object.fromEntries(state.nodes.map(node => [node.id, node]));
    const edges = state.edges.map(([a, b]) => {
      const route = state.route.some((id, index) => index > 0 && ((id === a && state.route[index - 1] === b) || (id === b && state.route[index - 1] === a)));
      const lit = a === state.current || b === state.current;
      return `<line class="map-edge${lit ? " lit" : ""}${route ? " route" : ""}" x1="${G.esc(byId[a].x)}" y1="${G.esc(byId[a].y)}" x2="${G.esc(byId[b].x)}" y2="${G.esc(byId[b].y)}"/>`;
    }).join("");
    const buttons = state.nodes.map((node, index) => {
      const seen = owns(state.distance, node.id);
      const active = state.current === node.id || state.route[state.route.length - 1] === node.id;
      const classes = ["map-node", seen ? "is-done" : "", active ? "is-current" : "", node.id === state.target ? "is-target" : ""].filter(Boolean).join(" ");
      const layer = seen ? `${state.distance[node.id]} 层` : "未发现";
      return G.UI.action(`graph:node:${node.id}`, `<span>${G.esc(node.label)}</span><span class="node-name">${G.esc(node.name)}</span><span class="node-name">${G.esc(layer)}</span>`, { label: `${node.label}，${node.name}，${layer}${state.expanded.includes(node.id) ? "，已扩展" : ""}${node.id === state.target ? "，救援终点" : ""}`, hotkey: String(index + 1), className: classes, style: `left:${node.x}%;top:${node.y}%`, disabled: finished });
    }).join("");
    const track = state.queue.map((id, index) => `<span class="data-chip${index === 0 ? " is-current" : ""}">${G.esc(nameOf(state, id))}</span>`).join("") || "<span class=\"board-note\">队列为空</span>";
    const maxLayer = discovered.length ? Math.max(...Object.values(state.distance)) : -1;
    const layers = Array.from({ length: maxLayer + 1 }, (_, layer) => `<div class="board-strip"><span class="board-caption">距离 ${G.esc(layer)} 层</span>${state.nodes.filter(node => state.distance[node.id] === layer).map(node => `<span class="data-chip${state.expanded.includes(node.id) ? " is-done" : ""}">${G.esc(nameOf(state, node.id))}</span>`).join("")}</div>`).join("");
    const adjacency = state.nodes.map(node => `<div class="board-strip${node.id === state.current ? " is-current" : ""}"><span class="board-caption">${G.esc(nameOf(state, node.id))} →</span><span>${G.esc(state.adjacency[node.id].map(id => nameOf(state, id)).join("、"))}</span></div>`).join("");
    const path = state.route.length ? `<p class="board-caption">${finished ? "最终最短路线：起点 → 终点" : "回溯记录：终点 → 起点"}</p><div class="board-strip">${(finished ? state.route.slice().reverse() : state.route).map(id => `<span class="data-chip is-done">${G.esc(nameOf(state, id))}</span>`).join("<span aria-hidden=\"true\">→</span>")}</div>` : "";
    const actions = finished ? "" : state.phase === "start" ? G.UI.action("graph:start", "标记起点并入队", { label: "将指挥所距离设为零，标记并入队", kind: "primary" }) : state.phase === "dequeue" || state.phase === "expand" ? G.UI.action("graph:dequeue", "队头出队", { label: "从队头出队，打开当前站点扩展", kind: state.phase === "dequeue" ? "primary" : "plain", disabled: state.phase !== "dequeue" }) + G.UI.action("graph:finish", "结束本次扩展", { label: "确认当前站点未发现的邻居均已入队，结束扩展", kind: pending.length === 0 && state.phase === "expand" ? "primary" : "plain", disabled: state.phase !== "expand" }) : "";
    return {
      step: state.progress, total: state.total, done: finished, title, task, hint, guide,
      board: `<p class="board-caption">城市救援 · 每条道路一程 · 终点：${G.esc(nameOf(state, state.target))}</p><div class="node-map map-graph"><svg class="map-edges" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">${edges}</svg>${buttons}</div><p class="map-legend">亮起即已发现并入队；当前站点亮边表示正在扩展，路线色表示已回溯的最短路线。</p><p class="board-caption">待扩展队列：队头 → 队尾${state.current ? ` · 正在扩展：${G.esc(nameOf(state, state.current))}` : ""}</p><div class="queue-track">${track}</div>${path}${state.current ? `<div class="board-strip is-current"><span class="board-caption">当前邻接表</span><span>${G.esc(nameOf(state, state.current))} → ${G.esc(state.adjacency[state.current].map(id => nameOf(state, id)).join("、"))}</span></div>` : ""}<details class="node-data" data-detail="graph-layers"${finished ? " open" : ""}><summary>查看距离分层与完整邻接表</summary>${layers}<p class="board-caption">真实邻接表 · 道路双向</p>${adjacency}</details>`,
      actions: `<div class="board-controls">${actions}</div>`,
      stats: [["已发现", `${discovered.length} / ${state.nodes.length}`], ["已扩展", `${state.expanded.length} / ${state.nodes.length}`], ["待出队", String(state.queue.length)], ["终点距离", owns(state.distance, state.target) ? String(state.distance[state.target]) : "未知"]],
      code, lines,
      note: "同一当前站点的未发现邻居可以任选顺序；入队立即标记，所以平行路线不会重复入队。",
      review: finished ? `最短路线：${state.route.slice().reverse().map(id => nameOf(state, id)).join(" → ")}，共 ${state.distance[state.target]} 条道路；每站只入队一次。` : undefined
    };
  }

  G.Missions.graph = { create, act, view, bfs, shortestPath };
})();
