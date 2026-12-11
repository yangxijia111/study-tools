'use strict';
// 离线 Markdown 渲染：原文始终是纯文本，仅将白名单清洗后的结果交给预览区。
(() => {
  const escapeHtml = (text) => String(text ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
  const safeTags = [
    'a', 'abbr', 'b', 'blockquote', 'br', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt',
    'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'input', 'kbd', 'li', 'mark',
    'ol', 'p', 'pre', 's', 'samp', 'small', 'span', 'strong', 'sub', 'summary', 'sup',
    'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
  ];
  const rawTags = new Set(safeTags.filter((tag) => tag !== 'input'));
  const guardedTargets = new WeakSet();
  let parser = null;

  function imagePlaceholder(alt = '') {
    return `<span class="pv-image-placeholder">[图片${alt ? `：${escapeHtml(alt)}` : ''}未自动加载；请通过「添加图片」管理附件]</span>`;
  }

  function safeLink(href) {
    // 不接受相对地址、协议相对地址、文件地址、控制字符或编码后的危险协议。
    if (typeof href !== 'string' || !/^https?:\/\//i.test(href) || /[\s\u0000-\u001f\u007f]/.test(href)) return null;
    try {
      const url = new URL(href);
      return ['http:', 'https:'].includes(url.protocol) && url.hostname ? url.href : null;
    } catch { return null; }
  }

  function safeRawHtml(text) {
    // 原始 HTML 不能直接进入任何 HTML 解析器：即使脱离页面的 img 也可能请求资源。
    // 仅重新构造已知安全标签，所有原始属性先丢弃，其余内容按纯文本转义。
    const tagPattern = /<!--[\s\S]*?(?:-->|$)|<\/?([a-z][a-z0-9:-]*)(?:\s[^<>]*?)?\s*\/?>/gi;
    let result = '';
    let offset = 0;
    for (const match of text.matchAll(tagPattern)) {
      result += escapeHtml(text.slice(offset, match.index));
      const name = (match[1] || '').toLowerCase();
      if (!name) { /* 注释不进入预览。 */ }
      else if (name === 'img' || name === 'picture' || name === 'image') {
        if (!match[0].startsWith('</')) result += imagePlaceholder();
      } else if (rawTags.has(name)) {
        result += `<${match[0].startsWith('</') ? '/' : ''}${name}>`;
      } else result += escapeHtml(match[0]);
      offset = match.index + match[0].length;
    }
    return result + escapeHtml(text.slice(offset));
  }

  function getParser() {
    if (parser) return parser;
    if (!window.marked?.Marked || !window.DOMPurify?.sanitize) return null;
    parser = new window.marked.Marked({
      gfm: true,
      breaks: false,
      async: false,
      renderer: {
        html({ text }) { return safeRawHtml(text); },
        code({ text, lang }) {
          const language = lang?.trim().split(/\s+/)[0] || '';
          return `<pre class="pv-code"><code${language ? ` class="language-${escapeHtml(language)}"` : ''}>${escapeHtml(text)}\n</code></pre>\n`;
        },
        image({ text }) { return imagePlaceholder(text); },
        link({ href, title, tokens }) {
          const label = this.parser.parseInline(tokens);
          const url = safeLink(href);
          if (!url) return `<span class="pv-link-disabled">${label}</span>`;
          // 保留可复制的安全 URL；预览容器阻止导航，以免离开当前笔记。
          const hint = `${title ? `${title} · ` : ''}${url}（仅供复制，不在笔记内打开）`;
          return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(hint)}">${label}</a>`;
        },
        checkbox({ checked }) {
          return `<input type="checkbox" disabled${checked ? ' checked' : ''}>`;
        },
      },
      extensions: [{
        name: 'studyFormula',
        level: 'block',
        start(source) { return /^ {0,3}\$\$/m.exec(source)?.index; },
        tokenizer(source) {
          // 在词法分析阶段识别公式，代码围栏、行内代码、缩进代码不会被二次扫描。
          const inline = /^ {0,3}\$\$([^\n]+?)\$\$[ \t]*(?:\n|$)/.exec(source);
          if (inline) return { type: 'studyFormula', raw: inline[0], text: inline[1].trim() };
          const opening = /^ {0,3}\$\$[ \t]*\n/.exec(source);
          if (!opening) return;
          const remainder = source.slice(opening[0].length);
          const closing = /^ {0,3}\$\$[ \t]*(?:\n|$)/m.exec(remainder);
          if (!closing) return;
          return {
            type: 'studyFormula',
            raw: source.slice(0, opening[0].length + closing.index + closing[0].length),
            text: remainder.slice(0, closing.index).replace(/\n$/, ''),
          };
        },
        renderer(token) { return `<div class="pv-formula">${escapeHtml(token.text)}</div>\n`; },
      }],
    });
    return parser;
  }

  function renderHtml(body) {
    const source = String(body ?? '');
    if (!source.trim()) return '<p class="pv-empty">（正文为空）</p>';
    try {
      const markdown = getParser();
      if (!markdown) return `<p class="pv-empty">Markdown 组件未就绪，以下显示原文。</p><pre class="pv-source">${escapeHtml(source)}</pre>`;
      // 输入的 HTML 已先重建，图片已被替换；此处不可能先挂载不可信 img 再删 src。
      return window.DOMPurify.sanitize(markdown.parse(source), {
        ALLOWED_TAGS: safeTags,
        ALLOWED_ATTR: ['href', 'title', 'class', 'type', 'checked', 'disabled', 'start', 'align', 'target', 'rel'],
        ALLOW_ARIA_ATTR: false,
        ALLOW_DATA_ATTR: false,
        ALLOW_UNKNOWN_PROTOCOLS: false,
        FORBID_TAGS: ['style', 'script', 'svg', 'math', 'iframe', 'form', 'img', 'picture', 'video', 'audio', 'source', 'object', 'embed', 'link', 'meta', 'base'],
        FORBID_ATTR: ['style', 'src', 'srcset', 'formaction', 'action', 'xlink:href'],
      });
    } catch {
      return `<p class="pv-empty">此段内容暂时无法排版，以下显示原文。</p><pre class="pv-source">${escapeHtml(source)}</pre>`;
    }
  }

  function render(targetOrBody, body) {
    if (arguments.length < 2) return renderHtml(targetOrBody);
    const target = targetOrBody;
    if (!target || typeof target.replaceChildren !== 'function') throw new TypeError('请提供 Markdown 预览容器。');
    if (!guardedTargets.has(target)) {
      const preventLinkNavigation = (event) => {
        const link = event.target?.closest?.('a');
        if (link && target.contains(link)) event.preventDefault();
      };
      target.addEventListener('click', preventLinkNavigation);
      target.addEventListener('auxclick', preventLinkNavigation);
      target.addEventListener('dragstart', preventLinkNavigation);
      guardedTargets.add(target);
    }
    target.innerHTML = renderHtml(body);
    return target;
  }

  window.studyNotesMarkdown = Object.freeze({ render });
})();
