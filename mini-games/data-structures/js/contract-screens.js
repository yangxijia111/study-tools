"use strict";

G.ContractScreens = (() => {
  const { esc } = G;
  const { icon, action } = G.UI;
  const banner = (title, lead, kicker = "新内容 · 结构选型挑战") => `<section class="mode-banner mode-contracts"><div class="mode-emblem">${icon("briefcase")}</div><div><span class="section-kicker">${kicker}</span><h1 id="page-title" tabindex="-1">${title}</h1><p>${lead}</p></div><div class="mode-decoration" aria-hidden="true">${icon("briefcase")}</div></section>`;
  const startButton = (text = "接取 6 份委托") => action("ui:contract-start", `${text} ${icon("arrow")}`, { kind: "primary" });
  const byId = (id) => G.Contracts.CARDS.find((card) => card.id === id);
  const level = (id) => G.LEVELS.find((item) => item.id === id);

  function lobby(progress) {
    const { mastered, best, rounds } = progress.data;
    return `${banner("城市委托", "学会操作之后，把数据结构带进真实场景。没有倒计时，先想清楚为什么。")}
      <div class="contracts-lobby"><section class="card-panel contract-intro"><div class="contract-folder" aria-hidden="true"><span class="folder-back"></span><span class="folder-sheet"><i></i><i></i><i></i></span><span class="folder-front">${icon("briefcase")}<b>6</b></span></div><span class="section-kicker">今天，由你来做技术判断</span><h2>这份工单，该交给谁？</h2><p>先来先服务，和最紧急的先处理，不是同一种需求。读懂工单，为每个场景选择合适的结构。</p><div class="contract-intro-points"><span>${icon("layers")}12 个真实情境</span><span>${icon("light")}逐题讲清代价</span><span>${icon("redo")}支持错题复练</span></div>${startButton()}<p class="contract-footnote">每轮随机抽取 6 题，约 2–3 分钟，不影响主线星级。</p></section>
      <aside class="card-panel contract-mastery"><h2>你的选型档案</h2><div class="mastery-overview"><strong>${mastered.length}<small> / ${G.Contracts.CARDS.length}</small></strong><span>已正确解决的情境</span></div><progress max="${G.Contracts.CARDS.length}" value="${mastered.length}" aria-label="委托情境掌握进度"></progress><div class="mastery-grid"><div><span>六题最佳</span><b>${best} / 6</b></div><div><span>完成轮次</span><b>${rounds}</b></div></div><p>完成本轮才保存结果。复练答错工单，或去实验室亲手验证。</p><div class="contract-structure-strip" aria-label="覆盖八种结构">${G.LEVELS.map((item) => `<span class="district-${item.id}" title="${item.name}">${icon(item.id)}</span>`).join("")}</div></aside></div>
      <section class="contracts-how"><div><span>01</span><b>读懂条件</b><p>关注访问、顺序、优先级与数据关系。</p></div><div><span>02</span><b>选择结构</b><p>没有万能答案，合适取决于需求。</p></div><div><span>03</span><b>理解取舍</b><p>看解析与成本，再到实验里验证。</p></div></section>`;
  }

  function playing(run) {
    const question = run.question;
    const answer = run.answer;
    const index = run.index;
    const item = level(question.levelId);
    const choices = question.options.map((option, i) => {
      const isCorrect = answer && option.id === question.answer;
      const isWrong = answer && answer.choice === option.id && !answer.correct;
      return action(`ui:contract-answer:${index}:${option.id}`, `<span class="contract-choice-icon district-${option.id}">${icon(option.id)}</span><span>${esc(option.label)}</span>${isCorrect ? icon("check") : isWrong ? icon("cross") : ""}`, {
        className: `contract-choice${isCorrect ? " choice-correct" : ""}${isWrong ? " choice-wrong" : ""}`,
        disabled: Boolean(answer), hotkey: answer ? undefined : String(i + 1)
      });
    }).join("");
    return `<div class="breadcrumb">${action("ui:page:contracts", `${icon("back")} 委托大厅`, { kind: "plain", className: "back-link" })}${icon("chevron")}<span>工单 ${index + 1} / ${run.total}</span></div>
      <section class="contract-round-head"><div><span class="section-kicker">城市调度 / 结构选型</span><h1 id="page-title" tabindex="-1">处理城市委托</h1></div><div class="contract-round-progress"><span>${index + 1} / ${run.total}</span><div class="contract-dots" aria-label="当前工单进度">${Array.from({ length: run.total }, (_, i) => `<i class="${i < index ? "done" : i === index ? "current" : ""}"></i>`).join("")}</div></div></section>
      <div class="contract-play-layout"><section class="card-panel contract-question"><div class="work-order-meta"><span>${icon("briefcase")} ${esc(question.client)}</span><span>工单 ${String(index + 1).padStart(2, "0")}</span></div><h2>${esc(question.title)}</h2><p class="contract-prompt">${esc(question.prompt)}</p><div class="contract-question-divider"><span>选择合适的数据结构</span></div><div class="contract-options">${choices}</div>
      ${answer ? `<div class="contract-answer feedback-${answer.correct ? "ok" : "warn"}"><h3>${icon(answer.correct ? "check" : "light")} ${answer.correct ? "判断正确" : `更合适的选择：${esc(question.options.find((option) => option.id === question.answer).label)}`}</h3><p>${esc(question.why)}</p><div class="contract-cost">${icon("clock")}<span>${esc(question.cost)}</span></div></div><div class="contract-next">${action(`ui:contract-next:${index}`, `${index + 1 === run.total ? "查看委托报告" : "下一份委托"} ${icon("arrow")}`, { kind: "primary" })}</div>` : `<p class="contract-footnote">可以使用数字键 1–4 选择。提交后保留解析，不限作答时间。</p>`}</section>
      <aside class="card-panel contract-coach${answer ? ` district-${question.answer}` : ""}">${answer ? `<div class="contract-evidence">${G.Art.district(question.answer)}</div><span class="section-kicker">带走一个判断原则</span><h2>${esc(item.name)}</h2><p>${esc(question.takeaway)}</p>${action(`ui:codex:${question.answer}`, `${icon("book")}查看结构速查`, { kind: "plain" })}` : `<div class="coach-symbol">${icon("light")}</div><span class="section-kicker">选型小提示</span><h2>先问：最常做什么？</h2><ul><li>是否频繁按下标访问？</li><li>必须保持先后顺序吗？</li><li>要先取最新，还是最紧急？</li><li>数据呈层级，还是路网关系？</li></ul><p>答案取决于题目条件，而不是结构的名字听起来有多复杂。</p>`}</aside></div>`;
  }

  function report(result, progress, saved) {
    const missed = result.answers.filter((answer) => !answer.correct).map((answer) => byId(answer.id));
    return `${banner("委托报告", missed.length ? "找到了下一步练习方向。先看清取舍，再回到场景验证。" : "每份工单都找到了合适的结构。把理解带回你的代码里。", "本轮已完成")}
      <section class="card-panel contract-report"><div class="contract-report-score"><div class="result-emblem">${icon(result.correct === result.total ? "trophy" : "check")}</div><div><span class="section-kicker">本轮正确判断</span><strong>${result.correct}<small> / ${result.total}</small></strong></div><span class="contract-rank">${result.correct === result.total ? "精准调度" : result.correct >= Math.ceil(result.total * .67) ? "渐入佳境" : "继续探索"}</span></div><div class="contract-report-actions">${startButton("再接一轮")}${missed.length ? action("ui:contract-retry", `${icon("redo")}复练本轮错题`) : ""}${action("ui:page:contracts", "返回委托大厅", { kind: "plain" })}</div><p class="contract-footnote">累计已正确解决 ${progress.data.mastered.length} / ${G.Contracts.CARDS.length} 个情境。${saved ? "结果已保存在本浏览器。" : "当前浏览器未能保存结果。"}</p></section>
      <section class="contract-review-list" aria-label="本轮工单复盘">${result.answers.map((answer) => {
        const card = byId(answer.id);
        const target = level(card.levelId);
        return `<article class="card-panel contract-review-item district-${card.answer}"><span class="contract-review-status ${answer.correct ? "is-correct" : "is-missed"}">${icon(answer.correct ? "check" : "light")}</span><div><span class="eyebrow">${esc(card.client)} · ${answer.correct ? "判断正确" : "值得再练"}</span><h2>${esc(card.title)}</h2><p>${esc(card.why)}</p><span class="contract-review-cost">${esc(card.cost)}</span></div>${action(`ui:lab:${card.levelId}`, `去${target.title}练习 ${icon("arrow")}`, { kind: "plain" })}</article>`;
      }).join("")}</section>`;
  }

  return { lobby, playing, report };
})();
