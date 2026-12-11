"use strict";

G.Screens = (() => {
  const { esc, LEVELS } = G;
  const { action, icon, stars, time } = G.UI;
  const sections = [
    { id: "adventure", name: "训练中心", icon: "map" },
    { id: "lab", name: "实验室", icon: "lab" },
    { id: "daily", name: "每日挑战", icon: "calendar" },
    { id: "contracts", name: "城市委托", icon: "briefcase" }
  ];
  const labels = { array: "连续存储", linkedlist: "指针接线", stack: "后进先出", queue: "环形调度", tree: "同树三序", graph: "广度优先", hash: "冲突探测", heap: "最小优先" };
  const modeName = (section) => sections.find(({ id }) => id === section)?.name || "训练中心";
  const districtNumber = (level) => String(LEVELS.indexOf(level) + 1).padStart(2, "0");
  const districtIcon = (level) => `<span class="district-glyph district-${level.id}">${icon(level.id)}</span>`;
  const label = (name, text) => `${icon(name)}<span>${esc(text)}</span>`;
  const primary = (id, text, options = {}) => action(id, `<span>${esc(text)}</span>${icon("arrow")}`, { kind: "primary", ...options });

  function header(section) {
    return `<div class="wrap header-inner">
      ${action("ui:page:adventure", '<img src="assets/city-mark.svg" width="36" height="36" alt=""><span>重启数据城<small>训练中心</small></span>', { kind: "plain", className: "brand", label: "重启数据城，返回训练中心" })}
      <nav class="site-nav" aria-label="游玩模式">${sections.map((tab) => `<button type="button" class="nav-item" data-action="ui:page:${tab.id}"${section === tab.id ? ' aria-current="page"' : ""}>${label(tab.icon, tab.name)}</button>`).join("")}${action("ui:page:world", label("back", "返回探索"), { kind: "plain", className: "nav-item" })}</nav>
      <div class="header-tools">
        ${action("ui:codex:array", icon("book"), { kind: "plain", className: "icon-btn", label: "数据结构速查" })}
        ${action("ui:badges", icon("trophy"), { kind: "plain", className: "icon-btn", label: "查看成就" })}
        ${action("ui:settings", icon("settings"), { kind: "plain", className: "icon-btn", label: "游戏设置" })}
      </div>
    </div>`;
  }

  function footer(writable) {
    return `<div><span class="footer-dot"></span> 数据结构大冒险<span class="footer-divider"></span>亲手操作，理解每一步</div>
      <div>${icon(writable ? "cloud" : "info")}<span>${writable ? "进度保存在当前浏览器" : "存储不可用，当前进度刷新后会丢失"}</span></div>`;
  }

  function card(level, index, { record, locked, active, lab }) {
    const state = lab ? "随时实验" : record ? "已修复" : locked ? "待解锁" : "当前任务";
    const content = `<span class="district-top"><span class="district-context"><span class="district-id">${districtNumber(level)}</span>${level.name}</span><span class="district-status${record ? " status-online" : ""}">${record ? icon("check") : locked ? icon("lock") : '<i class="status-pip"></i>'}${state}</span></span>
      <span class="district-visual">${G.Art.district(level.id)}</span>
      <span class="district-title-row"><strong class="district-title">${level.title}</strong>${active ? '<span class="next-label">下一站</span>' : ""}</span>
      <span class="district-lead">${level.lead}</span>
      <span class="district-bottom">${lab ? `<span class="card-open">${labels[level.id]} · 2 组预设</span>` : locked ? `<span class="card-locked">完成${LEVELS[index - 1].title}后解锁</span>` : stars(record?.stars || 0)}<span class="card-arrow">${icon(locked ? "lock" : "arrow")}</span></span>`;
    const classes = `district district-${level.id}${locked ? " district-locked" : ""}${active ? " district-active" : ""}`;
    return locked ? `<article class="${classes}">${content}</article>` : action(`ui:${lab ? "lab" : "start"}:${level.id}`, content, { className: classes });
  }

  function home(progress) {
    const { records, badges, lastLevel } = progress.data;
    const count = LEVELS.filter((level) => records[level.id]).length;
    const totalStars = Object.values(records).reduce((sum, record) => sum + record.stars, 0);
    const best = Object.values(records).reduce((sum, record) => sum + record.bestScore, 0);
    const all = count === LEVELS.length;
    const next = LEVELS.find((level) => level.id === progress.nextLevel);
    return `<section class="hero" aria-labelledby="page-title">
      <div class="hero-copy">
        <span class="hero-status"><i class="status-pip"></i>${all ? "全城已通电" : "城市重启计划 · 等你接手"}</span>
        <h1 id="page-title" tabindex="-1">重启<span>数据城</span></h1>
        <p>${all ? "城市已恢复运转。刷新你的最佳纪录，再用真实场景考验结构选型能力。" : "把抽象知识，变成亲手解决的任务。\n从第一格内存出发，让八个城区重新亮起。"}</p>
        <div class="hero-actions">${all ? primary("ui:page:contracts", "接取城市委托") : primary(`ui:start:${next.id}`, count || lastLevel ? "继续冒险" : "开始冒险")}${action("ui:page:lab", label("lab", "自由实验"), { className: "btn-quiet" })}</div>
        <div class="hero-meta"><span>${icon("layers")}8 种结构</span><span>${icon("terminal")}C 语言实操</span><span>${icon("cloud")}离线可玩</span></div>
      </div>
      <div class="hero-art" aria-hidden="true"><div class="city-orbit orbit-one"></div><div class="city-orbit orbit-two"></div><img src="assets/city.svg" alt="" fetchpriority="high"><span class="art-coordinate">数据城 / 中央节点</span><span class="art-signal"><i></i>信号已接入</span></div>
      <div class="hero-bottom"><span>${icon("target")} ${all ? "八区任务已完成" : `下一站 · ${next.title}`}</span><span>一步操作，一次理解 ${icon("arrow")}</span></div>
    </section>
    <section class="city-stats" aria-label="主线进度">
      <div class="city-stat city-stat-progress"><span class="stat-icon">${icon("bolt")}</span><div><span>城区修复</span><strong>${count}<small> / ${LEVELS.length}</small></strong></div><div class="city-segments" role="img" aria-label="${count} 个城区已修复">${LEVELS.map(({ id }) => `<i class="${records[id] ? "restored" : ""}"></i>`).join("")}</div></div>
      <div class="city-stat"><span class="stat-icon stat-gold">${icon("star")}</span><div><span>探索星数</span><strong>${totalStars}<small> / ${LEVELS.length * 3}</small></strong></div></div>
      <div class="city-stat"><span class="stat-icon stat-violet">${icon("trophy")}</span><div><span>主线最佳总分</span><strong>${best.toLocaleString("zh-CN")}</strong></div></div>
    </section>
    <section class="district-section" aria-labelledby="districts-title"><div class="section-heading"><div><span class="section-kicker">冒险路线</span><h2 id="districts-title">八个城区，八种思考方式</h2><p>${all ? "全部城区已修复，可返回任意一关挑战满星。" : "从线性结构到关系网络，完成实操与复盘，逐站点亮城市。"}</p></div>${action("ui:badges", label("trophy", `成就 ${badges.length} / ${G.Progress.BADGES.length}`), { kind: "plain", className: "section-link" })}</div>
      <div class="district-grid">${LEVELS.map((level, i) => card(level, i, { record: records[level.id], locked: i > progress.unlocked, active: !all && next.id === level.id })).join("")}</div>
    </section>
    <section class="dispatch-teaser"><div class="dispatch-art" aria-hidden="true">${icon("briefcase")}<i></i><span>?</span></div><div><span class="section-kicker">新内容 · 结构选型</span><h2>会操作之后，试试会选择。</h2><p>撤销、任务排队、紧急调度……接取 6 份城市工单，为每个场景选对数据结构。</p></div>${primary("ui:page:contracts", "前往城市委托")}</section>`;
  }

  function lab() {
    return `<section class="mode-banner mode-lab"><div class="mode-emblem">${icon("lab")}</div><div><span class="section-kicker">没有分数压力，专注理解</span><h1 id="page-title" tabindex="-1">自由实验室</h1><p>八种结构全部开放。撤销、演示、重置同题，按照自己的节奏看懂每一步。</p></div><div class="mode-decoration" aria-hidden="true">${icon("lab")}</div></section>
    <div class="mode-notes"><span>${icon("undo")}可撤销步骤</span><span>${icon("play")}支持单步演示</span><span>${icon("shuffle")}16 组任务预设</span></div>
    <div class="district-grid lab-grid">${LEVELS.map((level, i) => card(level, i, { lab: true })).join("")}</div>`;
  }

  function daily(day, progress) {
    const { key, level } = day;
    const stored = progress.data.daily[key];
    const record = stored?.levelId === level.id ? stored : null;
    return `<section class="mode-banner mode-daily"><div class="mode-emblem">${icon("calendar")}</div><div><span class="section-kicker">每天一题，挑战自己的最好表现</span><h1 id="page-title" tabindex="-1">每日挑战</h1><p>每日固定题面。把熟悉的操作连成流畅的一局，看看今天能走多远。</p></div><div class="mode-decoration" aria-hidden="true">${icon("calendar")}</div></section>
    <section class="daily-layout"><div class="card-panel daily-feature district-${level.id}"><div class="eyebrow">${icon("calendar")} <time datetime="${key}">${key}</time><span class="daily-live">今日任务</span></div><div class="daily-art">${G.Art.district(level.id)}</div><span class="section-kicker">${level.name} / ${level.tag}</span><h2>${level.title}</h2><p>${level.lead}</p>${primary(`ui:daily:${level.id}`, record ? "再挑战一次" : "开始今日挑战")}</div>
      <div class="card-panel daily-rules"><h2>挑战规则</h2><ul class="feature-list"><li><span class="rule-number">01</span><span><b>只考实操，直接结算</b><br>完成当前结构的所有操作任务。</span></li><li><span class="rule-number">02</span><span><b>三次失误机会</b><br>保持连击，每步可获得更多分数。</span></li><li><span class="rule-number">03</span><span><b>超越自己的纪录</b><br>同分时先比较失误数，再比较用时。</span></li></ul><div class="daily-record"><span class="record-icon">${icon("trophy")}</span><div><strong>${record ? `今日最佳 · ${record.score.toLocaleString("zh-CN")} 分` : "今日纪录，等你写下"}</strong><span>${record ? `${record.mistakes} 次失误 · ${time(record.ms)}` : "首次完成即可留下成绩"}</span></div></div></div></section>`;
  }

  function trail(level, mode, end = "") {
    return `<div class="breadcrumb">${action(`ui:page:${mode}`, label("back", modeName(mode)), { kind: "plain", className: "back-link" })}${icon("chevron")}<span>${level.name} · ${level.title}</span>${end ? `${icon("chevron")}<span>${end}</span>` : ""}</div>`;
  }

  function mission(level, run) {
    const { mode } = run;
    const isLab = mode === "lab";
    const presets = G.Missions[level.id].presets || ["预设 1", "预设 2"];
    return `${trail(level, mode)}<section class="mission-head district-${level.id}">${districtIcon(level)}<div><div class="eyebrow">城区 ${districtNumber(level)} <span class="context-dot"></span> ${mode === "adventure" ? "主线冒险" : modeName(mode)}</div><h1 id="page-title" tabindex="-1">${level.title}</h1></div><div class="mission-score" id="mission-score"></div></section>
    ${isLab ? `<div class="lab-toolbar card-panel"><span class="tool-label">${icon("lab")} 实验预设</span><div class="preset-list" role="group" aria-label="实验预设">${presets.map((name, index) => action(`ui:preset:${index}`, esc(name), { pressed: run.preset === index, kind: "plain" })).join("")}</div><span class="lab-separator"></span>${action("ui:undo", label("undo", "撤销"), { kind: "plain", disabled: true })}${action("ui:demo", label("play", "演示一步"), { kind: "plain" })}${action("ui:reset", label("redo", "重置同题"), { kind: "plain" })}${action("ui:shuffle", label("shuffle", "换一组"), { kind: "plain" })}</div>` : ""}
    <div class="workbench district-${level.id}"><section class="card-panel work-card" aria-labelledby="mission-title"><div class="task-header"><div><div class="eyebrow"><span class="task-marker">${icon("target")}</span> 当前任务</div><h2 id="mission-title" tabindex="-1"></h2></div><span id="step-text" class="step-text"></span></div><progress id="mission-progress" class="mission-progress" max="1" value="0" aria-label="实操任务进度"></progress><p id="mission-task" class="task-description"></p><div class="mission-meta">${action("ui:guide", label("info", "任务指南"), { kind: "plain" })}<span>${mode === "adventure" ? "可反复尝试 · 进度不会因失误清空" : mode === "lab" ? "不计成绩 · 放心探索每一步" : "固定题面 · 三次失误机会"}</span></div>
      <div class="stage-chrome"><span><i></i>交互舞台</span><span>${esc(level.name)} / ${labels[level.id]}</span></div><div id="board" class="data-stage"></div><div id="board-actions" class="board-controls-wrap"></div><div id="feedback" class="feedback" hidden></div><p id="board-note" class="board-footnote" hidden></p><div class="work-footer"><div>${mode !== "daily" ? action("ui:hint", label("light", "查看提示"), { kind: "plain", className: "hint-btn" }) : `<span class="hint-neutral">${icon("bolt")} 保持连击获得更高得分</span>`}${action("ui:keys", icon("keyboard"), { kind: "plain", className: "icon-btn shortcut-btn", label: "操作快捷键" })}</div><div id="mission-continue"></div></div></section>
      <aside class="work-aside" aria-label="结构状态与代码"><section class="card-panel state-panel"><h2>${icon("layers")} 结构状态<span class="panel-status">实时</span></h2><dl id="structure-stats" class="structure-stats"></dl></section><section id="transition-panel" class="card-panel transition-panel" hidden><h2>${icon("arrow")} 最近一次操作</h2><div id="transition-values"></div></section><section class="card-panel code-panel"><div class="code-header"><h2>${icon("terminal")} 对应 C 片段</h2>${action("ui:code", icon("expand"), { kind: "plain", className: "icon-btn code-expand", label: "展开代码" })}</div><pre id="mission-code" class="mission-code" tabindex="0" aria-label="当前操作对应的 C 代码"></pre><p><span class="code-signal"></span>高亮行对应当前操作</p></section><details class="card-panel operation-log"><summary>${icon("clock")} 操作日志 <span id="log-count">0 步</span></summary><ol id="operation-log"></ol></details></aside></div>`;
  }

  function missionStats(run) {
    const { score, combo, mistakes, attempts } = run.stats;
    if (run.mode === "lab") return `<span class="metric metric-lab">${icon("lab")} 自由尝试</span>`;
    return `<span class="metric metric-score">${icon("bolt")} <strong>${score.toLocaleString("zh-CN")}</strong><span>分</span></span>${combo >= 2 ? `<span class="metric metric-combo">${icon("layers")} <strong>${combo}</strong> 连击</span>` : ""}<span class="metric metric-attempts">${icon("flag")} ${run.mode === "daily" ? `余 ${attempts} 次机会` : `${mistakes} 次失误`}</span>`;
  }

  function quiz(level, run) {
    return `${trail(level, "adventure", "任务复盘")}<section class="mission-head district-${level.id}">${districtIcon(level)}<div><div class="eyebrow">${level.name} · ${level.title}</div><h1 id="page-title" tabindex="-1">任务复盘</h1></div><div class="mission-score">${missionStats(run)}</div></section><div class="quiz-layout district-${level.id}"><section class="card-panel quiz-panel" id="quiz-panel" aria-label="C 语言问答">${G.Quiz.render(run.quiz)}</section><aside class="card-panel quiz-recap"><div class="recap-art">${G.Art.district(level.id)}</div><span class="section-kicker">从操作，走向理解</span><h2>${icon("check")} 实操已完成</h2><p>${esc(run.view.review || level.summary)}</p><div class="recap-star">${icon("star")}<span>全对，点亮一颗复盘星。</span></div></aside></div>`;
  }

  function result(level, run, result, saved) {
    const isDaily = result.mode === "daily";
    const next = LEVELS[LEVELS.indexOf(level) + 1];
    const cityComplete = !isDaily && result.success && !next;
    const title = result.success ? cityComplete ? "数据城已重启" : isDaily ? "挑战完成" : "城区修复完成" : "挑战机会用尽";
    const earn = G.Progress.BADGES.filter(({ id }) => saved.badges.includes(id));
    const review = result.success ? run.view.review || level.summary : result.reason;
    const reply = isDaily ? `ui:daily:${level.id}` : `ui:start:${level.id}`;
    return `${trail(level, result.mode, "任务结算")}<div class="result-layout district-${level.id}"><section class="card-panel result-main ${result.success ? "result-win" : "result-fail"}"><div class="result-aura" aria-hidden="true"></div><div class="result-emblem">${icon(result.success ? cityComplete ? "city" : "check" : "flag")}</div><div class="eyebrow">${result.success ? "任务报告 / 已完成" : "任务报告 / 待重试"}</div><h1 id="page-title" tabindex="-1">${title}</h1>${!isDaily ? `<div class="result-stars">${stars(result.stars)}</div>` : ""}${saved.record ? `<span class="record-tag">${label("trophy", "刷新最佳纪录")}</span>` : ""}<p class="result-district">${level.name} · ${level.title}</p><p>${esc(review)}</p><dl class="result-metrics"><div><dt>本次得分</dt><dd>${result.score.toLocaleString("zh-CN")}</dd></div><div><dt>最佳连击</dt><dd>${result.bestCombo}</dd></div><div><dt>${isDaily ? "任务用时" : "复盘正确"}</dt><dd>${isDaily ? time(result.ms) : `${result.correct}/${result.quizTotal}`}</dd></div></dl>${earn.length ? `<div class="new-badges" aria-label="新解锁成就">${earn.map((badge) => `<span>${label(badge.icon, badge.name)}</span>`).join("")}</div>` : ""}${result.success && !saved.saved ? '<p class="save-warning">浏览器未能保存本次纪录。当前页面仍保留结果。</p>' : ""}<div class="result-actions">${result.success && !isDaily && next ? primary(`ui:start:${next.id}`, `前往${next.title}`) : !isDaily ? primary("ui:page:adventure", "返回训练中心") : primary(reply, result.success ? "再挑战一次" : "重试今日挑战")}${isDaily ? action(`ui:lab:${level.id}`, label("lab", "去实验室练习")) : action(reply, label("redo", "重玩本关"))}</div></section>
      <aside class="card-panel result-review"><h2>${icon("terminal")} ${isDaily ? "操作回顾" : "本次收获"}</h2>${isDaily ? `<p><b>${result.step} / ${result.total}</b> 步完成 · ${result.mistakes} 次失误</p>` : `<ul class="result-checklist">${checklist(true, "完成实操并提交复盘")}${checklist(result.correct === result.quizTotal, "复盘题全部答对")}${checklist(result.mistakes === 0 && result.hints === 0, "实操无失误且未使用提示")}</ul><p class="review-count">${result.mistakes} 次操作失误 · ${result.hints} 步使用提示</p>`}${result.errors.length ? `<h3>再留意一下</h3><ul class="review-errors">${result.errors.map((error) => `<li>${esc(error)}</li>`).join("")}</ul>` : ""}${result.missed.map((question) => `<details class="review-detail"><summary>${question.q}</summary><p>${question.why}</p></details>`).join("")}${action(`ui:${isDaily ? "page:daily" : "page:lab"}`, label(isDaily ? "back" : "lab", isDaily ? "返回每日挑战" : "打开自由实验室"), { kind: "plain", className: "review-link" })}<div class="result-contract"><span>${icon("briefcase")}把知识带入真实场景</span>${action("ui:page:contracts", `试试城市委托 ${icon("arrow")}`, { kind: "plain" })}</div></aside></div>`;
  }

  function checklist(checked, text) {
    return `<li class="${checked ? "check-earned" : ""}"><span class="checklist-icon">${icon(checked ? "check" : "star")}</span><span>${text}</span><span class="sr-only">${checked ? "已达成" : "未达成"}</span></li>`;
  }

  function settings(progress) {
    const { volume, muted, motion } = progress.data.settings;
    return `<div class="settings-list"><label class="settings-row" for="settings-muted"><div><b>静音</b><span>关闭所有操作和结算音效</span></div><input type="checkbox" id="settings-muted"${muted ? " checked" : ""}></label><div class="settings-row settings-range"><label for="settings-volume"><b>音量</b><span>拖动后播放确认音</span></label><input type="range" id="settings-volume" min="0" max="100" value="${volume}"><output for="settings-volume">${volume}%</output></div><label class="settings-row" for="settings-motion"><div><b>动画效果</b><span>控制奖励动画和反馈动效</span></div><select id="settings-motion"><option value="system"${motion === "system" ? " selected" : ""}>跟随系统</option><option value="reduced"${motion === "reduced" ? " selected" : ""}>减少动画</option><option value="full"${motion === "full" ? " selected" : ""}>完整动画</option></select></label>${progress.data.legacyScore ? `<p class="legacy-score">已保留旧版累计分 ${progress.data.legacyScore.toLocaleString("zh-CN")}。</p>` : ""}</div>`;
  }

  function achievements(progress) {
    return `<p class="dialog-intro">已收集 ${progress.data.badges.length} / ${G.Progress.BADGES.length} 项</p><ul class="badge-list">${G.Progress.BADGES.map((badge) => {
      const earned = progress.data.badges.includes(badge.id);
      return `<li class="${earned ? "badge-earned" : ""}"><span class="badge-icon">${icon(badge.icon)}</span><div><b>${badge.name}</b><span>${badge.goal}</span></div><small>${earned ? "已获得" : "未获得"}</small></li>`;
    }).join("")}</ul>`;
  }

  return { header, footer, home, lab, daily, mission, missionStats, quiz, result, settings, achievements };
})();
