"use strict";

// 场景拥有其所有监听和计时。即使回调已经排队，也要检查场景是否仍然有效。
G.Scope = {
  create({ schedule = setTimeout, cancel = clearTimeout } = {}) {
    const disposers = new Set();
    let active = true;
    const guard = (fn) => (...args) => active ? fn(...args) : undefined;
    return {
      get active() { return active; },
      guard,
      listen(target, type, fn, options) {
        if (!active) return;
        const handler = guard(fn);
        target.addEventListener(type, handler, options);
        disposers.add(() => target.removeEventListener(type, handler, options));
      },
      later(fn, delay) {
        if (!active) return;
        const timer = schedule(guard(() => {
          disposers.delete(dispose);
          fn();
        }), delay);
        const dispose = () => cancel(timer);
        disposers.add(dispose);
      },
      close() {
        if (!active) return;
        active = false;
        for (const dispose of disposers) dispose();
        disposers.clear();
      }
    };
  }
};

G.Run = (() => {
  const DAILY_LIMIT = 3;

  function create({ mission, levelId, mode = "adventure", preset = 0, random = Math.random,
    questions = [], day = null, clock = Date.now }) {
    const started = clock();
    const initialState = mission.create({ mode, preset, random });
    let state = initialState;
    let phase = "mission";
    let score = 0;
    let mistakes = 0;
    let combo = 0;
    let bestCombo = 0;
    let hints = 0;
    let result = null;
    let claimed = false;
    const hintedSteps = new Set();
    const answers = [];
    const history = [];
    const reviewErrors = [];
    const isLab = mode === "lab";
    const isDaily = mode === "daily";
    let quizIndex = 0;
    let view = mission.view(state);

    function finish(success, reason = "") {
      if (phase === "result" || phase === "abandoned") return false;
      const correct = answers.filter((answer) => answer.correct).length;
      const stars = success && mode === "adventure"
        ? 1 + Number(correct === questions.length) + Number(mistakes === 0 && hints === 0) : 0;
      result = Object.freeze({
        mode, levelId, day, success, reason, stars, score, mistakes, hints, bestCombo,
        step: view.step, total: view.total, correct, quizTotal: isDaily ? 0 : questions.length,
        ms: Math.max(0, Math.min(86400000, Math.round(clock() - started))),
        errors: Object.freeze(reviewErrors.slice()),
        missed: Object.freeze(answers.filter((answer) => !answer.correct).map((answer) => answer.question))
      });
      phase = "result";
      return true;
    }

    function perform(action) {
      if (phase !== "mission" || view.done) return { kind: "idle" };
      const outcome = mission.act(state, action);
      if (outcome.kind === "ok" || outcome.kind === "select") {
        if (isLab && JSON.stringify(state) !== JSON.stringify(outcome.state)) {
          history.push(state);
          if (history.length > 160) history.shift();
        }
        state = outcome.state;
        view = mission.view(state);
      }
      if (outcome.kind === "ok" && !isLab) {
        combo++;
        bestCombo = Math.max(bestCombo, combo);
        const reward = 40 + Math.min(combo - 1, 4) * 5;
        score += reward;
        return { ...outcome, reward };
      }
      if (outcome.kind === "bad") {
        combo = 0;
        mistakes++;
        if (outcome.message && !reviewErrors.includes(outcome.message)) {
          reviewErrors.push(outcome.message);
          if (reviewErrors.length > 3) reviewErrors.shift();
        }
        if (isDaily && mistakes >= DAILY_LIMIT) finish(false, outcome.message);
      }
      return outcome;
    }

    return {
      mode, levelId, day, preset,
      get phase() { return phase; },
      get view() { return view; },
      get result() { return result; },
      get canUndo() { return isLab && history.length > 0; },
      get dirty() { return phase === "quiz" || view.step > 0 || mistakes > 0 || hints > 0; },
      get stats() { return { score, mistakes, hints, combo, bestCombo, attempts: Math.max(0, DAILY_LIMIT - mistakes) }; },
      get quiz() { return { index: quizIndex, total: questions.length, question: questions[quizIndex], answer: answers[quizIndex] }; },
      perform,
      hint() {
        if (phase !== "mission" || view.done || isDaily) return null;
        if (!isLab && !hintedSteps.has(view.step)) {
          hintedSteps.add(view.step);
          hints++;
        }
        return view.hint;
      },
      demo() {
        if (!isLab || phase !== "mission" || view.done || !view.guide) return { kind: "idle" };
        return perform(view.guide);
      },
      undo() {
        if (!isLab || phase !== "mission" || !history.length) return false;
        state = history.pop();
        view = mission.view(state);
        return true;
      },
      reset() {
        if (!isLab || phase !== "mission") return false;
        state = initialState;
        view = mission.view(state);
        history.length = 0;
        reviewErrors.length = 0;
        hintedSteps.clear();
        score = mistakes = combo = bestCombo = hints = 0;
        return true;
      },
      review() {
        if (phase !== "mission" || !view.done || isLab) return false;
        if (isDaily || questions.length === 0) return finish(true);
        phase = "quiz";
        return true;
      },
      answer(index) {
        const question = questions[quizIndex];
        if (phase !== "quiz" || !question || answers[quizIndex]
          || !Number.isInteger(index) || index < 0 || index >= question.opts.length) return null;
        const correct = index === question.ans;
        const answer = { correct, choice: index, question };
        answers.push(answer);
        if (correct) score += 80;
        return answer;
      },
      nextQuestion() {
        if (phase !== "quiz" || !answers[quizIndex]) return false;
        if (quizIndex + 1 === questions.length) return finish(true);
        quizIndex++;
        return true;
      },
      claimResult() {
        if (!result || claimed) return null;
        claimed = true;
        return result;
      },
      abandon() {
        if (phase !== "result") phase = "abandoned";
      }
    };
  }

  return { create, DAILY_LIMIT };
})();
