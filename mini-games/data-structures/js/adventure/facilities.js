(function (G) {
  "use strict";

  const HISTORY_LIMIT = 30;
  const TRACE_LIMIT = 60;
  const TOMBSTONE = G.Missions?.hash?.TOMBSTONE || "deleted";
  const ids = Object.freeze(["array", "linkedlist", "stack", "queue", "tree", "graph", "hash", "heap"].flatMap(group => [1, 2, 3].map(rank => `${group}-${rank}`)));
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const clone = value => JSON.parse(JSON.stringify(value));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const validId = id => typeof id === "string" && ids.includes(id);
  const groupOf = id => id.slice(0, id.lastIndexOf("-"));
  const rankOf = id => Number(id.slice(-1));
  const esc = value => String(value).replace(/[&<>"']/g, token => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[token]);
  const int = value => Number.isSafeInteger(value);
  const labels = { array: "数组", linkedlist: "链表", stack: "栈", queue: "循环队列", tree: "二叉树", graph: "图", hash: "散列表", heap: "最小堆" };
  const titles = {
    "array-1": "铺板台", "array-2": "仓库整备架", "array-3": "货运编组台",
    "linkedlist-1": "星轨换接台", "linkedlist-2": "灌溉接管台", "linkedlist-3": "伙伴编队站",
    "stack-1": "货物叠装台", "stack-2": "探洞回溯站", "stack-3": "反应炉括号指令",
    "queue-1": "营地食堂", "queue-2": "渡口候船站", "queue-3": "广播哨站",
    "tree-1": "苗圃嫁接台", "tree-2": "供能分流树", "tree-3": "树屋巡检",
    "graph-1": "道路施工台", "graph-2": "勘探前哨", "graph-3": "救援导航",
    "hash-1": "实体钥匙柜", "hash-2": "遗物档案馆", "hash-3": "传送信标台",
    "heap-1": "营地急救塔", "heap-2": "自动工坊", "heap-3": "补给调度台"
  };
  const targets = {
    "array-1": "按下标组成连续桥：甲桥板 → 乙桥板 → 丙桥板 → 丁桥板。",
    "array-2": "查询过货物 11；整备架顺序为 [7, 11, 5, 9]，无空洞。",
    "array-3": "货位顺序为 [东线, 南线, 西线, 北线]；通过真实交换重排。",
    "linkedlist-1": "head 链为 星港(s) → 中继甲(a) → 新星站(b) → 旧后继(c) → NULL；保留旧后继。",
    "linkedlist-2": "head 链为 总闸(s) → 东区管(b) → 田区管(c) → NULL；故障管 a 已安全释放，q 不再引用。",
    "linkedlist-3": "head 链为 队长(s) → 新伙伴(d) → 伙伴乙(c) → NULL；旧伙伴 a 已安全释放。",
    "stack-1": "封箱底座留在栈中；先压药箱再压工具箱，按工具箱、药箱顺序弹出。",
    "stack-2": "至少压入两个探洞标记，再从栈顶回退两层以上，最终回到空栈。",
    "stack-3": "正确匹配并弹出至少两组括号指令，最后栈为空。",
    "queue-1": "米饭、汤碗、水果、水袋均已服务；循环队列为空且 rear 至少回绕一次。",
    "queue-2": "甲船、乙船、丙船、丁船均已渡运；循环队列为空且 rear 至少回绕一次。",
    "queue-3": "火情、路况、补水、集合讯息均已广播；循环队列为空且 rear 至少回绕一次。",
    "tree-1": "树形：芽心(r) 左幼苗(a)、右藤蔓(b)；幼苗(a) 左花苞(c)。",
    "tree-2": "树形：能量核(r) 只有左分流(a)；左分流(a) 右接储能枝(c)；闲置支路(b) 分离。",
    "tree-3": "巡检顺序须对应当前树：前序 r→a→c→b→d；中序 c→a→r→b→d；后序 c→a→d→b→r。",
    "graph-1": "全部街区 a、b、c、d 处于同一个连通道路网；允许任意有效施工方案。",
    "graph-2": "五站均发现并扩展一次，队列清空；最短距离为 a:0、b:1、c:1、d:2、e:3。",
    "graph-3": "提交任意简单最短路线 a→e，长度 3；例如 a→b→d→e 或 a→c→d→e。",
    "hash-1": "非负键 42 存在于散列表，且已实际查询命中。",
    "hash-2": "键 12 已删除为墓碑；查询键 19 穿过该墓碑并命中。",
    "hash-3": "键 8 已删除为墓碑；新键 15 已插入并复用墓碑槽。",
    "heap-1": "优先级 2 的急救任务已派出；剩余数组满足最小堆，并列最小可任意先后。",
    "heap-2": "至少修复一次后，货架数组满足父节点优先级不大于孩子。",
    "heap-3": "接入优先级 1 与 3 两批新任务，至少派出两项；发生上浮与尾项补根下沉，剩余仍为最小堆。"
  };

  function initialScene(id) {
    const rank = rankOf(id);
    const group = groupOf(id);
    if (group === "array") {
      if (rank === 1) return { values: ["甲桥板", "丙桥板"] };
      if (rank === 2) return { values: [7, 3, 11, 5], queries: [] };
      return { values: ["东线", "北线", "南线", "西线"], swaps: 0 };
    }
    if (group === "linkedlist") {
      const nodes = rank === 1 ? [
        { id: "s", value: "星港", next: "a", freed: false }, { id: "a", value: "中继甲", next: "c", freed: false },
        { id: "b", value: "新星站", next: null, freed: false }, { id: "c", value: "旧后继", next: null, freed: false }
      ] : rank === 2 ? [
        { id: "s", value: "总闸", next: "a", freed: false }, { id: "a", value: "故障管", next: "b", freed: false },
        { id: "b", value: "东区管", next: "c", freed: false }, { id: "c", value: "田区管", next: null, freed: false }
      ] : [
        { id: "s", value: "队长", next: "a", freed: false }, { id: "a", value: "待替伙伴", next: "c", freed: false },
        { id: "c", value: "伙伴乙", next: null, freed: false }, { id: "d", value: "新伙伴", next: null, freed: false }
      ];
      return { nodes, head: "s", pointers: rank === 2 ? { q: "a" } : { saved: rank === 1 ? "c" : null }, nextId: 1 };
    }
    if (group === "stack") {
      if (rank === 1) return { items: ["封箱底座"], served: [], matched: 0, backtracks: 0 };
      return { items: [], served: [], matched: 0, backtracks: 0 };
    }
    if (group === "queue") {
      const capacity = 5;
      const front = rank === 1 ? 3 : rank === 2 ? 4 : 2;
      return { capacity, buffer: Array(capacity).fill(null), front, rear: front, served: [], enqueued: [], rearWraps: 0, frontWraps: 0 };
    }
    if (group === "tree") {
      if (rank === 1) return { root: "r", nodes: [
        { id: "r", value: "芽心", left: "a", right: null, parent: null }, { id: "a", value: "幼苗", left: null, right: null, parent: "r" },
        { id: "b", value: "藤蔓", left: null, right: null, parent: null }, { id: "c", value: "花苞", left: null, right: null, parent: null }
      ] };
      if (rank === 2) return { root: "r", nodes: [
        { id: "r", value: "能量核", left: "a", right: "b", parent: null }, { id: "a", value: "左分流", left: null, right: null, parent: "r" },
        { id: "b", value: "闲置支路", left: null, right: null, parent: "r" }, { id: "c", value: "储能枝", left: null, right: null, parent: null }
      ] };
      return { root: "r", nodes: [
        { id: "r", value: "树屋", left: "a", right: "b", parent: null }, { id: "a", value: "东梯", left: "c", right: null, parent: "r" },
        { id: "b", value: "西梯", left: null, right: "d", parent: "r" }, { id: "c", value: "花台", left: null, right: null, parent: "a" },
        { id: "d", value: "观景台", left: null, right: null, parent: "b" }
      ], orderType: null, visited: [], completed: [], completedSequence: {} };
    }
    if (group === "graph") {
      const nodes = ["a", "b", "c", "d", "e"];
      if (rank === 1) return { nodes: nodes.slice(0, 4), adjacency: { a: ["b"], b: ["a"], c: ["d"], d: ["c"] }, added: 0, removed: 0 };
      if (rank === 2) return { nodes, adjacency: { a: ["b", "c"], b: ["a", "d"], c: ["a", "d"], d: ["b", "c", "e"], e: ["d"] }, started: false, queue: [], current: null, discovered: [], distance: {}, parent: {}, expanded: [] };
      return { nodes, adjacency: { a: ["b", "c"], b: ["a", "d"], c: ["a", "d"], d: ["b", "c", "e"], e: ["d"] }, route: [], finished: false };
    }
    if (group === "hash") {
      if (rank === 1) return { capacity: 7, slots: Array(7).fill(null), lookups: [], inserts: [], deletes: [], reuses: 0 };
      if (rank === 2) {
        const slots = Array(7).fill(null); slots[5] = 5; slots[6] = 12; slots[0] = 19;
        return { capacity: 7, slots, lookups: [], inserts: [], deletes: [], reuses: 0 };
      }
      const slots = Array(7).fill(null); slots[1] = 8;
      return { capacity: 7, slots, lookups: [], inserts: [], deletes: [], reuses: 0 };
    }
    if (group === "heap") {
      if (rank === 1) return { heap: [5, 8, 7], served: [], inserted: [], upMoves: 0, downMoves: 0 };
      if (rank === 2) return { values: [9, 2, 8, 7, 1], repairs: 0 };
      return { heap: [2, 6, 4, 9, 8], served: [], inserted: [], upMoves: 0, downMoves: 0 };
    }
    throw new RangeError("未知设施。");
  }

  const arrayTarget1 = ["甲桥板", "乙桥板", "丙桥板", "丁桥板"];
  const arrayTarget2 = [7, 11, 5, 9];
  const arrayTarget3 = ["东线", "南线", "西线", "北线"];
  const queueTarget = rank => rank === 1 ? ["米饭", "汤碗", "水果", "水袋"] : rank === 2 ? ["甲船", "乙船", "丙船", "丁船"] : ["火情", "路况", "补水", "集合"];
  const hashTargets = rank => rank === 1 ? { key: 42 } : rank === 2 ? { deleted: 12, target: 19 } : { deleted: 8, key: 15 };
  const heapProperty = heap => G.Missions?.heap?.isMinHeap ? G.Missions.heap.isMinHeap(heap) : heap.every((v, i) => i === 0 || heap[Math.floor((i - 1) / 2)] <= v);
  const queueHelperState = scene => ({ front: scene.front, rear: scene.rear, max: scene.capacity });
  const queueSize = scene => G.Missions?.queue?.size ? G.Missions.queue.size(queueHelperState(scene)) : (scene.rear - scene.front + scene.capacity) % scene.capacity;
  const queueEmpty = scene => G.Missions?.queue?.isEmpty ? G.Missions.queue.isEmpty(queueHelperState(scene)) : scene.front === scene.rear;
  const queueFull = scene => G.Missions?.queue?.isFull ? G.Missions.queue.isFull(queueHelperState(scene)) : (scene.rear + 1) % scene.capacity === scene.front;
  const graphBfs = (scene, start) => G.Missions?.graph?.bfs ? G.Missions.graph.bfs(scene.adjacency, start) : bfs(scene.adjacency, start);
  function bfs(adjacency, start) {
    const order = [start], distance = { [start]: 0 }, parent = { [start]: null };
    for (let i = 0; i < order.length; i += 1) for (const next of adjacency[order[i]] || []) if (!own(distance, next)) {
      distance[next] = distance[order[i]] + 1; parent[next] = order[i]; order.push(next);
    }
    return { order, distance, parent };
  }
  const treeOrder = (root, type, nodes) => {
    const helper = G.Missions?.tree?.order;
    if (helper) {
      const map = new Map(nodes.map(node => [node.id, node]));
      const converted = id => { const node = map.get(id); return node && { id: node.id, v: node.value, l: converted(node.left), r: converted(node.right) }; };
      return helper(converted(root), type).map(node => node.id);
    }
    const out = [], map = new Map(nodes.map(node => [node.id, node]));
    const walk = id => { if (!id) return; const n = map.get(id); if (type === "pre") out.push(id); walk(n.left); if (type === "in") out.push(id); walk(n.right); if (type === "post") out.push(id); };
    walk(root); return out;
  };
  const shortest = (scene, start, target) => {
    const result = graphBfs(scene, start);
    const helper = G.Missions?.graph?.shortestPath;
    if (helper) return helper(result.parent, start, target);
    if (!own(result.distance, target)) return [];
    const path = []; let at = target;
    while (at !== null) { path.push(at); at = result.parent[at]; }
    return path.reverse();
  };

  function linkedReachable(scene) {
    if (G.Missions?.linkedlist?.reachable) return G.Missions.linkedlist.reachable(scene);
    const seen = [], byId = new Map(scene.nodes.map(node => [node.id, node]));
    let at = scene.head;
    while (at !== null && !seen.includes(at)) { seen.push(at); at = byId.get(at)?.next ?? null; }
    return seen;
  }
  const nodeBy = (scene, id) => scene.nodes.find(node => node.id === id);
  const treeNode = (scene, id) => scene.nodes.find(node => node.id === id);
  const adjHas = (scene, a, b) => scene.adjacency[a]?.includes(b) || false;
  function setEdge(scene, a, b, present) {
    if (present) {
      if (!adjHas(scene, a, b)) scene.adjacency[a].push(b);
      if (!adjHas(scene, b, a)) scene.adjacency[b].push(a);
    } else {
      scene.adjacency[a] = scene.adjacency[a].filter(id => id !== b);
      scene.adjacency[b] = scene.adjacency[b].filter(id => id !== a);
    }
  }
  function connected(adjacency, nodes) {
    if (!nodes.length) return true;
    const seen = new Set([nodes[0]]), queue = [nodes[0]];
    for (let i = 0; i < queue.length; i += 1) for (const id of adjacency[queue[i]]) if (!seen.has(id)) { seen.add(id); queue.push(id); }
    return seen.size === nodes.length;
  }
  const hashFind = (slots, key) => {
    if (G.Missions?.hash?.lookup) return G.Missions.hash.lookup(slots, key);
    const path = [];
    for (let step = 0; step < slots.length; step += 1) { const index = (key % slots.length + step) % slots.length; path.push(index); if (slots[index] === null) return { index: -1, path, stop: "empty" }; if (slots[index] === key) return { index, path, stop: "found" }; }
    return { index: -1, path, stop: "cycle" };
  };
  function findHashSlot(slots, key) {
    let firstTombstone = -1;
    for (let step = 0; step < slots.length; step += 1) {
      const index = (key % slots.length + step) % slots.length;
      if (slots[index] === key) return { found: index, write: -1 };
      if (slots[index] === TOMBSTONE && firstTombstone < 0) firstTombstone = index;
      if (slots[index] === null) return { found: -1, write: firstTombstone >= 0 ? firstTombstone : index };
    }
    return { found: -1, write: firstTombstone };
  }
  function hashDeleteIndex(slots, key) {
    for (let step = 0; step < slots.length; step += 1) {
      const index = (key % slots.length + step) % slots.length;
      if (slots[index] === null) return -1;
      if (slots[index] === key) return index;
    }
    return -1;
  }

  function result(state, status, message) { return { state, status, message }; }
  function blocked(message) { return { status: "blocked", message }; }
  function idle(message) { return { status: "idle", message }; }
  function ok(scene, message) { return { status: "ok", scene, message }; }
  const selectOp = (type, fields = {}) => ({ type, ...fields });
  const normalize = (operation, id) => {
    const op = clone(operation);
    for (const key of ["index", "from", "to", "first", "second", "parentIndex", "childIndex", "priority", "key"]) {
      if (typeof op[key] === "string" && /^-?\d+$/.test(op[key])) op[key] = Number(op[key]);
    }
    if (id === "array-2" && typeof op.value === "string" && /^-?\d+$/.test(op.value)) op.value = Number(op.value);
    return op;
  };

  function applyArray(scene, rank, op) {
    if (rank === 1) {
      if (op.type === "insert") {
        if (!int(op.index) || op.index < 0 || op.index > scene.values.length || typeof op.value !== "string" || !op.value.trim() || scene.values.length >= 10) return blocked("请输入板名和现有数组范围内的插入下标。");
        const values = scene.values.slice(); values.splice(op.index, 0, op.value.trim()); return ok({ values }, `在下标 ${op.index} 插入${op.value.trim()}。`);
      }
      if (op.type === "remove") {
        if (!int(op.index) || op.index < 0 || op.index >= scene.values.length) return blocked("删除下标必须指向当前桥板。");
        const values = scene.values.slice(), [removed] = values.splice(op.index, 1); return ok({ values }, `移走下标 ${op.index} 的${removed}，后续板位紧凑前移。`);
      }
      if (op.type === "move") {
        if (!int(op.from) || !int(op.to) || op.from < 0 || op.from >= scene.values.length || op.to < 0 || op.to >= scene.values.length || op.from === op.to) return blocked("请选择两个不同的现有板位。");
        const values = scene.values.slice(), [value] = values.splice(op.from, 1); values.splice(op.to, 0, value); return ok({ values }, `将${value}从 ${op.from} 移到 ${op.to}，中间板位随之移动。`);
      }
      return null;
    }
    if (rank === 2) {
      if (op.type === "lookup") {
        if (!int(op.key) || op.key < 0) return blocked("仓库编号须为非负整数。");
        return ok({ ...scene, queries: scene.queries.concat(op.key).slice(-60) }, `查询编号 ${op.key}：${scene.values.includes(op.key) ? "找到" : "未找到"}。`);
      }
      if (op.type === "insert") {
        if (!int(op.index) || op.index < 0 || op.index > scene.values.length || !int(op.value) || scene.values.length >= 12) return blocked("插入位置或货物编号无效。");
        const values = scene.values.slice(); values.splice(op.index, 0, op.value); return ok({ ...scene, values }, `在仓位 ${op.index} 插入货物 ${op.value}，后方货物紧凑后移。`);
      }
      if (op.type === "delete") {
        if (!int(op.index) || op.index < 0 || op.index >= scene.values.length) return blocked("删除位置必须指向现有货物。");
        const values = scene.values.slice(), [value] = values.splice(op.index, 1); return ok({ ...scene, values }, `移除货物 ${value}，数组已紧凑。`);
      }
      return null;
    }
    if (op.type === "swap") {
      if (!int(op.first) || !int(op.second) || op.first < 0 || op.second < 0 || op.first >= scene.values.length || op.second >= scene.values.length || op.first === op.second) return blocked("请选择两个不同的有效货位。");
      const values = scene.values.slice(); [values[op.first], values[op.second]] = [values[op.second], values[op.first]];
      return ok({ values, swaps: scene.swaps + 1 }, `交换货位 ${op.first} 与 ${op.second}。`);
    }
    return null;
  }

  function applyLinked(scene, rank, op) {
    const next = clone(scene);
    if (op.type === "allocate") {
      if (typeof op.value !== "string" || !op.value.trim() || scene.nodes.length >= 12) return blocked("新节点名称不能为空，且节点池最多保留 12 个。");
      const id = `n${scene.nextId}`; next.nextId += 1; next.nodes.push({ id, value: op.value.trim(), next: null, freed: false });
      return ok(next, `分配节点 ${id}（${op.value.trim()}），尚未接入 head 链。`);
    }
    if (op.type === "link") {
      const from = nodeBy(next, op.from), to = op.to === "NULL" || op.to === null ? null : nodeBy(next, op.to);
      if (!from || from.freed || (op.to !== "NULL" && op.to !== null && (!to || to.freed))) return blocked("接线只能引用仍分配的节点或 NULL。");
      if (from.id === to?.id) return blocked("节点不能直接指向自己。");
      if (from.next === (to?.id ?? null)) return blocked("这条 next 接线已经如此，现场没有改变。");
      let at = to?.id ?? null, seen = new Set([from.id]);
      while (at !== null) { if (seen.has(at)) return blocked("该接线会形成环，已保护链表结构。"); seen.add(at); at = nodeBy(next, at)?.next ?? null; }
      from.next = to?.id ?? null; return ok(next, `${from.id}.next 接到 ${to ? to.id : "NULL"}。`);
    }
    if (op.type === "head") {
      const node = op.node === "NULL" || op.node === null ? null : nodeBy(next, op.node);
      if (op.node !== "NULL" && op.node !== null && (!node || node.freed)) return blocked("head 只能指向已分配节点或 NULL。");
      if (next.head === (node?.id ?? null)) return blocked("head 已指向该位置。");
      next.head = node?.id ?? null; return ok(next, `head 现在指向 ${node?.id || "NULL"}。`);
    }
    if (op.type === "pointer") {
      if (!Object.keys(next.pointers).includes(op.slot)) return blocked("请选择现有暂存指针。");
      const node = op.node === "NULL" || op.node === null ? null : nodeBy(next, op.node);
      if (op.node !== "NULL" && op.node !== null && (!node || node.freed)) return blocked("暂存指针不能引用已释放节点。");
      if (next.pointers[op.slot] === (node?.id ?? null)) return blocked("暂存指针已经指向该节点。");
      next.pointers[op.slot] = node?.id ?? null; return ok(next, `${op.slot} 暂存为 ${node?.id || "NULL"}。`);
    }
    if (op.type === "release") {
      const node = nodeBy(next, op.node);
      if (!node || node.freed) return blocked("待回收节点不存在或已经释放。");
      const reachable = linkedReachable(next);
      const stillReferenced = next.nodes.some(other => !other.freed && other.id !== node.id && other.next === node.id);
      if (reachable.includes(node.id) || stillReferenced || next.head === node.id || Object.values(next.pointers).includes(node.id)) return blocked(`${node.id} 仍被 head、任一 next 链路或暂存指针引用，不能释放。`);
      node.freed = true; node.next = null; return ok(next, `安全回收 ${node.id}；没有留下悬空引用。`);
    }
    return null;
  }

  function applyStack(scene, rank, op) {
    const next = clone(scene);
    if (rank < 3 && op.type === "push") {
      if (typeof op.value !== "string" || !op.value.trim() || next.items.length >= 8) return blocked("请输入非空标记；栈容量为 8。");
      next.items.push(op.value.trim()); return ok(next, `压入${op.value.trim()}，栈顶位于 ${next.items.length - 1}。`);
    }
    if (rank < 3 && op.type === "pop") {
      if (!next.items.length) return blocked("栈空，不能弹出不存在的元素。");
      const value = next.items.pop(); next.served.push(value); if (rank === 2) next.backtracks += 1;
      return ok(next, `弹出栈顶${value}；后进的元素先离开。`);
    }
    if (rank === 3 && op.type === "open") {
      if (!("([{".includes(op.token)) || next.items.length >= 8) return blocked("请选择一种左括号，且不要超过栈容量。");
      next.items.push(op.token); return ok(next, `左括号 ${op.token} 入栈。`);
    }
    if (rank === 3 && op.type === "close") {
      const match = { ")": "(", "]": "[", "}": "{" };
      if (!own(match, op.token)) return blocked("请选择一种右括号指令。");
      if (!next.items.length || next.items[next.items.length - 1] !== match[op.token]) return blocked("栈顶括号不匹配，指令未消费，现场保留。");
      next.items.pop(); next.matched += 1; return ok(next, `弹出匹配的 ${match[op.token]}，完成一组括号。`);
    }
    return null;
  }

  function applyQueue(scene, op) {
    const next = clone(scene);
    if (op.type === "enqueue") {
      if (typeof op.value !== "string" || !op.value.trim()) return blocked("请选择要加入队尾的补给或讯息。");
      if (queueFull(next)) return blocked("循环队列已满，保留的一格不能写入。");
      const index = next.rear; next.buffer[index] = op.value; next.rear = (next.rear + 1) % next.capacity;
      next.enqueued.push(op.value); if (next.rear === 0) next.rearWraps += 1;
      return ok(next, `${op.value} 写入 ${index} 号格，rear 移到 ${next.rear}${next.rear === 0 ? "（回绕）" : ""}。`);
    }
    if (op.type === "dequeue") {
      if (queueEmpty(next)) return blocked("队列为空，不能服务不存在的队头。");
      const index = next.front, value = next.buffer[index]; next.buffer[index] = null; next.front = (next.front + 1) % next.capacity; next.served.push(value);
      if (next.front === 0) next.frontWraps += 1;
      return ok(next, `服务队头 ${value}（${index} 号格），front 移到 ${next.front}${next.front === 0 ? "（回绕）" : ""}。`);
    }
    return null;
  }

  function applyTree(scene, rank, op) {
    const next = clone(scene);
    if (rank < 3 && op.type === "attach") {
      const parent = treeNode(next, op.parent), child = treeNode(next, op.child);
      if (!parent || !child || !["left", "right"].includes(op.side) || child.id === next.root) return blocked("请选择有效父节点、子节点和左右位置。");
      if (parent[op.side] === child.id) return blocked("这条父子关系已经存在。");
      if (child.parent !== null) return blocked(`${child.value} 已有父节点，先分离原连接，确保单父树。`);
      let at = parent.id; while (at !== null) { if (at === child.id) return blocked("不能把祖先接到自己的后代下方。"); at = treeNode(next, at)?.parent ?? null; }
      if (parent[op.side] !== null) return blocked(`${parent.value} 的${op.side === "left" ? "左" : "右"}孩子位已占用，请先分离。`);
      parent[op.side] = child.id; child.parent = parent.id; return ok(next, `将${child.value}接到${parent.value}的${op.side === "left" ? "左孩子" : "右孩子"}位置。`);
    }
    if (rank < 3 && op.type === "detach") {
      const parent = treeNode(next, op.parent);
      if (!parent || !["left", "right"].includes(op.side) || parent[op.side] === null) return blocked("请选择一条现有的左右连接来分离。");
      const child = treeNode(next, parent[op.side]); parent[op.side] = null; child.parent = null; return ok(next, `分离${parent.value}与${child.value}，子树仍保留。`);
    }
    if (rank === 3 && op.type === "selectOrder") {
      if (!["pre", "in", "post"].includes(op.order) || next.completed.includes(op.order)) return blocked("请选择尚未完成的前序、中序或后序。");
      if (next.orderType === op.order) return blocked("当前已经选择这一种遍历。");
      next.orderType = op.order; next.visited = []; return ok(next, `选择${{ pre: "前序", in: "中序", post: "后序" }[op.order]}巡检。`);
    }
    if (rank === 3 && op.type === "visit") {
      if (!next.orderType) return blocked("先选择本轮遍历方式。");
      const order = treeOrder(next.root, next.orderType, next.nodes), expected = order[next.visited.length];
      if (op.node !== expected) return blocked(`按当前树形递归访问，下一站应为 ${expected || "本轮已完成"}。`);
      next.visited.push(op.node);
      if (next.visited.length === order.length) { next.completed.push(next.orderType); next.completedSequence[next.orderType] = order.slice(); next.orderType = null; }
      return ok(next, `按${next.orderType ? "当前遍历" : "实际树序列"}访问 ${op.node}。`);
    }
    return null;
  }

  function applyGraph(scene, rank, op) {
    const next = clone(scene);
    if (rank === 1 && (op.type === "addEdge" || op.type === "removeEdge")) {
      if (!next.nodes.includes(op.a) || !next.nodes.includes(op.b) || op.a === op.b) return blocked("道路两端必须是不同的现有街区。");
      const exists = adjHas(next, op.a, op.b);
      if (op.type === "addEdge") {
        if (exists) return blocked("这条双向道路已经建成。"); setEdge(next, op.a, op.b, true); next.added += 1; return ok(next, `建成 ${op.a}—${op.b} 双向道路。`);
      }
      if (!exists) return blocked("没有这条道路可拆除。"); setEdge(next, op.a, op.b, false); next.removed += 1; return ok(next, `拆除 ${op.a}—${op.b} 道路，其他邻接表同步更新。`);
    }
    if (rank === 2) {
      if (op.type === "start") {
        if (next.started) return blocked("BFS 起点已经入队。");
        next.started = true; next.queue = ["a"]; next.discovered = ["a"]; next.distance = { a: 0 }; next.parent = { a: null };
        return ok(next, "勘探起点 a 标记为已发现，距离 0，并从队尾入队。");
      }
      if (op.type === "dequeue") {
        if (!next.started || next.current !== null || !next.queue.length) return blocked("当前没有可从队头取出的待扩展站点。");
        next.current = next.queue.shift(); return ok(next, `站点 ${next.current} 从队头出队，开始扫描邻接表。`);
      }
      if (op.type === "discover") {
        if (next.current === null || !adjHas(next, next.current, op.node) || next.discovered.includes(op.node)) return blocked("只能将当前站点尚未发现的直接邻居标记并入队。");
        next.discovered.push(op.node); next.queue.push(op.node); next.distance[op.node] = next.distance[next.current] + 1; next.parent[op.node] = next.current;
        return ok(next, `发现 ${op.node}，登记距离 ${next.distance[op.node]} 和前驱 ${next.current}，加入队尾。`);
      }
      if (op.type === "finish") {
        if (next.current === null) return blocked("请先从队头出队一个站点。");
        const pending = next.adjacency[next.current].filter(id => !next.discovered.includes(id));
        if (pending.length) return blocked(`${next.current} 还有未发现邻居 ${pending.join("、")}，扫描完成前不能结束。`);
        next.expanded.push(next.current); next.current = null; return ok(next, "当前邻接表扫描完成，保留 BFS 队列次序。");
      }
      return null;
    }
    if (rank === 3) {
      if (op.type === "startRoute") {
        if (next.route.length || next.finished) return blocked("路线已经开始。"); next.route = ["a"]; return ok(next, "路线从指挥所 a 出发。");
      }
      if (op.type === "extendRoute") {
        const at = next.route[next.route.length - 1];
        if (!at || !adjHas(next, at, op.node) || next.route.includes(op.node)) return blocked("路线只能沿现有道路前进一步，且不能重复站点。");
        next.route.push(op.node); return ok(next, `沿道路抵达 ${op.node}，路线仍为简单路径。`);
      }
      if (op.type === "backtrack") {
        if (next.route.length <= 1 || next.finished) return blocked("路线至少保留起点；当前不能再回退。");
        const removed = next.route.pop(); return ok(next, `撤回路线末站 ${removed}，保留前面的道路选择。`);
      }
      if (op.type === "finishRoute") {
        if (next.route[0] !== "a" || next.route[next.route.length - 1] !== "e") return blocked("路线须从 a 指挥所到 e 救援点。");
        const distances = graphBfs(next, "a").distance;
        if (next.route.length - 1 !== distances.e) return blocked("这是一条可行路线，但不是等长最短路线。");
        next.finished = true; return ok(next, `确认 ${next.route.join(" → ")}：简单路径且长度 ${distances.e} 为最短距离。`);
      }
      return null;
    }
    return null;
  }

  function applyHash(scene, rank, op) {
    const next = clone(scene);
    if (!["insert", "lookup", "delete"].includes(op.type)) return null;
    if (!int(op.key) || op.key < 0) return blocked("散列表键必须是非负安全整数。");
    if (op.type === "lookup") {
      const result = hashFind(next.slots, op.key); next.lookups.push(op.key); next.lookups = next.lookups.slice(-60);
      return ok(next, result.index >= 0 ? `键 ${op.key} 命中 ${result.index} 号槽；探测 ${result.path.length} 次。` : `键 ${op.key} 未找到，探测 ${result.path.length} 个槽后停止。`);
    }
    if (op.type === "delete") {
      const index = hashDeleteIndex(next.slots, op.key);
      if (index < 0) return blocked(`键 ${op.key} 不存在，无法删除。`);
      next.slots[index] = TOMBSTONE; next.deletes.push(op.key); return ok(next, `键 ${op.key} 改为墓碑，保留后续探测链。`);
    }
    const place = findHashSlot(next.slots, op.key);
    if (place.found >= 0) return blocked(`键 ${op.key} 已存在，不能重复插入。`);
    if (place.write < 0) return blocked("最多探测一整圈，没有空槽或可复用墓碑。");
    const reused = next.slots[place.write] === TOMBSTONE;
    next.slots[place.write] = op.key; next.inserts.push(op.key); if (reused) next.reuses += 1;
    return ok(next, `键 ${op.key} 写入 ${place.write} 号槽，最多一圈完成${reused ? "，复用了墓碑" : ""}。`);
  }

  function bubbleUp(heap, start) {
    let index = start, moves = 0;
    const parentIndex = G.Missions?.heap?.parentIndex || (i => Math.floor((i - 1) / 2));
    while (index > 0) { const parent = parentIndex(index); if (heap[parent] <= heap[index]) break; [heap[parent], heap[index]] = [heap[index], heap[parent]]; index = parent; moves += 1; }
    return moves;
  }
  function siftDown(heap, start, end = heap.length) {
    let index = start, moves = 0;
    const smallerChildIndex = G.Missions?.heap?.smallerChildIndex || ((items, i) => { const left = 2 * i + 1, right = left + 1; if (left >= end) return -1; return right < end && items[right] < items[left] ? right : left; });
    while (index < end) { const child = smallerChildIndex(heap.slice(0, end), index); if (child < 0 || child >= end || heap[index] <= heap[child]) break; [heap[index], heap[child]] = [heap[child], heap[index]]; index = child; moves += 1; }
    return moves;
  }
  function repairHeap(values) {
    const heap = values.slice(); let swaps = 0;
    for (let i = Math.floor(heap.length / 2) - 1; i >= 0; i -= 1) swaps += siftDown(heap, i);
    return { heap, swaps };
  }
  function applyHeap(scene, rank, op) {
    const next = clone(scene);
    if (rank === 2) {
      if (op.type === "set") {
        if (!int(op.index) || op.index < 0 || op.index >= next.values.length || !int(op.priority) || op.priority < 0) return blocked("请填写有效货架下标和非负整数优先级。");
        if (next.values[op.index] === op.priority) return blocked("该货架已经是此优先级。"); next.values[op.index] = op.priority; return ok(next, `将 h[${op.index}] 调整为优先级 ${op.priority}；此时堆可能暂时失序。`);
      }
      if (op.type === "repair") {
        const repaired = repairHeap(next.values); if (heapProperty(next.values)) return blocked("货架已满足最小堆性质，无需修复。");
        next.values = repaired.heap; next.repairs += 1; return ok(next, `自最后一个非叶节点向上修复 ${repaired.swaps} 次交换。`);
      }
      return null;
    }
    if (op.type === "insert") {
      if (!int(op.priority) || op.priority < 0 || next.heap.length >= 20) return blocked("新任务优先级须为非负整数，堆容量为 20。");
      next.heap.push(op.priority); next.inserted.push(op.priority); const moves = bubbleUp(next.heap, next.heap.length - 1); next.upMoves += moves;
      return ok(next, `新任务追加到数组尾部，再上浮 ${moves} 层；并列最小值没有固定出队次序。`);
    }
    if (op.type === "dispatch") {
      if (!next.heap.length) return blocked("堆为空，没有任务可派出。");
      const priority = next.heap[0], last = next.heap.pop();
      if (next.heap.length) { next.heap[0] = last; const moves = siftDown(next.heap, 0); next.downMoves += moves; }
      next.served.push(priority); return ok(next, `派出当前最小优先级 ${priority}；尾项补根并下沉，允许并列最小项任意次序。`);
    }
    return null;
  }

  function applyScene(scene, id, operation) {
    const rank = rankOf(id), group = groupOf(id), op = normalize(operation, id);
    const applied = group === "array" ? applyArray(scene, rank, op)
      : group === "linkedlist" ? applyLinked(scene, rank, op)
      : group === "stack" ? applyStack(scene, rank, op)
      : group === "queue" ? applyQueue(scene, op)
      : group === "tree" ? applyTree(scene, rank, op)
      : group === "graph" ? applyGraph(scene, rank, op)
      : group === "hash" ? applyHash(scene, rank, op)
      : applyHeap(scene, rank, op);
    return applied || idle("该设施当前没有此操作。");
  }

  function goalScene(scene, id) {
    const rank = rankOf(id), group = groupOf(id);
    if (group === "array") {
      if (rank === 1) return same(scene.values, arrayTarget1);
      if (rank === 2) return same(scene.values, arrayTarget2) && scene.queries.includes(11);
      return same(scene.values, arrayTarget3) && scene.swaps > 0;
    }
    if (group === "linkedlist") {
      const path = linkedReachable(scene), by = new Map(scene.nodes.map(node => [node.id, node]));
      if (rank === 1) return same(path, ["s", "a", "b", "c"]) && by.get("s").next === "a" && by.get("a").next === "b" && by.get("b").next === "c";
      if (rank === 2) return same(path, ["s", "b", "c"]) && by.get("a").freed && !Object.values(scene.pointers).includes("a");
      return same(path, ["s", "d", "c"]) && by.get("a").freed;
    }
    if (group === "stack") {
      if (rank === 1) return same(scene.items, ["封箱底座"]) && !scene.served.includes("封箱底座") && ["工具箱", "药箱"].every(value => scene.served.includes(value)) && scene.served.indexOf("工具箱") < scene.served.indexOf("药箱");
      if (rank === 2) return same(scene.items, []) && scene.backtracks >= 2 && scene.served.length >= 2;
      return scene.items.length === 0 && scene.matched >= 2;
    }
    if (group === "queue") {
      const required = queueTarget(rank);
      return queueEmpty(scene) && scene.rearWraps > 0 && required.every(value => scene.served.includes(value));
    }
    if (group === "tree") {
      const map = new Map(scene.nodes.map(node => [node.id, node]));
      if (rank === 1) return map.get("r").left === "a" && map.get("r").right === "b" && map.get("a").left === "c" && map.get("b").parent === "r" && map.get("c").parent === "a";
      if (rank === 2) return map.get("r").left === "a" && map.get("r").right === null && map.get("a").right === "c" && map.get("b").parent === null && map.get("c").parent === "a";
      return ["pre", "in", "post"].every(type => scene.completed.includes(type) && same(scene.completedSequence?.[type], treeOrder(scene.root, type, scene.nodes))) && scene.completed.length === 3;
    }
    if (group === "graph") {
      if (rank === 1) return connected(scene.adjacency, scene.nodes);
      if (rank === 2) {
        const all = graphBfs(scene, "a").order, shortestDistances = graphBfs(scene, "a").distance;
        return scene.started && scene.current === null && scene.queue.length === 0 && all.length === scene.nodes.length && scene.discovered.length === scene.nodes.length && scene.expanded.length === scene.nodes.length && new Set(scene.expanded).size === scene.nodes.length && scene.nodes.every(node => own(scene.distance, node) && scene.distance[node] === shortestDistances[node] && (node === "a" || scene.parent[node] !== undefined && adjHas(scene, node, scene.parent[node]) && scene.distance[node] === scene.distance[scene.parent[node]] + 1));
      }
      if (!scene.finished) return false;
      const route = scene.route, dist = graphBfs(scene, "a").distance;
      return route[0] === "a" && route[route.length - 1] === "e" && new Set(route).size === route.length && route.every((node, i) => i === 0 || adjHas(scene, route[i - 1], node)) && route.length - 1 === dist.e;
    }
    if (group === "hash") {
      const spec = hashTargets(rank);
      if (rank === 1) return scene.slots.includes(spec.key) && scene.lookups.includes(spec.key);
      if (rank === 2) return scene.slots.includes(spec.target) && scene.slots.includes(TOMBSTONE) && scene.deletes.includes(spec.deleted) && scene.lookups.includes(spec.target) && hashFind(scene.slots, spec.target).index >= 0;
      return scene.slots.includes(spec.key) && scene.deletes.includes(spec.deleted) && scene.reuses > 0 && scene.inserts.includes(spec.key);
    }
    if (group === "heap") {
      if (rank === 1) return scene.served.includes(2) && heapProperty(scene.heap);
      if (rank === 2) return scene.repairs > 0 && heapProperty(scene.values);
      return scene.served.length >= 2 && scene.inserted.includes(1) && scene.inserted.includes(3) && scene.upMoves > 0 && scene.downMoves > 0 && heapProperty(scene.heap);
    }
    return false;
  }

  const linkedTarget = rank => rank === 1 ? [["s", "a"], ["a", "b"], ["b", "c"]] : rank === 2 ? [["s", "b"], ["b", "c"]] : [["s", "d"], ["d", "c"]];
  function guide(state) {
    if (!state || !validId(state.id) || goalScene(state.scene, state.id)) return null;
    const id = state.id, rank = rankOf(id), group = groupOf(id), s = state.scene;
    if (group === "array") {
      if (rank === 1) {
        const values = s.values; let i = 0; while (i < values.length && values[i] === arrayTarget1[i]) i += 1;
        if (i >= arrayTarget1.length) return selectOp("remove", { index: values.length - 1 });
        const found = values.indexOf(arrayTarget1[i], i + 1);
        return found >= 0 ? selectOp("move", { from: found, to: i }) : selectOp("insert", { index: i, value: arrayTarget1[i] });
      }
      if (rank === 2) {
        if (!s.queries.includes(11)) return selectOp("lookup", { key: 11 });
        let i = 0; while (i < s.values.length && i < arrayTarget2.length && s.values[i] === arrayTarget2[i]) i += 1;
        if (i === arrayTarget2.length) return s.values.length > arrayTarget2.length ? selectOp("delete", { index: arrayTarget2.length }) : null;
        const target = arrayTarget2[i];
        if (s.values[i] === undefined) return selectOp("insert", { index: i, value: target });
        const later = s.values.indexOf(target, i + 1);
        return later >= 0 ? selectOp("delete", { index: i }) : selectOp("insert", { index: i, value: target });
      }
      const values = s.values; let i = 0; while (i < arrayTarget3.length && values[i] === arrayTarget3[i]) i += 1;
      if (i >= arrayTarget3.length) return null;
      const j = values.indexOf(arrayTarget3[i], i + 1); return j >= 0 ? selectOp("swap", { first: i, second: j }) : selectOp("swap", { first: i, second: (i + 1) % values.length });
    }
    if (group === "linkedlist") {
      for (const [from, to] of linkedTarget(rank)) if (nodeBy(s, from)?.next !== to) return selectOp("link", { from, to });
      const removed = rank === 2 || rank === 3 ? "a" : null;
      if (removed && !nodeBy(s, removed)?.freed) {
        if (s.head === removed) return selectOp("head", { node: "s" });
        for (const n of s.nodes) if (!n.freed && n.next === removed) return selectOp("link", { from: n.id, to: nodeBy(s, removed)?.next || "NULL" });
        if (Object.values(s.pointers).includes(removed)) {
          const slot = Object.keys(s.pointers).find(key => s.pointers[key] === removed); return selectOp("pointer", { slot, node: "NULL" });
        }
        return selectOp("release", { node: removed });
      }
      return null;
    }
    if (group === "stack") {
      if (rank === 1) {
        if (!s.items.includes("药箱") && !s.served.includes("药箱")) return selectOp("push", { value: "药箱" });
        if (!s.items.includes("工具箱") && !s.served.includes("工具箱")) return selectOp("push", { value: "工具箱" });
        if (s.items[s.items.length - 1] === "工具箱") return selectOp("pop");
        if (s.items[s.items.length - 1] === "药箱") return selectOp("pop");
        if (s.items.length > 1) return selectOp("pop");
        return selectOp("push", { value: s.served.includes("药箱") ? "工具箱" : "药箱" });
      }
      if (rank === 2) {
        if (s.items.length > 0 && (s.items.length >= 2 || s.backtracks >= 2)) return selectOp("pop");
        if (s.backtracks < 2 && s.items.length < 2) return selectOp("push", { value: s.items.length === 0 ? "入口" : "岔路" });
        return s.items.length ? selectOp("pop") : null;
      }
      return s.matched < 2 ? (s.items.length === 0 ? selectOp("open", { token: s.matched === 0 ? "(" : "[" }) : selectOp("close", { token: s.items[s.items.length - 1] === "(" ? ")" : s.items[s.items.length - 1] === "[" ? "]" : "}" })) : null;
    }
    if (group === "queue") {
      const required = queueTarget(rank), allObserved = new Set([...s.enqueued, ...s.served]);
      const wrapNeeded = s.rearWraps === 0;
      const needsItem = required.find(value => !allObserved.has(value));
      if (wrapNeeded && needsItem && !queueFull(s)) return selectOp("enqueue", { value: needsItem });
      if (wrapNeeded && queueFull(s)) return selectOp("dequeue");
      if (needsItem && !queueFull(s)) return selectOp("enqueue", { value: needsItem });
      if (needsItem && queueFull(s)) return selectOp("dequeue");
      if (!queueEmpty(s)) return selectOp("dequeue");
      const served = s.served.filter(value => required.includes(value));
      const missing = required.find(value => !served.includes(value));
      if (missing) return selectOp("enqueue", { value: missing });
      return null;
    }
    if (group === "tree") {
      if (rank === 3) {
        if (!s.orderType) { const order = ["pre", "in", "post"].find(type => !s.completed.includes(type)); return order ? selectOp("selectOrder", { order }) : null; }
        const sequence = treeOrder(s.root, s.orderType, s.nodes); return selectOp("visit", { node: sequence[s.visited.length] });
      }
      const desired = rank === 1 ? [["r", "left", "a"], ["r", "right", "b"], ["a", "left", "c"]] : [["r", "left", "a"], ["r", "right", null], ["a", "right", "c"]];
      for (const [parentId, side, childId] of desired) {
        const parent = treeNode(s, parentId), currentId = parent[side];
        if (currentId === childId) continue;
        if (currentId !== null) return selectOp("detach", { parent: parentId, side });
        if (childId !== null) {
          const child = treeNode(s, childId);
          if (child.parent !== null) { const oldParent = treeNode(s, child.parent); return selectOp("detach", { parent: oldParent.id, side: oldParent.left === child.id ? "left" : "right" }); }
          return selectOp("attach", { parent: parentId, side, child: childId });
        }
      }
      return null;
    }
    if (group === "graph") {
      if (rank === 1) {
        if (connected(s.adjacency, s.nodes)) return null;
        const seen = new Set([s.nodes[0]]), q = [s.nodes[0]]; for (let i = 0; i < q.length; i += 1) for (const n of s.adjacency[q[i]]) if (!seen.has(n)) { seen.add(n); q.push(n); }
        const b = s.nodes.find(n => !seen.has(n)); return b ? selectOp("addEdge", { a: q[q.length - 1], b }) : null;
      }
      if (rank === 2) {
        if (!s.started) return selectOp("start");
        if (s.current === null) return s.queue.length ? selectOp("dequeue") : null;
        const neighbor = s.adjacency[s.current].find(n => !s.discovered.includes(n));
        return neighbor ? selectOp("discover", { node: neighbor }) : selectOp("finish");
      }
      if (!s.route.length) return selectOp("startRoute");
      const best = shortest(s, "a", "e"), distance = graphBfs(s, "a").distance.e;
      if (s.route[s.route.length - 1] === "e") return s.route.length - 1 === distance ? (s.finished ? null : selectOp("finishRoute")) : selectOp("backtrack");
      if (!same(s.route, best.slice(0, s.route.length))) return selectOp("backtrack");
      const desiredNext = best[s.route.length];
      return desiredNext ? selectOp("extendRoute", { node: desiredNext }) : selectOp("backtrack");
    }
    if (group === "hash") {
      const spec = hashTargets(rank);
      if (rank === 1) return s.slots.includes(spec.key) ? (s.lookups.includes(spec.key) ? null : selectOp("lookup", { key: spec.key })) : selectOp("insert", { key: spec.key });
      if (rank === 2) return !s.deletes.includes(spec.deleted) ? selectOp("delete", { key: spec.deleted }) : !s.lookups.includes(spec.target) ? selectOp("lookup", { key: spec.target }) : null;
      return !s.deletes.includes(spec.deleted) ? selectOp("delete", { key: spec.deleted }) : !s.slots.includes(spec.key) ? selectOp("insert", { key: spec.key }) : null;
    }
    if (group === "heap") {
      if (rank === 1) return !s.inserted.includes(2) ? selectOp("insert", { priority: 2 }) : s.served.includes(2) ? null : selectOp("dispatch");
      if (rank === 2) return heapProperty(s.values) ? selectOp("set", { index: 0, priority: s.values[0] + 1 }) : selectOp("repair");
      if (s.upMoves === 0 && !s.inserted.includes(1)) return selectOp("insert", { priority: 1 });
      if (!s.inserted.includes(3)) return selectOp("insert", { priority: 3 });
      if (s.served.length < 2) return selectOp("dispatch");
      return null;
    }
    return null;
  }

  function commit(state, scene, operation, message) {
    const before = clone(state.scene), op = normalize(operation, state.id);
    let base = clone(state.base), history = state.history.concat([{ before, operation: op }]);
    if (history.length > HISTORY_LIMIT) {
      const first = history.shift();
      const advanced = applyScene(base, state.id, first.operation);
      if (advanced.status !== "ok" || !same(advanced.scene, history[0]?.before)) return result(state, "blocked", "历史基线校验失败，未执行操作。");
      base = clone(advanced.scene);
    }
    return result({ version: 1, id: state.id, base, scene: clone(scene), history, trace: state.trace.concat(message).slice(-TRACE_LIMIT) }, "ok", message);
  }

  function act(state, operation) {
    if (!state || !validId(state.id) || !operation || typeof operation !== "object" || Array.isArray(operation) || typeof operation.type !== "string") return result(state, "idle", "请选择一个设施操作。");
    if (operation.type === "reset") {
      const scene = initialScene(state.id); if (same(scene, state.scene) && state.history.length === 0) return result(state, "idle", "现场已经是初始状态。");
      return result({ version: 1, id: state.id, base: clone(scene), scene, history: [], trace: state.trace.concat("设施现场已复位。").slice(-TRACE_LIMIT) }, "ok", "设施任务物资已复位；世界材料与进度不受影响。");
    }
    if (operation.type === "undo") {
      if (!state.history.length) return result(state, "idle", "当前没有可撤销的结构操作。");
      const history = state.history.slice(0, -1), previous = state.history[state.history.length - 1].before;
      return result({ ...state, scene: clone(previous), history, trace: state.trace.concat("撤销最近一次结构操作。").slice(-TRACE_LIMIT) }, "ok", "已撤销最近一次操作；其他设施材料保留。");
    }
    if (!own(operation, "type")) return result(state, "idle", "请选择一个设施操作。");
    const applied = applyScene(state.scene, state.id, operation);
    if (applied.status !== "ok") return result(state, applied.status, applied.message);
    if (same(applied.scene, state.scene)) return result(state, "idle", "该操作没有改变当前结构。");
    return commit(state, applied.scene, operation, applied.message);
  }

  function exactObject(value, keys) { return value && typeof value === "object" && !Array.isArray(value) && same(Object.keys(value).sort(), keys.slice().sort()); }
  function validAdjacency(adjacency, nodes) {
    if (!exactObject(adjacency, nodes)) return false;
    return nodes.every(id => Array.isArray(adjacency[id]) && new Set(adjacency[id]).size === adjacency[id].length && adjacency[id].every(next => nodes.includes(next) && next !== id && adjacency[next]?.includes(id)));
  }
  function validScene(id, scene) {
    if (!scene || typeof scene !== "object" || Array.isArray(scene)) return false;
    const rank = rankOf(id), group = groupOf(id);
    if (group === "array") {
      if (rank === 1 || rank === 3) return exactObject(scene, rank === 1 ? ["values"] : ["values", "swaps"]) && Array.isArray(scene.values) && scene.values.length <= 10 && scene.values.every(v => typeof v === "string" && v.length > 0) && (rank === 1 || int(scene.swaps) && scene.swaps >= 0);
      return exactObject(scene, ["values", "queries"]) && Array.isArray(scene.values) && scene.values.length <= 12 && scene.values.every(v => int(v) && v >= 0) && Array.isArray(scene.queries) && scene.queries.length <= 60 && scene.queries.every(v => int(v) && v >= 0);
    }
    if (group === "linkedlist") {
      if (!exactObject(scene, ["nodes", "head", "pointers", "nextId"]) || !Array.isArray(scene.nodes) || scene.nodes.length > 12 || !int(scene.nextId) || scene.nextId < 1 || !scene.pointers || typeof scene.pointers !== "object" || Array.isArray(scene.pointers)) return false;
      if (!scene.nodes.every(n => exactObject(n, ["id", "value", "next", "freed"]) && typeof n.id === "string" && typeof n.value === "string" && n.value.length > 0 && (n.next === null || typeof n.next === "string") && typeof n.freed === "boolean") || new Set(scene.nodes.map(n => n.id)).size !== scene.nodes.length) return false;
      const map = new Map(scene.nodes.map(n => [n.id, n]));
      if (!(scene.head === null || map.has(scene.head) && !map.get(scene.head).freed) || !Object.values(scene.pointers).every(v => v === null || map.has(v) && !map.get(v).freed)) return false;
      if (scene.nodes.some(n => n.freed && n.next !== null || !n.freed && n.next !== null && (!map.has(n.next) || map.get(n.next).freed))) return false;
      if (scene.nodes.some(n => n.freed && (scene.head === n.id || Object.values(scene.pointers).includes(n.id)))) return false;
      for (const node of scene.nodes.filter(n => !n.freed)) { const seen = new Set(); let at = node.id; while (at !== null) { if (seen.has(at)) return false; seen.add(at); at = map.get(at)?.next ?? null; } }
      return true;
    }
    if (group === "stack") return exactObject(scene, ["items", "served", "matched", "backtracks"]) && Array.isArray(scene.items) && scene.items.length <= 8 && scene.items.every(v => typeof v === "string") && Array.isArray(scene.served) && scene.served.length <= 200 && scene.served.every(v => typeof v === "string") && int(scene.matched) && scene.matched >= 0 && int(scene.backtracks) && scene.backtracks >= 0;
    if (group === "queue") {
      if (!exactObject(scene, ["capacity", "buffer", "front", "rear", "served", "enqueued", "rearWraps", "frontWraps"]) || scene.capacity !== 5 || !Array.isArray(scene.buffer) || scene.buffer.length !== scene.capacity || !int(scene.front) || !int(scene.rear) || scene.front < 0 || scene.front >= scene.capacity || scene.rear < 0 || scene.rear >= scene.capacity) return false;
      if (!scene.buffer.every(v => v === null || typeof v === "string") || !Array.isArray(scene.served) || !Array.isArray(scene.enqueued) || !scene.served.every(v => typeof v === "string") || !scene.enqueued.every(v => typeof v === "string") || !int(scene.rearWraps) || scene.rearWraps < 0 || !int(scene.frontWraps) || scene.frontWraps < 0) return false;
      const expected = new Set(); for (let i = scene.front; i !== scene.rear; i = (i + 1) % scene.capacity) { if (expected.has(i) || scene.buffer[i] === null) return false; expected.add(i); }
      return scene.buffer.every((v, i) => v === null ? !expected.has(i) : expected.has(i)) && expected.size <= scene.capacity - 1;
    }
    if (group === "tree") {
      const keys = rank === 3 ? ["root", "nodes", "orderType", "visited", "completed", "completedSequence"] : ["root", "nodes"];
      if (!exactObject(scene, keys) || !Array.isArray(scene.nodes) || !scene.nodes.length || scene.nodes.length > 12 || new Set(scene.nodes.map(n => n.id)).size !== scene.nodes.length) return false;
      const map = new Map(scene.nodes.map(n => [n.id, n]));
      if (!map.has(scene.root) || scene.nodes.some(n => !exactObject(n, ["id", "value", "left", "right", "parent"]) || typeof n.id !== "string" || typeof n.value !== "string" || ![null, ...map.keys()].includes(n.left) || ![null, ...map.keys()].includes(n.right) || ![null, ...map.keys()].includes(n.parent) || n.left !== null && n.left === n.right)) return false;
      if (map.get(scene.root).parent !== null || scene.nodes.some(n => n.left !== null && map.get(n.left).parent !== n.id || n.right !== null && map.get(n.right).parent !== n.id)) return false;
      if (scene.nodes.filter(n => n.parent !== null).length !== scene.nodes.filter(n => n.left !== null || n.right !== null).reduce((sum, n) => sum + Number(n.left !== null) + Number(n.right !== null), 0)) return false;
      for (const node of scene.nodes) { const seen = new Set(); let at = node.id; while (at !== null) { if (seen.has(at)) return false; seen.add(at); at = map.get(at).parent; } }
      if (rank === 3 && (!(scene.orderType === null || ["pre", "in", "post"].includes(scene.orderType)) || !Array.isArray(scene.visited) || !scene.visited.every(n => map.has(n)) || !Array.isArray(scene.completed) || scene.completed.some(t => !["pre", "in", "post"].includes(t)) || new Set(scene.completed).size !== scene.completed.length || !exactObject(scene.completedSequence, scene.completed))) return false;
      if (rank === 3 && scene.completed.some(type => !same(scene.completedSequence[type], treeOrder(scene.root, type, scene.nodes)))) return false;
      if (rank === 3 && scene.orderType !== null && !same(scene.visited, treeOrder(scene.root, scene.orderType, scene.nodes).slice(0, scene.visited.length))) return false;
      return true;
    }
    if (group === "graph") {
      if (!Array.isArray(scene.nodes) || new Set(scene.nodes).size !== scene.nodes.length || scene.nodes.length < 2 || !validAdjacency(scene.adjacency, scene.nodes)) return false;
      if (rank === 1) return exactObject(scene, ["nodes", "adjacency", "added", "removed"]) && int(scene.added) && scene.added >= 0 && int(scene.removed) && scene.removed >= 0;
      if (rank === 2) return exactObject(scene, ["nodes", "adjacency", "started", "queue", "current", "discovered", "distance", "parent", "expanded"]) && typeof scene.started === "boolean" && Array.isArray(scene.queue) && scene.queue.every(n => scene.nodes.includes(n)) && (scene.current === null || scene.nodes.includes(scene.current)) && Array.isArray(scene.discovered) && new Set(scene.discovered).size === scene.discovered.length && scene.discovered.every(n => scene.nodes.includes(n)) && Array.isArray(scene.expanded) && new Set(scene.expanded).size === scene.expanded.length && scene.expanded.every(n => scene.nodes.includes(n)) && scene.distance && typeof scene.distance === "object" && scene.parent && typeof scene.parent === "object" && scene.discovered.every(n => int(scene.distance[n]) && scene.distance[n] >= 0 && (scene.parent[n] === null || scene.nodes.includes(scene.parent[n])));
      return exactObject(scene, ["nodes", "adjacency", "route", "finished"]) && Array.isArray(scene.route) && scene.route.every(n => scene.nodes.includes(n)) && new Set(scene.route).size === scene.route.length && typeof scene.finished === "boolean" && scene.route.every((n, i) => i === 0 || adjHas(scene, scene.route[i - 1], n));
    }
    if (group === "hash") return exactObject(scene, ["capacity", "slots", "lookups", "inserts", "deletes", "reuses"]) && scene.capacity === 7 && Array.isArray(scene.slots) && scene.slots.length === scene.capacity && scene.slots.every(v => v === null || v === TOMBSTONE || int(v) && v >= 0) && new Set(scene.slots.filter(int)).size === scene.slots.filter(int).length && [scene.lookups, scene.inserts, scene.deletes].every(list => Array.isArray(list) && list.length <= 200 && list.every(v => int(v) && v >= 0)) && int(scene.reuses) && scene.reuses >= 0;
    if (group === "heap") {
      if (rank === 2) return exactObject(scene, ["values", "repairs"]) && Array.isArray(scene.values) && scene.values.length <= 20 && scene.values.every(v => int(v) && v >= 0) && int(scene.repairs) && scene.repairs >= 0;
      return exactObject(scene, ["heap", "served", "inserted", "upMoves", "downMoves"]) && Array.isArray(scene.heap) && scene.heap.length <= 20 && scene.heap.every(v => int(v) && v >= 0) && Array.isArray(scene.served) && scene.served.length <= 200 && scene.served.every(v => int(v) && v >= 0) && Array.isArray(scene.inserted) && scene.inserted.length <= 200 && scene.inserted.every(v => int(v) && v >= 0) && int(scene.upMoves) && scene.upMoves >= 0 && int(scene.downMoves) && scene.downMoves >= 0;
    }
    return false;
  }

  function create(id) {
    if (!validId(id)) throw new RangeError("未知的探索设施编号。");
    const scene = initialScene(id);
    return { version: 1, id, base: clone(scene), scene, history: [], trace: [] };
  }
  function restore(id, raw) {
    try {
      if (!validId(id)) return null;
      const parsed = typeof raw === "string" ? JSON.parse(raw) : clone(raw);
      if (!exactObject(parsed, ["version", "id", "base", "scene", "history", "trace"]) || parsed.version !== 1 || parsed.id !== id || !validScene(id, parsed.base) || !validScene(id, parsed.scene)) return null;
      if (!Array.isArray(parsed.history) || parsed.history.length > HISTORY_LIMIT || !Array.isArray(parsed.trace) || parsed.trace.length > TRACE_LIMIT || !parsed.trace.every(line => typeof line === "string")) return null;
      let simulated = clone(parsed.base);
      for (const record of parsed.history) {
        if (!exactObject(record, ["before", "operation"]) || !validScene(id, record.before) || !same(record.before, simulated) || !record.operation || typeof record.operation !== "object" || typeof record.operation.type !== "string" || ["undo", "reset"].includes(record.operation.type)) return null;
        const applied = applyScene(simulated, id, record.operation);
        if (applied.status !== "ok" || !validScene(id, applied.scene)) return null;
        simulated = applied.scene;
      }
      if (!same(simulated, parsed.scene)) return null;
      return parsed;
    } catch (_) { return null; }
  }

  function field(name, label, type, value, extra = {}) {
    const spec = { name, label, type, value };
    if (type === "select") spec.options = (extra.options || []).map(option => typeof option === "object" ? { value: String(option.value), label: String(option.label) } : { value: String(option), label: String(option) });
    if (type === "number") { spec.min = extra.min ?? 0; spec.max = extra.max ?? 99; spec.step = extra.step ?? 1; }
    return spec;
  }
  const options = values => values.map(value => ({ value, label: String(value) }));
  function toolsFor(state) {
    const id = state.id, rank = rankOf(id), group = groupOf(id), s = state.scene, tools = [];
    const add = (toolId, label, fields = []) => tools.push({ id: toolId, label, fields });
    if (group === "array" && rank === 1) {
      add("insert", "插入桥板", [field("index", "插入下标", "number", s.values.length, { min: 0, max: s.values.length }), field("value", "板名", "text", "新桥板")]);
      add("remove", "删除桥板", [field("index", "板位下标", "number", 0, { min: 0, max: Math.max(0, s.values.length - 1) })]);
      add("move", "移动桥板", [field("from", "原下标", "number", 0, { min: 0, max: Math.max(0, s.values.length - 1) }), field("to", "新下标", "number", Math.max(0, s.values.length - 1), { min: 0, max: Math.max(0, s.values.length - 1) })]);
    } else if (group === "array" && rank === 2) {
      add("lookup", "查询货物", [field("key", "货物编号", "number", 11, { min: 0, max: 999999 })]);
      add("insert", "插入货物", [field("index", "插入位置", "number", s.values.length, { min: 0, max: s.values.length }), field("value", "货物编号", "number", 9, { min: 0, max: 999999 })]);
      add("delete", "紧凑删除", [field("index", "删除位置", "number", 0, { min: 0, max: Math.max(0, s.values.length - 1) })]);
    } else if (group === "array") {
      add("swap", "交换货位", [field("first", "第一货位", "number", 0, { min: 0, max: s.values.length - 1 }), field("second", "第二货位", "number", 1, { min: 0, max: s.values.length - 1 })]);
    } else if (group === "linkedlist") {
      const live = s.nodes.filter(n => !n.freed).map(n => ({ value: n.id, label: `${n.id} · ${n.value}${linkedReachable(s).includes(n.id) ? "（head可达）" : "（暂存/未接入）"}` }));
      const targets = [{ value: "NULL", label: "NULL" }, ...live];
      add("link", "改写 next", [field("from", "当前节点", "select", live[0]?.value || "s", { options: live }), field("to", "后继节点", "select", "NULL", { options: targets })]);
      add("head", "移动 head", [field("node", "head 指向", "select", live[0]?.value || "s", { options: targets })]);
      add("pointer", "设置暂存指针", [field("slot", "指针名", "select", Object.keys(s.pointers)[0] || "saved", { options: options(Object.keys(s.pointers)) }), field("node", "暂存节点", "select", "NULL", { options: targets })]);
      add("release", "安全回收节点", [field("node", "回收节点", "select", live.find(n => !linkedReachable(s).includes(n.value))?.value || live[0]?.value || "s", { options: live })]);
      add("allocate", "分配新节点", [field("value", "节点名称", "text", "新节点")]);
    } else if (group === "stack" && rank < 3) {
      add("push", "压入栈顶", [field("value", "货物或标记", "select", rank === 1 ? "药箱" : "新标记", { options: options(rank === 1 ? ["药箱", "工具箱", "补给箱", "绷带箱"] : ["入口", "岔路", "洞室", "新标记"]) })]);
      add("pop", "弹出栈顶");
    } else if (group === "stack") {
      add("open", "左括号入栈", [field("token", "括号", "select", "(", { options: options(["(", "[", "{"]) })]);
      add("close", "匹配并弹出", [field("token", "右括号", "select", ")", { options: options([")", "]", "}"]) })]);
    } else if (group === "queue") {
      add("enqueue", "加入队尾", [field("value", "餐点/船只/讯息", "select", queueTarget(rank)[0], { options: options([...queueTarget(rank), "临时补给"]) })]); add("dequeue", "服务队头");
    } else if (group === "tree" && rank < 3) {
      const nodes = s.nodes.map(n => ({ value: n.id, label: `${n.id} · ${n.value}${n.parent ? `（父 ${n.parent}）` : "（无父节点）"}` }));
      add("attach", "嫁接孩子", [field("parent", "父节点", "select", s.root, { options: nodes }), field("side", "左右位置", "select", "left", { options: [{ value: "left", label: "左孩子" }, { value: "right", label: "右孩子" }] }), field("child", "子节点", "select", nodes.find(n => n.value !== s.root)?.value || s.root, { options: nodes })]);
      add("detach", "分离孩子", [field("parent", "父节点", "select", s.root, { options: nodes }), field("side", "左右位置", "select", "left", { options: [{ value: "left", label: "左孩子" }, { value: "right", label: "右孩子" }] })]);
    } else if (group === "tree") {
      add("selectOrder", "选择巡检序", [field("order", "遍历方式", "select", "pre", { options: [{ value: "pre", label: "前序：根左右" }, { value: "in", label: "中序：左根右" }, { value: "post", label: "后序：左右根" }] })]);
      add("visit", "访问树节点", [field("node", "当前站点", "select", s.nodes[0].id, { options: s.nodes.map(n => ({ value: n.id, label: `${n.id} · ${n.value}` })) })]);
    } else if (group === "graph" && rank === 1) {
      const nodeOptions = options(s.nodes); add("addEdge", "修建道路", [field("a", "街区一", "select", s.nodes[0], { options: nodeOptions }), field("b", "街区二", "select", s.nodes[1], { options: nodeOptions })]);
      add("removeEdge", "拆除道路", [field("a", "街区一", "select", s.nodes[0], { options: nodeOptions }), field("b", "街区二", "select", s.nodes[1], { options: nodeOptions })]);
    } else if (group === "graph" && rank === 2) {
      add("start", "发现起点"); add("dequeue", "队头出队");
      const neighbors = s.current === null ? s.nodes : s.adjacency[s.current].filter(n => !s.discovered.includes(n));
      add("discover", "发现并入队", [field("node", "未发现邻居", "select", neighbors[0] || s.nodes[0], { options: options(neighbors.length ? neighbors : s.nodes) })]); add("finish", "结束邻接扫描");
    } else if (group === "graph") {
      add("startRoute", "开始路线"); add("extendRoute", "沿路前进", [field("node", "下一站", "select", s.nodes.find(n => n !== s.route.at(-1)) || s.nodes[1], { options: options(s.nodes) })]); add("backtrack", "撤回末站"); add("finishRoute", "验证最短路线");
    } else if (group === "hash") {
      add("insert", "插入键", [field("key", "非负整数键", "number", hashTargets(rank).key ?? hashTargets(rank).deleted, { min: 0, max: 999999999 })]);
      add("lookup", "查询键", [field("key", "非负整数键", "number", hashTargets(rank).target ?? hashTargets(rank).key ?? 42, { min: 0, max: 999999999 })]);
      add("delete", "删除为墓碑", [field("key", "非负整数键", "number", hashTargets(rank).deleted ?? 12, { min: 0, max: 999999999 })]);
    } else if (group === "heap" && rank === 2) {
      add("set", "调整货架优先级", [field("index", "数组下标", "number", 0, { min: 0, max: Math.max(0, s.values.length - 1) }), field("priority", "新优先级", "number", 1, { min: 0, max: 999999 })]); add("repair", "底向上修堆");
    } else if (group === "heap") {
      add("insert", "新任务入尾并上浮", [field("priority", "非负整数优先级", "number", rank === 1 ? 2 : 1, { min: 0, max: 999999 })]); add("dispatch", "派出堆顶最小项");
    }
    add("undo", "撤销一步"); add("reset", "复位现场");
    return tools;
  }

  function treeSvg(scene, rank) {
    const positions = rank === 3
      ? { r: [280, 42], a: [150, 132], b: [410, 132], c: [78, 226], d: [482, 226] }
      : { r: [280, 42], a: [155, 142], b: [405, 142], c: [93, 244] };
    const map = new Map(scene.nodes.map(node => [node.id, node]));
    const edges = [];
    for (const node of scene.nodes) for (const [side, childId] of [["left", node.left], ["right", node.right]]) {
      if (!childId || !positions[node.id] || !positions[childId]) continue;
      const [x1, y1] = positions[node.id], [x2, y2] = positions[childId];
      edges.push(`<line class="ds-edge ds-${side}" x1="${x1}" y1="${y1 + 22}" x2="${x2}" y2="${y2 - 23}"/><text class="ds-label" x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2}">${side === "left" ? "左" : "右"}</text>`);
    }
    const nodes = scene.nodes.filter(node => positions[node.id]).map(node => {
      const [x, y] = positions[node.id], detached = node.parent === null && node.id !== scene.root;
      return `<g class="ds-node${detached ? " ds-detached" : ""}"><circle class="ds-circle" cx="${x}" cy="${y}" r="22"/><text class="ds-label" text-anchor="middle" x="${x}" y="${y + 4}">${esc(node.id)}</text><text class="ds-label" text-anchor="middle" x="${x}" y="${y + 39}">${esc(node.value)}</text></g>`;
    }).join("");
    return `<svg class="ds-svg" viewBox="0 0 560 290" role="img" aria-label="当前二叉树父子连接图">${edges.join("")}${nodes}</svg>`;
  }
  function graphSvg(scene, rank) {
    const positions = { a: [280, 40], b: [125, 132], c: [435, 132], d: [280, 225], e: [280, 315] };
    const pairs = [];
    for (const a of scene.nodes) for (const b of scene.adjacency[a]) if (scene.nodes.indexOf(a) < scene.nodes.indexOf(b)) pairs.push([a, b]);
    const path = Array.isArray(scene.route) ? scene.route : [];
    const routePairs = new Set(path.slice(1).map((node, i) => [path[i], node].sort().join("-")));
    const edges = pairs.map(([a, b]) => {
      const [x1, y1] = positions[a], [x2, y2] = positions[b], active = routePairs.has([a, b].sort().join("-"));
      return `<line class="ds-edge${active ? " ds-route" : ""}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    }).join("");
    const discovered = new Set(rank === 2 ? scene.discovered : []), route = new Set(rank === 3 ? scene.route : []);
    const nodes = scene.nodes.map(id => {
      const [x, y] = positions[id], current = rank === 2 && scene.current === id, reached = discovered.has(id) || route.has(id), start = id === "a", target = id === "e";
      return `<g class="ds-node${reached ? " ds-visited" : ""}${current ? " ds-current" : ""}${route.has(id) ? " ds-route" : ""}"><circle class="ds-circle" cx="${x}" cy="${y}" r="22"/><text class="ds-label" text-anchor="middle" x="${x}" y="${y + 5}">${esc(id)}</text><text class="ds-label" text-anchor="middle" x="${x}" y="${y + 39}">${start ? "起点" : target ? "救援点" : "街区"}</text></g>`;
    }).join("");
    return `<svg class="ds-svg ds-graph-svg" viewBox="0 0 560 355" role="img" aria-label="城市道路与当前探索状态">${edges}${nodes}</svg>`;
  }
  function heapSvg(values) {
    const positions = values.map((_, index) => {
      const level = Math.floor(Math.log2(index + 1)), first = (2 ** level) - 1, slot = index - first;
      return [(slot + 0.5) * (560 / (2 ** level)), 28 + level * 70];
    });
    const edges = values.map((_, index) => {
      if (index === 0) return "";
      const parent = Math.floor((index - 1) / 2), [x1, y1] = positions[parent], [x2, y2] = positions[index];
      return `<line class="ds-edge" x1="${x1}" y1="${y1 + 19}" x2="${x2}" y2="${y2 - 19}"/>`;
    }).join("");
    const nodes = values.map((value, index) => {
      const [x, y] = positions[index];
      return `<g class="ds-node"><circle class="ds-circle" cx="${x}" cy="${y}" r="19"/><text class="ds-label" text-anchor="middle" x="${x}" y="${y + 5}">${esc(value)}</text><text class="ds-label" text-anchor="middle" x="${x}" y="${y + 34}">h[${index}]</text></g>`;
    }).join("");
    return `<svg class="ds-svg ds-heap-svg" viewBox="0 0 560 370" role="img" aria-label="最小堆父子关系图">${edges}${nodes}</svg>`;
  }

  function boardFor(state) {
    const id = state.id, group = groupOf(id), rank = rankOf(id), s = state.scene;
    if (group === "array") return `<div class="ds-board"><div class="ds-cells">${s.values.map((v, i) => `<div class="ds-cell"><span class="ds-label">下标 ${i}</span><strong>${esc(v)}</strong></div>`).join("")}</div><p class="ds-label">连续数组 · length = ${s.values.length}</p></div>`;
    if (group === "linkedlist") {
      const reachable = linkedReachable(s), links = reachable.map(id => `<span class="ds-node">${esc(id)} · ${esc(nodeBy(s, id).value)}</span>${nodeBy(s, id).next ? `<span class="ds-arrow">→</span>` : ""}`).join("");
      const memory = s.nodes.map(n => `<div class="ds-node">${esc(n.id)} · ${esc(n.value)} · next=${esc(n.next || "NULL")} · ${n.freed ? "已释放" : reachable.includes(n.id) ? "head可达" : "暂存/未接入"}</div>`).join("");
      return `<div class="ds-board"><div class="ds-cells"><span class="ds-label">head →</span>${links || `<span class="ds-node">NULL</span>`}</div><p class="ds-label">内存节点（摆放位置不代表 next）</p><div class="ds-cells">${memory}</div><p class="ds-label">暂存：${Object.entries(s.pointers).map(([k, v]) => `${esc(k)}=${esc(v || "NULL")}`).join(" · ") || "无"}</p></div>`;
    }
    if (group === "stack") return `<div class="ds-board ds-stack"><p class="ds-label">栈顶在最上方 ↓</p><div class="ds-cells">${s.items.slice().reverse().map((v, i) => `<div class="ds-cell"><span class="ds-label">${i === 0 ? "栈顶" : `第 ${s.items.length - i} 层`}</span><strong>${esc(v)}</strong></div>`).join("") || `<span class="ds-label">空栈</span>`}</div><p class="ds-label">已弹出：${esc(s.served.join(" → ") || "暂无")} · 匹配 ${s.matched} · 回退 ${s.backtracks}</p></div>`;
    if (group === "queue") return `<div class="ds-board ds-queue"><div class="ds-cells">${s.buffer.map((v, i) => `<div class="ds-cell"><span class="ds-label">格 ${i}</span><strong>${v === null ? "空" : esc(v)}</strong>${i === s.front ? `<span class="ds-label ds-front">front 队头</span>` : ""}${i === s.rear ? `<span class="ds-label ds-rear">rear 队尾空位</span>` : ""}</div>`).join("")}</div><p class="ds-label">队列 ${queueSize(s)}/${s.capacity - 1} · front=${s.front} · rear=${s.rear} · 队尾回绕 ${s.rearWraps} · 队头回绕 ${s.frontWraps}</p><p class="ds-label">已服务：${esc(s.served.join(" → ") || "暂无")}</p></div>`;
    if (group === "tree") return `<div class="ds-board ds-tree">${treeSvg(s, rank)}<p class="ds-label">节点：${s.nodes.map(n => `${esc(n.id)}=${esc(n.value)}`).join(" · ")}</p>${rank === 3 ? `<p class="ds-label">当前序：${esc(s.orderType || "未选择")} · 已访问：${esc(s.visited.join(" → ") || "暂无")} · 完成：${esc(s.completed.map(type => `${type}(${(s.completedSequence[type] || []).join("→")})`).join("；") || "暂无")}</p>` : ""}</div>`;
    if (group === "graph") {
      if (rank === 1) return `<div class="ds-board ds-graph">${graphSvg(s, rank)}<p class="ds-label">道路双向 · 修建 ${s.added} · 拆除 ${s.removed} · 邻接表：${s.nodes.map(n => `${esc(n)}:[${esc(s.adjacency[n].join("、"))}]`).join("　")}</p></div>`;
      if (rank === 2) return `<div class="ds-board ds-graph">${graphSvg(s, rank)}<p class="ds-label">队列：[${esc(s.queue.join("、"))}] · 当前：${esc(s.current || "无")} · 已发现：${esc(s.discovered.join("、") || "无")} · 已扩展：${esc(s.expanded.join("、") || "无")}</p></div>`;
      return `<div class="ds-board ds-graph">${graphSvg(s, rank)}<p class="ds-label">路线：${esc(s.route.join(" → ") || "尚未出发")} · ${s.finished ? "已验证最短简单路径" : "待验证"}</p></div>`;
    }
    if (group === "hash") return `<div class="ds-board ds-table"><div class="ds-cells">${s.slots.map((v, i) => `<div class="ds-cell"><span class="ds-label">槽 ${i}</span><strong>${v === null ? "空" : v === TOMBSTONE ? "墓碑" : esc(v)}</strong></div>`).join("")}</div><p class="ds-label">容量 ${s.capacity} · 有效键 ${s.slots.filter(v => v !== null && v !== TOMBSTONE).length} · 墓碑复用 ${s.reuses}</p></div>`;
    if (rank === 2) return `<div class="ds-board ds-heap">${heapSvg(s.values)}<div class="ds-cells">${s.values.map((v, i) => `<div class="ds-cell"><span class="ds-label">h[${i}]</span><strong>${v}</strong></div>`).join("")}</div><p class="ds-label">数组顺序：${s.values.join("，")} · ${heapProperty(s.values) ? "当前满足最小堆" : "待修复：父子优先级暂时失序"}</p></div>`;
    return `<div class="ds-board ds-heap">${heapSvg(s.heap)}<div class="ds-cells">${s.heap.map((v, i) => `<div class="ds-cell"><span class="ds-label">h[${i}]</span><strong>${v}</strong></div>`).join("")}</div><p class="ds-label">数组顺序：${s.heap.join("，")} · 已派出：${esc(s.served.join("、") || "暂无")} · 入尾上浮 ${s.upMoves} · 尾补根下沉 ${s.downMoves}</p></div>`;
  }

  const codeSamples = {
    array: `int insert_at(int a[], int *n, int capacity, int i, int x) {\n    if (!a || !n || capacity < 0) return 0;\n    if (*n < 0 || *n >= capacity || i < 0 || i > *n) return 0;\n    for (int j = *n; j > i; --j) a[j] = a[j - 1];\n    a[i] = x;\n    ++*n;\n    return 1;\n}`, linkedlist: `typedef struct Node {\n    int value;\n    struct Node *next;\n} Node;\n\nvoid splice(Node *p, Node *node) {\n    node->next = p->next;\n    p->next = node;\n}`, stack: `int push(Stack *s, int value) {\n    if (s->top == CAP - 1) return 0;\n    s->data[++s->top] = value;\n    return 1;\n}\nint pop(Stack *s, int *out) {\n    if (s->top < 0) return 0;\n    *out = s->data[s->top--];\n    return 1;\n}`, queue: `int enqueue(Queue *q, int value) {\n    if ((q->rear + 1) % CAP == q->front) return 0;\n    q->data[q->rear] = value;\n    q->rear = (q->rear + 1) % CAP;\n    return 1;\n}`, tree: `typedef struct Node {\n    int value;\n    struct Node *left, *right;\n} Node;\n\n/* 调用前须验证 child 无其他父节点且不是 parent 的祖先，side 是有效孩子位。 */\nint attach(Node *parent, Node **side, Node *child) {\n    if (!parent || !side || *side || !child) return 0;\n    *side = child;\n    return 1;\n}`, graph: `#define CAP 16\n\n/* 邻接矩阵只访问实际节点；发现时即标记，防止重复入队。 */\nint bfs(const int adj[CAP][CAP], int n, int start,\n        int discovered[CAP], int parent[CAP], int distance[CAP]) {\n    int queue[CAP], front = 0, rear = 0, count = 0;\n    if (!adj || !discovered || !parent || !distance ||\n        n < 1 || n > CAP || start < 0 || start >= n) return 0;\n    for (int i = 0; i < n; ++i) {\n        discovered[i] = 0; parent[i] = -1; distance[i] = -1;\n    }\n    discovered[start] = 1; distance[start] = 0;\n    queue[rear] = start; rear = (rear + 1) % CAP; ++count;\n    while (count > 0) {\n        int u = queue[front]; front = (front + 1) % CAP; --count;\n        for (int v = 0; v < n; ++v) {\n            if (adj[u][v] && !discovered[v]) {\n                discovered[v] = 1; parent[v] = u;\n                distance[v] = distance[u] + 1;\n                if (count == CAP) return 0;\n                queue[rear] = v; rear = (rear + 1) % CAP; ++count;\n            }\n        }\n    }\n    return 1;\n}`, hash: `int find_key(Slot table[], int cap, int key) {\n    int i = key % cap;\n    for (int seen = 0; seen < cap; ++seen) {\n        if (table[i].state == EMPTY) return -1;\n        if (table[i].state == FULL && table[i].key == key) return i;\n        i = (i + 1) % cap;\n    }\n    return -1;\n}`, heap: `void sift_down(int h[], int n, int i) {\n    while (2 * i + 1 < n) {\n        int c = 2 * i + 1;\n        if (c + 1 < n && h[c + 1] < h[c]) ++c;\n        if (h[i] <= h[c]) break;\n        swap(&h[i], &h[c]);\n        i = c;\n    }\n}`
  };
  function codeFor(id) {
    const group = groupOf(id), rank = rankOf(id);
    if (group === "hash" && rank === 2) return `/* 删除不能将键槽设为空，否则会截断后续探测链。 */\nint erase_key(Slot table[], int cap, int key) {\n    int i = find_key(table, cap, key);\n    if (i < 0) return 0;\n    table[i].state = DELETED;\n    return 1;\n}`;
    if (group === "graph" && rank === 3) return `#define CAP 16\n\n/* distance 须来自 BFS；任意同长最短简单路线均可通过。 */\nint shortest_path_is_valid(const int adj[CAP][CAP],\n        const int distance[CAP], int n, int start, int target,\n        const int path[CAP], int length) {\n    int seen[CAP] = {0};\n    if (!adj || !distance || !path || n < 1 || n > CAP) return 0;\n    if (start < 0 || start >= n || target < 0 || target >= n) return 0;\n    if (length < 1 || length > n || distance[target] < 0) return 0;\n    if (path[0] != start || path[length - 1] != target) return 0;\n    if (length - 1 != distance[target]) return 0;\n    for (int i = 0; i < length; ++i) {\n        int node = path[i];\n        if (node < 0 || node >= n || seen[node]) return 0;\n        seen[node] = 1;\n        if (i > 0 && !adj[path[i - 1]][node]) return 0;\n    }\n    return 1;\n}`;
    return codeSamples[group];
  }
  function linesFor(id, state) {
    const group = groupOf(id), rank = rankOf(id);
    if (group === "array") return rank === 1 ? [2, 3, 4, 5] : rank === 2 ? [2, 3, 4] : [3, 4];
    if (group === "linkedlist") return [5, 6, 7];
    if (group === "stack") return rank === 3 ? [5, 6, 7] : [1, 2, 3, 4, 7, 8];
    if (group === "queue") return [1, 2, 3, 4, 5];
    if (group === "tree") return [6, 7, 8, 9, 10];
    if (group === "graph") return rank === 1 ? [4, 5] : rank === 2 ? [6, 8, 12, 13, 14, 15, 16, 17, 18, 19, 21] : [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19];
    if (group === "hash") return rank === 2 ? [3, 4, 5, 6, 7] : [2, 3, 4, 5, 6];
    return rank === 2 ? [2, 3, 4, 5] : [2, 3, 4, 5, 6];
  }
  function factsFor(state) {
    const id = state.id, group = groupOf(id), rank = rankOf(id), s = state.scene, facts = [];
    if (group === "array") facts.push({ label: "元素数", value: String(s.values.length) }, { label: "连续存储", value: "下标相邻" });
    if (group === "linkedlist") facts.push({ label: "head可达", value: String(linkedReachable(s).length) }, { label: "节点总数", value: String(s.nodes.filter(n => !n.freed).length) }, { label: "暂存指针", value: String(Object.values(s.pointers).filter(Boolean).length) });
    if (group === "stack") facts.push({ label: "栈深", value: String(s.items.length) }, { label: rank === 2 ? "回退次数" : "完成弹出/配对", value: String(rank === 2 ? s.backtracks : rank === 3 ? s.matched : s.served.length) });
    if (group === "queue") facts.push({ label: "队列长度", value: `${queueSize(s)}/${s.capacity - 1}` }, { label: "队尾回绕", value: String(s.rearWraps) });
    if (group === "tree") facts.push({ label: "节点数", value: String(s.nodes.length) }, { label: "树形", value: "单父、无环、至多两孩子" });
    if (group === "graph") facts.push({ label: "站点数", value: String(s.nodes.length) }, { label: "算法现场", value: rank === 2 ? `发现 ${s.discovered.length} · 扩展 ${s.expanded.length}` : rank === 3 ? `路线长度 ${Math.max(0, s.route.length - 1)}` : "双向邻接表" });
    if (group === "hash") facts.push({ label: "有效键", value: String(s.slots.filter(v => v !== null && v !== TOMBSTONE).length) }, { label: "墓碑", value: String(s.slots.filter(v => v === TOMBSTONE).length) }, { label: "容量", value: String(s.capacity) });
    if (group === "heap") facts.push({ label: "任务数", value: String((rank === 2 ? s.values : s.heap).length) }, { label: "堆性质", value: heapProperty(rank === 2 ? s.values : s.heap) ? "满足" : "待修复" });
    return facts;
  }
  function descriptionFor(id) {
    const rank = rankOf(id), group = groupOf(id);
    const items = {
      array: ["在任意下标插入、删除或移动，观察连续桥板如何整体挪位。", "直接查询下标、插入货物并紧凑删除，不留空洞。", "交换任意货位，按装车清单重排货箱。"],
      linkedlist: ["改写 next 接线时，先保存后继；画面同时区分可达、暂存和未接入节点。", "断开故障节点后清除所有引用，确认不可达才允许释放。", "重接伙伴链并回收被替换的节点；分配节点不会自动进入链。"],
      stack: ["货物从栈顶压入和弹出，遵守后进先出。", "压入洞穴标记，按栈顶顺序逐层回溯。", "左括号入栈，右括号只可匹配并弹出栈顶。"],
      queue: ["营地餐点按先来先服务，循环数组保留一个空格区分满与空。", "渡船按候船顺序发船，rear 与 front 均可回绕。", "讯息 FIFO 广播；并列与回绕只由实际指针决定。"],
      tree: ["可自由连接或分离左右孩子；每个节点最多一个父节点，不能成环。", "调整供能分支，连接储能枝并分离闲置节点。", "每轮按树的真实左右结构逐节点巡检，三种序列均由 helper 计算。"],
      graph: ["道路是双向边，可自由施工或拆除，目标是让全部街区连通。", "显式执行 BFS 的出队、发现入队与邻接扫描，发现时去重。", "逐段选择道路，提交任意等长最短的简单救援路线。"],
      hash: ["键为非负整数，线性探测最多一圈；删除留下墓碑。", "墓碑不是空槽，查询须继续探测，确认遗物仍可抵达。", "删键保留墓碑，再插入新信标时可以复用墓碑槽。"],
      heap: ["新急救任务从数组尾部上浮，派出当前任一并列最小优先项。", "修改数组优先级后从最后一个非叶节点开始自底向上修堆。", "多批次接单并派出，观察入尾上浮与尾项补根下沉。"]
    };
    return items[group][rank - 1];
  }
  function view(state) {
    const id = state.id, done = goalScene(state.scene, id), board = boardFor(state);
    return {
      id, topic: labels[groupOf(id)], name: titles[id], description: descriptionFor(id), target: targets[id],
      hint: done ? "现场目标已达成；可继续检查结构，或复位任务物资。" : (guide(state) ? `建议下一步：${guide(state).type}。也可以尝试其他合法操作。` : "请检查当前结构与目标条件。"),
      done, board: `<div class="ds-board"><p class="ds-target"><strong>本设施目标：</strong>${esc(targets[id])}</p>${board}</div>`, code: codeFor(id), lines: linesFor(id, state), trace: state.trace.slice(-TRACE_LIMIT), tools: toolsFor(state), facts: factsFor(state)
    };
  }

  G.ExplorationFacilities = Object.freeze({ ids, create, act, view, goal: state => !!state && validId(state.id) && goalScene(state.scene, state.id), restore, guide });
})(window.G);
