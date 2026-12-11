"use strict";

G.Engine = (() => {
  const { $, $$, esc, Screens, LEVELS } = G;
  const { action, icon } = G.UI;
  const modes = new Set(["adventure", "lab", "daily", "contracts", "world"]);
  const byId = Object.fromEntries(LEVELS.map((level) => [level.id, level]));
  let main, header, footer, overlay, announcer, fx;
  let progress, scope, run, today, contractsProgress, contractRun;
  let completedContract = null;
  let section = "adventure";
  let drag = null;
  let motionQuery;
  let leaveAction = null;
  let lastCode = "";
  let lastLines = "";
  let operationLog = [];
  let totalLogged = 0;
  let booted = false;

  function readStorage() {
    try { return window.localStorage; }
    catch { return null; }
  }

  function applySettings() {
    const settings = progress.data.settings;
    G.Sfx.configure(settings);
    const reduced = settings.motion === "reduced" || (settings.motion === "system" && motionQuery.matches);
    document.documentElement.dataset.motion = reduced ? "reduced" : "full";
  }

  function refreshChrome() {
    header.innerHTML = Screens.header(section);
    refreshFooter();
  }

  function refreshFooter() {
    footer.innerHTML = Screens.footer(progress.writable);
  }

  function speak(text) {
    announcer.textContent = text;
  }

  function clearDrag() {
    if (drag) drag.element.classList.remove("drag-source");
    drag = null;
    $(".drop-target", main)?.classList.remove("drop-target");
  }

  function mount(html) {
    scope?.close();
    clearDrag();
    fx.replaceChildren();
    announcer.textContent = "";
    scope = G.Scope.create();
    main.innerHTML = html;
    lastCode = "";
    lastLines = "";
    scope.listen(main, "click", handleClick);
    scope.listen(main, "keydown", handleKey);
    scope.listen(main, "dragstart", dragStart);
    scope.listen(main, "dragover", dragOver);
    scope.listen(main, "dragleave", dragLeave);
    scope.listen(main, "drop", drop);
    scope.listen(main, "dragend", clearDrag);
    window.scrollTo(0, 0);
    $("#page-title", main)?.focus({ preventScroll: true });
  }

  function showPage(page) {
    run?.abandon();
    contractRun?.abandon();
    run = null;
    contractRun = null;
    completedContract = null;
    if (page === "world") {
      scope?.close();
      clearDrag();
      window.location.assign("index.html");
      return;
    }
    section = page;
    if (page === "daily") today = G.Daily.missionFor(LEVELS);
    refreshChrome();
    const html = page === "daily" ? Screens.daily(today, progress)
      : page === "lab" ? Screens.lab() : page === "contracts"
        ? G.ContractScreens.lobby(contractsProgress) : Screens.home(progress);
    mount(html);
  }

  function start(level, mode, preset = 0) {
    if (!level || !G.Missions[level.id]) return;
    if (mode === "adventure" && LEVELS.indexOf(level) > progress.unlocked) return;
    if (mode === "daily" && today?.level !== level) {
      showPage("daily");
      return;
    }
    run?.abandon();
    contractRun?.abandon();
    contractRun = null;
    section = mode;
    if (mode === "adventure") progress.markOpened(level.id);
    run = G.Run.create({
      mission: G.Missions[level.id], levelId: level.id, mode,
      preset: mode === "daily" ? today.preset : preset,
      random: mode === "daily" ? G.Daily.seeded(`${today.key}/${level.id}`) : Math.random,
      questions: mode === "adventure" ? G.Quiz.prepare(level.quiz) : [],
      day: mode === "daily" ? today.key : null
    });
    operationLog = [];
    totalLogged = 0;
    refreshChrome();
    mount(Screens.mission(level, run));
    updateMission();
  }

  function buttonFor(id) {
    return $$('[data-action]', main).find((button) => button.dataset.action === id && !button.disabled);
  }

  function updateMission(focusKey, previousTitle = "", fromKeyboard = false) {
    const view = run.view;
    $("#mission-score", main).innerHTML = Screens.missionStats(run);
    $("#mission-title", main).textContent = view.title;
    $("#step-text", main).textContent = `${view.step} / ${view.total} 步`;
    const bar = $("#mission-progress", main);
    bar.max = view.total || 1;
    bar.value = view.step;
    $("#mission-task", main).textContent = view.task;
    const board = $("#board", main);
    const openDetails = new Map($$("details[data-detail]", board).map((details) => [details.dataset.detail, details.open]));
    board.innerHTML = view.board;
    for (const details of $$("details[data-detail]", board)) {
      if (openDetails.has(details.dataset.detail)) details.open = openDetails.get(details.dataset.detail);
    }
    const controls = $("#board-actions", main);
    controls.innerHTML = view.actions || "";
    controls.hidden = !$("button", controls);
    const note = $("#board-note", main);
    note.hidden = !view.note;
    note.textContent = view.note || "";
    $("#structure-stats", main).innerHTML = view.stats.map(([name, value]) => `<div><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`).join("");
    const lines = view.lines.join(",");
    if (view.code !== lastCode || lines !== lastLines) {
      const code = $("#mission-code", main);
      const sameCode = lastCode === view.code;
      const scroll = sameCode ? code.scrollLeft : 0;
      code.innerHTML = `<code>${G.codeWithLines(view.code, view.lines)}</code>`;
      code.scrollLeft = scroll;
      const current = $(".code-active", code);
      if (current) {
        const codeBounds = code.getBoundingClientRect();
        const rowBounds = current.getBoundingClientRect();
        if (!sameCode || rowBounds.top < codeBounds.top || rowBounds.bottom > codeBounds.bottom) {
          code.scrollTop += rowBounds.top - codeBounds.top - 30;
        }
      }
      lastCode = view.code;
      lastLines = lines;
    }
    const hint = $('[data-action="ui:hint"]', main);
    if (hint) hint.disabled = view.done;
    if (run.mode === "lab") {
      const undo = $('[data-action="ui:undo"]', main);
      const demo = $('[data-action="ui:demo"]', main);
      undo.disabled = !run.canUndo;
      demo.disabled = view.done;
    }
    renderLog();
    const onward = $("#mission-continue", main);
    const nextText = run.mode === "daily" ? "提交挑战成绩" : "进入 C 语言复盘";
    onward.innerHTML = view.done && run.mode !== "lab"
      ? action("ui:review", `${nextText} ${icon("arrow")}`, { kind: "primary" }) : "";
    if (focusKey) {
      if (view.done && run.mode !== "lab") buttonFor("ui:review")?.focus();
      else if (fromKeyboard && previousTitle && previousTitle !== view.title) {
        $("#mission-title", main).focus();
      } else {
        const nextFocus = buttonFor(focusKey) || $("#mission-title", main);
        nextFocus.focus({ preventScroll: !fromKeyboard });
      }
    }
  }

  function renderLog() {
    $("#log-count", main).textContent = `${totalLogged} 步`;
    $("#operation-log", main).innerHTML = operationLog.map((entry) => `<li value="${entry.number}"><span>${esc(entry.message)}</span>${entry.reward ? `<b>+${entry.reward}</b>` : ""}</li>`).join("");
  }

  function recordOperation(message, reward) {
    if (!message) return;
    totalLogged++;
    operationLog.unshift({ number: totalLogged, message, reward });
    operationLog.length = Math.min(operationLog.length, 6);
    renderLog();
  }

  function renderTransition(before, after) {
    const prior = new Map(before.map(([name, value]) => [name, String(value)]));
    const changed = after.filter(([name, value]) => prior.has(name) && prior.get(name) !== String(value));
    $("#transition-panel", main).hidden = changed.length === 0;
    $("#transition-values", main).innerHTML = changed.map(([name, value]) => `<div class="transition-row"><span>${esc(name)}</span><b><del>${esc(prior.get(name))}</del>${icon("arrow")}<ins>${esc(value)}</ins></b></div>`).join("");
  }

  function feedback(message, kind = "info", reward) {
    if (!message) return;
    const box = $("#feedback", main);
    const colors = { ok: "check", warn: "info", info: "light" };
    box.hidden = false;
    box.className = `feedback feedback-${kind}`;
    box.innerHTML = `${icon(colors[kind])}<div>${esc(message)}${reward ? `<strong class="feedback-reward"> +${reward} 分</strong>` : ""}</div>`;
    speak(`${message}${reward ? `，获得 ${reward} 分` : ""}`);
  }

  function flight(reward, bounds) {
    if (!bounds || document.documentElement.dataset.motion === "reduced") return;
    const sprite = document.createElement("span");
    sprite.className = "score-flight";
    sprite.textContent = `+${reward}`;
    sprite.style.left = `${bounds.left + bounds.width / 2}px`;
    sprite.style.top = `${bounds.top}px`;
    fx.append(sprite);
    scope.later(() => sprite.remove(), 820);
  }

  function celebrate() {
    if (document.documentElement.dataset.motion === "reduced") return;
    const colors = ["#d4f579", "#6ae0b7", "#f9ce77", "#a9a9ed"];
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < 31; i++) {
      const piece = document.createElement("span");
      piece.className = "confetti";
      piece.style.setProperty("--color", colors[i % colors.length]);
      piece.style.setProperty("--place", `${14 + Math.random() * 72}vw`);
      piece.style.setProperty("--drift", `${Math.random() * 160 - 80}px`);
      piece.style.setProperty("--delay", `${Math.random() * .45}s`);
      fragment.append(piece);
    }
    fx.append(fragment);
    scope.later(() => fx.replaceChildren(), 3100);
  }

  function handleMission(id, button, keyboard, demo = false) {
    if (run?.phase !== "mission") return;
    const title = run.view.title;
    const previousStats = run.view.stats;
    const bounds = button?.getBoundingClientRect();
    const outcome = demo ? run.demo() : run.perform(id);
    if (run.phase === "result") {
      G.Sfx.play("wrong");
      showResult();
      return;
    }
    if (outcome.kind !== "idle") updateMission(id, title, keyboard);
    if (outcome.kind === "ok") {
      const board = $("#board", main);
      board.classList.remove("stage-pulse");
      void board.offsetWidth;
      board.classList.add("stage-pulse");
      recordOperation(outcome.message, outcome.reward);
      renderTransition(previousStats, run.view.stats);
      const combo = run.stats.combo;
      G.Sfx.play(combo >= 5 && combo % 5 === 0 ? "combo" : "correct");
      feedback(outcome.message, "ok", outcome.reward);
      if (outcome.reward) flight(outcome.reward, bounds);
    } else if (outcome.kind === "bad") {
      G.Sfx.play("wrong");
      feedback(outcome.message, "warn");
    } else if (outcome.kind === "select" || outcome.message) {
      if (outcome.kind === "select") G.Sfx.play("click");
      feedback(outcome.message);
    }
  }

  function showQuiz() {
    mount(Screens.quiz(byId[run.levelId], run));
    $("#question-title", main).focus({ preventScroll: true });
  }

  function showResult() {
    const result = run?.claimResult();
    if (!result) return;
    const saved = progress.complete(result);
    refreshFooter();
    mount(Screens.result(byId[run.levelId], run, result, saved));
    if (result.success) {
      G.Sfx.play("win");
      celebrate();
    }
  }

  function openDialog(title, body) {
    leaveAction = null;
    overlay.classList.toggle("overlay-wide", ["数据结构速查", "当前 C 代码"].includes(title));
    overlay.innerHTML = `<div class="dialog-head"><h2 id="overlay-title">${title}</h2>${action("ui:close", icon("cross"), { kind: "plain", className: "icon-btn", label: "关闭窗口" })}</div>${body}`;
    if (!overlay.open) overlay.showModal();
  }

  function navigate(page) {
    if (!modes.has(page)) return;
    const unfinishedMission = run && run.mode !== "lab" && run.dirty && ["mission", "quiz"].includes(run.phase);
    const unfinishedContract = contractRun?.phase === "playing";
    const leavingLab = page === "world" && run?.mode === "lab" && run.dirty;
    if (unfinishedMission || unfinishedContract || leavingLab) {
      const message = leavingLab ? "实验现场不会保存，返回探索将清除本次实验操作。已保存的训练纪录会保留。"
        : unfinishedContract ? "本轮委托尚未提交，退出将清除本轮作答。已保存的选型档案会保留。"
          : "本次未提交的操作和得分将被清除，已保存的纪录会保留。";
      openDialog(leavingLab ? "离开实验现场？" : "退出当前任务？", `<p class="dialog-intro">${message}</p>
        <div class="dialog-actions">${action("ui:close", leavingLab ? "继续实验" : "继续任务", { kind: "primary" })}${action("ui:leave", leavingLab ? "返回探索" : "退出任务", { kind: "danger" })}</div>`);
      leaveAction = () => showPage(page);
      buttonInDialog("ui:close", ".dialog-actions")?.focus();
    } else showPage(page);
  }

  function startContracts(retry = false) {
    if (retry && !completedContract) return;
    const onlyIds = retry ? completedContract.answers.filter((answer) => !answer.correct).map((answer) => answer.id) : undefined;
    if (retry && onlyIds.length === 0) return;
    run?.abandon();
    run = null;
    contractRun?.abandon();
    contractRun = G.Contracts.create({ onlyIds });
    contractRun.start();
    completedContract = null;
    section = "contracts";
    refreshChrome();
    mount(G.ContractScreens.playing(contractRun));
  }

  function finishContracts() {
    const result = contractRun?.claim();
    if (!result) return;
    completedContract = result;
    const saved = contractsProgress.complete(result);
    mount(G.ContractScreens.report(result, contractsProgress, Boolean(saved && (typeof saved !== "object" || saved.saved))));
    G.Sfx.play("win");
    if (result.correct === result.total) celebrate();
  }

  function buttonInDialog(id, rootSelector) {
    return $$('[data-action]', rootSelector ? $(rootSelector, overlay) : overlay).find((button) => button.dataset.action === id);
  }

  function dispatch(id, button, keyboard = false) {
    if (!id.startsWith("ui:")) {
      handleMission(id, button, keyboard);
      return;
    }
    const [, command, arg, option] = id.split(":");
    switch (command) {
      case "page": navigate(arg); break;
      case "start": start(byId[arg], "adventure"); break;
      case "lab": start(byId[arg], "lab"); break;
      case "daily": start(byId[arg], "daily"); break;
      case "contract-start": startContracts(); break;
      case "contract-retry": startContracts(true); break;
      case "contract-answer": {
        if (contractRun?.phase !== "playing" || String(contractRun.index) !== arg) break;
        const response = contractRun.choose(option);
        if (!response) break;
        G.Sfx.play(response.correct ? "correct" : "wrong");
        const scroll = window.scrollY;
        mount(G.ContractScreens.playing(contractRun));
        window.scrollTo(0, scroll);
        buttonFor(`ui:contract-next:${arg}`)?.focus();
        speak(`${response.correct ? "判断正确" : "再看看这个场景"}。${contractRun.question.why}`);
        break;
      }
      case "contract-next":
        if (contractRun?.phase !== "playing" || String(contractRun.index) !== arg || !contractRun.next()) break;
        if (contractRun.phase === "result") finishContracts();
        else mount(G.ContractScreens.playing(contractRun));
        break;
      case "badges": openDialog("城市成就", Screens.achievements(progress)); break;
      case "settings": openDialog("游戏设置", Screens.settings(progress)); break;
      case "codex":
        if (Object.hasOwn(byId, arg)) {
          openDialog("数据结构速查", G.Codex.render(arg));
          buttonInDialog(id)?.focus({ preventScroll: true });
        }
        break;
      case "guide":
        if (run) openDialog("任务指南", G.Codex.guide(run.levelId, run.mode));
        break;
      case "code":
        if (run) openDialog("当前 C 代码", `<p class="dialog-intro">${esc(run.view.title)} · 高亮行对应当前操作。</p><pre class="mission-code full-code" tabindex="0"><code>${G.codeWithLines(run.view.code, run.view.lines)}</code></pre>`);
        break;
      case "keys": openDialog("键盘与触控", `<ul class="keys-list">
        <li><kbd>Tab</kbd>、<kbd>Shift</kbd> + <kbd>Tab</kbd> 在控件间移动。</li>
        <li><kbd>Enter</kbd> 或 <kbd>Space</kbd> 操作当前按钮。</li>
        <li>按钮标注数字时，可在当前工作台内按对应数字。</li>
        <li>顺序表可先点源、再点目标，也可以用鼠标拖放。</li>
        <li><kbd>Esc</kbd> 关闭弹窗。</li></ul>`); break;
      case "close": overlay.close(); break;
      case "leave": {
        const destination = leaveAction;
        leaveAction = null;
        overlay.close();
        destination?.();
        break;
      }
      case "hint": {
        const hint = run?.hint();
        if (hint) { G.Sfx.play("click"); feedback(hint); }
        break;
      }
      case "demo":
        if (run?.mode === "lab") handleMission(id, button, keyboard, true);
        break;
      case "undo":
        if (run?.undo()) {
          G.Sfx.play("click");
          updateMission(id, "", keyboard);
          $("#transition-panel", main).hidden = true;
          recordOperation("撤销一步，恢复操作前的状态。");
          feedback("已撤销上一步操作；选中或阶段切换也可以撤销。");
        }
        break;
      case "preset":
        if (run?.mode === "lab" && ["0", "1"].includes(arg) && run.preset !== Number(arg)) {
          start(byId[run.levelId], "lab", Number(arg));
        }
        break;
      case "reset":
        if (run?.reset()) {
          operationLog = [];
          totalLogged = 0;
          $("#transition-panel", main).hidden = true;
          updateMission(id, "", keyboard);
          feedback("已恢复这道题的初始状态；输入数据保持不变。");
        }
        break;
      case "shuffle":
        if (run?.mode === "lab") start(byId[run.levelId], "lab", run.preset);
        break;
      case "review":
        if (run?.review()) {
          if (run.phase === "quiz") showQuiz();
          else showResult();
        }
        break;
      case "answer": {
        if (run?.phase !== "quiz" || String(run.quiz.index) !== arg) break;
        const answer = run.answer(Number(option));
        if (answer) {
          G.Sfx.play(answer.correct ? "correct" : "wrong");
          $("#quiz-panel", main).innerHTML = G.Quiz.render(run.quiz);
          $(".mission-score", main).innerHTML = Screens.missionStats(run);
          const explanation = $(".quiz-explain", main);
          speak(explanation.textContent.trim().replace(/\s+/g, " "));
          buttonFor(`ui:quiz-next:${arg}`)?.focus();
        }
        break;
      }
      case "quiz-next":
        if (run?.phase !== "quiz" || String(run.quiz.index) !== arg || !run.nextQuestion()) break;
        if (run.phase === "result") showResult();
        else {
          $("#quiz-panel", main).innerHTML = G.Quiz.render(run.quiz);
          $("#question-title", main).focus();
        }
        break;
    }
  }

  function handleClick(event) {
    if (overlay.open && event.currentTarget !== overlay) return;
    const button = event.target.closest("button[data-action]");
    if (!button || button.disabled || !event.currentTarget.contains(button)) return;
    dispatch(button.dataset.action, button, event.detail === 0);
  }

  function handleKey(event) {
    if (G.UI.preventRepeatedActivation(event)) return;
    if (overlay.open || event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || !/^[1-9]$/.test(event.key) || event.target.closest("input, select, textarea, [contenteditable]")) return;
    const button = $(`[data-key="${event.key}"]:not(:disabled)`, main);
    if (!button) return;
    event.preventDefault();
    dispatch(button.dataset.action, button, true);
  }

  function dragStart(event) {
    const source = event.target.closest("button[data-drag]");
    if (!source || run?.phase !== "mission" || !event.dataTransfer) return;
    drag = { source: source.dataset.action, element: source, owner: run };
    source.classList.add("drag-source");
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("text/plain", "数据城货物");
  }

  function dragOver(event) {
    if (drag?.owner !== run) return;
    const target = event.target.closest("button[data-drop]");
    if (!target || target.disabled || !main.contains(target)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    $(".drop-target", main)?.classList.remove("drop-target");
    target.classList.add("drop-target");
  }

  function dragLeave(event) {
    const target = event.target.closest("button[data-drop]");
    if (target && !target.contains(event.relatedTarget)) target.classList.remove("drop-target");
  }

  function drop(event) {
    if (!drag || drag.owner !== run || run.phase !== "mission") return;
    const target = event.target.closest("button[data-drop]");
    if (!target || target.disabled || !main.contains(target)) return;
    event.preventDefault();
    const source = drag.source;
    clearDrag();
    const selected = run.perform(source);
    if (selected.kind === "select") handleMission(target.dataset.action, target, false);
    else if (selected.message) {
      updateMission(target.dataset.action);
      feedback(selected.message, "warn");
    }
  }

  function handleSettings(event) {
    const input = event.target;
    const patch = input.id === "settings-muted" ? { muted: input.checked }
      : input.id === "settings-volume" ? { volume: Number(input.value) }
      : input.id === "settings-motion" ? { motion: input.value } : null;
    if (!patch) return;
    progress.settings(patch);
    applySettings();
    refreshFooter();
    if (input.id === "settings-volume" || input.id === "settings-muted") G.Sfx.play("click");
  }

  function boot() {
    if (booted) return;
    booted = true;
    main = $("#main-content");
    header = $("#header");
    footer = $("#footer");
    overlay = $("#overlay");
    announcer = $("#announcer");
    fx = $("#fx-layer");
    const storage = readStorage();
    progress = G.Progress.open(storage, LEVELS.map((level) => level.id));
    contractsProgress = G.Contracts.open(storage);
    motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    motionQuery.addEventListener("change", applySettings);
    applySettings();
    header.addEventListener("click", handleClick);
    overlay.addEventListener("click", handleClick);
    overlay.addEventListener("close", () => { leaveAction = null; });
    overlay.addEventListener("change", handleSettings);
    overlay.addEventListener("keydown", handleKey);
    overlay.addEventListener("input", (event) => {
      if (event.target.id === "settings-volume") $("output", overlay).textContent = `${event.target.value}%`;
    });
    showPage("adventure");
  }

  return { boot };
})();
