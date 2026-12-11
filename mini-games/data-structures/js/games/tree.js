(function () {
  "use strict";

  const types = ["pre", "in", "post"];
  const names = ["前序", "中序", "后序"];
  const rules = ["根 → 左 → 右", "左 → 根 → 右", "左 → 右 → 根"];
  const positions = [[50, 14], [26, 43], [74, 43], [13, 77], [39, 77], [61, 77], [87, 77]];

  // 返回原节点，既用于三轮指引，也便于独立验证空树与遍历算法。
  function order(root, type) {
    const output = [];
    (function walk(node) {
      if (!node) return;
      if (type === "pre") output.push(node);
      walk(node.l);
      if (type === "in") output.push(node);
      walk(node.r);
      if (type === "post") output.push(node);
    })(root);
    return output;
  }

  function create({ preset = 0, random = Math.random, mode = "adventure" } = {}) {
    const experiment = preset === 1 ? 1 : 0;
    const draw = count => Math.min(count - 1, Math.max(0, Math.floor(random() * count)));
    const count = 5 + experiment + draw(2);
    const leaves = [3, 4, 5, 6];
    for (let i = leaves.length - 1; i > 0; i--) {
      const j = draw(i + 1);
      [leaves[i], leaves[j]] = [leaves[j], leaves[i]];
    }
    const included = [0, 1, 2].concat(leaves.slice(0, count - 3));
    const base = 11 + draw(20);
    const gap = 2 + draw(5);
    const values = Array.from({ length: 7 }, (_, i) => base + gap * i);
    for (let i = values.length - 1; i > 0; i--) {
      const j = draw(i + 1);
      [values[i], values[j]] = [values[j], values[i]];
    }
    const nodes = Array.from({ length: 7 }, (_, index) => included.includes(index) ? {
      id: `n${index}`, v: values[index], l: null, r: null,
      x: positions[index][0], y: positions[index][1], side: index === 0 ? "根" : index % 2 ? "左" : "右"
    } : null);
    nodes.forEach((node, index) => {
      if (!node) return;
      node.l = nodes[index * 2 + 1] || null;
      node.r = nodes[index * 2 + 2] || null;
    });
    return { preset: experiment, mode, root: nodes[0], stage: 0, phase: "visit", cursor: 0, progress: 0, completed: [[], [], []] };
  }

  function act(state, id) {
    if (state.phase === "done") return { kind: "idle", message: "三种遍历已经完成，可以对照同一棵树的结果。" };
    if (id === "tree:next") {
      if (state.phase !== "between") return { kind: "idle", message: "先完成当前遍历，再切换下一种。" };
      return { kind: "select", state: { ...state, stage: state.stage + 1, phase: "visit", cursor: 0 }, message: `树的形状保持不变。现在开始${names[state.stage + 1]}：${rules[state.stage + 1]}。` };
    }
    if (typeof id !== "string" || !id.startsWith("tree:node:")) return { kind: "idle", message: "请选择花园中的节点。" };
    const nodeId = id.slice("tree:node:".length);
    const nodes = order(state.root, types[state.stage]);
    if (!nodes.some(node => node.id === nodeId)) return { kind: "idle", message: "花园中没有这个节点。" };
    if (state.phase === "between") return { kind: "idle", message: "这一轮已完成，请确认切换下一种遍历。" };
    const expected = nodes[state.cursor];
    if (nodeId !== expected.id) {
      return { kind: "bad", message: `${names[state.stage]}按“${rules[state.stage]}”递归访问；下一次应访问 ${expected.v}。已有进度保留。` };
    }
    const completed = state.completed.map(sequence => sequence.slice());
    completed[state.stage].push(nodeId);
    const cursor = state.cursor + 1;
    const roundDone = cursor === nodes.length;
    const phase = roundDone ? (state.stage === 2 ? "done" : "between") : "visit";
    const message = roundDone ? `${names[state.stage]}完成。${state.stage === 2 ? "同树三序已全部记录。" : "先对照结果，再切换下一轮。"}` : `已记录 ${expected.v}；继续按${names[state.stage]}访问。`;
    return { kind: "ok", state: { ...state, completed, cursor, phase, progress: state.progress + 1 }, message };
  }

  function codeFor(stage) {
    const visits = ["    visit(t->value); // 前序：先访问根", "    visit(t->value); // 中序：左子树之后访问根", "    visit(t->value); // 后序：左右子树之后访问根"];
    const body = ["    if (t == NULL) return; // 空树直接返回"];
    if (stage === 0) body.push(visits[0]);
    body.push("    traverse(t->left);");
    if (stage === 1) body.push(visits[1]);
    body.push("    traverse(t->right);");
    if (stage === 2) body.push(visits[2]);
    return `#include <stddef.h>
typedef struct Node {
    int value;
    struct Node *left, *right;
} Node;
void visit(int value); // 由调用方实现记录操作
void traverse(const Node *t) {
${body.join("\n")}
}`;
  }

  function view(state) {
    const nodes = order(state.root, "pre");
    const visited = state.completed[state.stage];
    const finished = state.phase === "done";
    const between = state.phase === "between";
    const sequence = order(state.root, types[state.stage]);
    const byId = Object.fromEntries(nodes.map(node => [node.id, node]));
    const edges = nodes.map(node => [node.l, node.r].map((child, index) => {
      if (!child) return "";
      const lit = visited.includes(child.id) && visited.includes(node.id);
      return `<line class="map-edge${lit ? " lit" : ""}" x1="${G.esc(node.x)}" y1="${G.esc(node.y)}" x2="${G.esc(child.x)}" y2="${G.esc(child.y)}"/>`;
    }).join("")).join("");
    const branchLabels = nodes.map(node => [node.l, node.r].map((child, index) => child
      ? `<span class="branch-label" style="left:${G.esc((node.x + child.x) / 2)}%;top:${G.esc((node.y + child.y) / 2 - 2)}%">${index === 0 ? "左" : "右"}</span>` : "").join("")).join("");
    const buttons = nodes.map((node, index) => {
      const completed = visited.includes(node.id);
      const current = visited.length && visited[visited.length - 1] === node.id;
      const classes = ["map-node", completed ? "is-done" : "", current ? "is-current" : ""].filter(Boolean).join(" ");
      const content = `<span>${G.esc(node.v)}</span><span class="node-name">${G.esc(node.side)}</span>`;
      return G.UI.action(`tree:node:${node.id}`, content, { label: `访问节点 ${node.v}，${node.side === "根" ? "根节点" : `${node.side}孩子`}${completed ? "，本轮已访问" : ""}`, hotkey: String(index + 1), className: classes, style: `left:${node.x}%;top:${node.y}%`, disabled: finished || between });
    }).join("");
    const comparison = state.completed.map((ids, index) => {
      const chips = ids.map(id => `<span class="data-chip is-done">${G.esc(byId[id].v)}</span>`).join("");
      const status = index < state.stage || (index === state.stage && (between || finished)) ? "已完成" : index === state.stage ? "进行中" : "待开始";
      return `<div class="board-strip"><span class="board-caption">${names[index]} · ${rules[index]} · ${status}</span>${chips || "<span class=\"board-note\">尚未记录</span>"}</div>`;
    }).join("");
    const actions = between ? G.UI.action("tree:next", `保持这棵树，开始${names[state.stage + 1]}`, { label: `确认${names[state.stage]}结果并开始${names[state.stage + 1]}`, kind: "primary" }) : "";
    let title = `${names[state.stage]} · ${rules[state.stage]}`;
    let task = `让记忆花园恢复第 ${state.stage + 1} 层记忆。按${names[state.stage]}依次访问所有节点。`;
    if (between) {
      title = `${names[state.stage]}已记录`;
      task = `这棵树保持不变。对照下方${names[state.stage]}结果，再点击按钮开始${names[state.stage + 1]}。`;
    } else if (finished) {
      title = "三序拼出完整记忆";
      task = "同一棵树的前、中、后序均已完成。对照三行结果，观察根节点出现的位置。";
    }
    return {
      step: state.progress, total: nodes.length * 3, done: finished, title, task,
      hint: `${names[state.stage]}：${rules[state.stage]}。每到一个子树仍用同样规则；空分支直接返回。左右关系以连线标记为准，误点不会清空记录。`,
      guide: finished ? undefined : between ? "tree:next" : `tree:node:${sequence[state.cursor].id}`,
      board: `<p class="board-caption">记忆花园 · 根节点 ${G.esc(state.root.v)} · 同一棵树完成三序</p><div class="node-map map-tree"><svg class="map-edges" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">${edges}</svg>${branchLabels}${buttons}</div><p class="map-legend">左、右标在分支上；节点副标签表示它相对父节点的位置。填亮表示本轮已访问。</p>${comparison}`,
      actions: `<div class="board-controls">${actions}</div>`,
      stats: [["本轮", `${names[state.stage]} / 第 ${state.stage + 1} 轮`], ["本轮进度", `${state.cursor} / ${nodes.length}`], ["节点", String(nodes.length)], ["根", String(state.root.v)]],
      code: codeFor(state.stage), lines: [state.stage === 0 ? 9 : state.stage === 1 ? 10 : 11],
      note: "三轮只移动 visit 的位置，不改变树；这棵树不保证是二叉搜索树，中序不必递增。",
      review: finished ? `在同一棵 ${nodes.length} 节点树上完成三序：前序根先访、中序根居左子树之后、后序根最后访。` : undefined
    };
  }

  G.Missions.tree = { create, act, view, order };
})();
