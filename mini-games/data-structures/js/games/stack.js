(function () {
  "use strict";

  const esc = value => G.esc(String(value));
  const OPEN = "([{";
  const CLOSE = ")]}";
  const closing = opening => CLOSE[OPEN.indexOf(opening)];
  const CODE = [
    "#include <stddef.h>",
    "typedef enum { BALANCED, EMPTY, MISMATCH, UNCLOSED } Result;",
    "static int is_open(char c) {",
    "    return c == '(' || c == '[' || c == '{';",
    "}",
    "static int matches(char a, char b) {",
    "    return (a == '(' && b == ')') || (a == '[' && b == ']') ||",
    "           (a == '{' && b == '}');",
    "}",
    "/* C 片段：输入仅含括号；工作区 st 至少容纳 n 个字符。 */",
    "Result inspect(const char s[], size_t n, char st[]) {",
    "    int top = -1;",
    "    for (size_t i = 0; i < n; ++i) {",
    "        char c = s[i];",
    "        if (is_open(c)) {",
    "            st[++top] = c;  // 开括号入栈",
    "        } else {",
    "            if (top == -1) return EMPTY;",
    "            if (!matches(st[top], c)) return MISMATCH;",
    "            --top;         // 只移除匹配的栈顶",
    "        }",
    "    }",
    "    if (top != -1) return UNCLOSED;",
    "    return BALANCED;",
    "}"
  ].join("\n");
  const REPORTS = {
    balanced: "全部匹配",
    empty: "空栈遇到闭括号",
    mismatch: "闭括号与栈顶错配",
    unclosed: "结束仍有多余开括号"
  };

  function sampleCost(tokens) {
    const stack = [];
    let scanned = 0;
    for (const token of tokens) {
      if (OPEN.includes(token)) stack.push(token);
      else {
        if (!stack.length || closing(stack[stack.length - 1]) !== token) break;
        stack.pop();
      }
      scanned += 1;
    }
    return scanned + 1; // 每个成功扫描操作及最终诊断各计一步。
  }

  function create({ preset = 0, random = Math.random, mode = "adventure" } = {}) {
    const pick = count => Math.min(count - 1, Math.max(0, Math.floor(random() * count)));
    const variant = Number(preset) === 1 ? 1 : 0;
    const shapes = OPEN.split("");
    for (let i = shapes.length - 1; i > 0; i -= 1) {
      const j = pick(i + 1);
      [shapes[i], shapes[j]] = [shapes[j], shapes[i]];
    }
    const depth = 3 + variant;
    const opens = Array.from({ length: depth }, (_, i) => shapes[i % shapes.length]);
    const branch = shapes[pick(3)];
    const good = opens.join("") + closing(opens[depth - 1]) + branch + closing(branch)
      + opens.slice(0, -1).reverse().map(closing).join("");
    const outer = shapes[0];
    const inner = shapes[1];
    const spare = shapes[2];
    const mismatch = outer + inner + closing(outer) + closing(inner);
    const empty = spare + closing(spare) + closing(inner);
    const unclosed = outer + inner + spare + closing(spare) + (variant ? outer + closing(outer) : "");
    const damaged = [
      { name: "黄铜回路", tokens: mismatch.split("") },
      { name: "冷却回路", tokens: empty.split("") },
      { name: "余热回路", tokens: unclosed.split("") }
    ];
    // 正常嵌套先热身，后续故障包的顺序由注入随机源决定。
    for (let i = damaged.length - 1; i > 0; i -= 1) {
      const j = pick(i + 1);
      [damaged[i], damaged[j]] = [damaged[j], damaged[i]];
    }
    const samples = [{ name: "主点火回路", tokens: good.split("") }].concat(damaged);
    return {
      preset: variant, mode,
      reactor: ["赤焰", "余晖", "熔星", "晨光"][pick(4)],
      samples, sample: 0, phase: "scan", pos: 0, stack: [], reports: [],
      pushes: 0, pops: 0, maxDepth: 0, step: 0,
      total: samples.reduce((sum, sample) => sum + sampleCost(sample.tokens), 0)
    };
  }

  const bad = message => ({ kind: "bad", message });
  const idle = message => ({ kind: "idle", message });
  const ok = (state, changes, message) => ({
    kind: "ok", state: { ...state, ...changes, step: state.step + 1 }, message
  });

  function diagnosis(state) {
    const tokens = state.samples[state.sample].tokens;
    if (state.pos >= tokens.length) return state.stack.length ? "unclosed" : "balanced";
    const token = tokens[state.pos];
    if (OPEN.includes(token)) return null;
    if (!state.stack.length) return "empty";
    return closing(state.stack[state.stack.length - 1]) === token ? null : "mismatch";
  }

  function evidence(state, kind) {
    const tokens = state.samples[state.sample].tokens;
    const top = state.stack[state.stack.length - 1];
    if (kind === "balanced") return "扫描结束且 top = -1，所有开括号都已按后进先出闭合。";
    if (kind === "empty") return `游标 ${state.pos} 读到 ${tokens[state.pos]}，但 top = -1，没有开括号可与它配对。`;
    if (kind === "mismatch") return `游标 ${state.pos} 读到 ${tokens[state.pos]}；栈顶 ${top} 应等待 ${closing(top)}，不能跨过栈顶配对。`;
    return `扫描结束仍有 ${state.stack.length} 个开括号，栈顶 ${top} 尚待 ${closing(top)}。`;
  }

  function act(state, id) {
    if (state.phase === "done") return idle("反应炉已完成全部检测，不能重复提交。");
    if (typeof id !== "string") return idle("请选择一种括号操作。");
    if (id === "stack:next") {
      if (state.phase !== "review") return idle("先完成当前回路诊断，再领取下一个检测包。");
      return {
        kind: "select",
        state: { ...state, sample: state.sample + 1, pos: 0, stack: [], phase: "scan" },
        message: "已换到下一条独立回路，扫描游标归零，工作栈清空。"
      };
    }
    if (state.phase === "review") {
      if (["stack:push", "stack:pop"].includes(id) || id.startsWith("stack:report-")) {
        return idle("本条回路的诊断已经提交，领取下一个检测包即可。");
      }
      return idle("这个操作不属于反应炉检测。");
    }
    const tokens = state.samples[state.sample].tokens;
    const token = tokens[state.pos];
    if (id === "stack:push") {
      if (token === undefined) return bad("扫描已经结束；应检查栈是否为空并提交诊断，不能再入栈。");
      if (!OPEN.includes(token)) return bad("当前是闭括号，不能入栈；先检查空栈和栈顶配对情况。");
      const stack = state.stack.concat(token);
      return ok(state, {
        stack, pos: state.pos + 1, pushes: state.pushes + 1,
        maxDepth: Math.max(state.maxDepth, stack.length)
      }, `${token} 已入栈，top = ${stack.length - 1}；扫描游标前进一步。`);
    }
    if (id === "stack:pop") {
      if (token === undefined) return bad("扫描已结束，不能凭空出栈；若栈非空，应报告多余开括号。");
      if (OPEN.includes(token)) return bad("当前是开括号，必须先入栈，不能移除先前的栈顶。");
      if (!state.stack.length) return bad("空栈不能出栈。闭括号没有对应开括号，请报告空栈故障。");
      const top = state.stack[state.stack.length - 1];
      if (closing(top) !== token) return bad(`不能出栈：栈顶 ${top} 需要 ${closing(top)}，当前却是 ${token}。请报告错配。`);
      return ok(state, { stack: state.stack.slice(0, -1), pos: state.pos + 1, pops: state.pops + 1 },
        `${top}${token} 配对出栈，只移除栈顶；扫描游标前进一步。`);
    }
    const report = /^stack:report-(balanced|empty|mismatch|unclosed)$/.exec(id);
    if (report) {
      const expected = diagnosis(state);
      if (expected === null) return bad("当前括号还可以正常处理。请先入栈或配对出栈，不能提前下结论。");
      if (report[1] !== expected) return bad(`诊断原因不成立。${evidence(state, expected)}`);
      const reports = state.reports.concat({
        sample: state.sample, kind: expected, pos: state.pos, remaining: state.stack.slice()
      });
      return ok(state, {
        reports, phase: state.sample + 1 === state.samples.length ? "done" : "review"
      }, `诊断已记录：${REPORTS[expected]}。${evidence(state, expected)}`);
    }
    return idle("这个操作不属于反应炉检测。");
  }

  function guide(state) {
    if (state.phase === "done") return undefined;
    if (state.phase === "review") return "stack:next";
    const issue = diagnosis(state);
    if (issue !== null) return `stack:report-${issue}`;
    return OPEN.includes(state.samples[state.sample].tokens[state.pos]) ? "stack:push" : "stack:pop";
  }

  function view(state) {
    const done = state.phase === "done";
    const reviewing = state.phase === "review" || done;
    const sample = state.samples[state.sample];
    const token = sample.tokens[state.pos];
    const top = state.stack[state.stack.length - 1];
    const issue = diagnosis(state);
    const currentReport = reviewing ? state.reports[state.reports.length - 1] : null;
    let title = "扫描括号并维护栈顶";
    let task = `“${state.reactor}反应炉”需要逐条检测点火包。当前 ${sample.name}：读到开括号就入栈，闭括号只与栈顶配对。`;
    if (state.pos >= sample.tokens.length) {
      title = "扫描结束，检查工作栈";
      task = "游标已走到序列末尾。观察栈是否为空，选择准确的检测报告。";
    } else if (issue !== null) {
      title = "发现异常，提交原因";
      task = `当前符号 ${token} 不能继续正常扫描。观察游标和栈顶，报告真正的故障原因。`;
    }
    if (reviewing) {
      title = done ? "括号反应炉重启" : "本条回路诊断完成";
      task = done
        ? `“${state.reactor}反应炉”完成 ${state.reports.length} 条回路检查，正常嵌套与三类故障都已正确识别。`
        : `${sample.name}：${REPORTS[currentReport.kind]}。现场保留在舞台，确认后领取下一个检测包。`;
    }
    const tokens = sample.tokens.map((symbol, i) =>
      `<span class="scan-token${i < state.pos ? " is-done" : ""}${i === state.pos ? " is-current" : ""}"${i === state.pos ? ' aria-current="step"' : ""}><span class="cell-index">${esc(i)}</span><strong>${esc(symbol)}</strong>${i === state.pos ? '<span class="cell-label">游标</span>' : ""}</span>`
    ).join("") + `<span class="scan-token${state.pos === sample.tokens.length ? " is-current" : ""}"><span class="cell-index">${esc(sample.tokens.length)}</span><span>结束</span>${state.pos === sample.tokens.length ? '<span class="cell-label">游标</span>' : ""}</span>`;
    const stack = state.stack.slice().reverse().map((symbol, i) => {
      const index = state.stack.length - 1 - i;
      return `<div class="stack-cell${i === 0 ? " cell-hot" : ""}"><span class="cell-index">st[${esc(index)}]</span><strong class="cell-value">${esc(symbol)}</strong><span class="cell-label">${i === 0 ? "栈顶 top" : "等待闭合"}</span></div>`;
    }).join("");
    const reportStrip = state.reports.map(item =>
      `<span class="data-chip is-done">${esc(state.samples[item.sample].name)}：${esc(REPORTS[item.kind])}</span>`
    ).join("");
    const disabled = reviewing;
    const operations = G.UI.action("stack:push", "开括号入栈", { hotkey: "1", disabled, label: "快捷键 1：将当前开括号入栈" })
      + G.UI.action("stack:pop", "配对并移除栈顶", { hotkey: "2", disabled, label: "快捷键 2：当前闭括号与栈顶配对出栈" });
    const reports = Object.keys(REPORTS).map(kind => G.UI.action(`stack:report-${kind}`, esc(`报告：${REPORTS[kind]}`), { disabled })).join("");
    const next = state.phase === "review" ? G.UI.action("stack:next", "确认现场，领取下一检测包", { kind: "primary" }) : "";
    const lines = reviewing ? ({ balanced: [24], empty: [18], mismatch: [19], unclosed: [23] })[currentReport.kind]
      : issue ? ({ balanced: [23, 24], empty: [18], mismatch: [19], unclosed: [23] })[issue]
        : OPEN.includes(token) ? [15, 16] : [18, 19, 20];
    return {
      step: state.step, total: state.total, done, title, task,
      hint: "栈顶在上，后进先出。遇错配不能跳过栈顶；扫描结束但栈非空，说明仍有多余开括号。",
      guide: guide(state),
      board: `<p class="board-caption">检测包 ${esc(state.sample + 1)} / ${esc(state.samples.length)} · ${esc(sample.name)}</p><div class="stack-layout"><div><p class="board-caption">待检括号 · 下标从 0 开始</p><div class="scan-strip" aria-label="括号序列与扫描游标">${tokens}</div><p class="board-note">${reviewing ? esc(evidence(state, currentReport.kind)) : "每次成功入栈或配对出栈，游标才前进一步。报告异常时保留当前符号与工作栈。"}</p></div><div class="stack-column" aria-label="工作栈，栈顶在上"><p class="board-caption">top = ${esc(state.stack.length - 1)}</p>${stack || '<div class="stack-cell cell-empty">空栈</div>'}<span class="cell-label">栈底</span></div></div>${reportStrip ? `<div class="board-strip">${reportStrip}</div>` : ""}`,
      actions: done ? "" : `<div class="board-controls">${operations}</div><div class="board-controls">${reports}</div>${next ? `<div class="board-controls">${next}</div>` : ""}`,
      stats: [["扫描游标", `${state.pos} / ${sample.tokens.length}`], ["栈顶 top", String(state.stack.length - 1)], ["栈内元素", String(state.stack.length)], ["已诊断", `${state.reports.length} / ${state.samples.length}`]],
      code: CODE, lines,
      note: "检测包仅含括号，不涉及 C 字符串和注释的词法分析。按钮可以用 Tab / Enter 操作，1、2 分别对应入栈与配对出栈。",
      review: done ? `完成 ${state.reports.length} 条回路诊断，实际入栈 ${state.pushes} 次、配对出栈 ${state.pops} 次，最高栈深 ${state.maxDepth}。` : undefined
    };
  }

  G.Missions.stack = { presets: ["三层点火", "深层排障"], create, act, view };
}());
