(function () {
  "use strict";

  const TOMBSTONE = "deleted";
  const esc = value => G.esc(String(value));
  const STAGES = ["同余入档", "查找与停止", "墓碑删除", "穿碑复查"];
  const INSERT_CODE = [
    "/* 已确认 key 不在表中，key >= 0，capacity > 0。 */",
    "enum { EMPTY, OCCUPIED, DELETED };",
    "typedef struct { int key, state; } Slot;",
    "int insert_new(Slot table[], int capacity, int key) {",
    "    int i = key % capacity;",
    "    for (int seen = 0; seen < capacity; ++seen) {",
    "        if (table[i].state != OCCUPIED) {",
    "            table[i].key = key;",
    "            table[i].state = OCCUPIED;",
    "            return i;",
    "        }",
    "        i = (i + 1) % capacity; // 末槽之后回到 0",
    "    }",
    "    return -1; // 没有可写槽",
    "}"
  ].join("\n");
  const FIND_CODE = [
    "/* key >= 0，capacity > 0；墓碑不是未使用空槽。 */",
    "enum { EMPTY, OCCUPIED, DELETED };",
    "typedef struct { int key, state; } Slot;",
    "int find_key(const Slot table[], int capacity, int key) {",
    "    int i = key % capacity;",
    "    for (int seen = 0; seen < capacity; ++seen) {",
    "        if (table[i].state == EMPTY) return -1;",
    "        if (table[i].state == OCCUPIED && table[i].key == key)",
    "            return i;",
    "        i = (i + 1) % capacity; // 不匹配或墓碑：继续",
    "    }",
    "    return -1; // 已检查 capacity 个槽，终止查找",
    "}"
  ].join("\n");
  const DELETE_CODE = FIND_CODE + [
    "",
    "int erase_key(Slot table[], int capacity, int key) {",
    "    int i = find_key(table, capacity, key);",
    "    if (i < 0) return 0;",
    "    table[i].state = DELETED; // 保留探测链，不能设为 EMPTY",
    "    return 1;",
    "}"
  ].join("\n");

  // 独立纯查询：命中、未使用空槽或完整一圈，三种情况均有明确出口。
  function lookup(slots, key) {
    const path = [];
    for (let seen = 0; seen < slots.length; seen += 1) {
      const index = (key % slots.length + seen) % slots.length;
      path.push(index);
      if (slots[index] === null) return { index: -1, path, stop: "empty" };
      if (slots[index] === key) return { index, path, stop: "found" };
    }
    return { index: -1, path, stop: "cycle" };
  }

  function create({ preset = 0, random = Math.random, mode = "adventure" } = {}) {
    const variant = Number(preset) === 1 ? 1 : 0;
    const draw = count => Math.min(count - 1, Math.max(0, Math.floor(random() * count)));
    const capacity = variant ? 9 : 7;
    const count = variant ? 4 : 3;
    const base = 2 + draw(12);
    const gap = 1 + draw(3);
    // 所有键同余于末槽，保证每次新档案都需要真实碰撞，并发生回绕。
    const keys = Array.from({ length: count }, (_, i) => (base + i * gap) * capacity + capacity - 1);
    for (let i = keys.length - 1; i > 0; i -= 1) {
      const j = draw(i + 1);
      [keys[i], keys[j]] = [keys[j], keys[i]];
    }
    const missingKey = (base + count * gap) * capacity + capacity - 1;
    const target = keys[count - 1];
    const deleteKey = keys[variant];
    const plan = keys.map(key => ({ kind: "insert", key, stage: 0 }));
    plan.push(
      { kind: "find", key: target, stage: 1 },
      { kind: "missing", key: missingKey, stage: 1 },
      { kind: "delete", key: deleteKey, stage: 2 },
      { kind: "verify", key: target, stage: 3 }
    );
    return {
      preset: variant, mode, capacity, keys, missingKey, deleteKey, target,
      slots: Array(capacity).fill(null), plan, index: 0, phase: "insert",
      selected: null, path: [], records: [], removed: null,
      size: 0, probes: 0, collisions: 0, wraps: 0, step: 0,
      // 插入的三角数 + 两次命中 + 缺失查询 + 删除时的实际比较。
      total: count * (count + 1) / 2 + 3 * count + variant + 2
    };
  }

  const bad = message => ({ kind: "bad", message });
  const idle = message => ({ kind: "idle", message });
  const expectedSlot = state => (state.plan[state.index].key % state.capacity + state.path.length) % state.capacity;
  const slotName = value => value === null ? "未使用空槽" : value === TOMBSTONE ? "墓碑" : `键 ${value}`;

  function inspected(state, changes, message) {
    return {
      kind: "ok",
      state: { ...state, ...changes, selected: null, path: state.path.concat(state.selected), step: state.step + 1, probes: state.probes + 1 },
      message
    };
  }

  function complete(state, changes, stop, message) {
    const event = state.plan[state.index];
    const record = { kind: event.kind, key: event.key, path: state.path.concat(state.selected), stop, index: stop === "found" || stop === "inserted" || stop === "deleted" ? state.selected : -1 };
    return inspected(state, {
      ...changes, records: state.records.concat(record),
      phase: state.index + 1 === state.plan.length ? "done" : "review"
    }, message);
  }

  function act(state, id) {
    if (state.phase === "done") return idle("档案已封存，本次复查不能重复计分。");
    if (typeof id !== "string") return idle("请选择档案馆中的操作。");
    if (id === "hash:next") {
      if (state.phase !== "review") return bad("当前档案尚未核验，请先完成这一条探测链。");
      const index = state.index + 1;
      return {
        kind: "select", state: { ...state, index, phase: state.plan[index].kind, selected: null, path: [] },
        message: `已打开下一份任务：${STAGES[state.plan[index].stage]}。切换任务不计算法步骤。`
      };
    }
    if (state.phase === "review") return idle("这一条探测记录已经确认，请打开下一份任务。");
    const match = /^hash:slot:(\d+)$/.exec(id);
    if (match) {
      const selected = Number(match[1]);
      if (!Number.isSafeInteger(selected) || String(selected) !== match[1] || selected >= state.capacity) {
        return bad(`槽号必须是 0 到 ${state.capacity - 1} 的整数。`);
      }
      return {
        kind: "select", state: { ...state, selected },
        message: `已选择槽 ${selected}（${slotName(state.slots[selected])}）。请选择判断，也可以换选；选择不计分。`
      };
    }
    if (!["hash:write", "hash:advance", "hash:found", "hash:absent", "hash:tombstone", "hash:erase"].includes(id)) {
      return idle("这个操作不属于冲突档案馆。");
    }
    if (state.selected === null) return bad("先选择要探测的槽，再判断这一格应当写入、继续还是停止。");
    const event = state.plan[state.index];
    const index = state.selected;
    if (index !== expectedSlot(state)) {
      return bad(state.path.length
        ? "不能跳槽或倒退：下一槽必须按 (上一槽 + 1) % capacity 计算。请换选后再判断。"
        : "首次探测必须从 key % capacity 开始，不能直接点击看起来可用的槽。");
    }
    const value = state.slots[index];
    if (id === "hash:erase") return bad("清成未使用空槽会截断后续查询。删除必须留下 DELETED 墓碑。");

    if (id === "hash:write") {
      if (event.kind !== "insert") return bad("当前是检索或删除任务，不能写入新键。");
      if (value !== null && value !== TOMBSTONE) return bad("这个槽已占用，不能覆盖旧键；应处理碰撞并继续线性探测。");
      const slots = state.slots.slice();
      slots[index] = event.key;
      return complete(state, { slots, size: state.size + 1 }, "inserted", `键 ${event.key} 已入档至槽 ${index}，本份探测结束。`);
    }
    if (id === "hash:advance") {
      if (value === null) return bad(event.kind === "insert"
        ? "已经遇到可写空槽，不能跳过它继续占用后面的槽。"
        : "遇到 EMPTY 就应报告未找到；未使用空槽是这条查询链的停止位置。");
      if (value === event.key) return bad(event.kind === "delete" ? "已找到待删除键，请留下墓碑。" : "键已经相等，应确认命中，不能越过目标。");
      if (state.path.length + 1 >= state.capacity) return bad("已检查完整一圈，不能无限继续；请报告未找到。");
      const wrap = index === state.capacity - 1;
      return inspected(state, {
        collisions: state.collisions + (event.kind === "insert" ? 1 : 0),
        wraps: state.wraps + (wrap ? 1 : 0)
      }, value === TOMBSTONE
        ? `槽 ${index} 是墓碑而非 EMPTY，查询必须继续${wrap ? "并回绕到 0" : "到下一槽"}。`
        : `槽 ${index} 存的是 ${value}，与 ${event.key} 不同；${wrap ? "按取模回绕到 0" : "继续探测下一槽"}。`);
    }
    if (id === "hash:tombstone") {
      if (event.kind !== "delete") return bad("只有当前删除任务才能设置墓碑。");
      if (value !== event.key) return bad("这一格不是待删除的键，不能误删其他档案或空槽。");
      const slots = state.slots.slice();
      slots[index] = TOMBSTONE;
      return complete(state, { slots, size: state.size - 1, removed: event.key }, "deleted", `键 ${event.key} 已删除，槽 ${index} 保留墓碑；后续键没有搬动。`);
    }
    if (id === "hash:found") {
      if (!["find", "missing", "verify"].includes(event.kind)) return bad("当前需要入档或墓碑删除，不能用普通查询提交任务。");
      if (value !== event.key) return bad(value === TOMBSTONE ? "墓碑不是目标键，也不是查询终点，必须继续探测。" : "键值不相等，不能报告命中。");
      return complete(state, {}, "found", event.kind === "verify"
        ? `穿过墓碑后，在槽 ${index} 再次找到 ${event.key}！删除没有切断碰撞链。`
        : `在槽 ${index} 找到键 ${event.key}，查找成功。`);
    }
    if (!["find", "missing", "verify"].includes(event.kind)) return bad("当前不是缺失查询，不能报告未找到。");
    if (value === event.key) return bad("这一格就是目标键，不能报告未找到。");
    if (value === null) return complete(state, {}, "empty", `槽 ${index} 是从未使用的 EMPTY，确认键 ${event.key} 不存在，查询到此终止。`);
    if (state.path.length + 1 === state.capacity) return complete(state, {}, "cycle", "所有槽均已检查且没有命中，完整一圈后终止查询。");
    return bad(value === TOMBSTONE
      ? "墓碑只表示曾经删除，后面可能还有被碰撞推后的键；不能在这里判定不存在。"
      : "遇到不同键只是碰撞，不代表目标不存在；必须沿探测链继续。");
  }

  function guide(state) {
    if (state.phase === "done") return undefined;
    if (state.phase === "review") return "hash:next";
    const index = expectedSlot(state);
    if (state.selected !== index) return `hash:slot:${index}`;
    const event = state.plan[state.index];
    const value = state.slots[index];
    if (event.kind === "insert") return value === null || value === TOMBSTONE ? "hash:write" : "hash:advance";
    if (value === event.key) return event.kind === "delete" ? "hash:tombstone" : "hash:found";
    if (value === null || state.path.length + 1 === state.capacity) return "hash:absent";
    return "hash:advance";
  }

  function view(state) {
    const event = state.plan[state.index];
    const done = state.phase === "done";
    const review = state.phase === "review";
    const active = !done && !review;
    const inserting = event.kind === "insert";
    const deleting = event.kind === "delete";
    const code = inserting ? INSERT_CODE : deleting ? DELETE_CODE : FIND_CODE;
    const selected = state.selected === null ? undefined : state.slots[state.selected];
    let title = `阶段 ${event.stage + 1}/4 · ${STAGES[event.stage]}`;
    let task = inserting
      ? `入档 ${state.index + 1}/${state.keys.length}：key = ${event.key}。先算起始槽，再逐槽选择并判断；不能覆盖已存档案。`
      : deleting
        ? `删除 key = ${event.key}。从哈希起点查到它，再选择正确的删除方式；其他键必须保持可查。`
        : event.kind === "verify"
          ? `最终复核：重新查找 key = ${event.key}，验证删除后的探测链仍然连通。`
          : `查找 key = ${event.key}。逐槽核对，亲自决定何时继续、何时命中或报告未找到。`;
    let hint = inserting
      ? "起点是 key % capacity；已占用且键不同时，下一槽为 (i + 1) % capacity。到末槽后回到 0，遇到可写槽再入档。"
      : "从 key % capacity 起逐槽查找：相等则命中；EMPTY 则未找到；其他键或墓碑继续。最多检查 capacity 个槽。";
    let lines = inserting ? [5, 7] : [5, 7, 8];
    if (active && state.path.length) lines = inserting ? [7, 12] : [7, 8, 10];
    if (active && state.selected !== null) {
      lines = inserting ? (selected === null || selected === TOMBSTONE ? [7, 8, 9] : [7, 12])
        : deleting && selected === event.key ? [8, 9, 17]
          : selected === event.key ? [8, 9]
            : selected === null ? [7] : [8, 10];
    }
    if (review || done) {
      const record = state.records[state.records.length - 1];
      const route = record.path.join(" → ");
      title = done ? "冲突档案馆 · 链路复核通过" : `${title} · 本份已核验`;
      task = done
        ? `已穿过墓碑找到 key = ${event.key}，本次路径 ${route}。${state.size} 份有效档案安全保留。`
        : `${record.kind === "insert" ? "入档" : record.kind === "delete" ? "墓碑删除" : record.stop === "empty" ? "确认缺失" : "确认命中"}完成，实际探测路径：${route}。下一份：${STAGES[state.plan[state.index + 1].stage]}。`;
      hint = done ? "碰撞不等于丢失，墓碑不等于空槽。未使用空槽可以停止，墓碑必须继续，完整一圈也必须停止。" : "先核对路径，再打开下一份任务；切换任务不增加算法步骤。";
      lines = inserting ? [8, 9, 10] : deleting ? [17, 18] : record.stop === "empty" ? [7] : record.stop === "cycle" ? [6, 12] : [8, 9];
    }
    const stages = STAGES.map((name, index) => `<span class="data-chip${done || index < event.stage ? " is-done" : index === event.stage ? " is-current" : ""}">${esc(index + 1)} · ${esc(name)}</span>`).join("");
    const cells = state.slots.map((value, index) => {
      const chosen = active && state.selected === index;
      const visited = state.path.includes(index);
      const label = `${slotName(value)}${chosen ? " · 已选" : visited ? " · 已探测" : ""}`;
      const classes = `cell${value === null ? " cell-empty" : ""}${chosen ? " cell-hot" : ""}${visited || done && typeof value === "number" ? " cell-done" : ""}`;
      return G.UI.action(`hash:slot:${index}`, `<span class="cell-index">槽 ${esc(index)}</span><span class="cell-value">${value === null ? "空" : value === TOMBSTONE ? "墓碑" : esc(value)}</span><span class="cell-label">${esc(label)}</span>`, {
        label: `选择槽 ${index}，${slotName(value)}`, kind: "plain", hotkey: String(index + 1),
        disabled: !active, pressed: Boolean(chosen), className: classes
      });
    }).join("");
    const archives = state.keys.map(key => {
      const inserted = state.records.some(record => record.kind === "insert" && record.key === key);
      const current = active && event.key === key;
      const status = state.removed === key ? "已删除" : inserted ? "已入档" : "待入档";
      return `<span class="data-chip${current ? " is-current" : inserted ? " is-done" : ""}">${esc(key)} · ${esc(status)}</span>`;
    }).join("");
    let actions = "";
    const choice = (id, text) => G.UI.action(id, esc(text), { label: text, kind: "plain" });
    if (review) actions = G.UI.action("hash:next", "核对完毕，打开下一份", { label: "打开下一份档案任务，不计分", kind: "primary" });
    if (active) {
      if (inserting) actions = choice("hash:write", "写入所选槽") + choice("hash:advance", "占用，继续探测");
      else if (deleting) actions = choice("hash:tombstone", "命中，标记墓碑") + choice("hash:erase", "命中，清成空槽") + choice("hash:advance", "未命中，继续探测");
      else actions = choice("hash:found", "相等，确认命中") + choice("hash:advance", "继续探测") + choice("hash:absent", "停止，报告未找到");
    }
    const path = state.path.length ? state.path.join(" → ") : "尚未提交探测";
    return {
      step: state.step, total: state.total, done, title, task, hint, guide: guide(state),
      board: `<div class="board-strip" aria-label="任务四阶段">${stages}</div><p class="board-caption">${esc(state.capacity)} 个槽 · hash(key) = key % ${esc(state.capacity)} · 槽号从 0 开始</p><div class="cells">${cells}</div><p class="board-caption">本份探测：${esc(path)}</p><div class="board-strip">${archives}</div><p class="board-note">空 = 从未使用（EMPTY） · 墓碑 = 已删除（DELETED）。末槽之后回到 0；碰撞不会覆盖原键。</p>`,
      actions: actions ? `<div class="board-controls">${actions}</div>` : "",
      stats: [["容量 capacity", String(state.capacity)], ["有效档案", String(state.size)], ["实际探测", String(state.probes)], ["墓碑", String(state.slots.filter(value => value === TOMBSTONE).length)]],
      code, lines,
      note: done ? "所有探测均已封存；重新开始可换一组整数档案。" : review ? "阶段边界已暂停。点击下一份后，必须从新 key 的哈希起点重新查。" : `先选槽（数字键 1–${state.capacity}），再提交判断；可随时换选。${state.selected === null ? "尚未选择槽。" : `已选槽 ${state.selected}（${slotName(selected)}）。`}错误不改现场。`,
      review: done ? `使用 key % ${state.capacity} 与线性探测完成 ${state.keys.length} 份同余键入档，处理 ${state.collisions} 次插入碰撞，累计回绕 ${state.wraps} 次。遇 EMPTY 正确终止缺失查询；删除 ${state.deleteKey} 留下墓碑，再次查到被推后的 ${state.target}。共 ${state.probes} 次实际探测，最终保留 ${state.size} 份有效档案。` : undefined
    };
  }

  G.Missions.hash = { presets: ["七格尾槽碰撞", "九格中继墓碑"], create, act, view, lookup, TOMBSTONE };
}());
