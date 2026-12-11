"use strict";

G.Quiz = (() => {
  const labels = ["A", "B", "C", "D"];

  function prepare(questions, random = Math.random) {
    return questions.map((question) => {
      const order = G.shuffle(question.opts.map((_, i) => i), random);
      return { ...question, opts: order.map((i) => question.opts[i]), ans: order.indexOf(question.ans) };
    });
  }

  function render({ index, total, question, answer }) {
    const { action, icon } = G.UI;
    return `
      <div class="quiz-step">
        <span>第 ${index + 1} 题 / ${total} 题</span>
        <div class="quiz-dots" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<span class="${i < index ? "done" : i === index ? "current" : ""}"></span>`).join("")}</div>
      </div>
      <h2 id="question-title" tabindex="-1">${question.q}</h2>
      ${question.code ? `<pre class="quiz-code" tabindex="0" aria-label="题目代码"><code>${G.hiC(question.code)}</code></pre>` : ""}
      <div class="quiz-options" aria-labelledby="question-title">${question.opts.map((text, i) => {
        const correct = answer && question.ans === i;
        const wrong = answer && !answer.correct && answer.choice === i;
        const state = correct ? " choice-correct" : wrong ? " choice-wrong" : "";
        return action(`ui:answer:${index}:${i}`, `<span class="choice-letter">${labels[i]}</span><span>${text}</span>${correct ? icon("check") + '<span class="sr-only">正确选项</span>' : wrong ? icon("cross") + '<span class="sr-only">你的选择</span>' : ""}`, {
          className: `quiz-choice${state}`, hotkey: answer ? undefined : String(i + 1), disabled: Boolean(answer)
        });
      }).join("")}</div>
      ${answer ? `<div class="quiz-explain ${answer.correct ? "feedback-ok" : "feedback-warn"}">
        <h3>${icon(answer.correct ? "check" : "light")} ${answer.correct ? "回答正确" : `正确选项是 ${labels[question.ans]}`}</h3>
        <p>${question.why}</p>
      </div><div class="quiz-next">${action(`ui:quiz-next:${index}`, `${index + 1 === total ? "查看任务结算" : "下一题"} ${icon("arrow")}`, { kind: "primary" })}</div>` : ""}
    `;
  }

  return { prepare, render };
})();
