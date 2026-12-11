'use strict';
// 英语录入的本地排版整理（确定性、可逆、可测试，不依赖模型）。
// 三种模式：
//   auto  常规文章：统一换行、去行尾空白、压缩行内多余空格与连续空行；
//         疑似硬换行（PDF 复制）与连字符断词只给“建议”，不盲目拼接。
//   verse 诗句 / 引文：保留每一行换行，仅做换行编码统一与行尾空白清理。
//   raw   保留原样：仅统一换行编码（\r\n / \r → \n），其余不动。
// 受保护内容（所有模式都不改其内部空白）：
//   - Markdown 代码围栏（``` / ~~~）内的行与其围栏行；
//   - 行内代码 `...` 片段（仅存在于普通行时，压缩空白会跳过片段本身）；
//   - 列表行（- / * / + / 1. 开头，含嵌套缩进）保留缩进，不给断行合并建议。
// 浏览器侧挂到 window.FE_FORMAT；Node 侧（单测）通过 module.exports 导出。
(() => {
  // 行尾视为“句子已结束”的字符：这些行尾后如果接小写开头的下一行，
  // 更可能是刻意的排版换行（列表、标题、诗行），不作为硬换行建议。
  const END_OF_SENTENCE = /[.!?:;、。！？；：…”’"')\]】>…—-]$/;
  const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
  const LIST_RE = /^(\s*)([-*+] |\d+[.)] )/;

  function normalizeNewlines(text) {
    return text.replace(/\r\n?/g, '\n');
  }

  function isBlank(line) {
    return line.trim() === '';
  }

  // 标记每行的保护类型：围栏内 / 围栏行本身整体保护；列表行保留缩进不参与行内清理与合并。
  function analyzeLines(lines) {
    let fence = null;
    return lines.map((line) => {
      const marker = line.match(FENCE_RE);
      if (fence) {
        if (marker && marker[1][0] === fence.character && marker[1].length >= fence.length && /^[ \t]*$/.test(marker[2])) {
          fence = null;
        }
        return { code: true, list: false };
      }
      if (marker && (marker[1][0] !== '`' || !marker[2].includes('`'))) {
        fence = { character: marker[1][0], length: marker[1].length };
        return { code: true, list: false };
      }
      return { code: false, list: LIST_RE.test(line) };
    });
  }

  // 普通行的行内清理：压缩多余空格但跳过行内代码 `...` 片段，代码字符串内部空白不动。
  function cleanInlineSpaces(line) {
    const parts = line.split(/(`[^`]*`)/);
    return parts
      .map((part, index) => (index % 2 === 1 ? part : part.replace(/[ \t]{2,}/g, ' ')))
      .join('');
  }

  // 统计一个字符串里另一个字符串出现的次数（建议定位与校验共用）。
  function countOccurrences(haystack, needle) {
    if (!needle) return 0;
    let count = 0;
    let index = haystack.indexOf(needle);
    while (index !== -1) {
      count++;
      index = haystack.indexOf(needle, index + needle.length);
    }
    return count;
  }

  function tidyText(raw, mode = 'auto') {
    if (typeof raw !== 'string') throw new Error('排版输入必须是字符串');
    if (!['auto', 'verse', 'raw'].includes(mode)) throw new Error('未知的排版模式');
    const normalized = normalizeNewlines(raw);
    const ops = [];
    if (normalized !== raw) ops.push({ type: 'newline-normalized' });
    if (mode === 'raw') return { text: normalized, ops, suggestions: [] };

    const sourceLines = normalized.split('\n');
    const marks = analyzeLines(sourceLines);
    const lines = [];
    const suggestions = [];
    // 第一遍：行内清理（按原始行号索引，避免重复行错位）。
    // 围栏代码行完全原样；列表行保留缩进（含嵌套）；verse 保留行首缩进。
    for (let i = 0; i < sourceLines.length; i++) {
      const line = sourceLines[i];
      if (marks[i].code) { lines.push(line); continue; }
      let next = line.replace(/[ \t]+$/, '');
      if (mode === 'auto') {
        const mark = marks[i];
        if (!mark.code && !mark.list) {
          const cleaned = cleanInlineSpaces(next.replace(/^[ \t]+/, ''));
          if (cleaned !== next) ops.push({ type: 'inline-space' });
          next = cleaned;
        }
      } else if (next !== line) {
        ops.push({ type: 'trailing-space' });
      }
      lines.push(next);
    }
    // 第二遍：连续空行压缩为最多 1 个空行（即两个换行符）；同时保留原始行号映射。
    const squeezed = [];
    const keepMark = [];
    const map = [];
    let blankRun = 0;
    let collapsedBlank = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (marks[i].code) {
        blankRun = 0;
      } else if (isBlank(line)) {
        blankRun++;
        if (blankRun > 1) { collapsedBlank = true; continue; }
      } else blankRun = 0;
      squeezed.push(line);
      keepMark.push(marks[i]);
      map.push(i);
    }
    if (collapsedBlank) ops.push({ type: 'collapse-blank' });

    // 第三遍（仅 auto）：疑似硬换行 / 连字符断词建议。
    // 只在“上一行非空、下一行非空、上一行行尾不像句子结束、下一行以小写开头”时提示，
    // 绝不跨空行（空行是明确的段落边界），代码行与列表行不参与拼接。
    // index 指向原始输入的行号。
    if (mode === 'auto') {
      for (let i = 0; i + 1 < squeezed.length; i++) {
        const current = squeezed[i];
        const next = squeezed[i + 1];
        const currentMark = keepMark[i];
        const nextMark = keepMark[i + 1];
        if (isBlank(current) || isBlank(next)) continue;
        if (currentMark.code || currentMark.list || nextMark.code || nextMark.list) continue;
        if (/[-‐‑–—―]$/.test(current) && /^[a-z]/.test(next)) {
          suggestions.push({ type: 'hyphen', index: map[i], preview: `${current.slice(0, -1)}${next}` });
          continue;
        }
        if (!END_OF_SENTENCE.test(current) && /^[a-z]/.test(next)) {
          suggestions.push({ type: 'hard-wrap', index: map[i], preview: `${current} ${next}` });
        }
      }
    }
    // 只裁剪普通正文边缘的空行；未闭合围栏末尾的空行也是代码内容。
    let start = 0;
    let end = squeezed.length;
    while (start < end && squeezed[start] === '' && !keepMark[start].code) start++;
    while (end > start && squeezed[end - 1] === '' && !keepMark[end - 1].code) end--;
    const text = squeezed.slice(start, end).join('\n');
    return { text, ops, suggestions };
  }

  // 应用选中的断行建议：只合并指定原始行与它的下一行，不附带任何其他整理
  //（确定性整理由“采用整理结果”整体应用，二者分开、各自可逆）。
  // 代码行与列表行即使被误传入 indices 也不会被合并。
  function applyJoins(raw, indices, dehyphenate = true) {
    const lines = normalizeNewlines(raw).split('\n');
    const marks = analyzeLines(lines);
    const wanted = new Set(indices);
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const next = lines[i + 1];
      const joinable = next !== undefined && !marks[i].code && !marks[i].list && !marks[i + 1].code && !marks[i + 1].list;
      if (wanted.has(i) && joinable && line.trim() && next.trim() &&
        (/[-‐‑–—―]$/.test(line) || !END_OF_SENTENCE.test(line)) && /^[a-z]/.test(next)) {
        out.push(/[-‐‑–—―]$/.test(line) && dehyphenate
          ? `${line.slice(0, -1)}${next}`
          : `${line} ${next}`);
        i++;
        continue;
      }
      out.push(line);
    }
    return out.join('\n');
  }

  const api = { normalizeNewlines, tidyText, applyJoins, countOccurrences };
  if (typeof window !== 'undefined') window.FE_FORMAT = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
