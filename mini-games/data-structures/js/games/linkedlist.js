(function () {
  "use strict";

  const esc = value => G.esc(String(value));
  const FIND_CODE = [
    "typedef struct Node { int data; struct Node *next; } Node;",
    "/* C 片段：沿 next 寻找指定节点，不支持数组式跳转。 */",
    "Node *find(Node *head, int value) {",
    "    Node *p = head;",
    "    while (p != 0 && p->data != value)",
    "        p = p->next;",
    "    return p;",
    "}"
  ].join("\n");
  const INSERT_CODE = [
    "typedef struct Node { int data; struct Node *next; } Node;",
    "/* C 片段：x 已分配，且尚未接入链表。 */",
    "int insert_after(Node *p, Node *x) {",
    "    if (p == 0 || x == 0) return 0;",
    "    Node *saved = p->next;  // 先保存原后继",
    "    x->next = saved;       // 新节点先接住后半链",
    "    p->next = x;           // 再改前驱，不会丢链",
    "    return 1;",
    "}"
  ].join("\n");
  const DELETE_CODE = [
    "#include <stdlib.h>",
    "typedef struct Node { int data; struct Node *next; } Node;",
    "/* C 片段：被删除节点由 malloc 分配。 */",
    "int erase_after(Node *p) {",
    "    if (p == NULL || p->next == NULL) return 0;",
    "    Node *q = p->next;  // 保留待删节点地址",
    "    p->next = q->next;  // 先摘链，接住后继",
    "    free(q);           // 再释放节点内存",
    "    q = NULL;          // 不再解引用旧地址",
    "    return 1;",
    "}"
  ].join("\n");
  const TRACE_CODE = [
    "#include <stdio.h>",
    "typedef struct Node { int data; struct Node *next; } Node;",
    "/* C 片段：从入口验证最终可达路径。 */",
    "void inspect(const Node *head) {",
    "    const Node *p = head;",
    "    while (p != NULL) {",
    "        printf(\"%d \", p->data);",
    "        p = p->next;",
    "    }",
    "}"
  ].join("\n");

  function create({ preset = 0, random = Math.random, mode = "adventure" } = {}) {
    const pick = count => Math.min(count - 1, Math.max(0, Math.floor(random() * count)));
    const variant = Number(preset) === 1 ? 1 : 0;
    const length = 4 + variant;
    const base = 17 + pick(31);
    const gap = 5 + pick(4);
    const nodes = Array.from({ length }, (_, i) => ({
      id: `S${i + 1}`, value: base + i * gap,
      next: i + 1 < length ? `S${i + 2}` : null, freed: false
    }));
    const insertPosition = 1 + pick(length - 2);
    const insertAfter = nodes[insertPosition].id;
    const insertedId = "X";
    const deleteTarget = nodes[1 + pick(length - 1)].id;
    const final = nodes.map(node => node.id);
    final.splice(insertPosition + 1, 0, insertedId);
    const deletePredPosition = final.indexOf(deleteTarget) - 1;
    const deletePredId = final[deletePredPosition];
    final.splice(final.indexOf(deleteTarget), 1);
    nodes.push({ id: insertedId, value: base + length * gap + 2, next: null, freed: false });
    const order = nodes.map(node => node.id);
    // 物理摆放顺序和 next 顺序分离，让接线而非几何位置决定路径。
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = pick(i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    return {
      preset: variant, mode,
      route: ["北辰", "银河", "微光", "远星"][pick(4)],
      nodes, order, head: nodes[0].id,
      insertAfter, insertedId, deleteTarget, deletePredId,
      initialLength: length, expectedPath: final,
      phase: "findInsert", cursor: nodes[0].id, pred: null,
      saved: null, victim: null, verified: [], writes: 0, step: 0,
      total: insertPosition + deletePredPosition + length + 9
    };
  }

  const nodeAt = (state, id) => state.nodes.find(node => node.id === id);
  const address = id => id === null ? "NULL" : id;
  const bad = message => ({ kind: "bad", message });
  const idle = message => ({ kind: "idle", message });
  const ok = (state, changes, message) => ({
    kind: "ok", state: { ...state, ...changes, step: state.step + 1 }, message
  });
  const changedNodes = (state, id, changes) => state.nodes.map(node => node.id === id ? { ...node, ...changes } : node);

  function reachable(state) {
    const ids = [];
    let id = state.head;
    while (id !== null && !ids.includes(id)) {
      const node = nodeAt(state, id);
      if (!node || node.freed) break;
      ids.push(id);
      id = node.next;
    }
    return ids;
  }

  function act(state, id) {
    if (state.phase === "done") return idle("星轨已验收，不能重复提交接线。");
    if (typeof id !== "string") return idle("请选择一个接线操作。");

    if (id === "linked:walk") {
      if (!["findInsert", "findDelete"].includes(state.phase)) return bad("现在要完成指针接线，暂时不移动查找游标。");
      const wanted = state.phase === "findInsert" ? state.insertAfter : state.deletePredId;
      if (state.cursor === wanted) return bad("游标已到指定前驱，请标记为 p；继续前进会越过操作位置。");
      const node = nodeAt(state, state.cursor);
      if (!node || node.freed || node.next === null) return bad("游标已到尾节点，next 是 NULL，不能继续解引用。");
      return ok(state, { cursor: node.next }, `游标沿 next 从 ${node.id} 走到 ${node.next}。`);
    }

    if (id === "linked:mark") {
      if (!["findInsert", "findDelete"].includes(state.phase)) return bad("前驱已经定位，请继续当前指针操作。");
      const inserting = state.phase === "findInsert";
      const wanted = inserting ? state.insertAfter : state.deletePredId;
      if (state.cursor !== wanted) return bad(inserting
        ? `插入位置在 ${state.insertAfter} 之后；当前游标还不是指定前驱。`
        : `当前节点的 next 不是待删除站 ${state.deleteTarget}，请继续沿 next 查找它的前驱。`);
      return ok(state, { pred: state.cursor, phase: inserting ? "preserve" : "capture" },
        `前驱 p 已定位为 ${state.cursor}，接线从这里开始。`);
    }

    if (id === "linked:save") {
      if (state.phase !== "preserve") return bad("只有定位插入前驱后，才需要保存它的原后继。");
      const saved = nodeAt(state, state.pred).next;
      return ok(state, { saved, phase: "connectNew" }, `saved = p->next，原后继 ${address(saved)} 已保留。`);
    }

    if (id === "linked:new-next") {
      if (state.phase === "preserve") return bad("先把原后继保存到 saved，再让新节点接住后半链。");
      if (state.phase !== "connectNew") return bad("现在不应改写新节点的 next。");
      return ok(state, {
        nodes: changedNodes(state, state.insertedId, { next: state.saved }),
        phase: "connectPred", writes: state.writes + 1
      }, `${state.insertedId}->next 已指向 ${address(state.saved)}；原链入口仍然保留。`);
    }

    if (id === "linked:pred-next") {
      if (["preserve", "connectNew"].includes(state.phase)) return bad("不能抢先改 p->next：先保留原后继，再把新节点接到原后继。");
      if (state.phase !== "connectPred") return bad("现在不应把前驱连到新节点。");
      return ok(state, {
        nodes: changedNodes(state, state.pred, { next: state.insertedId }),
        phase: "findDelete", cursor: state.head, pred: null, writes: state.writes + 1
      }, `新站 ${state.insertedId} 已接入！请从 head 找到旧站 ${state.deleteTarget} 的前驱。`);
    }

    if (id === "linked:capture") {
      if (state.phase !== "capture") return bad("先定位待删站的前驱，再用 q 保存待删节点地址。");
      const victim = nodeAt(state, state.pred).next;
      if (victim === null) return bad("前驱之后是 NULL，没有可删除节点。");
      return ok(state, { victim, phase: "detach" }, `q = p->next，已记住待删站 ${victim} 的地址。`);
    }

    if (id === "linked:detach") {
      if (state.phase !== "detach") return bad("先用 q 保存待删节点，才能绕过它并保留后继。");
      const victim = nodeAt(state, state.victim);
      return ok(state, {
        nodes: changedNodes(state, state.pred, { next: victim.next }),
        phase: "release", writes: state.writes + 1
      }, `${state.pred}->next 已绕过 ${victim.id} 指向 ${address(victim.next)}。旧站已摘链，但内存尚未释放。`);
    }

    if (id === "linked:free") {
      if (state.phase !== "release") return bad("不能释放仍在链中的站点：先保存 q，再让前驱绕过它。");
      if (reachable(state).includes(state.victim)) return bad("q 仍在可达路径中，释放会留下悬空指针。");
      const victim = state.victim;
      return ok(state, {
        nodes: changedNodes(state, victim, { freed: true }), victim: null,
        saved: null, pred: null, cursor: state.head, phase: "verify"
      }, `已释放 ${victim} 并令 q = NULL。请从 head 逐站验收。`);
    }

    if (id === "linked:trace") {
      if (state.phase !== "verify") return bad("先完成插入、摘链和释放，再验证最终路径。");
      const node = nodeAt(state, state.cursor);
      if (!node || node.freed) return bad("当前地址不可访问，请检查接线。");
      const verified = state.verified.concat(node.id);
      return ok(state, { verified, cursor: node.next, phase: node.next === null ? "seal" : "verify" },
        `验收站 ${node.id}：货码 ${node.value}，next = ${address(node.next)}。`);
    }

    if (id === "linked:finish") {
      if (state.phase !== "seal") return bad("还未沿 next 验收到 NULL，不能提交星轨。");
      if (state.verified.join(",") !== state.expectedPath.join(",")) return bad("可达路径与调度单不符，不能验收。");
      return ok(state, { phase: "done" }, "星轨重启！新站接入、旧站释放，整条可达路径验收完毕。");
    }
    return idle("这个操作不属于星轨接线。");
  }

  function guide(state) {
    if (state.phase === "findInsert") return state.cursor === state.insertAfter ? "linked:mark" : "linked:walk";
    if (state.phase === "findDelete") return state.cursor === state.deletePredId ? "linked:mark" : "linked:walk";
    return ({ preserve: "linked:save", connectNew: "linked:new-next", connectPred: "linked:pred-next", capture: "linked:capture", detach: "linked:detach", release: "linked:free", verify: "linked:trace", seal: "linked:finish" })[state.phase];
  }

  function view(state) {
    const done = state.phase === "done";
    const reachableIds = reachable(state);
    const descriptions = {
      findInsert: ["沿 next 寻找插入前驱", `“${state.route}星轨”缺少中继站！沿 next 找到 ${state.insertAfter}，把新站 ${state.insertedId} 接在它之后。`, "节点的摆放位置不是链表顺序。先观察每站 next，再移动游标；到位后标记前驱 p。"],
      preserve: ["先保留原后继", `前驱 p = ${state.pred}。把 p->next 保存到 saved，防止后半条星轨丢失。`, "不能抢先把 p->next 改成新站。saved 必须指向原后继。"],
      connectNew: ["新节点先接后半链", `原后继已保留为 ${address(state.saved)}。让新站 ${state.insertedId} 的 next 指向 saved。`, "先执行 x->next = saved，此时 head 出发的原路径仍然完整。"],
      connectPred: ["再改前驱 next", `新站已接住后半链。现在让 p = ${state.pred} 的 next 指向新站 ${state.insertedId}。`, "执行 p->next = x 后，新站才会进入从 head 可达的路径。"],
      findDelete: ["寻找待删站的前驱", `旧站 ${state.deleteTarget} 即将退役。已将游标放回 head，找到 next 指向 ${state.deleteTarget} 的节点并标为 p。`, "删除节点要改它前驱的 next；只找到待删节点本身还不够。"],
      capture: ["先记住待删地址", `前驱 p = ${state.pred}。先执行 q = p->next，保留待删站 ${state.deleteTarget} 的地址。`, "没有 q 就直接改前驱，会丢失需要释放的节点地址，造成内存泄漏。"],
      detach: ["摘链并接住后继", `q 指向旧站 ${state.victim}。执行 p->next = q->next，让前驱绕过旧站。`, "摘链只改变可达路径，不等于释放内存。q 仍然保留节点地址。"],
      release: ["释放已摘下的旧站", `旧站 ${state.victim} 已不在可达路径中。现在 free(q)，并把临时指针 q 清为 NULL。`, "必须先摘链再释放，否则可达路径会指向已释放内存；释放后也不能继续读取 q->next。"],
      verify: ["逐站验收可达路径", `从 head 沿 next 验收，当前游标是 ${address(state.cursor)}。逐站检查货码与后继，直到 NULL。`, "从 head 可达才属于链表；物理位置相邻不代表 next 相连。"],
      seal: ["确认尾指针终止", "已逐站验收到 NULL。确认星轨验收，封存本次接线结果。", "尾节点的 next 必须为 NULL；新站可达，旧站已经释放。"],
      done: ["星轨接线完成", `“${state.route}星轨”全线畅通：${reachableIds.length} 个可达站点，旧站已释放。`, "定位需要沿链遍历；定位以后，插入或删除仅改动常数个指针，不搬移其他节点。"]
    };
    const [title, task, hint] = descriptions[state.phase];
    const path = [`<span class="data-chip">head</span>`].concat(reachableIds.map(id =>
      `<span class="path-pair"><span class="link-arrow" aria-hidden="true">→</span><span class="data-chip${id === state.cursor ? " is-current" : ""}${state.verified.includes(id) ? " is-done" : ""}">${esc(id)}</span></span>`
    )).join("") + `<span class="path-pair"><span class="link-arrow" aria-hidden="true">→</span><span class="data-chip">NULL</span></span>`;
    const nodes = state.order.map(id => {
      const node = nodeAt(state, id);
      const tags = [];
      if (id === state.cursor) tags.push("游标");
      if (id === state.pred) tags.push("前驱 p");
      if (id === state.saved) tags.push("saved");
      if (id === state.victim) tags.push("待释放 q");
      if (id === state.insertedId && !reachableIds.includes(id)) tags.push("已分配新站");
      const status = node.freed ? "已释放，不可解引用" : tags.join(" · ") || (reachableIds.includes(id) ? "head 可达" : "暂未接入");
      return `<div class="link-node${id === state.cursor ? " cell-hot" : ""}${node.freed ? " cell-empty" : ""}${state.verified.includes(id) ? " cell-done" : ""}"><span class="cell-index">地址 ${esc(id)}</span><span class="cell-value">${node.freed ? "已释放" : esc(node.value)}</span><span class="link-next">${node.freed ? "next 不可读取" : `next → ${esc(address(node.next))}`}</span><span class="cell-label">${esc(status)}</span></div>`;
    }).join("");
    let commands;
    if (["findInsert", "findDelete"].includes(state.phase)) {
      commands = [["linked:walk", "沿 next 前进一步"], ["linked:mark", "标记当前节点为前驱 p"]];
    } else if (["preserve", "connectNew", "connectPred"].includes(state.phase)) {
      commands = [["linked:save", "保存原后继到 saved"], ["linked:new-next", "新节点 next 接到 saved"], ["linked:pred-next", "前驱 next 接到新节点"]];
    } else if (["capture", "detach", "release"].includes(state.phase)) {
      commands = [["linked:capture", "用 q 保存待删节点"], ["linked:detach", "前驱 next 绕过 q"], ["linked:free", "释放 q 并清空指针"]];
    } else if (state.phase === "verify") commands = [["linked:trace", "验收当前站并沿 next 走"]];
    else if (state.phase === "seal") commands = [["linked:finish", "确认已到 NULL，提交验收"]];
    else commands = [];
    const code = ["findInsert", "findDelete"].includes(state.phase) ? FIND_CODE
      : ["preserve", "connectNew", "connectPred"].includes(state.phase) ? INSERT_CODE
      : ["capture", "detach", "release"].includes(state.phase) ? DELETE_CODE : TRACE_CODE;
    return {
      step: state.step, total: state.total, done, title, task, hint, guide: guide(state),
      board: `<p class="board-caption">${esc(state.route)}星轨 · 当前从 head 可达的路径</p><div class="board-strip" aria-label="当前可达路径：head → ${esc(reachableIds.join(" → "))} → NULL">${path}</div><p class="board-note">下方为内存中的站点，摆放顺序不代表 next。接入 ${esc(state.insertedId)}，退役 ${esc(state.deleteTarget)}。</p><div class="link-rail">${nodes}</div><p class="board-note">p = ${esc(address(state.pred))}；saved = ${esc(address(state.saved))}；q = ${esc(address(state.victim))}。</p>`,
      actions: commands.length ? `<div class="board-controls">${commands.map(([id, text]) => G.UI.action(id, esc(text))).join("")}</div>` : "",
      stats: [["可达站点", String(reachableIds.length)], ["next 改写", String(state.writes)], ["已释放", String(state.nodes.filter(node => node.freed).length)], ["已验收", String(state.verified.length)]],
      code,
      lines: ({ findInsert: [5, 6], preserve: [5], connectNew: [6], connectPred: [7], findDelete: [5, 6], capture: [5, 6], detach: [7], release: [8, 9], verify: [6, 7, 8], seal: [6, 9], done: [6, 9] })[state.phase],
      note: "所有接线都由按钮逐步执行。错误操作不会改写节点，也不会移动游标。",
      review: done ? `验收 ${reachableIds.length} 个可达站点，改写 next ${state.writes} 次，释放 1 个旧站；没有搬移其他节点。` : undefined
    };
  }

  G.Missions.linkedlist = { presets: ["四站接线", "五站巡轨"], create, act, view, reachable };
}());
