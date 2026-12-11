"use strict";

window.G = window.G || {};
G.Missions = {};

G.$ = (selector, root = document) => root.querySelector(selector);
G.$$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
G.esc = (value) => String(value).replace(/[&<>"']/g, (token) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[token]);

// 一次扫描原文本，避免把已生成的高亮标签再次当成 C 代码处理。
G.hiC = (source) => {
  const pattern = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:struct|typedef|return|if|else|while|for|do|switch|case|break|continue|const|static|sizeof|NULL|malloc|free|enum|void|int|char|float|double|long|unsigned|bool|true|false|size_t)\b|\b\d+\b/g;
  let html = "";
  let cursor = 0;
  for (const match of source.matchAll(pattern)) {
    const token = match[0];
    const style = token.startsWith("/") ? "comment"
      : token.startsWith('"') || token.startsWith("'") ? "string"
      : /^\d/.test(token) ? "number" : "keyword";
    html += G.esc(source.slice(cursor, match.index));
    html += token.split("\n").map((line) => `<span class="syntax-${style}">${G.esc(line)}</span>`).join("\n");
    cursor = match.index + token.length;
  }
  return html + G.esc(source.slice(cursor));
};

G.shuffle = (items, random = Math.random) => {
  const output = items.slice();
  for (let i = output.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [output[i], output[j]] = [output[j], output[i]];
  }
  return output;
};

G.codeWithLines = (source, active = []) => {
  const highlighted = new Set(active);
  return G.hiC(source).split("\n").map((line, i) => {
    const row = i + 1;
    return `<span class="code-line${highlighted.has(row) ? " code-active" : ""}"><span class="line-number" aria-hidden="true">${row}</span><span>${line || " "}</span></span>`;
  }).join("");
};
