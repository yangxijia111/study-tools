(function () {
  "use strict";

  const parentIndex = index => Math.floor((index - 1) / 2);
  const leftIndex = index => 2 * index + 1;
  const rightIndex = index => 2 * index + 2;
  const priorityOf = task => typeof task === "number" ? task : task?.priority;

  // 只比较实际存在的孩子；同优先级固定选左边，不越过数组边界。
  function smallerChildIndex(heap, index) {
    if (!Number.isInteger(index) || index < 0 || index >= heap.length) return -1;
    const left = leftIndex(index);
    const right = rightIndex(index);
    if (left >= heap.length) return -1;
    return right < heap.length && priorityOf(heap[right]) < priorityOf(heap[left]) ? right : left;
  }

  function isMinHeap(heap) {
    return heap.every((task, index) => Number.isFinite(priorityOf(task)) &&
      (index === 0 || priorityOf(heap[parentIndex(index)]) <= priorityOf(task)));
  }

  const presets = ["隧道加急", "桥面抢救"];
  const positions = [[50, 14], [26, 43], [74, 43], [13, 77], [39, 77], [61, 77], [87, 77]];
  const phaseNames = { append: "新任务入尾", up: "父子比较与上浮", dispatch: "选择堆顶派出", replace: "尾元素补根", down: "选小孩子下沉", done: "调度完成" };

  // 预演同一套堆操作，只统计实际操作；选择比较对象不计步。
  function countSteps(tasks, incoming) {
    const heap = tasks.map(priorityOf).concat(priorityOf(incoming));
    let steps = 2; // 入尾一次、确认上浮结束一次。
    let index = heap.length - 1;
    while (index > 0 && heap[index] < heap[parentIndex(index)]) {
      const parent = parentIndex(index);
      [heap[index], heap[parent]] = [heap[parent], heap[index]];
      index = parent;
      steps++;
    }
    for (let round = 0; round < 3 && heap.length; round++) {
      heap[0] = heap[heap.length - 1];
      heap.pop();
      steps += 3; // 派出、补根、确认下沉结束。
      index = 0;
      let child = smallerChildIndex(heap, index);
      while (child !== -1 && heap[child] < heap[index]) {
        [heap[index], heap[child]] = [heap[child], heap[index]];
        index = child;
        steps++;
        child = smallerChildIndex(heap, index);
      }
    }
    return steps;
  }

  function create({ preset = 0, random = Math.random, mode = "adventure" } = {}) {
    const experiment = preset === 1 ? 1 : 0;
    const draw = count => Math.min(count - 1, Math.max(0, Math.floor(random() * count)));
    const base = 1 + draw(8);
    const gap = 1 + draw(4);
    const station = ["中城", "东岸", "北门", "南桥"][draw(4)];
    // 两种形状都保证新任务上浮两层，并让第一次补根至少下沉两层或经过右孩子。
    const ranks = experiment ? [2, 6, 3, 8, 9] : [2, 3, 6, 4, 5, 9];
    const names = ["东线接驳", "西街转运", "河岸接应", "南门支援", "北苑接驳", "山路转运"];
    const heap = ranks.map((rank, index) => ({
      id: `case${index}`, name: names[index], priority: base + (rank - 1) * gap, arrival: index + 1
    }));
    const incoming = { id: "urgent", name: experiment ? "桥面抢救" : "隧道抢救", priority: base, arrival: heap.length + 1 };
    return {
      preset: experiment, mode, station, heap, incoming, arrivals: heap.concat(incoming), served: [],
      phase: "append", cursor: -1, selected: null, step: 0, total: countSteps(heap, incoming), upSwaps: 0, downSwaps: 0
    };
  }

  function comparisonIndex(state) {
    return state.phase === "up" ? parentIndex(state.cursor)
      : state.phase === "down" ? smallerChildIndex(state.heap, state.cursor) : -1;
  }

  function needsSwap(state, index) {
    if (index < 0) return false;
    return state.phase === "up" ? state.heap[index].priority > state.heap[state.cursor].priority
      : state.heap[index].priority < state.heap[state.cursor].priority;
  }

  function guide(state) {
    if (state.phase === "done") return undefined;
    if (state.phase === "append") return `heap:slot:${state.heap.length}`;
    if (state.phase === "dispatch") return state.selected === 0 ? "heap:dispatch" : "heap:slot:0";
    if (state.phase === "replace") return state.selected === state.heap.length - 1 ? "heap:replace" : `heap:slot:${state.heap.length - 1}`;
    const index = comparisonIndex(state);
    if (index !== -1 && state.selected !== index) return `heap:slot:${index}`;
    return needsSwap(state, index) ? "heap:swap" : "heap:finish";
  }

  function act(state, id) {
    if (state.phase === "done") return { kind: "idle", message: "三个急救任务已经派出且堆已修复，重复操作不会再次结算。" };
    const slot = typeof id === "string" ? /^heap:slot:(0|[1-9]\d*)$/.exec(id) : null;
    const commands = ["heap:dispatch", "heap:replace", "heap:swap", "heap:finish"];
    if (!slot && !commands.includes(id)) return { kind: "idle", message: "请选择调度塔中的节点或操作按钮。" };
    const bad = message => ({ kind: "bad", message: `${message} 场景和已有进度保留。` });
    const ok = (changes, message) => ({ kind: "ok", state: { ...state, ...changes, step: state.step + 1 }, message });
    if (slot) {
      const index = Number(slot[1]);
      const limit = state.heap.length + (state.phase === "append" ? 1 : 0);
      if (!Number.isSafeInteger(index) || index >= limit) return { kind: "idle", message: "当前堆没有这个数组下标。" };
      if (state.phase === "append") {
        if (index !== state.heap.length) return bad(`新任务必须写到尾部 h[${state.heap.length}]，不能覆盖旧任务或直接放在根。`);
        return ok({ heap: state.heap.concat(state.incoming), phase: "up", cursor: index, selected: null },
          `${state.incoming.name}以优先级 ${state.incoming.priority} 写入 h[${index}]。接下来逐层比较父节点，不能一步跳到根。`);
      }
      let expected;
      if (state.phase === "dispatch") {
        expected = 0;
        if (index !== expected) return bad(`最小堆只从 h[0] 派出，当前最紧急的优先级是 ${state.heap[0].priority}；不能按到达顺序或任意位置取走任务。`);
      } else if (state.phase === "replace") {
        expected = state.heap.length - 1;
        if (index !== expected) return bad(`堆顶已留空，应把最后一个元素 h[${expected}] 补到根，不能拿更小的孩子直接补根而留下数组空洞。`);
      } else {
        expected = comparisonIndex(state);
        if (expected === -1) return bad(state.phase === "up" ? "当前元素已到根，没有父节点，请确认上浮结束。" : "当前元素没有孩子，请确认下沉结束。");
        if (index !== expected) {
          return bad(state.phase === "up"
            ? `h[${state.cursor}] 的父节点为 h[${expected}]：父下标是 (i-1)/2 的整数部分，不能跳层或选兄弟。`
            : `请先比较实际存在的孩子，应选优先级较小的 h[${expected}]（${state.heap[expected].priority}），不能固定选左边或越过孩子。`);
        }
      }
      return { kind: "select", state: { ...state, selected: index }, message: `已选择 h[${index}]；选择不计步，请继续完成“${phaseNames[state.phase]}”。` };
    }
    if (id === "heap:dispatch") {
      if (state.phase !== "dispatch") return bad(`当前是“${phaseNames[state.phase]}”，先完成修复才能派出下一单。`);
      if (state.selected !== 0) return bad("先在树上选择 h[0]，核对最小优先级，再派出。");
      const task = state.heap[0];
      const heap = state.heap.slice();
      heap[0] = null;
      return ok({ heap, served: state.served.concat(task), phase: "replace", selected: null, cursor: -1 },
        `已派出第 ${task.arrival} 个到达的${task.name}（优先级 ${task.priority}）。下一步必须把尾元素补到空根，再下沉修复。`);
    }
    if (id === "heap:replace") {
      if (state.phase !== "replace") return bad(`当前是“${phaseNames[state.phase]}”，只有派出堆顶后才能尾补根。`);
      const last = state.heap.length - 1;
      if (state.selected !== last) return bad(`先选择最后一个元素 h[${last}]，不能让完全二叉树出现空洞。`);
      const heap = state.heap.slice();
      const task = heap[last];
      heap[0] = task;
      heap.pop();
      return ok({ heap, phase: "down", cursor: heap.length ? 0 : -1, selected: null },
        `尾元素已补到 h[0]，长度缩为 ${heap.length}。现在从根开始比较较小的孩子，暂时不能再派单。`);
    }
    if (state.phase !== "up" && state.phase !== "down") return bad(`当前是“${phaseNames[state.phase]}”，暂时不能交换或结束调整。`);
    const index = comparisonIndex(state);
    if (index !== -1 && state.selected !== index) return bad(state.phase === "up" ? "请先选择父节点进行比较，再决定交换或结束。" : "请先比较左右孩子并选择较小者，再决定交换或结束。");
    const swap = needsSwap(state, index);
    if (id === "heap:finish") {
      if (swap) return bad(state.phase === "up" ? "父优先级数值仍然更大，违反父 ≤ 子，必须继续上浮。" : "较小孩子的优先级仍小于当前元素，必须继续下沉。");
      const finished = state.phase === "down" && state.served.length === 3;
      return ok({ phase: finished ? "done" : "dispatch", cursor: -1, selected: null },
        finished ? "第三个任务派出后的堆也已修复，急救调度完成。" : "父 ≤ 子的最小堆关系已恢复，可以选择堆顶派出下一单。");
    }
    if (!swap) return bad(index === -1 ? "已到根或叶子，没有可交换对象，请确认调整结束。" : "当前父 ≤ 子已成立，相等也无需交换，请确认调整结束。");
    const heap = state.heap.slice();
    [heap[state.cursor], heap[index]] = [heap[index], heap[state.cursor]];
    const counter = state.phase === "up" ? "upSwaps" : "downSwaps";
    return ok({ heap, cursor: index, selected: null, [counter]: state[counter] + 1 },
      `已交换 h[${state.cursor}] 与 h[${index}]，当前元素移到 h[${index}]。继续比较下一层，不能省略终止判断。`);
  }

  const code = `#define CAPACITY 7
typedef struct { int priority, arrival; } Task;
typedef struct { Task h[CAPACITY]; int n; } MinHeap;
void swap(Task *a, Task *b) {
    Task t = *a; *a = *b; *b = t;
}
int push(MinHeap *q, Task task) {
    if (q->n == CAPACITY) return 0; // 满堆不写入
    int i = q->n++;
    q->h[i] = task; // 先写尾部，保持完全二叉树
    while (i > 0) {
        int p = (i - 1) / 2; // 零基数组，整数除法
        if (q->h[p].priority <= q->h[i].priority) break;
        swap(&q->h[p], &q->h[i]); // 每次只上浮一层
        i = p;
    }
    return 1;
}
int pop_min(MinHeap *q, Task *out) {
    if (q->n == 0) return 0; // 空堆不派单
    *out = q->h[0]; // 先取最小优先级任务
    q->h[0] = q->h[--q->n]; // 尾元素补根，长度减一
    int i = 0;
    while (1) {
        int child = 2 * i + 1; // 左孩子
        if (child >= q->n) break; // 没有孩子，停止
        if (child + 1 < q->n &&
            q->h[child + 1].priority < q->h[child].priority)
            child++; // 右孩子更小才选右边
        if (q->h[i].priority <= q->h[child].priority) break;
        swap(&q->h[i], &q->h[child]); // 每次只下沉一层
        i = child;
    }
    return 1;
}`;

  function linesFor(phase) {
    const fragments = {
      append: ["int i = q->n++;", "q->h[i] = task;"],
      up: ["while (i > 0)", "int p =", "if (q->h[p].priority", "swap(&q->h[p]", "i = p;"],
      dispatch: ["if (q->n == 0)", "*out = q->h[0];"],
      replace: ["q->h[0] = q->h[--q->n];"],
      down: ["int child =", "if (child >=", "if (child + 1", "q->h[child + 1].priority", "child++;", "if (q->h[i].priority", "swap(&q->h[i]", "i = child;"],
      done: ["*out = q->h[0];", "if (q->h[i].priority"]
    };
    return code.split("\n").flatMap((line, index) => fragments[phase].some(fragment => line.includes(fragment)) ? [index + 1] : []);
  }

  function instructions(state) {
    const index = comparisonIndex(state);
    if (state.phase === "append") return {
      task: `第 ${state.incoming.arrival} 个到达的${state.incoming.name}更紧急：优先级 ${state.incoming.priority}。亲手点空尾 h[${state.heap.length}] 写入，随后把它逐层上浮。`,
      hint: "优先级数值越小越紧急。新任务先放数组末尾；不能直接插到根，也不按到达顺序等待。"
    };
    if (state.phase === "up") return {
      task: index === -1 ? "新任务已经到根。确认上浮结束，再开始派单。"
        : `当前 h[${state.cursor}]=${state.heap[state.cursor].priority}。选择父 h[${index}]=${state.heap[index].priority}，比较后决定交换还是结束。`,
      hint: "父下标 p=⌊(i-1)/2⌋；只有 i>0 才能找父。父值更大就交换一层；父 ≤ 子或到根才能结束。"
    };
    if (state.phase === "dispatch") return {
      task: `派出第 ${state.served.length + 1} / 3 单：选择根 h[0] 的${state.heap[0].name}（优先级 ${state.heap[0].priority}），再确认派出。`,
      hint: "最小堆只保证父 ≤ 子，不保证整段数组递增；最紧急的任务一定在根，不一定最早到达。"
    };
    if (state.phase === "replace") return {
      task: `堆顶已派出，根暂时留空。选择尾 h[${state.heap.length - 1}]，再把它移到根并缩短数组。`,
      hint: "先尾补根才能保持完全二叉树。不能拿任意孩子补洞；下沉是下一阶段，暂时不能继续派单。"
    };
    if (state.phase === "down") return {
      task: index === -1 ? "当前元素已到叶子，没有孩子。确认下沉结束，完成本轮修复。"
        : `当前 h[${state.cursor}]=${state.heap[state.cursor].priority}。比较孩子，选择较小的 h[${index}]=${state.heap[index].priority}，再决定交换或结束。`,
      hint: "左孩子 2i+1，右孩子 2i+2；只比较下标 < n 的孩子。选较小者交换；当前 ≤ 较小孩子或无孩子就停止。"
    };
    return {
      task: "三个最紧急的急救任务已经派出，剩余任务继续保持最小堆。对照树、数组和到达次序复盘。",
      hint: "入堆从尾上浮；出堆先取根，再尾补根、选小孩子下沉。一次上浮或下沉最多经过树高层。"
    };
  }

  function view(state) {
    const finished = state.phase === "done";
    const text = instructions(state);
    const count = state.heap.length + (state.phase === "append" ? 1 : 0);
    const current = state.phase === "append" ? state.heap.length : state.phase === "dispatch" ? 0
      : state.phase === "replace" ? state.heap.length - 1 : state.cursor;
    const edges = Array.from({ length: count }, (_, index) => {
      if (index === 0) return "";
      const [x1, y1] = positions[parentIndex(index)];
      const [x2, y2] = positions[index];
      return `<line class="map-edge" x1="${G.esc(x1)}" y1="${G.esc(y1)}" x2="${G.esc(x2)}" y2="${G.esc(y2)}"/>`;
    }).join("");
    const nodes = Array.from({ length: count }, (_, index) => {
      const task = state.heap[index];
      const tail = state.phase === "append" && index === state.heap.length;
      const value = task ? task.priority : tail ? "入尾" : "空";
      const label = task ? `h[${index}]，${task.name}，优先级 ${task.priority}，第 ${task.arrival} 个到达`
        : tail ? `空尾 h[${index}]，把新任务优先级 ${state.incoming.priority} 写入此处` : "h[0] 空根，待尾元素补入";
      return G.UI.action(`heap:slot:${index}`, `<span>${G.esc(value)}</span><span class="node-name">h[${G.esc(index)}]</span>`, {
        label, hotkey: String(index + 1), disabled: finished, pressed: state.selected === index,
        className: `map-node${current === index || state.selected === index ? " is-current" : ""}${finished ? " is-done" : ""}`,
        style: `left:${positions[index][0]}%;top:${positions[index][1]}%`
      });
    }).join("");
    // 数组仅作对照，不再提供第二套操作按钮。
    const cells = state.heap.map((task, index) => `<div class="cell${task ? "" : " cell-empty"}${index === current || index === state.selected ? " cell-hot" : ""}${finished ? " cell-done" : ""}" data-heap-index="${G.esc(index)}"><span class="cell-index">h[${G.esc(index)}]</span><span class="cell-value">${task ? G.esc(task.priority) : "空根"}</span><span class="cell-label">${task ? `${G.esc(task.name)} · 第${G.esc(task.arrival)}到` : "等待尾补根"}</span></div>`).join("");
    const served = state.served.map(task => `<span class="data-chip is-done">${G.esc(task.name)} · ${G.esc(task.priority)} · 第${G.esc(task.arrival)}到</span>`).join("");
    const fifo = state.arrivals.slice(0, 3).map(task => task.priority).join(" → ");
    let controls = "";
    if (state.phase === "up" || state.phase === "down") {
      controls = G.UI.action("heap:swap", G.esc(state.phase === "up" ? "交换，上浮一层" : "交换，下沉一层"), { label: "与选中的比较对象交换一层", hotkey: "8", kind: "primary" })
        + G.UI.action("heap:finish", "确认调整结束", { label: "确认父小于等于子或已无比较对象", hotkey: "9", kind: "plain" });
    } else if (state.phase === "dispatch") {
      controls = G.UI.action("heap:dispatch", "派出选中的堆顶", { label: "派出最小优先级任务，并进入尾补根阶段", hotkey: "8", kind: "primary" });
    } else if (state.phase === "replace") {
      controls = G.UI.action("heap:replace", "把选中尾元素移到根", { label: "尾元素补根，堆长度减一，然后下沉", hotkey: "8", kind: "primary" });
    }
    const selected = state.selected === null ? "尚未选择比较对象" : `已选 h[${state.selected}]，选择不计步`;
    const status = state.phase === "replace" ? "空根待补，暂不满足堆结构" : isMinHeap(state.heap) ? "父 ≤ 子，堆序成立" : "局部堆序待修复，暂不能派单";
    return {
      step: state.step, total: state.total, done: finished,
      title: `急救调度塔 · ${phaseNames[state.phase]}`, task: text.task, hint: text.hint, guide: guide(state),
      board: `<p class="board-caption">${G.esc(state.station)} · ${G.esc(presets[state.preset])} · 二叉最小堆，数值越小越优先</p><div class="board-strip"><span class="data-chip${state.phase === "append" ? " is-current" : " is-done"}">${G.esc(state.incoming.name)} · 优先级 ${G.esc(state.incoming.priority)} · 第${G.esc(state.incoming.arrival)}到</span><span class="board-note">${G.esc(state.phase === "append" ? "等待入堆" : "已完成入堆")}</span></div><div class="node-map map-tree"><svg class="map-edges" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">${edges}</svg>${nodes}</div><p class="board-note">${G.esc(finished ? "所有修复已完成" : selected)}。${G.esc(status)}；只在树上选节点。</p><details class="node-data" data-detail="heap-array"${finished ? " open" : ""}><summary>对照堆数组 · n=${G.esc(state.heap.length)}</summary><div class="cells">${cells}</div><p class="board-note">树中的 h[i] 与数组下标一一对应。</p></details><div class="board-strip"><span class="board-caption">实际派出顺序（${G.esc(state.served.length)} / 3）</span>${served || '<span class="board-note">等待首个任务派出</span>'}</div><p class="board-note">若按普通 FIFO，前三个优先级会是 ${G.esc(fifo)}；这里后来到达的${G.esc(state.incoming.name)}先派出，优先队列不等于 FIFO。</p>`,
      actions: controls ? `<div class="board-controls">${controls}</div>` : "",
      stats: [["阶段", phaseNames[state.phase]], ["堆长度", String(state.heap.length)], ["已派出", `${state.served.length} / 3`], ["交换", `上浮 ${state.upSwaps} / 下沉 ${state.downSwaps}`]],
      code, lines: linesFor(state.phase),
      note: "点树节点或按 1–7 选择，8 执行交换／派出／补根，9 确认结束；选择不计步，错误保留场景。父 ≤ 子不等于整个数组有序。",
      review: finished ? `成功派出 ${state.served.map(task => `${task.name}（${task.priority}）`).join(" → ")}，完成 ${state.upSwaps} 次上浮和 ${state.downSwaps} 次下沉交换。后来到达的紧急任务先服务，优先队列不是先进先出；零基父下标为 ⌊(i-1)/2⌋，孩子为 2i+1、2i+2。每次派出后都已尾补根并恢复最小堆。` : undefined
    };
  }

  G.Missions.heap = { presets, create, act, view, parentIndex, leftIndex, rightIndex, smallerChildIndex, isMinHeap };
})();
