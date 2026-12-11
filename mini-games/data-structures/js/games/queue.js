(function () {
  "use strict";

  const size = state => (state.rear - state.front + state.max) % state.max;
  const isEmpty = state => state.front === state.rear;
  const isFull = state => (state.rear + 1) % state.max === state.front;
  const done = state => state.index >= state.plan.length;

  function create({ preset = 0, random = Math.random, mode = "adventure" } = {}) {
    const experiment = preset === 1 ? 1 : 0;
    const max = experiment ? 6 : 5;
    const draw = count => Math.min(count - 1, Math.max(0, Math.floor(random() * count)));
    const start = draw(max);
    const release = experiment ? 3 : 2;
    const base = 10 + draw(60);
    const gap = 1 + draw(4);
    const station = ["东岸", "高地", "运河", "北门"][draw(4)];
    const plan = [{ type: "empty" }];
    let next = 0;
    const write = () => plan.push({ type: "write", value: base + gap * next++ });
    for (let i = 0; i < max - 1; i++) write();
    plan.push({ type: "full" });
    for (let i = 0; i < release; i++) plan.push({ type: "serve" });
    for (let i = 0; i < release; i++) write();
    for (let i = 0; i < max - 1; i++) plan.push({ type: "serve" });
    plan.push({ type: "empty" });
    return {
      preset: experiment, mode, station, max, buffer: Array(max).fill(null),
      front: start, rear: start, index: 0, plan, served: [], rearWraps: 0, frontWraps: 0
    };
  }

  function act(state, id) {
    if (done(state)) return { kind: "idle", message: "补给任务已完成，终态已保留。" };
    if (typeof id !== "string") return { kind: "idle", message: "请选择补给站上的操作。" };
    const event = state.plan[state.index];
    const slot = /^queue:slot:(\d+)$/.exec(id);
    if (id !== "queue:empty" && id !== "queue:full" && !slot) {
      return { kind: "idle", message: "这不是补给站的操作。" };
    }
    let message;
    if (id === "queue:empty") {
      if (!isEmpty(state)) return { kind: "bad", message: "front 与 rear 不同，队列还有补给，不能判为空。" };
      if (event.type !== "empty") return { kind: "idle", message: "当前先完成舞台上的补给任务。" };
      message = state.index === 0 ? "判空正确。相等的指针表示没有待服务补给。" : "全部按先入先出送达；front 再次等于 rear。";
    } else if (id === "queue:full") {
      if (!isFull(state)) return { kind: "bad", message: "(rear + 1) % MAX 还不等于 front，尚未队满。" };
      if (event.type !== "full") return { kind: "idle", message: "当前先完成舞台上的补给任务。" };
      message = "队满判断正确：虽有一格空位，也不能再写，以免与队空混淆。";
    } else {
      const index = Number(slot[1]);
      if (!Number.isInteger(index) || String(index) !== slot[1] || index < 0 || index >= state.max) {
        return { kind: "idle", message: "数组没有这个下标。" };
      }
      if (event.type === "empty") return { kind: "bad", message: "队空时不能出队。请先确认 front == rear，保护数组。" };
      if (event.type === "full") return { kind: "bad", message: "队已满，最后一格必须保留。请先确认队满，再服务队头。" };
      if (event.type === "write") {
        if (isFull(state)) return { kind: "bad", message: "队满，不能覆盖仍在排队的补给。" };
        if (index !== state.rear) {
          return { kind: "bad", message: `请写入 rear 指向的 ${state.rear} 号格；空格也不能随意跳着写。` };
        }
        const rear = (state.rear + 1) % state.max;
        const buffer = state.buffer.slice();
        buffer[index] = event.value;
        message = rear === 0 ? `补给 ${event.value} 入队；rear 从末格回绕到 0。` : `补给 ${event.value} 已写入 ${index} 号格，rear 后移。`;
        return { kind: "ok", state: { ...state, buffer, rear, index: state.index + 1, rearWraps: state.rearWraps + (rear === 0 ? 1 : 0) }, message };
      }
      if (isEmpty(state)) return { kind: "bad", message: "队空，必须先等新补给入队。" };
      if (index !== state.front) {
        return { kind: "bad", message: `先进先出：应先服务 front 指向的 ${state.front} 号格，不能从队尾取走。` };
      }
      const value = state.buffer[index];
      const buffer = state.buffer.slice();
      buffer[index] = null;
      const front = (state.front + 1) % state.max;
      message = front === 0 ? `已服务补给 ${value}；front 从末格回绕到 0。` : `已服务队头补给 ${value}，front 后移。`;
      return { kind: "ok", state: { ...state, buffer, front, index: state.index + 1, served: state.served.concat(value), frontWraps: state.frontWraps + (front === 0 ? 1 : 0) }, message };
    }
    return { kind: "ok", state: { ...state, index: state.index + 1 }, message };
  }

  function codeFor(state) {
    return `#define MAX ${state.max}
typedef struct {
    int data[MAX];
    int front, rear; // rear 指向下一个写入位置
} Queue;

void init(Queue *q, int start) {
    q->front = q->rear = start;
}
int empty(const Queue *q) {
    return q->front == q->rear;
}
int full(const Queue *q) {
    return (q->rear + 1) % MAX == q->front;
}
int enqueue(Queue *q, int value) {
    if (full(q)) return 0; // 保留一空位，不覆盖
    q->data[q->rear] = value;
    q->rear = (q->rear + 1) % MAX;
    return 1;
}
int dequeue(Queue *q, int *value) {
    if (empty(q)) return 0; // 队空时拒绝读取
    *value = q->data[q->front];
    q->front = (q->front + 1) % MAX;
    return 1;
}`;
  }

  function view(state) {
    const finished = done(state);
    const event = finished ? null : state.plan[state.index];
    const length = size(state);
    const code = codeFor(state);
    let title = "补给站恢复运行";
    let task = `已送达 ${state.served.length} 份补给，环形数组最终为空。`;
    let hint = "队空看 front == rear；队满看 (rear + 1) % MAX == front。";
    let guide;
    let lines = [11, 14];
    if (event) {
      if (event.type === "empty") {
        title = state.index === 0 ? "先检查空站" : "清点最后一批";
        task = state.index === 0 ? `${state.station}补给站重启。比较 front 与 rear，确认能否出队。` : "最后一批已送达。请判断队列是否为空，完成交接。";
        hint = "front == rear 时，队列为空；不能读取空槽。请选择“确认队空”。";
        guide = "queue:empty";
        lines = [10, 11, 23];
      } else if (event.type === "full") {
        title = "留一格，防止覆盖";
        task = "新补给暂缓进入。请检查最后一格为何必须保留，确认队满。";
        hint = `物理容量 MAX=${state.max}，最多装 ${state.max - 1} 份；(rear + 1) % MAX == front 即满。`;
        guide = "queue:full";
        lines = [13, 14, 17];
      } else if (event.type === "write") {
        title = state.served.length ? "回收空位，再次补货" : "把补给写到队尾";
        task = `补给 ${event.value} 等待入队。请选择 rear 指向的数组格写入。`;
        hint = `rear=${state.rear} 是下一个写入位置；写入后 rear=(rear+1)%${state.max}，末格后回到 0。`;
        guide = `queue:slot:${state.rear}`;
        lines = [17, 18, 19];
      } else {
        title = "服务最早到站的补给";
        task = `请点击 front 指向的队头，为补给 ${state.buffer[state.front]} 办理送达。`;
        hint = `front=${state.front} 指向最早入队的补给；取出后 front=(front+1)%${state.max}。`;
        guide = `queue:slot:${state.front}`;
        lines = [23, 24, 25];
      }
    }
    const cells = state.buffer.map((value, index) => {
      const pointers = [];
      if (index === state.front) pointers.push("front");
      if (index === state.rear) pointers.push("rear");
      const active = event && ((event.type === "write" && index === state.rear) || (event.type === "serve" && index === state.front));
      const classes = ["cell", value === null ? "cell-empty" : "cell-done", active ? "cell-hot" : ""].filter(Boolean).join(" ");
      const label = `${index} 号格，${value === null ? "空" : `补给 ${value}`}，${pointers.join(" 与 ") || "普通位置"}`;
      return G.UI.action(`queue:slot:${index}`, `<span class="cell-index">${G.esc(index)}</span><span class="cell-value">${value === null ? "空" : G.esc(value)}</span><span class="cell-label">${G.esc(pointers.join(" / ") || "数组格")}</span>`, { label, className: classes, hotkey: String(index + 1), disabled: finished });
    }).join("");
    const waiting = Array.from({ length }, (_, offset) => state.buffer[(state.front + offset) % state.max]);
    const sequence = waiting.length ? waiting.map((value, index) => `<span class="data-chip${index === 0 ? " is-current" : ""}">${G.esc(value)}</span>`).join("") : "<span class=\"board-note\">暂无待服务补给</span>";
    const actions = finished ? "" : G.UI.action("queue:empty", "确认队空", { label: "确认 front 等于 rear，队列为空", kind: event.type === "empty" ? "primary" : "plain" }) + G.UI.action("queue:full", "确认队满", { label: "确认 rear 的下一格是 front，队列已满", kind: event.type === "full" ? "primary" : "plain" });
    return {
      step: state.index, total: state.plan.length, done: finished, title, task, hint, guide,
      board: `<p class="board-caption">${G.esc(state.station)}补给站 · 固定 ${G.esc(state.max)} 格，保留一空位</p><div class="cells">${cells}</div><p class="board-caption">逻辑队列：队头 → 队尾</p><div class="queue-track">${sequence}</div><p class="board-note">rear 回绕 ${G.esc(state.rearWraps)} 次 · front 回绕 ${G.esc(state.frontWraps)} 次。空格可以复用，数组不扩容。</p>`,
      actions: `<div class="board-controls">${actions}</div>`,
      stats: [["front", String(state.front)], ["rear", String(state.rear)], ["队长", String(length)], ["可用容量", String(state.max - 1)]],
      code, lines,
      note: "点击数组格或按标注数字键操作；front 是队头，rear 是下一写入位置。",
      review: finished ? `送达 ${state.served.length} 份补给，rear 回绕 ${state.rearWraps} 次、front 回绕 ${state.frontWraps} 次，并正确识别队满与队空。` : undefined
    };
  }

  G.Missions.queue = { create, act, view, size, isEmpty, isFull };
})();
