(function () {
  "use strict";

  const esc = value => G.esc(String(value));
  const QUERY_CODE = [
    "/* C 片段：下标查询不需要搬移数组元素。 */",
    "int read_at(const int data[], int length, int i, int *out) {",
    "    if (i < 0 || i >= length) return 0;",
    "    *out = data[i];  // 按下标直接访问",
    "    return 1;",
    "}"
  ].join("\n");
  const INSERT_CODE = [
    "/* C 片段：调用者提供可容纳 capacity 个整数的数组。 */",
    "int insert_at(int data[], int *length, int capacity,",
    "              int i, int value) {",
    "    if (*length >= capacity || i < 0 || i > *length) return 0;",
    "    for (int j = *length; j > i; --j)",
    "        data[j] = data[j - 1];  // 从尾向前，避免覆盖未搬元素",
    "    data[i] = value;",
    "    ++*length;  // 搬移、写入结束后才提交长度",
    "    return 1;",
    "}"
  ].join("\n");
  const DELETE_CODE = [
    "/* C 片段：尾格残留值不在有效区，不必清零。 */",
    "int erase_at(int data[], int *length, int i,",
    "             int *removed) {",
    "    if (i < 0 || i >= *length) return 0;",
    "    *removed = data[i];",
    "    for (int j = i; j + 1 < *length; ++j)",
    "        data[j] = data[j + 1];  // 从前向后填补空位",
    "    --*length;",
    "    return 1;",
    "}"
  ].join("\n");

  function create({ preset = 0, random = Math.random, mode = "adventure" } = {}) {
    const pick = count => Math.min(count - 1, Math.max(0, Math.floor(random() * count)));
    const variant = Number(preset) === 1 ? 1 : 0;
    const length = 4 + variant + pick(2);
    const capacity = length + (variant ? 1 : 2);
    const base = 12 + pick(31);
    const gap = 3 + pick(4);
    const values = Array.from({ length }, (_, i) => base + gap * i);
    const insertIndex = variant ? pick(2) : 1 + pick(length - 2);
    const deleteIndex = variant ? pick(length - 1) : 1 + pick(length - 1);
    return {
      preset: variant,
      mode,
      depot: ["晨雾", "极光", "星尘", "雨燕"][pick(4)],
      data: values.concat(Array(capacity - length).fill(null)),
      length,
      initialLength: length,
      capacity,
      queryIndex: pick(length),
      insertIndex,
      insertValue: base + gap * length + 1,
      deleteIndex,
      phase: "query",
      cursor: null,
      selected: null,
      removed: null,
      moves: 0,
      step: 0,
      // 查询、写入、两次提交长度、登记删除，各计一步；其余只数实际搬移。
      total: 5 + length - insertIndex + length - deleteIndex
    };
  }

  const bad = message => ({ kind: "bad", message });
  const idle = message => ({ kind: "idle", message });
  const ok = (state, changes, message) => ({
    kind: "ok", state: { ...state, ...changes, step: state.step + 1 }, message
  });
  const select = (state, selected, message) => ({
    kind: "select", state: { ...state, selected }, message
  });

  function act(state, id) {
    if (state.phase === "done") return idle("本次调度已完成，终态已封存。");
    if (typeof id !== "string") return idle("请选择一个仓库操作。");
    let match;

    if ((match = /^array:query:(\d+)$/.exec(id))) {
      if (state.phase !== "query") return idle("查询任务已登记，请继续当前调度。");
      const index = Number(match[1]);
      if (index >= state.length) return bad(`下标越界：有效下标是 0 到 ${state.length - 1}，容量不等于长度。`);
      if (index !== state.queryIndex) return bad(`调度单要查询 data[${state.queryIndex}]，请先核对下标。`);
      return ok(state, { phase: "insertMove", cursor: state.length - 1 },
        `查到货箱 ${state.data[index]}。直接访问完成，搬移次数仍为 0。`);
    }

    if ((match = /^array:source:(\d+)$/.exec(id))) {
      if (!["insertMove", "deleteMove"].includes(state.phase)) {
        return bad("当前不需要搬移已有货箱，请按任务说明操作。");
      }
      if (state.phase === "insertMove" && state.length >= state.capacity) {
        return bad("数组已满，必须先扩容；不能越过 capacity 写入。");
      }
      const index = Number(match[1]);
      if (index >= state.length || state.data[index] === null) return bad("只能选取有效区内的货箱作为复制源。");
      return select(state, { kind: "cell", index }, `已选择 data[${index}] 的货箱 ${state.data[index]}，再选择目标格。`);
    }

    if (id === "array:cargo") {
      if (state.phase !== "insertWrite") return bad("先从尾部逐格腾位，不能覆盖仍未搬走的货箱。");
      return select(state, { kind: "cargo" }, `待入库货箱 ${state.insertValue} 已选中，请放到下标 ${state.insertIndex}。`);
    }

    if ((match = /^array:target:(\d+)$/.exec(id))) {
      if (!["insertMove", "insertWrite", "deleteMove"].includes(state.phase)) {
        return bad("当前没有可写入的搬移目标。");
      }
      const target = Number(match[1]);
      if (target >= state.capacity) return bad("目标超过数组容量，不能写入这块内存。");
      if (state.phase.startsWith("insert") && state.length >= state.capacity) return bad("数组已满，请先扩容。");
      if (!state.selected) return bad("先选择源货箱，再选择目标格；也可以拖放。");

      if (state.phase === "insertWrite") {
        if (state.selected.kind !== "cargo" || target !== state.insertIndex) {
          return bad(`腾位已完成；待入库货箱只能写入 data[${state.insertIndex}]。`);
        }
        const data = state.data.slice();
        data[target] = state.insertValue;
        return ok(state, { data, selected: null, phase: "insertCommit" }, "新货箱写入完成。现在提交 length + 1。");
      }

      const inserting = state.phase === "insertMove";
      const source = inserting ? state.cursor : state.cursor + 1;
      const destination = inserting ? state.cursor + 1 : state.cursor;
      if (state.selected.kind !== "cell" || state.selected.index !== source) {
        return bad(inserting
          ? `必须先搬 data[${source}]，从尾向前才能保住未搬元素。`
          : `下一份应复制 data[${source}]，删除后要从前向后紧凑填补。`);
      }
      if (target !== destination) return bad(`本次复制的目标是 data[${destination}]，一次只移动一格。`);
      const data = state.data.slice();
      // 和 C 数组赋值一致：只覆盖目标，源格不会被自动擦除。
      data[target] = data[source];
      const cursor = state.cursor + (inserting ? -1 : 1);
      const phase = inserting
        ? (cursor < state.insertIndex ? "insertWrite" : "insertMove")
        : (cursor >= state.length - 1 ? "deleteCommit" : "deleteMove");
      return ok(state, { data, cursor, phase, selected: null, moves: state.moves + 1 },
        `已执行 data[${target}] = data[${source}]，实际搬移 +1。`);
    }

    if (id === "array:commit-insert") {
      if (state.phase !== "insertCommit") return bad("还不能增加长度：先完成所有腾位并写入新货箱。");
      if (state.length >= state.capacity) return bad("容量已满，不能提交插入。");
      return ok(state, { length: state.length + 1, phase: "deletePick", cursor: null },
        "插入已提交。接下来按新下标登记出库，再紧凑删除。");
    }

    if ((match = /^array:delete:(\d+)$/.exec(id))) {
      if (state.phase !== "deletePick") return bad("先完成当前任务，再登记出库货箱。");
      const index = Number(match[1]);
      if (index >= state.length) return bad("删除下标必须位于有效区内。");
      if (index !== state.deleteIndex) return bad(`出库单指定 data[${state.deleteIndex}]，请按插入后的下标核对。`);
      return ok(state, {
        removed: state.data[index], cursor: index,
        phase: index + 1 < state.length ? "deleteMove" : "deleteCommit"
      }, `货箱 ${state.data[index]} 已登记出库；复制它右边的货箱来填补空位。`);
    }

    if (id === "array:commit-delete") {
      if (state.phase !== "deleteCommit") return bad("还不能缩短长度：右侧有效元素必须全部前移。");
      return ok(state, { length: state.length - 1, phase: "done", selected: null, cursor: null },
        "出库完成！尾格残留值已在有效区外，仓库恢复紧凑排列。");
    }
    return idle("这个操作不属于当前调度。");
  }

  function guide(state) {
    switch (state.phase) {
      case "query": return `array:query:${state.queryIndex}`;
      case "insertMove":
      case "deleteMove": {
        const source = state.phase === "insertMove" ? state.cursor : state.cursor + 1;
        const target = state.phase === "insertMove" ? state.cursor + 1 : state.cursor;
        return state.selected && state.selected.kind === "cell" && state.selected.index === source
          ? `array:target:${target}` : `array:source:${source}`;
      }
      case "insertWrite": return state.selected && state.selected.kind === "cargo"
        ? `array:target:${state.insertIndex}` : "array:cargo";
      case "insertCommit": return "array:commit-insert";
      case "deletePick": return `array:delete:${state.deleteIndex}`;
      case "deleteCommit": return "array:commit-delete";
      default: return undefined;
    }
  }

  function view(state) {
    const moving = ["insertMove", "deleteMove"].includes(state.phase);
    const inserting = state.phase.startsWith("insert");
    const done = state.phase === "done";
    const descriptions = {
      query: ["按下标查货", `“${state.depot}仓”重启：先查询 data[${state.queryIndex}] 的货箱，再把新货箱 ${state.insertValue} 插到下标 ${state.insertIndex}。`, "下标从 0 开始；length 之外即使有容量，也不是可查询元素。"],
      insertMove: ["从尾部逐格腾位", `在下标 ${state.insertIndex} 插入货箱 ${state.insertValue}。先将 data[${state.cursor}] 复制到 data[${state.cursor + 1}]。`, "点击源货箱，再点击右邻目标；鼠标也可拖放。必须从尾向前，避免覆盖未搬元素。"],
      insertWrite: ["写入新货箱", `空位已经让出。选择待入库货箱 ${state.insertValue}，写到 data[${state.insertIndex}]。`, "腾位之后再写入；新货箱写入不计入已有元素的搬移次数。"],
      insertCommit: ["提交插入长度", `货箱 ${state.insertValue} 已写入，但 length 还是 ${state.length}。请提交 length + 1。`, "长度应在操作完成后更新，新增尾格才会进入有效区。"],
      deletePick: ["登记出库位置", `紧急调度：按插入后的下标，删除 data[${state.deleteIndex}] 的货箱。先选择这格登记出库。`, "插入会改变后续元素的下标；登记只保存删除值，还没有自动搬移。"],
      deleteMove: ["从前向后紧凑删除", `货箱 ${state.removed} 已出库。把 data[${state.cursor + 1}] 复制到 data[${state.cursor}]，填补当前空位。`, "删除后从空位右邻开始，按从前向后的顺序复制；不会把后面的货箱丢掉。"],
      deleteCommit: ["提交删除长度", "右侧货箱已全部前移。请提交 length - 1，让旧尾格退出有效区。", "顺序表删除无需清零旧尾格；有效元素仅由下标和 length 确定。"],
      done: ["仓库调度完成", `“${state.depot}仓”恢复供给：查货、插入、紧凑删除全部完成，共实际搬移 ${state.moves} 次。`, "查询 O(1)；插入、删除的成本取决于需要搬移的元素数，最坏为 O(n)。"]
    };
    const [title, task, hint] = descriptions[state.phase];
    const cells = state.data.map((value, index) => {
      const selected = state.selected && state.selected.kind === "cell" && state.selected.index === index;
      const destination = state.phase === "insertMove" ? state.cursor + 1 : state.cursor;
      const hot = moving ? index === destination : state.phase === "insertWrite" && index === state.insertIndex;
      let controls = "";
      if (state.phase === "query") controls = G.UI.action(`array:query:${index}`, "查询此格", { label: `查询下标 ${index}` });
      if (moving) {
        if (index < state.length) controls += G.UI.action(`array:source:${index}`, "选为源", {
          label: `选取 data[${index}] 的货箱 ${value}`, pressed: Boolean(selected), drag: true
        });
        controls += G.UI.action(`array:target:${index}`, "复制到此", { label: `复制到 data[${index}]`, drop: true });
      }
      if (state.phase === "insertWrite") controls = G.UI.action(`array:target:${index}`, "放到此格", { label: `写入 data[${index}]`, drop: true });
      if (state.phase === "deletePick" && index < state.length) controls = G.UI.action(`array:delete:${index}`, "登记出库", { label: `删除下标 ${index} 的货箱 ${value}` });
      const outside = index >= state.length;
      const label = outside
        ? (value === null ? "空闲容量" : inserting ? "待提交扩展位" : "有效区外残留")
        : selected ? "已选复制源" : "有效区";
      return `<div class="cell${outside ? " cell-empty" : ""}${hot ? " cell-hot" : ""}${done && !outside ? " cell-done" : ""}"><span class="cell-index">data[${esc(index)}]</span><span class="cell-value">${value === null ? "—" : esc(value)}</span><span class="cell-label">${esc(label)}</span>${controls ? `<div class="board-controls">${controls}</div>` : ""}</div>`;
    }).join("");
    let actions = "";
    if (state.phase === "insertWrite") actions = G.UI.action("array:cargo", `<span>待入库</span> <strong>${esc(state.insertValue)}</strong>`, {
      label: `选择待入库货箱 ${state.insertValue}`, kind: "primary", drag: true,
      pressed: Boolean(state.selected && state.selected.kind === "cargo")
    });
    if (state.phase === "insertCommit") actions = G.UI.action("array:commit-insert", "提交 length + 1", { kind: "primary" });
    if (state.phase === "deleteCommit") actions = G.UI.action("array:commit-delete", "提交 length − 1", { kind: "primary" });
    const query = state.phase === "query";
    return {
      step: state.step,
      total: state.total,
      done,
      title,
      task,
      hint,
      guide: guide(state),
      board: `<p class="board-caption">${esc(state.depot)}仓 · 连续内存 · 有效下标 0…${esc(state.length - 1)}</p><div class="cells">${cells}</div><p class="board-note">复制只覆盖目标，源格不会自动清空。有效区由 length 决定；已有元素搬移 ${esc(state.moves)} 次。</p>`,
      actions: actions ? `<div class="board-controls">${actions}</div>` : "",
      stats: [["长度 length", String(state.length)], ["容量 capacity", String(state.capacity)], ["实际搬移", String(state.moves)], ["有效下标", `0…${state.length - 1}`]],
      code: query ? QUERY_CODE : inserting ? INSERT_CODE : DELETE_CODE,
      lines: query ? [3, 4] : ({ insertMove: [5, 6], insertWrite: [7], insertCommit: [8], deletePick: [4, 5], deleteMove: [6, 7], deleteCommit: [8], done: [8, 9] })[state.phase],
      note: state.selected ? state.selected.kind === "cargo" ? `已选新货箱 ${state.insertValue}。` : `已选源 data[${state.selected.index}]，点击目标完成一次复制。` : "支持点击、键盘 Tab / Enter 与鼠标拖放；每次只执行一次数组操作。",
      review: done ? `完成按下标查询、插入与紧凑删除，实际搬移 ${state.moves} 次，最终 length = ${state.length}，capacity = ${state.capacity}。` : undefined
    };
  }

  G.Missions.array = { presets: ["中段调度", "窄仓前插"], create, act, view };
}());
