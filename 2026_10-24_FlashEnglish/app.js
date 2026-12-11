'use strict';
// 英语阅读与词句复习：阅读、好句好段、划选收藏、词句本、间隔复习、回收站、导出导入，
// 以及智能辅助：本地排版、检查建议、全文翻译与点击查词（词典优先，模型补缺与本句义）。
// 所有持久化都通过 window.flashEnglish（desktop/english-preload.cjs）走主进程存储；
// 学习任务（aiRun）由主进程白名单校验，页面不接触模型凭证与接口地址。
(() => {
  const bridge = window.flashEnglish;
  if (!bridge) {
    document.body.textContent = '英语模块桥未加载，请重新打开工作台。';
    return;
  }
  const $ = (selector) => document.querySelector(selector);
  const INTERVALS = [1, 2, 4, 7, 15, 30, 60, 120];
  const FONT_KEY = 'flashEnglish.fontSize';
  const SMART_KEY = 'flashEnglish.smartAssist';
  const AUTODEFINE_KEY = 'flashEnglish.autoDefine';
  const VIEWS = ['read', 'excerpts', 'vocab', 'review', 'trash'];
  // 与主进程 english-ai.cjs 的失败分类对应的可读提示。
  const AI_ERROR_TEXT = {
    unconfigured: '尚未配置或启用模型连接，请先在助手设置中选择并填写密钥。',
    unavailable: '助手服务尚未初始化，请稍候重试。',
    unauthorized: '模型服务认证失败，请在助手设置中检查 API Key。',
    'rate-limited': '模型服务请求过多或额度受限，请稍后重试。',
    network: '无法连接模型服务，请检查网络后重试。',
    timeout: '请求超时，请重试。',
    busy: '学习任务过多，请稍候再试。',
  };
  const SUGGEST_LABELS = { spelling: '拼写', grammar: '语法', expression: '表达', transcription: '疑似转录', 'fact-check': '待核验' };
  const LANG_LABELS = { 'zh-CN': '简体中文', en: '英语', ja: '日语', ko: '韩语', fr: '法语', de: '德语', es: '西班牙语', ru: '俄语' };

  const state = {
    view: 'read',
    articles: [],
    items: [],
    reviewedLog: {},
    today: null,
    selectedId: null,
    articleSearch: '',
    excerptSearch: '',
    vocabSearch: '',
    vocabTag: 'all',
    vocabSource: 'all',
    mode: 'flip',
    session: null,
    progressTimer: 0,
    suppressScroll: false,
    highlight: null, // { articleId, start, end } 词句定位高亮
  };
  const articlesById = () => new Map(state.articles.map((article) => [article.id, article]));
  const itemsById = () => new Map(state.items.map((item) => [item.id, item]));
  const currentArticle = () => articlesById().get($('#reader').dataset.id);
  const liveExcerpts = () => state.articles.filter((a) => a.kind === 'excerpt' && !a.deletedAt);

  let toastTimer;
  function toast(message) {
    $('#toast').textContent = message;
    $('#toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 5200);
  }

  const fmtDate = (iso) => iso ? new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const dueLabel = (due) => {
    if (!state.today) return due;
    if (due < state.today) return `逾期（${due}）`;
    if (due === state.today) return '今日到期';
    return `${due}`;
  };
  const iso = () => new Date().toISOString();
  const genTaskId = (prefix) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const countOccurrences = (haystack, needle) => window.FE_FORMAT.countOccurrences(haystack, needle);
  const smartAssistEnabled = () => localStorage.getItem(SMART_KEY) === '1';
  const autoDefineEnabled = () => localStorage.getItem(AUTODEFINE_KEY) === '1';

  // —— AI 状态（展示层缓存；任务真正执行时主进程会再次校验连接）——
  const aiState = { status: null, loading: null, generation: 0 };
  async function aiReady({ fresh = false } = {}) {
    if (fresh) invalidateAiStatus();
    if (aiState.status) return aiState.status;
    if (!aiState.loading) {
      const generation = aiState.generation;
      aiState.loading = bridge.aiStatus().catch(() => ({
        available: false, configured: false, model: '', providerLabel: '', reason: '无法获取模型状态',
      })).then((info) => {
        if (aiState.generation === generation) {
          aiState.status = info;
          aiState.loading = null;
        }
        return info;
      });
    }
    return aiState.loading;
  }
  function invalidateAiStatus() { aiState.generation++; aiState.status = null; aiState.loading = null; }
  function aiErrorText(result) {
    if (result?.code && AI_ERROR_TEXT[result.code]) return AI_ERROR_TEXT[result.code];
    return result?.error || '模型任务失败，请重试。';
  }

  // —— 视图切换 ——
  function setView(view) {
    if (state.view === 'read' && view !== 'read') {
      void flushProgress();
      hideWordCard();
    }
    state.view = view;
    for (const button of document.querySelectorAll('.fe-tabs button')) {
      button.setAttribute('aria-selected', String(button.dataset.view === view));
    }
    for (const panel of document.querySelectorAll('.fe-panel')) panel.hidden = panel.id !== `panel-${view}`;
    if (view === 'read') renderArticleList();
    if (view === 'vocab') renderVocab();
    if (view === 'review') renderReviewHome();
    if (view === 'trash') renderTrash();
    if (view === 'excerpts') renderExcerptList();
    const selected = articlesById().get(state.selectedId);
    const hash = window.FE_ROUTE.format(view, selected && !selected.deletedAt ? selected.id : null);
    if (location.hash !== hash) history.replaceState(null, '', hash);
    hideSelectButtons();
  }
  for (const button of document.querySelectorAll('.fe-tabs button')) {
    button.addEventListener('click', () => setView(button.dataset.view));
  }
  async function applyRoute() {
    const route = window.FE_ROUTE.parse(location.hash);
    const article = route.articleId ? articlesById().get(route.articleId) : null;
    setView(route.view);
    if (route.invalid) { toast('学习链接无效，已返回阅读列表。'); return; }
    if (!route.articleId) return;
    if (!article || article.deletedAt) { toast('这篇文章已不存在或已移入回收站，请在列表中重新选择。'); return; }
    await openArticle(article.id);
  }
  window.addEventListener('hashchange', () => { void applyRoute().catch(error => toast(error.message)); });

  // —— 数据加载 ——
  async function refresh() {
    const data = await bridge.list();
    state.articles = data.articles;
    state.items = data.items;
    state.reviewedLog = data.reviewedLog ?? {};
    state.today = data.today;
    renderBadges();
    if (state.view === 'read') renderArticleList();
    if (state.view === 'excerpts') renderExcerptList();
    if (state.view === 'vocab') renderVocab();
    if (state.view === 'trash') renderTrash();
    if (state.view === 'review' && !state.session) renderReviewHome();
    if (state.selectedId && !state.articles.some((article) => article.id === state.selectedId && !article.deletedAt)) {
      state.selectedId = null;
      $('#reader').hidden = true;
      $('#reader-placeholder').hidden = false;
    } else if (state.view === 'read' && state.selectedId) {
      const article = articlesById().get(state.selectedId);
      if (article) {
        renderReader(article, state.highlight);
        restoreScroll(article);
      }
    }
  }

  function renderBadges() {
    const live = state.items.filter((item) => !item.deletedAt);
    const dueCount = live.filter((item) => item.review.due <= state.today).length;
    const trashCount = state.articles.filter((a) => a.deletedAt).length + state.items.filter((i) => i.deletedAt).length;
    const set = (id, count, hot) => {
      const badge = $(id);
      badge.hidden = count === 0;
      badge.textContent = count > 99 ? '99+' : count;
      badge.classList.toggle('hot', Boolean(hot));
    };
    set('#vocab-count', live.length, false);
    set('#review-count', dueCount, dueCount > 0);
    set('#trash-count', trashCount, false);
    set('#excerpt-count', liveExcerpts().length, false);
  }

  // —— 文章列表（阅读视图只显示文章；摘录在“好句好段”） ——
  function renderArticleList() {
    const query = state.articleSearch.trim().toLowerCase();
    const live = state.articles.filter((article) => !article.deletedAt && article.kind !== 'excerpt')
      .filter((article) => !query ||
        article.title.toLowerCase().includes(query) ||
        article.tags.some((tag) => tag.includes(query)));
    const list = $('#article-list');
    list.textContent = '';
    for (const article of live) {
      const item = document.createElement('button');
      item.className = 'article-item';
      item.setAttribute('role', 'listitem');
      item.dataset.id = article.id;
      if (article.id === state.selectedId) item.setAttribute('aria-current', 'true');
      const title = document.createElement('span');
      title.className = 'item-title';
      title.textContent = article.title;
      const snippet = document.createElement('span');
      snippet.className = 'item-snippet';
      snippet.textContent = article.text.slice(0, 90);
      const meta = document.createElement('span');
      meta.className = 'item-meta';
      for (const tag of article.tags.slice(0, 3)) {
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.textContent = tag;
        meta.append(chip);
      }
      const percent = Math.round((article.progress.offset ?? 0) * 100);
      const progress = document.createElement('span');
      progress.className = 'item-progress';
      progress.textContent = percent > 0 ? `已读 ${percent}%` : `${article.charCount} 字`;
      meta.append(progress);
      item.append(title, snippet, meta);
      item.addEventListener('click', () => openArticle(article.id));
      list.append(item);
    }
    $('#articles-empty').hidden = state.articles.some((article) => !article.deletedAt && article.kind !== 'excerpt');
    $('#articles-nomatch').hidden = live.length !== 0 || !$('#articles-empty').hidden;
  }
  $('#article-search').addEventListener('input', (event) => {
    state.articleSearch = event.target.value;
    renderArticleList();
  });
  $('#article-search').addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.target.value = ''; state.articleSearch = ''; renderArticleList(); }
    if (event.key === 'Enter') {
      const first = document.querySelector('#article-list .article-item');
      if (first) void openArticle(first.dataset.id);
    }
  });

  // —— 阅读器 ——
  // 词 token：连续字母（含内部撇号与连字符，如 today's / well-matched）。
  const WORD_RE = /[A-Za-z]+(?:[’'][A-Za-z]+)?(?:-[A-Za-z]+)*/g;

  function tokenize(text, base) {
    const tokens = [];
    let last = 0;
    for (const match of text.matchAll(WORD_RE)) {
      if (match.index > last) tokens.push({ type: 'text', text: text.slice(last, match.index), start: base + last });
      tokens.push({ type: 'word', text: match[0], start: base + match.index });
      last = match.index + match[0].length;
    }
    if (last < text.length) tokens.push({ type: 'text', text: text.slice(last), start: base + last });
    return tokens;
  }

  function renderArticleBody(article, highlight) {
    const body = $('#reader-body');
    body.textContent = '';
    const lines = article.text.split('\n');
    let offset = 0;
    for (const line of lines) {
      const lineStart = offset;
      offset += line.length + 1;
      if (!line.trim()) continue;
      const para = document.createElement('p');
      para.className = 'para';
      para.dataset.start = String(lineStart);
      const hit = highlight && lineStart <= highlight.end && lineStart + line.length >= highlight.start ? highlight : null;
      // 单词包进 span.fe-word 以支持点击查词；高亮范围内的连续 token 再包进 mark。
      const tokens = tokenize(line, lineStart);
      let group = [];
      let groupInHit = false;
      const flush = () => {
        if (!group.length) return;
        let target = para;
        if (groupInHit) {
          const mark = document.createElement('mark');
          mark.className = 'flash-hit';
          target.append(mark);
          target = mark;
        }
        for (const token of group) {
          if (token.type === 'word') {
            const word = document.createElement('span');
            word.className = 'fe-word';
            word.dataset.word = token.text;
            word.dataset.start = String(token.start);
            word.textContent = token.text;
            target.append(word);
          } else {
            target.append(token.text);
          }
        }
        group = [];
      };
      for (const token of tokens) {
        const inHit = Boolean(hit) && token.start >= hit.start && token.start + token.text.length <= hit.end;
        if (group.length && inHit !== groupInHit) flush();
        groupInHit = inHit;
        group.push(token);
      }
      flush();
      body.append(para);
    }
  }

  function renderReader(article, highlight = null) {
    $('#reader').hidden = false;
    $('#reader-placeholder').hidden = true;
    $('#reader-title').textContent = article.title;
    // 作者 / 来源 / 链接对普通文章和摘录都可用；摘录另有原文定位提示。
    const kindChip = $('#reader-kind');
    kindChip.hidden = article.kind !== 'excerpt';
    const origin = $('#reader-origin');
    origin.textContent = '';
    origin.hidden = true;
    const sourceLine = $('#reader-source');
    sourceLine.textContent = '';
    sourceLine.hidden = true;
    const bits = [article.author, article.source, article.link].filter(Boolean);
    if (bits.length) {
      sourceLine.textContent = bits.join(' · ');
      sourceLine.hidden = false;
    }
    if (article.kind === 'excerpt') {
      renderExcerptOrigin(article, origin, sourceLine);
    }
    const tags = $('#reader-tags');
    tags.textContent = '';
    for (const tag of article.tags) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = tag;
      tags.append(chip);
    }
    $('#reader-meta').textContent = `${article.charCount} 字 · 更新于 ${fmtDate(article.updatedAt)}`;
    renderArticleBody(article, highlight);
    updateProgressBar();
    $('#reader').dataset.id = article.id;
    renderArticleLearning(article);
  }

  function articleItems(articleId) {
    return state.items.filter((item) => !item.deletedAt && item.context.articleId === articleId);
  }
  function renderArticleLearning(article) {
    const items = articleItems(article.id);
    const due = items.filter((item) => item.review.due <= state.today).length;
    $('#reader-learning-status').textContent = items.length
      ? `本篇已收藏 ${items.length} 条词句 · 到期 ${due} 条`
      : '划选文字或点击单词收藏，连同原句进入词句本。';
    $('#btn-article-vocab').disabled = items.length === 0;
    $('#btn-article-review').disabled = items.length === 0;
    $('#btn-article-vocab').textContent = `本篇词句（${items.length}）`;
  }
  function openArticleVocab() {
    const article = currentArticle();
    if (!article || article.deletedAt) return;
    state.vocabSearch = '';
    state.vocabTag = 'all';
    state.vocabSource = article.id;
    $('#vocab-search').value = '';
    setView('vocab');
  }
  function reviewArticle() {
    const article = currentArticle();
    if (!article || article.deletedAt) return;
    const queue = articleItems(article.id);
    if (!queue.length) { toast('本篇还没有收藏的词句'); return; }
    setView('review');
    startSession(queue);
  }
  $('#btn-article-vocab').addEventListener('click', openArticleVocab);
  $('#btn-article-review').addEventListener('click', reviewArticle);

  // 摘录的原文出处：原文还在时可跳转定位；已删除时明确提示，摘录本身仍可读。
  function renderExcerptOrigin(article, origin, sourceLine) {
    const ref = article.sourceRef;
    if (!ref) return;
    const source = articlesById().get(ref.articleId);
    origin.hidden = false;
    if (!source || source.deletedAt) {
      origin.textContent = '原文已删除（本摘录仍完整保留）';
      return;
    }
    const changed = ref.docHash && ref.docHash !== source.contentHash;
    origin.textContent = '';
    const label = document.createElement('span');
    label.textContent = `摘自《${source.title}》`;
    origin.append(label);
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'origin-jump';
    jump.textContent = '查看原文出处';
    if (changed) jump.title = '原文已修改，出处定位可能不准';
    jump.addEventListener('click', async () => {
      if (!changed) {
        setView('read');
        void openArticle(ref.articleId, { articleId: ref.articleId, start: ref.start, end: ref.end });
        return;
      }
      const yes = await askConfirm({
        title: '原文已修改',
        message: '这篇原文在保存摘录后修改过，原位置可能已变化。仍要打开原文（不做高亮定位）吗？',
        option: null,
      });
      if (yes === null) return;
      setView('read');
      void openArticle(ref.articleId);
    });
    origin.append(jump);
  }

  function updateProgressBar() {
    const body = $('#reader-body');
    const max = body.scrollHeight - body.clientHeight;
    // 高度取整而 scrollTop 保留小数；缩放后的真实末端允许相差1个CSS像素。
    const offset = max > 4 && max - body.scrollTop > 1
      ? Math.max(0, Math.min(1, body.scrollTop / max)) : 1;
    const percent = Math.round(offset * 100);
    $('#reader-progress-bar').style.width = `${percent}%`;
    $('#progress-status').textContent = `已读 ${percent}%`;
    return offset;
  }

  async function openArticle(id, highlight = null) {
    const article = articlesById().get(id);
    if (!article || article.deletedAt) return;
    // 必须在 renderReader 改写文档身份和滚动位置前采样；写入继续走串行队列。
    void flushProgress();
    state.selectedId = id;
    state.highlight = highlight && highlight.articleId === id ? highlight : null;
    // 切换文档：丢弃在途点词请求与后台词义准备，关闭译文 / 建议面板，避免迟到结果串写。
    wordSeq++;
    stopAutoPrepare();
    $('#translate-panel').hidden = true;
    $('#suggest-panel').hidden = true;
    hideWordCard();
    renderReader(article, state.highlight);
    renderArticleList();
    restoreScroll(article);
    if (state.view === 'read') history.replaceState(null, '', window.FE_ROUTE.format('read', id));
    maybeStartAutoPrepare(article);
  }

  // 渲染完成后恢复已保存的阅读位置；带高亮时改为把高亮滚到视口中央。
  function restoreScroll(article) {
    const body = $('#reader-body');
    state.suppressScroll = true;
    const target = article.progress.offset ?? 0;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if ($('#reader').dataset.id !== article.id) return;
      const max = body.scrollHeight - body.clientHeight;
      body.scrollTop = target * max;
      state.suppressScroll = false;
      updateProgressBar();
      if (state.highlight) {
        const mark = body.querySelector('mark.flash-hit');
        if (mark) mark.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    }));
  }

  const pendingProgress = new Map();
  let progressSave = Promise.resolve();
  function captureProgress() {
    const articleId = $('#reader').dataset.id;
    if (!articleId || $('#reader').hidden || state.suppressScroll) return;
    const offset = updateProgressBar();
    const article = articlesById().get(articleId);
    if (article) article.progress.offset = offset;
    pendingProgress.set(articleId, { id: articleId, offset });
  }
  async function flushProgress({ capture = true, strict = false } = {}) {
    clearTimeout(state.progressTimer);
    if (capture) captureProgress();
    progressSave = progressSave.catch(() => {}).then(async () => {
      while (pendingProgress.size) {
        const [id, snapshot] = pendingProgress.entries().next().value;
        // 删除后的旧进度已无保存目标，不能阻塞其他文章；存活文章的写入错误仍保留重试。
        const article = articlesById().get(id);
        if (!article || article.deletedAt) { pendingProgress.delete(id); continue; }
        await bridge.saveProgress(snapshot);
        if (pendingProgress.get(id) === snapshot) pendingProgress.delete(id);
      }
    });
    try { await progressSave; }
    catch (err) {
      toast(`阅读进度保存失败：${err.message}`);
      if (strict) throw err;
    }
  }

  $('#reader-body').addEventListener('scroll', () => {
    if (state.suppressScroll) return;
    hideSelectButtons();
    captureProgress();
    clearTimeout(state.progressTimer);
    state.progressTimer = setTimeout(() => void flushProgress({ capture: false }), 900);
  });

  // —— 字号 ——
  function applyFontSize() {
    const size = Number(localStorage.getItem(FONT_KEY)) || 16;
    $('#reader-body').style.fontSize = `${Math.min(26, Math.max(12, size))}px`;
  }
  $('#btn-font-up').addEventListener('click', () => {
    localStorage.setItem(FONT_KEY, String(Math.min(26, (Number(localStorage.getItem(FONT_KEY)) || 16) + 2)));
    applyFontSize();
  });
  $('#btn-font-down').addEventListener('click', () => {
    localStorage.setItem(FONT_KEY, String(Math.max(12, (Number(localStorage.getItem(FONT_KEY)) || 16) - 2)));
    applyFontSize();
  });
  applyFontSize();

  // —— 划选浮动按钮（收藏词句 / 存为摘录） ——
  const selectButtons = $('#select-buttons');
  function currentSelection() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    const body = $('#reader-body');
    if (!body.contains(range.commonAncestorContainer)) return null;
    const text = selection.toString();
    if (!text.trim() || text.length > 500) return null;
    const article = articlesById().get($('#reader').dataset.id);
    if (!article) return null;
    // 计算选区起点在文章文本中的绝对偏移：定位到段落，再用 TreeWalker 累加前置文本长度
    //（兼容段落内词 span 与高亮 mark 的任意嵌套）。
    let node = range.startContainer;
    if (node.nodeType === Node.TEXT_NODE && node.parentElement && node.parentElement.closest('.para')) {
      const para = node.parentElement.closest('.para');
      const lineStart = Number(para.dataset.start);
      let local = null;
      const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
      let acc = 0;
      while (walker.nextNode()) {
        if (walker.currentNode === node) { local = acc + range.startOffset; break; }
        acc += walker.currentNode.textContent.length;
      }
      if (local === null) return null;
      return { text, start: lineStart + local, end: lineStart + local + text.length, article };
    }
    return null;
  }

  function expandSentence(article, start, end) {
    const boundary = /[.!?。！？'"”’\n]/;
    let s = start;
    let e = end;
    while (s > 0 && !boundary.test(article.text[s - 1])) s--;
    while (e < article.text.length && !boundary.test(article.text[e])) e++;
    return article.text.slice(s, e).replace(/^\s+|\s+$/g, '').slice(0, 1000);
  }

  function moveSelectButtons() {
    const found = currentSelection();
    if (!found) { hideSelectButtons(); return; }
    const rect = window.getSelection().getRangeAt(0).getBoundingClientRect();
    selectButtons.style.left = `${Math.max(8, Math.min(innerWidth - 240, rect.left + rect.width / 2 - 110))}px`;
    selectButtons.style.top = `${Math.max(8, rect.top - 42)}px`;
    selectButtons.hidden = false;
  }
  function hideSelectButtons() { selectButtons.hidden = true; }
  for (const button of selectButtons.querySelectorAll('button')) {
    button.addEventListener('mousedown', (event) => event.preventDefault());
  }
  document.addEventListener('mouseup', () => setTimeout(moveSelectButtons, 10));
  $('#select-button').addEventListener('click', () => {
    const found = currentSelection();
    hideSelectButtons();
    window.getSelection()?.removeAllRanges();
    if (found) openItemDialog({ mode: 'create', article: found.article, text: found.text.trim(), start: found.start, end: found.end });
  });
  $('#select-excerpt-button').addEventListener('click', () => {
    const found = currentSelection();
    hideSelectButtons();
    window.getSelection()?.removeAllRanges();
    if (found) openExcerptDialog(null, { text: found.text.trim(), sourceRef: {
      articleId: found.article.id, start: found.start, end: found.end,
      docHash: found.article.contentHash, sentence: expandSentence(found.article, found.start, found.end),
    } });
  });

  // —— 点击查词：内置词典 → 持久缓存 → 模型补缺；本句义单独请求并缓存 ——
  const wordCard = $('#word-card');
  // 词形还原候选：原形 → 所有格 → 复数/-ies → -ed/-ing（含去双写与加 e）→ -er/-est。
  function wordCandidates(raw) {
    const w = raw.trim().toLowerCase();
    const list = [w];
    const push = (x) => { if (x && x.length > 1 && !list.includes(x)) list.push(x); };
    if (w.endsWith('\'s') || w.endsWith('’s')) push(w.slice(0, -2));
    if (w.endsWith('ies')) push(`${w.slice(0, -3)}y`);
    if (w.endsWith('es')) push(w.slice(0, -2));
    if (w.endsWith('s') && !w.endsWith('ss')) push(w.slice(0, -1));
    if (w.endsWith('ed')) {
      const stem = w.slice(0, -2);
      push(w.slice(0, -1));
      push(stem);
      push(`${stem}e`);
      if (stem.length > 2 && stem.at(-1) === stem.at(-2)) push(stem.slice(0, -1));
      if (stem.endsWith('i')) push(`${stem.slice(0, -1)}y`);
    }
    if (w.endsWith('ing')) {
      const stem = w.slice(0, -3);
      push(stem);
      push(`${stem}e`);
      if (stem.length > 2 && stem.at(-1) === stem.at(-2)) push(stem.slice(0, -1));
    }
    if (w.endsWith('est')) { push(w.slice(0, -3)); push(w.slice(0, -4)); }
    if (w.endsWith('er')) { push(w.slice(0, -1)); push(w.slice(0, -2)); }
    return list;
  }

  function lookupWord(raw) {
    const dict = window.FE_DICTIONARY ?? {};
    for (const candidate of wordCandidates(raw)) {
      if (dict[candidate]) return { base: candidate, senses: dict[candidate] };
    }
    return null;
  }

  let wordSeq = 0;
  let wordCardAnchor = null;
  let wordCardExit = null;
  const reducedWordCardMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const wordCardState = { word: '', sentence: '', senses: [], contextMeaning: '' };
  // 收藏对话框打开时若释义仍在路上，结果到达且用户未输入时补填（不覆盖手动编辑）。
  let pendingMeaningFill = null;

  function positionWordCard() {
    if (!wordCardAnchor || wordCard.hidden) return;
    const rect = wordCardAnchor.getBoundingClientRect();
    const cardRect = wordCard.getBoundingClientRect();
    const below = rect.bottom + 8;
    const top = below + cardRect.height > innerHeight - 12 ? Math.max(12, rect.top - cardRect.height - 8) : below;
    wordCard.style.top = `${top}px`;
    wordCard.style.left = `${Math.max(12, Math.min(innerWidth - cardRect.width - 12, rect.left))}px`;
  }

  function renderSenses(senses, base, sourceLabel) {
    const section = $('#wc-dict-section');
    const listEl = $('#wc-senses');
    listEl.textContent = '';
    for (const [pos, meaning] of senses.slice(0, 4)) {
      const row = document.createElement('p');
      row.className = 'wc-sense';
      const badge = document.createElement('span');
      badge.className = 'wc-pos';
      badge.textContent = pos;
      row.append(badge, meaning);
      listEl.append(row);
    }
    if (base && base !== wordCardState.word.trim().toLowerCase()) {
      $('#wc-base').textContent = `→ ${base}`;
      $('#wc-base').hidden = false;
    }
    $('#wc-dict-src').textContent = sourceLabel;
    section.hidden = listEl.children.length === 0;
    $('#wc-missing').hidden = true;
    positionWordCard();
  }

  function renderContextMeaning(meaning, model) {
    $('#wc-context-text').textContent = meaning;
    $('#wc-context-section').hidden = false;
    $('#wc-context-btn').hidden = true;
    if (model) $('#wc-context-section').querySelector('.wc-src').textContent = `模型 · 当前句子 · ${model}`;
    positionWordCard();
  }

  function showWordMissing(message) {
    $('#wc-missing').textContent = message;
    $('#wc-missing').hidden = false;
    positionWordCard();
  }

  function showWordStatus(message) {
    $('#wc-status').textContent = message;
    $('#wc-status').hidden = false;
    positionWordCard();
  }
  function hideWordStatus() { $('#wc-status').hidden = true; }

  function hideWordCard({ fade = false } = {}) {
    if (wordCard.hidden || (fade && wordCardExit)) return;
    wordSeq++;
    wordCardAnchor = null;
    if (!fade || reducedWordCardMotion.matches) {
      wordCardExit?.cancel();
      wordCardExit = null;
      wordCard.hidden = true;
      return;
    }
    wordCard.inert = true;
    const exit = wordCard.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-out', fill: 'forwards' });
    wordCardExit = exit;
    exit.onfinish = () => {
      if (wordCardExit !== exit) return;
      wordCard.hidden = true;
      exit.cancel();
      wordCardExit = null;
    };
  }

  async function persistDefineResult(word, result, sentence) {
    // 词义与本句义分开缓存：词目缓存普通释义，句子哈希缓存本句义。
    const entry = result.notFound
      ? { status: 'ok', notFound: true, source: 'model', model: result.model, updatedAt: iso() }
      : { status: 'ok', senses: result.senses ?? [], base: result.base ?? word, source: 'model', model: result.model, updatedAt: iso() };
    try { await bridge.cacheSaveWord(word, entry); } catch { /* 缓存失败不影响显示 */ }
    if (sentence && result.contextMeaning) {
      try { await bridge.cacheSaveSense(word, sentence, { meaning: result.contextMeaning, model: result.model }); } catch { /* 同上 */ }
    }
  }

  function maybeFillPendingMeaning() {
    if (!pendingMeaningFill || !dlgItem.open) return;
    if (pendingMeaningFill.word !== wordCardState.word) return;
    const field = $('#item-meaning');
    if (field.value === pendingMeaningFill.initialValue && !field.value) {
      const meaning = wordCardState.contextMeaning ||
        (wordCardState.senses[0] ? `${wordCardState.senses[0][0]} ${wordCardState.senses[0][1]}` : '');
      if (meaning) field.value = meaning;
    }
    pendingMeaningFill = null;
  }

  async function showWordCard(span) {
    const wordText = span.dataset.word;
    const start = Number(span.dataset.start);
    const article = articlesById().get($('#reader').dataset.id);
    if (!article) return;
    const seq = ++wordSeq;
    wordCardAnchor = span;
    wordCardExit?.cancel();
    wordCardExit = null;
    wordCard.inert = false;
    const sentence = expandSentence(article, start, start + wordText.length);
    // 重置卡片各区。
    wordCard.dataset.word = wordText;
    wordCard.dataset.start = String(start);
    wordCardState.word = wordText;
    wordCardState.sentence = sentence;
    wordCardState.senses = [];
    wordCardState.contextMeaning = '';
    $('#wc-word').textContent = wordText;
    $('#wc-base').hidden = true;
    $('#wc-dict-section').hidden = true;
    $('#wc-context-section').hidden = true;
    $('#wc-missing').hidden = true;
    $('#wc-status').hidden = true;
    const contextButton = $('#wc-context-btn');
    contextButton.hidden = true;
    contextButton.disabled = false;
    wordCard.hidden = false;
    positionWordCard();

    const dictHit = lookupWord(wordText);
    if (dictHit) {
      wordCardState.senses = dictHit.senses;
      renderSenses(dictHit.senses, dictHit.base, '内置词典');
    } else {
      // 词典未收录：先查主进程持久缓存（模型补缺结果与失败记录）。
      let cached = null;
      try { cached = await bridge.cacheLookupWord(wordText); } catch { /* 缓存不可用时继续走模型 */ }
      if (seq !== wordSeq) return;
      const freshFail = cached?.status === 'failed' && Date.now() - (cached.failedAt ?? 0) < 5 * 60 * 1000;
      if (cached?.status === 'ok' && !cached.notFound && cached.senses?.length) {
        wordCardState.senses = cached.senses;
        renderSenses(cached.senses, cached.base, `模型补缺${cached.model ? ` · ${cached.model}` : ''}`);
      } else if (cached?.status === 'ok' && cached.notFound) {
        showWordMissing('词典与模型都未收录该词（可能是专有名词）。可以收藏后自行填写释义。');
      } else if (freshFail) {
        showWordMissing('上次查询失败（网络或服务异常），稍后会自动重试。');
      } else {
        const status = await aiReady();
        if (seq !== wordSeq) return;
        if (!status.configured) {
          showWordMissing('本地词典暂未收录。在助手设置中配置并选择模型后，点击可自动补齐释义。');
        } else {
          showWordStatus(`正在查询释义（${status.model}）…`);
          const res = await bridge.aiRun({ kind: 'define', taskId: genTaskId('df'), word: wordText, sentence, priority: 'high' });
          if (seq !== wordSeq) return;
          hideWordStatus();
          if (res.ok) {
            await persistDefineResult(wordText, res, sentence);
            if (seq !== wordSeq) return;
            if (res.senses?.length) {
              wordCardState.senses = res.senses;
              renderSenses(res.senses, res.base, `模型补缺 · ${res.model}`);
            }
            if (res.contextMeaning) {
              wordCardState.contextMeaning = res.contextMeaning;
              renderContextMeaning(res.contextMeaning, res.model);
            }
            if (res.notFound) showWordMissing('模型也未收录该词（可能是专有名词）。');
            maybeFillPendingMeaning();
          } else if (res.code === 'cancelled') {
            // 关闭卡片或切换后到达的响应，直接丢弃。
          } else {
            showWordMissing(aiErrorText(res));
            if (['network', 'rate-limited', 'timeout'].includes(res.code)) {
              try { await bridge.cacheSaveWord(wordText, { status: 'failed', failedAt: Date.now() }); } catch { /* 忽略 */ }
            }
          }
        }
      }
    }

    // 本句义：词典命中（或有模型词义）且有句子语境时，查缓存或提供手动触发按钮。
    if (seq !== wordSeq) return;
    if (sentence && (dictHit || wordCardState.senses.length) && $('#wc-context-section').hidden) {
      let cachedSense = null;
      try { cachedSense = await bridge.cacheLookupSense(wordText, sentence); } catch { /* 忽略 */ }
      if (seq !== wordSeq) return;
      if (cachedSense?.meaning) {
        wordCardState.contextMeaning = cachedSense.meaning;
        renderContextMeaning(cachedSense.meaning, cachedSense.model);
      } else {
        contextButton.hidden = false;
        positionWordCard();
      }
    }
    maybeFillPendingMeaning();
  }

  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || wordCard.contains(event.target)) return;
    const span = event.target.closest('#reader-body .fe-word');
    // 正在划选文字时不弹词卡，避免与收藏流程冲突。
    if (span && window.getSelection()?.isCollapsed) void showWordCard(span);
    else hideWordCard({ fade: true });
  });
  $('#reader-body').addEventListener('scroll', hideWordCard);
  $('#wc-close').addEventListener('click', hideWordCard);

  $('#wc-context-btn').addEventListener('click', async () => {
    const seq = wordSeq;
    const { word, sentence } = wordCardState;
    if (!sentence) return;
    const button = $('#wc-context-btn');
    button.disabled = true;
    let res;
    try {
      const status = await aiReady();
      if (seq !== wordSeq) return;
      if (!status.configured) { toast(AI_ERROR_TEXT.unconfigured); return; }
      showWordStatus(`正在分析本句语境（${status.model}）…`);
      res = await bridge.aiRun({ kind: 'define', taskId: genTaskId('cx'), word, sentence, priority: 'high' });
    } catch (error) {
      if (seq === wordSeq) toast(aiErrorText(error));
      return;
    } finally {
      if (seq === wordSeq) {
        button.disabled = false;
        hideWordStatus();
      }
    }
    if (seq !== wordSeq) return;
    if (res.ok && res.contextMeaning) {
      wordCardState.contextMeaning = res.contextMeaning;
      renderContextMeaning(res.contextMeaning, res.model);
      try { await bridge.cacheSaveSense(word, sentence, { meaning: res.contextMeaning, model: res.model }); } catch { /* 忽略 */ }
    } else if (res.ok && res.notFound) {
      button.hidden = false;
      toast('模型未能给出该词在本句中的意思');
    } else if (res.code !== 'cancelled') {
      button.hidden = false;
      toast(aiErrorText(res));
    }
  });

  $('#wc-collect').addEventListener('click', () => {
    const article = articlesById().get($('#reader').dataset.id);
    const wordText = wordCard.dataset.word;
    const start = Number(wordCard.dataset.start);
    hideWordCard();
    if (!article || !wordText) return;
    // 预填用户当前看到的释义（本句义优先，其次词典义第一义项），保留手动编辑。
    const prefill = wordCardState.contextMeaning ||
      (wordCardState.senses[0] ? `${wordCardState.senses[0][0]} ${wordCardState.senses[0][1]}` : '');
    openItemDialog({ mode: 'create', article, text: wordText, start, end: start + wordText.length, meaning: prefill });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !wordCard.hidden) hideWordCard();
  });

  // —— 后台词义准备：打开文档时对未收录词去重补齐，低优先级、有上限、可暂停 ——
  const prepare = { docId: null, words: [], index: 0, running: false, paused: false };
  function stopAutoPrepare() {
    prepare.docId = null;
    prepare.words = [];
    prepare.index = 0;
    prepare.paused = false;
    updatePrepareChip();
  }
  function updatePrepareChip() {
    const chip = $('#prepare-status');
    if (!prepare.docId || !prepare.words.length || prepare.index >= prepare.words.length) {
      chip.hidden = true;
      return;
    }
    chip.hidden = false;
    chip.textContent = prepare.paused
      ? `词义准备已暂停（${prepare.index}/${prepare.words.length}）· 继续`
      : `词义准备 ${prepare.index}/${prepare.words.length} · 暂停`;
  }
  function maybeStartAutoPrepare(article) {
    stopAutoPrepare();
    if (!autoDefineEnabled() || (article.kind === 'excerpt' && article.charCount > 20000)) return;
    const status = aiState.status;
    if (status && !status.configured) return;
    const seen = new Set();
    const words = [];
    for (const match of article.text.matchAll(WORD_RE)) {
      const word = match[0].toLowerCase();
      if (word.length < 2 || seen.has(word)) continue;
      seen.add(word);
      if (!lookupWord(word)) words.push(word);
    }
    if (!words.length) return;
    prepare.docId = article.id;
    prepare.words = words.slice(0, 40);
    prepare.index = 0;
    updatePrepareChip();
    void pumpAutoPrepare();
  }
  async function pumpAutoPrepare() {
    if (prepare.running || !prepare.docId) return;
    prepare.running = true;
    try {
      while (prepare.docId && prepare.index < prepare.words.length) {
        if (prepare.paused) break;
        const word = prepare.words[prepare.index];
        const docId = prepare.docId;
        let cached = null;
        try { cached = await bridge.cacheLookupWord(word); } catch { /* 忽略 */ }
        if (prepare.docId !== docId) return;
        if (!cached) {
          const status = await aiReady();
          if (!status.configured) { stopAutoPrepare(); return; }
          const res = await bridge.aiRun({ kind: 'define', taskId: genTaskId('bp'), word, priority: 'low' });
          if (prepare.docId !== docId) return;
          if (res.ok && !res.notFound) {
            try { await bridge.cacheSaveWord(word, { status: 'ok', senses: res.senses ?? [], base: res.base ?? word, source: 'model', model: res.model, updatedAt: iso() }); } catch { /* 忽略 */ }
          } else if (!res.ok && ['network', 'rate-limited', 'timeout'].includes(res.code)) {
            try { await bridge.cacheSaveWord(word, { status: 'failed', failedAt: Date.now() }); } catch { /* 忽略 */ }
          } else if (!res.ok && ['unconfigured', 'unavailable'].includes(res.code)) {
            stopAutoPrepare();
            return;
          }
        }
        prepare.index++;
        updatePrepareChip();
      }
    } finally {
      prepare.running = false;
      updatePrepareChip();
    }
  }
  $('#prepare-status').addEventListener('click', () => {
    prepare.paused = !prepare.paused;
    if (!prepare.paused) void pumpAutoPrepare();
    updatePrepareChip();
  });

  // —— 词句对话框 ——
  const dlgItem = $('#dlg-item');
  let itemDialogContext = null;
  function openItemDialog({ mode, item, article, text, start, end, meaning }) {
    itemDialogContext = { mode, item, article, text, start, end, forced: false };
    $('#dlg-item-title').textContent = mode === 'create' ? '收藏词句' : '编辑词句';
    $('#item-confirm').textContent = mode === 'create' ? '收藏' : '保存修改';
    $('#item-text').value = mode === 'create' ? text : item.text;
    const initialMeaning = item?.meaning ?? meaning ?? '';
    $('#item-meaning').value = initialMeaning;
    $('#item-translation').value = item?.translation ?? '';
    $('#item-note').value = item?.note ?? '';
    $('#item-tags').value = item?.tags?.join(' ') ?? '';
    const sentence = mode === 'create'
      ? expandSentence(article, start, end)
      : item.context.sentence;
    $('#item-sentence').value = sentence;
    const sourceArticle = mode === 'create' ? article : articlesById().get(item.context.articleId);
    $('#item-source').textContent = `来源：${sourceArticle ? `《${sourceArticle.title}》${sourceArticle.kind === 'excerpt' ? '（摘录）' : ''}` : '原文已删除（仍保留原句）'}`;
    $('#item-duplicate').hidden = true;
    $('#item-force').hidden = true;
    // 释义可能仍在查询：结果到达且用户未编辑时补填。
    pendingMeaningFill = mode === 'create' && !initialMeaning
      ? { word: String(text ?? '').trim(), initialValue: '' }
      : null;
    dlgItem.showModal();
    $('#item-text').focus();
  }

  function collectItemDraft() {
    return {
      text: $('#item-text').value.trim(),
      meaning: $('#item-meaning').value.trim(),
      translation: $('#item-translation').value.trim(),
      note: $('#item-note').value.trim(),
      tags: $('#item-tags').value.split(/[\s,，、]+/).filter(Boolean),
      context: {
        articleId: itemDialogContext.article?.id ?? itemDialogContext.item?.context.articleId,
        start: itemDialogContext.start ?? itemDialogContext.item?.context.start,
        end: itemDialogContext.end ?? itemDialogContext.item?.context.end,
        sentence: $('#item-sentence').value,
      },
    };
  }

  async function submitItem(force = false) {
    const draft = collectItemDraft();
    if (!draft.text) { toast('请填写要收藏的词句'); return false; }
    if (!draft.context.articleId) { toast('缺少来源文章'); return false; }
    const payload = { ...draft, id: itemDialogContext.mode === 'edit' ? itemDialogContext.item.id : undefined, force };
    const result = await bridge.saveItem(payload);
    if (result?.duplicate) {
      const existing = result.existing;
      const source = articlesById().get(existing.context.articleId);
      $('#item-duplicate').textContent =
        `《${source?.title ?? '原文'}》中已收藏过这条词句（${existing.text}）。可以选择「仍要收藏」保留两条记录，或取消。`;
      $('#item-duplicate').hidden = false;
      $('#item-force').hidden = false;
      return false;
    }
    state.highlight = {
      articleId: result.context.articleId, start: result.context.start, end: result.context.end,
    };
    await refresh();
    toast(itemDialogContext.mode === 'create' ? '已收藏，并加入今日复习' : '词句已更新');
    return true;
  }

  dlgItem.addEventListener('close', () => { itemDialogContext = null; pendingMeaningFill = null; });
  dlgItem.addEventListener('cancel', () => dlgItem.close('cancel'));
  $('#item-cancel').addEventListener('click', () => dlgItem.close('cancel'));
  $('#item-force').addEventListener('click', async () => {
    $('#item-force').disabled = true;
    try { if (await submitItem(true)) dlgItem.close('ok'); }
    catch (err) { toast(`保存失败：${err.message}`); }
    finally { $('#item-force').disabled = false; }
  });
  dlgItem.querySelector('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    $('#item-confirm').disabled = true;
    try { if (await submitItem(false)) dlgItem.close('ok'); }
    catch (err) { toast(`保存失败：${err.message}`); }
    finally { $('#item-confirm').disabled = false; }
  });

  // —— 录入排版 + 智能检查（文章与摘录对话框共用） ——
  // 输入立即保留原始文本；排版预览自动显示确定性整理（可逆），断行 / 断词作为建议逐条采用；
  // 智能辅助开启后输入稳定时自动检查，取消被新输入替代的检查，不逐键发请求。
  function mountTidyUi({ mountEl, textarea, onSmartToggle }) {
    const FORMAT = window.FE_FORMAT;
    const container = document.createElement('div');
    container.className = 'tidy-mount';
    const bar = document.createElement('div');
    bar.className = 'tidy-bar';
    const modeLabel = document.createElement('label');
    modeLabel.className = 'field-inline';
    modeLabel.textContent = '排版 ';
    const modeSelect = document.createElement('select');
    for (const [value, label] of [['auto', '自动整理'], ['verse', '诗句 · 引文'], ['raw', '保留原样']]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      modeSelect.append(option);
    }
    modeLabel.append(modeSelect);
    const smartCheck = document.createElement('button');
    smartCheck.type = 'button';
    smartCheck.textContent = '智能检查';
    smartCheck.title = '用当前模型检查拼写、语法与表达（需联网）';
    const smartAutoLabel = document.createElement('label');
    smartAutoLabel.className = 'check-row tidy-smart';
    const smartAuto = document.createElement('input');
    smartAuto.type = 'checkbox';
    const smartAutoText = document.createElement('span');
    smartAutoText.textContent = '智能辅助（输入稳定后自动联网检查）';
    smartAutoLabel.append(smartAuto, smartAutoText);
    bar.append(modeLabel, smartCheck, smartAutoLabel);
    const preview = document.createElement('div');
    preview.className = 'tidy-preview';
    preview.hidden = true;
    const smartArea = document.createElement('div');
    smartArea.className = 'smart-area';
    smartArea.hidden = true;
    container.append(bar, preview, smartArea);
    mountEl.append(container);

    const local = {
      pristine: '',
      adopted: false,
      mode: 'auto',
      previewTimer: 0,
      checkTimer: 0,
      check: { taskId: null, checking: false, checkedText: null, lastError: null, items: [] },
    };
    smartAuto.checked = smartAssistEnabled();

    function currentTidy() {
      return FORMAT.tidyText(textarea.value, local.mode);
    }

    function renderPreview() {
      const tidy = currentTidy();
      const differs = tidy.text !== textarea.value;
      preview.textContent = '';
      if (!differs) {
        // 已采用整理（或本来就没有差异）：保留“恢复原始输入”的撤销入口。
        if (local.adopted && local.pristine && local.pristine !== textarea.value) {
          preview.hidden = false;
          const note = document.createElement('p');
          note.className = 'tidy-ops';
          note.textContent = '已采用整理结果；原始输入已保留，可随时恢复。';
          preview.append(note);
          const actions = document.createElement('div');
          actions.className = 'tidy-actions';
          const revert = document.createElement('button');
          revert.type = 'button';
          revert.textContent = '恢复原始输入';
          revert.addEventListener('click', () => {
            if (!local.pristine) return;
            textarea.value = local.pristine;
            local.adopted = false;
            renderPreview();
          });
          actions.append(revert);
          preview.append(actions);
        } else {
          preview.hidden = true;
        }
        return;
      }
      preview.hidden = false;
      const opsRow = document.createElement('p');
      opsRow.className = 'tidy-ops';
      const opsText = tidy.ops.length
        ? `整理内容：${tidy.ops.map((op) => ({ 'newline-normalized': '统一换行', 'inline-space': '清理多余空白', 'trailing-space': '去行尾空白', 'collapse-blank': '压缩多余空行' }[op.type])).join('、')}`
        : '仅整理换行与空白';
      opsRow.textContent = opsText;
      preview.append(opsRow);
      const afterLabel = document.createElement('p');
      afterLabel.className = 'tidy-caption';
      afterLabel.textContent = '整理后预览（可逆，不会自动改动你的正文）';
      const after = document.createElement('pre');
      after.className = 'tidy-after';
      after.textContent = tidy.text;
      preview.append(afterLabel, after);
      if (tidy.suggestions.length) {
        const sugCaption = document.createElement('p');
        sugCaption.className = 'tidy-caption';
        sugCaption.textContent = `疑似断行 / 断词（${tidy.suggestions.length} 处，逐条确认，不自动拼接）`;
        const sugList = document.createElement('div');
        sugList.className = 'tidy-suggests';
        for (const suggestion of tidy.suggestions) {
          const row = document.createElement('div');
          row.className = 'tidy-suggest-row';
          const text = document.createElement('span');
          text.className = 'tidy-suggest-text';
          text.textContent = `${suggestion.type === 'hyphen' ? '断词' : '硬换行'}：${suggestion.preview.slice(0, 80)}`;
          const join = document.createElement('button');
          join.type = 'button';
          join.textContent = '合并';
          join.addEventListener('click', () => {
            textarea.value = FORMAT.applyJoins(textarea.value, [suggestion.index]);
            renderPreview();
          });
          row.append(text, join);
          sugList.append(row);
        }
        const joinAll = document.createElement('button');
        joinAll.type = 'button';
        joinAll.className = 'plain';
        joinAll.textContent = '全部合并';
        joinAll.addEventListener('click', () => {
          textarea.value = FORMAT.applyJoins(textarea.value, tidy.suggestions.map((item) => item.index));
          renderPreview();
        });
        sugList.append(joinAll);
        preview.append(sugCaption, sugList);
      }
      const actions = document.createElement('div');
      actions.className = 'tidy-actions';
      const apply = document.createElement('button');
      apply.type = 'button';
      apply.className = 'primary';
      apply.textContent = '采用整理结果';
      apply.addEventListener('click', () => {
        // 采用形成新内容版本：原始输入保留在 origText，可随时恢复。
        textarea.value = currentTidy().text;
        local.adopted = true;
        renderPreview();
      });
      const revert = document.createElement('button');
      revert.type = 'button';
      revert.textContent = '恢复原始输入';
      revert.addEventListener('click', () => {
        if (!local.pristine) return;
        textarea.value = local.pristine;
        local.adopted = false;
        renderPreview();
      });
      actions.append(apply, revert);
      preview.append(actions);
    }

    function schedulePreview() {
      clearTimeout(local.previewTimer);
      local.previewTimer = setTimeout(renderPreview, 350);
    }

    function renderSmartArea() {
      smartArea.textContent = '';
      smartArea.hidden = false;
      const note = document.createElement('p');
      note.className = 'dialog-note';
      const status = aiState.status;
      if (local.check.checking) {
        note.textContent = `正在检查（${status?.model ?? '当前模型'}）…本次检查会把当前文本发送给助手当前选择的模型。`;
      } else if (local.check.lastError) {
        note.textContent = `上次检查失败：${local.check.lastError}。排版、保存与词典不受影响。`;
      } else {
        note.textContent = '建议由模型生成，仅供对照参考；采用与否由你决定。';
      }
      smartArea.append(note);
      if (!local.check.items.length) {
        const empty = document.createElement('p');
        empty.className = 'dialog-note';
        empty.textContent = local.check.checking ? '' : '暂无待处理的检查建议。';
        smartArea.append(empty);
        return;
      }
      const stale = local.check.checkedText !== textarea.value;
      if (stale) {
        const staleNote = document.createElement('p');
        staleNote.className = 'dialog-note warn';
        staleNote.textContent = '正文在检查后已修改，以下建议基于旧版本，采用前请确认。';
        smartArea.append(staleNote);
      }
      const list = document.createElement('div');
      list.className = 'sg-list';
      for (const item of local.check.items) {
        if (item.status === 'ignored') continue;
        list.append(buildSuggestRow(item, {
          stale,
          onApply: async (rowItem) => {
            const hits = countOccurrences(textarea.value, rowItem.original);
            if (hits !== 1) { toast('该片段在正文中不唯一，请手动修改'); return; }
            textarea.value = textarea.value.replace(rowItem.original, rowItem.suggestion);
            rowItem.status = 'accepted';
            renderPreview();
            renderSmartArea();
          },
          onIgnore: (rowItem) => { rowItem.status = 'ignored'; renderSmartArea(); },
        }));
      }
      smartArea.append(list);
    }

    async function runCheck({ auto = false } = {}) {
      const text = textarea.value;
      if (!text.trim() || text.trim().length < 12) return;
      const status = await aiReady();
      if (!status.configured) {
        if (!auto) toast(AI_ERROR_TEXT.unconfigured);
        return;
      }
      // 新输入替代旧检查：取消在途请求，旧结果不展示。
      if (local.check.taskId) void bridge.aiCancel(local.check.taskId).catch(() => {});
      local.check.taskId = genTaskId('ck');
      local.check.checking = true;
      local.check.items = [];
      renderSmartArea();
      const taskId = local.check.taskId;
      const res = await bridge.aiRun({ kind: 'check', taskId, text, priority: 'normal' });
      if (local.check.taskId !== taskId) return; // 已被更新的检查替代
      local.check.checking = false;
      local.check.taskId = null;
      if (!res.ok) {
        local.check.checkedText = null;
        // 自动检查失败不打断输入：错误写在面板里；手动检查才弹提示。
        if (res.code !== 'cancelled') {
          if (auto) local.check.lastError = aiErrorText(res);
          else toast(aiErrorText(res));
        }
        renderSmartArea();
        return;
      }
      local.check.lastError = null;
      local.check.checkedText = text;
      local.check.items = res.items;
      renderSmartArea();
    }

    function scheduleAutoCheck() {
      clearTimeout(local.checkTimer);
      if (!smartAuto.checked) return;
      local.checkTimer = setTimeout(() => {
        const text = textarea.value;
        if (text.trim().length < 20 || text === local.check.checkedText) return;
        void runCheck({ auto: true });
      }, 2500);
    }

    smartCheck.addEventListener('click', () => void runCheck());
    smartAuto.addEventListener('change', async () => {
      const enable = smartAuto.checked;
      if (enable && !localStorage.getItem(SMART_KEY)) {
        // 首次开启：说明联网范围与所用模型，用户确认后记住选择。
        const status = await aiReady();
        $('#smart-consent-model').textContent = status.configured ? `${status.providerLabel || ''} ${status.model}`.trim() : '尚未配置模型';
        $('#dlg-smart-consent').showModal();
        const decided = await new Promise((resolve) => {
          const dialog = $('#dlg-smart-consent');
          const ok = () => { cleanup(); dialog.close('ok'); resolve(true); };
          const cancel = () => { cleanup(); dialog.close('cancel'); resolve(false); };
          const onDismiss = () => { cleanup(); resolve(false); };
          const cleanup = () => {
            $('#smart-consent-ok').removeEventListener('click', ok);
            $('#smart-consent-cancel').removeEventListener('click', cancel);
            dialog.removeEventListener('cancel', onDismiss);
          };
          $('#smart-consent-ok').addEventListener('click', ok);
          $('#smart-consent-cancel').addEventListener('click', cancel);
          dialog.addEventListener('cancel', onDismiss);
        });
        if (!decided) { smartAuto.checked = false; return; }
      }
      localStorage.setItem(SMART_KEY, enable ? '1' : '0');
      if (enable) scheduleAutoCheck();
      onSmartToggle?.(enable);
    });
    modeSelect.addEventListener('change', () => { local.mode = modeSelect.value; renderPreview(); });
    textarea.addEventListener('input', () => {
      if (!local.adopted) local.pristine = textarea.value;
      schedulePreview();
      scheduleAutoCheck();
    });

    return {
      reset(raw) {
        local.pristine = raw;
        local.adopted = false;
        local.check.taskId = null;
        local.check.checking = false;
        local.check.checkedText = null;
        local.check.lastError = null;
        local.check.items = [];
        smartArea.hidden = true;
        clearTimeout(local.previewTimer);
        clearTimeout(local.checkTimer);
        renderPreview();
      },
      getOrigText() {
        return local.adopted && local.pristine && local.pristine !== textarea.value ? local.pristine : null;
      },
    };
  }

  // 检查建议行（录入对话框与阅读器建议面板共用渲染）。
  function buildSuggestRow(item, { stale = false, onApply, onIgnore }) {
    const row = document.createElement('div');
    row.className = `sg-item${item.status === 'accepted' ? ' accepted' : ''}`;
    const head = document.createElement('p');
    head.className = 'sg-item-head';
    const category = document.createElement('span');
    category.className = `sg-cat sg-${item.category}`;
    category.textContent = SUGGEST_LABELS[item.category] ?? item.category;
    head.append(category);
    if (item.ambiguous) {
      const warn = document.createElement('span');
      warn.className = 'sg-ambiguous';
      warn.textContent = '多处出现，请手动修改';
      head.append(warn);
    }
    const original = document.createElement('span');
    original.className = 'sg-original';
    original.textContent = item.original;
    head.append(original);
    row.append(head);
    const suggestion = document.createElement('p');
    suggestion.className = 'sg-suggestion';
    suggestion.textContent = `→ ${item.suggestion}`;
    row.append(suggestion);
    if (item.reason) {
      const reason = document.createElement('p');
      reason.className = 'sg-reason';
      reason.textContent = item.reason;
      row.append(reason);
    }
    const actions = document.createElement('div');
    actions.className = 'sg-item-actions';
    if (item.status === 'pending' && !item.ambiguous && !stale) {
      const apply = document.createElement('button');
      apply.type = 'button';
      apply.className = 'primary';
      apply.textContent = '采用';
      apply.addEventListener('click', () => onApply(item));
      actions.append(apply);
    }
    if (item.status === 'pending') {
      const ignore = document.createElement('button');
      ignore.type = 'button';
      ignore.textContent = '忽略';
      ignore.addEventListener('click', () => onIgnore(item));
      actions.append(ignore);
    }
    if (item.status === 'accepted') {
      const done = document.createElement('span');
      done.className = 'sg-done';
      done.textContent = '已采用';
      actions.append(done);
    }
    row.append(actions);
    return row;
  }

  // —— 文章对话框（新建 / 编辑） ——
  const dlgArticle = $('#dlg-article');
  let articleDialogMode = { mode: 'create' };
  const articleTidy = mountTidyUi({ mountEl: $('#article-tidy-mount'), textarea: $('#article-text') });
  function openArticleDialog(article = null) {
    articleDialogMode = { mode: article ? 'edit' : 'create', article };
    $('#dlg-article-title').textContent = article ? (article.kind === 'excerpt' ? '编辑摘录' : '编辑文章') : '粘贴文章';
    $('#article-confirm').textContent = article ? '保存修改' : '保存文章';
    $('#article-title').value = article?.title ?? '';
    $('#article-tags').value = article?.tags?.join(' ') ?? '';
    $('#article-author').value = article?.author ?? '';
    $('#article-source').value = article?.source ?? '';
    $('#article-link').value = article?.link ?? '';
    $('#article-text').value = article?.text ?? '';
    articleTidy.reset(article?.text ?? '');
    $('#article-file-hint').hidden = true;
    dlgArticle.showModal();
    $('#article-title').focus();
  }
  $('#btn-new-article').addEventListener('click', () => openArticleDialog());
  $('#empty-new-article').addEventListener('click', () => openArticleDialog());
  $('#btn-edit-article').addEventListener('click', () => {
    const article = currentArticle();
    if (!article) return;
    if (article.kind === 'excerpt') openExcerptDialog(article);
    else openArticleDialog(article);
  });
  $('#article-text').addEventListener('input', () => {
    const length = $('#article-text').value.length;
    $('#article-file-hint').hidden = true;
    if (length > 400000) toast('正文超过 40 万字符上限，超出部分会被截断');
  });

  dlgArticle.addEventListener('cancel', () => dlgArticle.close('cancel'));
  $('#article-cancel').addEventListener('click', () => dlgArticle.close('cancel'));
  dlgArticle.querySelector('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = $('#article-text').value;
    if (!text.trim()) { toast('正文不能为空'); return; }
    const payload = {
      kind: 'article',
      title: $('#article-title').value.trim(),
      tags: $('#article-tags').value.split(/[\s,，、]+/).filter(Boolean),
      text,
      origText: articleTidy.getOrigText() ?? articleDialogMode.article?.origText ?? null,
      author: $('#article-author').value.trim(),
      source: $('#article-source').value.trim(),
      link: $('#article-link').value.trim(),
      id: articleDialogMode.article?.id,
    };
    $('#article-confirm').disabled = true;
    try {
      const saved = await bridge.saveArticle(payload);
      await refresh();
      state.selectedId = saved.id;
      state.highlight = null;
      renderReader(saved, null);
      renderArticleList();
      if (articleDialogMode.mode === 'edit') await flushProgress();
      dlgArticle.close('ok');
      toast(articleDialogMode.mode === 'edit' ? '文章已更新' : '文章已保存，开始阅读吧');
      setView('read');
    } catch (err) {
      toast(`保存失败：${err.message}`);
    } finally {
      $('#article-confirm').disabled = false;
    }
  });

  // 本地 TXT / Markdown 导入：选择文件后读入对话框，用户确认后才落盘。
  $('#btn-pick-file').addEventListener('click', async () => {
    try {
      const picked = await bridge.pickTextFile();
      if (picked?.canceled) return;
      openArticleDialog(null);
      $('#article-title').value = picked.name;
      $('#article-text').value = picked.text;
      articleTidy.reset(picked.text);
      $('#article-file-hint').textContent =
        `已读取本地文件（${picked.encoding} 编码，${picked.chars} 字符）。确认无误后点击「保存文章」。`;
      $('#article-file-hint').hidden = false;
    } catch (err) {
      toast(err.message);
    }
  });

  // —— 好句好段：独立摘录 ——
  const dlgExcerpt = $('#dlg-excerpt');
  let excerptDialogMode = { mode: 'create', excerpt: null, sourceRef: null };
  const excerptTidy = mountTidyUi({ mountEl: $('#excerpt-tidy-mount'), textarea: $('#excerpt-text') });
  function openExcerptDialog(excerpt = null, preset = null) {
    excerptDialogMode = { mode: excerpt ? 'edit' : 'create', excerpt, sourceRef: preset?.sourceRef ?? excerpt?.sourceRef ?? null };
    $('#dlg-excerpt-title').textContent = excerpt ? '编辑摘录' : '录入摘录';
    $('#excerpt-confirm').textContent = excerpt ? '保存修改' : '保存摘录';
    $('#excerpt-text').value = excerpt?.text ?? preset?.text ?? '';
    $('#excerpt-title').value = excerpt?.title ?? '';
    $('#excerpt-author').value = excerpt?.author ?? '';
    $('#excerpt-source').value = excerpt?.source ?? '';
    $('#excerpt-link').value = excerpt?.link ?? '';
    $('#excerpt-tags').value = excerpt?.tags?.join(' ') ?? '';
    excerptTidy.reset($('#excerpt-text').value);
    const note = $('#excerpt-origin-note');
    if (preset?.sourceRef) {
      const source = articlesById().get(preset.sourceRef.articleId);
      note.textContent = source ? `将保存从《${source.title}》划选的摘录，并记录原文位置。` : '将保存一条划选摘录（原文引用会保留）。';
      note.hidden = false;
    } else if (excerpt?.sourceRef) {
      const source = articlesById().get(excerpt.sourceRef.articleId);
      note.textContent = source ? `摘自《${source.title}》` : '原文已删除（本摘录仍完整保留）';
      note.hidden = false;
    } else note.hidden = true;
    dlgExcerpt.showModal();
    $('#excerpt-text').focus();
  }
  $('#btn-new-excerpt').addEventListener('click', () => openExcerptDialog());
  $('#empty-new-excerpt').addEventListener('click', () => openExcerptDialog());
  dlgExcerpt.addEventListener('cancel', () => dlgExcerpt.close('cancel'));
  $('#excerpt-cancel').addEventListener('click', () => dlgExcerpt.close('cancel'));
  dlgExcerpt.querySelector('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = $('#excerpt-text').value;
    if (!text.trim()) { toast('摘录正文不能为空'); return; }
    const payload = {
      kind: 'excerpt',
      title: $('#excerpt-title').value.trim(),
      tags: $('#excerpt-tags').value.split(/[\s,，、]+/).filter(Boolean),
      text,
      origText: excerptTidy.getOrigText() ?? excerptDialogMode.excerpt?.origText ?? null,
      author: $('#excerpt-author').value.trim(),
      source: $('#excerpt-source').value.trim(),
      link: $('#excerpt-link').value.trim(),
      sourceRef: excerptDialogMode.sourceRef,
      id: excerptDialogMode.excerpt?.id,
    };
    $('#excerpt-confirm').disabled = true;
    try {
      const saved = await bridge.saveArticle(payload);
      await refresh();
      dlgExcerpt.close('ok');
      toast(excerptDialogMode.mode === 'edit' ? '摘录已更新' : '摘录已保存');
      renderExcerptList();
      if (state.view !== 'excerpts') setView('excerpts');
    } catch (err) {
      toast(`保存失败：${err.message}`);
    } finally {
      $('#excerpt-confirm').disabled = false;
    }
  });

  function renderExcerptList() {
    const query = state.excerptSearch.trim().toLowerCase();
    const live = liveExcerpts()
      .filter((a) => !query || [a.text, a.title, a.author, a.source, a.tags.join(' ')]
        .some((field) => field && field.toLowerCase().includes(query)));
    const list = $('#excerpt-list');
    list.textContent = '';
    for (const excerpt of live) {
      const card = document.createElement('article');
      card.className = 'excerpt-card';
      card.dataset.id = excerpt.id;
      const quote = document.createElement('p');
      quote.className = 'ex-quote';
      quote.textContent = excerpt.text;
      card.append(quote);
      if (excerpt.title) {
        const title = document.createElement('p');
        title.className = 'ex-title';
        title.textContent = excerpt.title;
        card.append(title);
      }
      const meta = document.createElement('p');
      meta.className = 'ex-meta';
      const bits = [];
      if (excerpt.author) bits.push(excerpt.author);
      if (excerpt.source) bits.push(`《${excerpt.source}》`);
      bits.push(fmtDate(excerpt.updatedAt));
      meta.textContent = bits.join(' · ');
      card.append(meta);
      if (excerpt.tags.length) {
        const tags = document.createElement('div');
        tags.className = 'v-tags';
        for (const tag of excerpt.tags.slice(0, 6)) {
          const chip = document.createElement('span');
          chip.className = 'chip';
          chip.textContent = tag;
          tags.append(chip);
        }
        card.append(tags);
      }
      const actions = document.createElement('div');
      actions.className = 'v-actions';
      const read = document.createElement('button');
      read.type = 'button';
      read.className = 'primary';
      read.textContent = '阅读';
      read.addEventListener('click', () => {
        setView('read');
        void openArticle(excerpt.id);
      });
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.textContent = '编辑';
      edit.addEventListener('click', () => openExcerptDialog(excerpt));
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.textContent = '复制';
      copy.addEventListener('click', () => void copyText(excerpt.text, copy));
      const note = document.createElement('button');
      note.type = 'button';
      note.textContent = '✎ 存为随心记';
      note.addEventListener('click', () => void saveExcerptToQuickNotes(excerpt, note));
      const task = document.createElement('button');
      task.type = 'button';
      task.textContent = '＋ 复习任务';
      task.addEventListener('click', () => openTaskDialog(`复习摘录：${excerpt.title || excerpt.text.slice(0, 30)}`));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'danger';
      remove.textContent = '删除';
      remove.addEventListener('click', () => void deleteArticleFlow(excerpt));
      actions.append(read, edit, copy, note, task, remove);
      card.append(actions);
      list.append(card);
    }
    $('#excerpt-empty').hidden = liveExcerpts().length > 0;
    $('#excerpt-nomatch').hidden = !(live.length === 0 && !$('#excerpt-empty').hidden);
  }
  $('#excerpt-search').addEventListener('input', (event) => {
    state.excerptSearch = event.target.value;
    renderExcerptList();
  });
  $('#excerpt-search').addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.target.value = ''; state.excerptSearch = ''; renderExcerptList(); }
  });

  async function copyText(text, button) {
    button.disabled = true;
    try {
      await bridge.copyText(text);
      toast('已复制到剪贴板');
    } catch (err) {
      toast(`复制失败：${err.message}`);
    } finally {
      button.disabled = false;
    }
  }

  async function saveExcerptToQuickNotes(excerpt, button) {
    button.disabled = true;
    try {
      const source = excerpt.sourceRef ? articlesById().get(excerpt.sourceRef.articleId) : null;
      const lines = [excerpt.text];
      if (excerpt.author || excerpt.source) lines.push(`—— ${[excerpt.author, excerpt.source].filter(Boolean).join('，')}`);
      if (excerpt.sourceRef && source) lines.push(`摘自《${source.title}》`);
      lines.push(`来源：英语 · 好句好段`);
      const result = await bridge.saveNoteToQuickNotes({
        title: excerpt.title || excerpt.text.slice(0, 200),
        body: lines.join('\n'),
        tags: ['摘录', ...excerpt.tags],
        link: { moduleId: 'english', route: '/excerpts', label: `好句好段 · ${(excerpt.title || excerpt.text).slice(0, 40)}` },
      });
      toast(`已保存到随心记：《${result.title}》`);
    } catch (err) {
      toast(`保存到随心记失败：${err.message}`);
    } finally {
      button.disabled = false;
    }
  }

  // —— 全文翻译 ——
  // runningJob 是当前翻译任务快照（id、文档、正文版本、目标语言与结果记录）：
  // 循环期间只读快照，不读可能被界面修改的 tr.lang；迟到响应按任务身份丢弃，不串写。
  const tr = { docId: null, lang: 'zh-CN', record: null, paras: [], running: false, runningJob: null, cancelRequested: false, currentTaskId: null, mode: 'side' };
  async function paraHash(text) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.trim()));
    return `sha256:${[...new Uint8Array(digest)].slice(0, 12).map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  }
  async function buildParas(text) {
    const lines = text.split('\n').filter((line) => line.trim());
    return Promise.all(lines.map(async (line) => ({ id: await paraHash(line), text: line })));
  }
  function translationRecordState(record, paras) {
    const done = paras.filter((para) => record?.paras?.[para.id]).length;
    const failed = paras.filter((para) => record?.failed?.includes(para.id)).length;
    return { done, failed, total: paras.length };
  }
  function translationSourceLabel(record) {
    if (!record) return '';
    const paras = Object.values(record.paras ?? {});
    const labels = [...new Set(paras.filter((para) => para.model)
      .map((para) => `${para.providerLabel || ''} ${para.model}`.trim()))];
    const hasLegacy = paras.some((para) => para.source === 'model' && !para.model);
    if (labels.length) {
      return `${labels.length > 1 ? '多模型译文 · ' : ''}${labels.join(' / ')}${hasLegacy ? ' · 部分旧译文未记录分段来源' : ''}`;
    }
    return record.model ? `${record.providerLabel || ''} ${record.model}（旧版整体记录）`.trim() : '';
  }
  function renderTranslatePanel() {
    const article = currentArticle();
    if (!article || tr.docId !== article.id) return;
    const record = tr.record;
    const { done, failed, total } = translationRecordState(record, tr.paras);
    const stale = record && record.docHash && record.docHash !== article.contentHash;
    $('#tr-progress').textContent = tr.running
      ? `翻译中 ${done}/${total} 段`
      : total === 0 ? '正文为空'
        : done === total ? `已完成 ${total}/${total} 段`
          : `已翻译 ${done}/${total} 段${failed ? ` · 失败 ${failed}` : ''}`;
    $('#tr-model').textContent = translationSourceLabel(record);
    const start = $('#tr-start');
    start.disabled = tr.running;
    start.textContent = !record || done === 0 ? '开始翻译' : '继续翻译';
    // 翻译期间禁用语言选择：切换语言意味着另一条独立的译文记录，不允许混入进行中的任务。
    $('#tr-lang').disabled = tr.running;
    $('#tr-retry').hidden = tr.running || failed === 0;
    $('#tr-cancel').hidden = !tr.running;
    $('#tr-mode').hidden = !record || done === 0;
    const note = $('#tr-note');
    if (stale && !tr.running) {
      note.textContent = '原文在翻译后修改过：未变段落保留原译文，其余段落按当前正文翻译。';
      note.hidden = false;
    } else if (record && failed > 0 && !tr.running) {
      note.textContent = '有失败段落（网络 / 超时等）。已完成的段落已保存，可只重试失败段。';
      note.hidden = false;
    } else if (tr.running) {
      note.textContent = '逐段翻译并保存，可随时取消；已完成的段落不会丢失。';
      note.hidden = false;
    } else note.hidden = true;
    const body = $('#tr-body');
    body.textContent = '';
    for (const para of tr.paras) {
      const translated = record?.paras?.[para.id];
      const row = document.createElement('div');
      row.className = `tr-row${translated ? '' : ' pending'}`;
      if (tr.mode === 'side') {
        const orig = document.createElement('p');
        orig.className = 'tr-orig';
        orig.textContent = para.text;
        row.append(orig);
      }
      const trans = document.createElement('div');
      trans.className = 'tr-trans';
      if (translated) {
        const text = document.createElement('p');
        text.className = `tr-text${translated.source === 'user' ? ' user' : ''}`;
        text.textContent = translated.text;
        trans.append(text);
        const rowActions = document.createElement('div');
        rowActions.className = 'tr-row-actions';
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.textContent = '✎ 修改';
        edit.addEventListener('click', () => editTranslationRow(para, row));
        const regen = document.createElement('button');
        regen.type = 'button';
        regen.textContent = '↻ 重新生成';
        regen.title = translated.source === 'user' ? '保留你的修改，先生成候选再决定是否采用' : '重新生成该段译文';
        regen.addEventListener('click', () => void regenerateTranslationRow(para));
        const sourceTag = document.createElement('span');
        sourceTag.className = 'tr-source-tag';
        sourceTag.textContent = translated.source === 'user' ? '你的修订'
          : translated.model ? `模型译文 · ${`${translated.providerLabel || ''} ${translated.model}`.trim()}`
            : '模型译文 · 旧版未记录分段来源';
        rowActions.append(sourceTag, edit, regen);
        trans.append(rowActions);
      } else if (record?.failed?.includes(para.id)) {
        const failedNote = document.createElement('p');
        failedNote.className = 'tr-failed';
        failedNote.textContent = '（该段翻译失败，可重试）';
        trans.append(failedNote);
      } else {
        const pending = document.createElement('p');
        pending.className = 'tr-pending';
        pending.textContent = '（未翻译）';
        trans.append(pending);
      }
      row.append(trans);
      body.append(row);
    }
  }
  function editTranslationRow(para, row) {
    const translated = tr.record?.paras?.[para.id];
    if (!translated || tr.running) return;
    const trans = row.querySelector('.tr-trans');
    trans.textContent = '';
    const editor = document.createElement('textarea');
    editor.className = 'tr-editor';
    editor.rows = 2;
    editor.value = translated.text;
    const actions = document.createElement('div');
    actions.className = 'tr-row-actions';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'primary';
    save.textContent = '保存修订';
    save.addEventListener('click', async () => {
      tr.record.paras[para.id] = { ...translated, text: editor.value.trim() || translated.text, source: 'user', updatedAt: iso() };
      try { await bridge.saveTranslation(tr.record); } catch (err) { toast(`译文保存失败：${err.message}`); }
      renderTranslatePanel();
    });
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = '取消';
    cancel.addEventListener('click', () => renderTranslatePanel());
    actions.append(save, cancel);
    trans.append(editor, actions);
    editor.focus();
  }
  async function regenerateTranslationRow(para) {
    if (tr.running) return;
    const article = currentArticle();
    if (!article) return;
    const targetLang = tr.lang;
    const status = await aiReady({ fresh: true });
    if (tr.running || currentArticle()?.id !== article.id || tr.lang !== targetLang) return;
    if (!status.configured) { toast(AI_ERROR_TEXT.unconfigured); return; }
    const existing = tr.record?.paras?.[para.id];
    // 任务身份与目标语言快照：响应回来时语言或文档已变则丢弃，不写入别的语言记录。
    const res = await bridge.aiRun({ kind: 'translate', taskId: genTaskId('tr'), text: para.text, targetLang,
      priority: 'normal', expectedConnectionId: status.connectionId ?? undefined });
    if (tr.docId !== article.id || !tr.record || tr.record.targetLang !== targetLang || tr.running) return;
    if (!res.ok) {
      if (res.code === 'connection-changed') invalidateAiStatus();
      toast(aiErrorText(res)); return;
    }
    if (existing?.source === 'user') {
      // 用户手改过的段落：新结果先作为候选展示，不直接覆盖。
      const yes = await askConfirm({
        title: '采用新生成的译文？',
        message: `新译文：${res.translation.slice(0, 120)}${res.translation.length > 120 ? '…' : ''}\n你当前的手写修订会被替换。`,
        option: null,
      });
      if (yes === null) return;
    }
    if (tr.docId !== article.id || !tr.record || tr.record.targetLang !== targetLang) return;
    tr.record.paras[para.id] = { text: res.translation, source: 'model', updatedAt: iso(),
      model: res.model, providerLabel: res.providerLabel, connectionId: status.connectionId };
    tr.record.model = res.model;
    tr.record.providerLabel = res.providerLabel;
    try { await bridge.saveTranslation(tr.record); } catch (err) { toast(`译文保存失败：${err.message}`); }
    renderTranslatePanel();
  }
  async function openTranslatePanel() {
    const article = currentArticle();
    if (!article) return;
    $('#translate-panel').hidden = false;
    $('#suggest-panel').hidden = true;
    tr.docId = article.id;
    tr.lang = $('#tr-lang').value;
    tr.paras = await buildParas(article.text);
    tr.record = await bridge.getTranslation(article.id, tr.lang);
    renderTranslatePanel();
  }
  $('#btn-translate').addEventListener('click', () => void openTranslatePanel());
  $('#tr-lang').addEventListener('change', async () => {
    const article = currentArticle();
    if (!article || tr.docId !== article.id) return;
    // 翻译进行中不允许切换语言（选择框已禁用，此处兜底防止程序化修改触发）。
    if (tr.running || tr.runningJob) { $('#tr-lang').value = tr.lang; return; }
    tr.lang = $('#tr-lang').value;
    tr.record = await bridge.getTranslation(article.id, tr.lang);
    renderTranslatePanel();
  });
  $('#tr-close').addEventListener('click', () => { $('#translate-panel').hidden = true; });
  $('#tr-mode').addEventListener('click', () => {
    tr.mode = tr.mode === 'side' ? 'trans' : 'side';
    $('#tr-mode').textContent = tr.mode === 'side' ? '对照' : '仅译文';
    renderTranslatePanel();
  });
  $('#tr-cancel').addEventListener('click', () => {
    tr.cancelRequested = true;
    if (tr.currentTaskId) void bridge.aiCancel(tr.currentTaskId).catch(() => {});
  });
  $('#tr-start').addEventListener('click', () => void runTranslation({}));
  $('#tr-retry').addEventListener('click', () => void runTranslation({ onlyFailed: true }));

  async function runTranslation({ onlyFailed = false } = {}) {
    const article = currentArticle();
    if (!article || tr.running) return;
    // 新建或继续任务时重取当前连接，进行中的 job 仍保持自己的快照。
    const status = await aiReady({ fresh: true });
    if (tr.running || currentArticle()?.id !== article.id || currentArticle()?.contentHash !== article.contentHash) return;
    if (!status.configured) { toast(AI_ERROR_TEXT.unconfigured); return; }
    if (tr.docId !== article.id || tr.lang !== $('#tr-lang').value) {
      tr.docId = article.id;
      tr.lang = $('#tr-lang').value;
      tr.paras = await buildParas(article.text);
      tr.record = await bridge.getTranslation(article.id, tr.lang);
    }
    // 不可变任务快照：绑定任务 ID、文档、正文版本、目标语言、连接与结果记录。
    // 循环期间只读快照（绝不读 tr.lang），语言切换 / 文档切换 / 再次启动都会使旧任务失效；
    // 助手连接被切换时由主进程按 expectedConnectionId 明确中止剩余段落，不静默换供应商。
    const job = {
      id: (tr.runningJob?.id ?? 0) + 1,
      docId: article.id,
      contentHash: article.contentHash,
      targetLang: tr.lang,
      connectionId: status.connectionId ?? null,
      paras: tr.paras,
      startRecord: tr.record,
    };
    const jobActive = () => tr.runningJob === job && tr.docId === job.docId;
    tr.runningJob = job;
    tr.running = true;
    tr.cancelRequested = false;
    renderTranslatePanel();
    try {
      const record = JSON.parse(JSON.stringify(job.startRecord ?? {
        docId: job.docId, targetLang: job.targetLang, sourceLang: 'auto',
        docHash: job.contentHash, model: '', providerLabel: '', promptVersion: 1,
        status: 'partial', paras: {}, failed: [], createdAt: iso(), updatedAt: iso(),
      }));
      record.docId = job.docId;
      record.targetLang = job.targetLang;
      record.docHash = job.contentHash;
      const todo = job.paras.filter((para) => onlyFailed
        ? record.failed.includes(para.id)
        : !record.paras[para.id]);
      for (const para of todo) {
        if (tr.cancelRequested || !jobActive()) break;
        tr.currentTaskId = genTaskId('tr');
        const res = await bridge.aiRun({ kind: 'translate', taskId: tr.currentTaskId, text: para.text, targetLang: job.targetLang, priority: 'normal', expectedConnectionId: job.connectionId ?? undefined });
        tr.currentTaskId = null;
        // 迟到响应检查：任务已被取消、替换，或切换了文档 / 语言 → 一律丢弃，不写进别的记录。
        if (!jobActive() || tr.lang !== job.targetLang) break;
        if (res.ok) {
          record.paras[para.id] = { text: res.translation, source: 'model', updatedAt: iso(),
            model: res.model, providerLabel: res.providerLabel, connectionId: job.connectionId };
          record.failed = record.failed.filter((id) => id !== para.id);
          record.model = res.model;
          record.providerLabel = res.providerLabel;
          record.promptVersion = res.promptVersion;
        } else if (res.code === 'cancelled') {
          break;
        } else if (res.code === 'connection-changed') {
          // 助手连接中途切换：停止剩余段落并明确提示；已完成段与记录标识保持原连接。
          invalidateAiStatus();
          toast(res.error);
          break;
        } else if (['unconfigured', 'unavailable', 'invalid'].includes(res.code)) {
          toast(aiErrorText(res));
          break;
        } else {
          record.failed = [...new Set([...record.failed, para.id])];
        }
        record.status = job.paras.every((p) => record.paras[p.id]) ? 'complete' : 'partial';
        record.updatedAt = iso();
        try {
          await bridge.saveTranslation(record);
          if (jobActive()) tr.record = JSON.parse(JSON.stringify(record));
        } catch (err) {
          toast(`译文保存失败：${err.message}`);
        }
        if (jobActive()) renderTranslatePanel();
      }
      // 清理不属于当前正文的段落条目：多次编辑后旧译文不残留（未变段已在前面的复用中保留）。
      const keepIds = new Set(job.paras.map((para) => para.id));
      record.paras = Object.fromEntries(Object.entries(record.paras).filter(([id]) => keepIds.has(id)));
      record.failed = record.failed.filter((id) => keepIds.has(id));
      // 最终状态按任务视角计算：任务被替换 / 取消时保留已保存的部分进度，不标成完成。
      record.status = job.paras.every((p) => record.paras[p.id]) && !tr.cancelRequested && jobActive()
        ? 'complete' : 'partial';
      record.updatedAt = iso();
      try {
        await bridge.saveTranslation(record);
        if (jobActive()) tr.record = JSON.parse(JSON.stringify(record));
      } catch { /* 已尽力保存 */ }
    } finally {
      if (tr.runningJob === job) {
        tr.running = false;
        tr.runningJob = null;
        tr.currentTaskId = null;
      }
      renderTranslatePanel();
    }
  }

  // —— 检查建议面板（阅读器） ——
  const suggestState = { docId: null, record: null, checking: false };
  async function openSuggestPanel() {
    const article = currentArticle();
    if (!article) return;
    $('#suggest-panel').hidden = false;
    $('#translate-panel').hidden = true;
    suggestState.docId = article.id;
    const record = await bridge.getSuggests(article.id);
    if (suggestState.docId !== article.id) return;
    suggestState.record = record;
    if (record && record.docHash === article.contentHash) renderSuggestPanel();
    else void runSuggestCheck(article);
  }
  async function runSuggestCheck(article) {
    if (suggestState.checking) return;
    const status = await aiReady();
    if (!status.configured) {
      $('#sg-note').textContent = AI_ERROR_TEXT.unconfigured;
      $('#sg-note').hidden = false;
      return;
    }
    suggestState.checking = true;
    $('#sg-note').textContent = `正在检查（${status.model}）…会把当前正文发送给助手当前选择的模型。`;
    $('#sg-note').hidden = false;
    $('#sg-list').textContent = '';
    const res = await bridge.aiRun({ kind: 'check', taskId: genTaskId('ck'), text: article.text, priority: 'normal' });
    suggestState.checking = false;
    if (suggestState.docId !== article.id) return;
    if (!res.ok) {
      $('#sg-note').textContent = aiErrorText(res);
      return;
    }
    try {
      suggestState.record = await bridge.saveSuggests({
        docId: article.id, docHash: article.contentHash, model: res.model,
        createdAt: iso(), items: res.items,
      });
    } catch (err) {
      toast(`建议保存失败：${err.message}`);
      return;
    }
    renderSuggestPanel();
  }
  function renderSuggestPanel() {
    const article = currentArticle();
    const record = suggestState.record;
    if (!article || !record || suggestState.docId !== article.id) return;
    $('#sg-model').textContent = record.model || '';
    const stale = record.docHash !== article.contentHash;
    const pending = record.items.filter((item) => item.status === 'pending');
    $('#sg-note').textContent = stale
      ? '正文已修改：以下建议基于旧版本，采用前请重新检查。'
      : pending.length ? `共 ${record.items.length} 条建议；语言类（拼写 / 语法）可批量采用并撤销。` : '没有待处理的建议。';
    $('#sg-note').hidden = false;
    $('#sg-recheck').disabled = suggestState.checking;
    $('#sg-batch').hidden = stale || !pending.some((item) => ['spelling', 'grammar'].includes(item.category) && !item.ambiguous);
    $('#sg-undo').hidden = !record.preApplyText;
    const list = $('#sg-list');
    list.textContent = '';
    for (const item of record.items) {
      if (item.status === 'ignored') continue;
      list.append(buildSuggestRow(item, {
        stale,
        onApply: (rowItem) => void applySuggestItem(rowItem),
        onIgnore: async (rowItem) => {
          await bridge.setSuggestStatuses(article.id, { [rowItem.id]: 'ignored' });
          suggestState.record = await bridge.getSuggests(article.id);
          renderSuggestPanel();
        },
      }));
    }
  }
  async function saveArticleText(article, text) {
    const saved = await bridge.saveArticle({
      id: article.id, kind: article.kind, title: article.title, tags: article.tags,
      text, origText: article.origText, author: article.author, source: article.source,
      link: article.link, sourceRef: article.sourceRef,
    });
    await refresh();
    return saved;
  }
  async function applySuggestItem(item) {
    const article = currentArticle();
    if (!article) return;
    const record = suggestState.record;
    if (!record || record.docHash !== article.contentHash) { toast('正文已修改，请重新检查后再采用'); return; }
    // 代码验证唯一可定位，不按模型偏移直接替换。
    if (countOccurrences(article.text, item.original) !== 1) { toast('该片段在正文中不唯一，请手动修改'); return; }
    try {
      await saveArticleText(article, article.text.replace(item.original, item.suggestion));
      await bridge.setSuggestStatuses(article.id, { [item.id]: 'accepted' });
      suggestState.record = await bridge.getSuggests(article.id);
      toast('已采用该建议并更新正文');
      renderSuggestPanel();
    } catch (err) {
      toast(`采用失败：${err.message}`);
    }
  }
  $('#btn-suggest').addEventListener('click', () => void openSuggestPanel());
  $('#sg-close').addEventListener('click', () => { $('#suggest-panel').hidden = true; });
  $('#sg-recheck').addEventListener('click', () => {
    const article = currentArticle();
    if (article) void runSuggestCheck(article);
  });
  $('#sg-batch').addEventListener('click', () => void applySuggestBatch());
  async function applySuggestBatch() {
    const article = currentArticle();
    const record = suggestState.record;
    if (!article || !record || record.docHash !== article.contentHash) { toast('正文已修改，请重新检查'); return; }
    const pending = record.items.filter((item) => item.status === 'pending' &&
      ['spelling', 'grammar'].includes(item.category) && !item.ambiguous);
    if (!pending.length) { toast('没有可批量采用的语言类建议'); return; }
    let text = article.text;
    const applied = [];
    for (const item of pending) {
      if (countOccurrences(text, item.original) === 1) {
        text = text.replace(item.original, item.suggestion);
        applied.push(item.id);
      }
    }
    if (!applied.length) { toast('建议片段已无法唯一定位，请重新检查'); return; }
    try {
      const preApply = article.text;
      await saveArticleText(article, text);
      await bridge.setSuggestPreApply(article.id, preApply, applied);
      suggestState.record = await bridge.getSuggests(article.id);
      toast(`已采用 ${applied.length} 条语言类建议，可撤销`);
      renderSuggestPanel();
    } catch (err) {
      toast(`批量采用失败：${err.message}`);
    }
  }
  $('#sg-undo').addEventListener('click', () => void undoSuggestBatch());
  async function undoSuggestBatch() {
    const article = currentArticle();
    const record = suggestState.record;
    if (!article || !record?.preApplyText) return;
    try {
      await saveArticleText(article, record.preApplyText);
      const statuses = {};
      for (const item of record.items) if (item.status === 'accepted') statuses[item.id] = 'pending';
      await bridge.setSuggestStatuses(article.id, statuses);
      await bridge.setSuggestPreApply(article.id, null, []);
      suggestState.record = await bridge.getSuggests(article.id);
      toast('已撤销本次批量采用，正文恢复');
      renderSuggestPanel();
    } catch (err) {
      toast(`撤销失败：${err.message}`);
    }
  }

  // —— 删除文章（文章与摘录共用；明确处理词句来源） ——
  const dlgConfirm = $('#dlg-confirm');
  let confirmResolver = null;
  function askConfirm({ title, message, option }) {
    $('#dlg-confirm-title').textContent = title;
    $('#confirm-message').textContent = message;
    const row = $('#confirm-option-row');
    if (option) {
      row.hidden = false;
      $('#confirm-option-text').textContent = option;
      $('#confirm-option').checked = true;
    } else row.hidden = true;
    dlgConfirm.showModal();
    return new Promise((resolve) => { confirmResolver = resolve; });
  }
  $('#confirm-ok').addEventListener('click', () => {
    const withOption = !$('#confirm-option-row').hidden && $('#confirm-option').checked;
    confirmResolver?.(withOption);
    confirmResolver = null;
    dlgConfirm.close('ok');
  });
  $('#confirm-cancel').addEventListener('click', () => {
    confirmResolver?.(null);
    confirmResolver = null;
    dlgConfirm.close('cancel');
  });
  dlgConfirm.addEventListener('cancel', () => {
    confirmResolver?.(null);
    confirmResolver = null;
  });

  async function deleteArticleFlow(article) {
    if (!article) return;
    const related = state.items.filter((item) => !item.deletedAt && item.context.articleId === article.id).length;
    const noun = article.kind === 'excerpt' ? '摘录' : '文章';
    const withItems = await askConfirm({
      title: `删除《${article.title}》`,
      message: related > 0
        ? `这份${noun}会先移入回收站。它关联了 ${related} 条词句，删除后这些词句将保留但显示“原文已删除”，无法再跳回原文。`
        : `这份${noun}会先移入回收站，可随时恢复。`,
      option: related > 0 ? `同时把关联的 ${related} 条词句移入回收站` : null,
    });
    if (withItems === null) return;
    await bridge.deleteArticle(article.id, { withItems });
    if (state.selectedId === article.id) {
      state.selectedId = null;
      $('#reader').hidden = true;
      $('#reader-placeholder').hidden = false;
    }
    await refresh();
    toast('已移入回收站');
  }
  $('#btn-delete-article').addEventListener('click', () => void deleteArticleFlow(currentArticle()));

  // —— 词句本 ——
  function renderVocab() {
    const query = state.vocabSearch.trim().toLowerCase();
    const live = state.items.filter((item) => !item.deletedAt)
      .filter((item) => !query ||
        [item.text, item.meaning, item.translation, item.note, item.context.sentence]
          .some((field) => field && field.toLowerCase().includes(query)))
      .filter((item) => state.vocabTag === 'all' || item.tags.includes(state.vocabTag))
      .filter((item) => state.vocabSource === 'all' || item.context.articleId === state.vocabSource);
    const list = $('#vocab-list');
    list.textContent = '';
    for (const item of live) {
      const card = document.createElement('article');
      card.className = 'vocab-card';
      card.dataset.id = item.id;
      const text = document.createElement('p');
      text.className = 'v-text';
      text.textContent = item.text;
      card.append(text);
      if (item.meaning) {
        const row = document.createElement('p');
        row.className = 'v-meaning';
        row.innerHTML = '<span class="v-label">释义</span>';
        row.append(item.meaning);
        card.append(row);
      }
      if (item.translation) {
        const row = document.createElement('p');
        row.className = 'v-meaning';
        row.innerHTML = '<span class="v-label">译文 / 理解</span>';
        row.append(item.translation);
        card.append(row);
      }
      if (item.note) {
        const row = document.createElement('p');
        row.className = 'v-note';
        row.textContent = item.note;
        card.append(row);
      }
      if (item.context.sentence) {
        const quote = document.createElement('p');
        quote.className = 'v-sentence';
        quote.textContent = `“…${item.context.sentence}…”`;
        card.append(quote);
      }
      if (item.tags.length) {
        const tags = document.createElement('div');
        tags.className = 'v-tags';
        for (const tag of item.tags) {
          const chip = document.createElement('span');
          chip.className = 'chip';
          chip.textContent = tag;
          tags.append(chip);
        }
        card.append(tags);
      }
      const meta = document.createElement('div');
      meta.className = 'v-meta';
      const due = document.createElement('span');
      due.className = `due${item.review.due <= state.today ? ' hot' : ''}`;
      due.textContent = `下次复习：${dueLabel(item.review.due)} · 第 ${item.review.box + 1}/8 层`;
      meta.append(due);
      const sourceEntry = articlesById().get(item.context.articleId);
      const source = sourceEntry && !sourceEntry.deletedAt ? sourceEntry : null;
      if (source) {
        const link = document.createElement('span');
        link.textContent = `来自《${source.title}》${source.kind === 'excerpt' ? '（摘录）' : ''}`;
        meta.append(link);
      } else {
        const gone = document.createElement('span');
        gone.className = 'v-source-gone';
        gone.textContent = '原文已删除';
        meta.append(gone);
      }
      card.append(meta);
      const actions = document.createElement('div');
      actions.className = 'v-actions';
      if (source && !item.context.stale) {
        const locate = document.createElement('button');
        locate.type = 'button';
        locate.textContent = '📍 原文定位';
        locate.addEventListener('click', () => {
          setView('read');
          void openArticle(source.id, { articleId: source.id, start: item.context.start, end: item.context.end });
        });
        actions.append(locate);
      } else if (source && item.context.stale) {
        const staleNote = document.createElement('span');
        staleNote.className = 'v-source-gone';
        staleNote.textContent = '原文已修改，需重新定位';
        actions.append(staleNote);
      }
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.textContent = '编辑';
      edit.addEventListener('click', () => openItemDialog({ mode: 'edit', item }));
      const note = document.createElement('button');
      note.type = 'button';
      note.textContent = '✎ 存为随心记';
      note.title = '把这条词句与语境保存为一条跨学科笔记';
      note.addEventListener('click', () => void saveItemToQuickNotes(item, note));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'danger';
      remove.textContent = '删除';
      remove.addEventListener('click', () => void removeItem(item));
      actions.append(edit, note, remove);
      card.append(actions);
      list.append(card);
    }
    $('#vocab-empty').hidden = state.items.some((item) => !item.deletedAt);
    $('#vocab-nomatch').hidden = !(live.length === 0 && !$('#vocab-empty').hidden);
    renderVocabFilters();
  }

  function renderVocabFilters() {
    const tagSelect = $('#vocab-tag-filter');
    const tags = [...new Set(state.items.filter((item) => !item.deletedAt).flatMap((item) => item.tags))].sort();
    const keepTag = state.vocabTag;
    tagSelect.innerHTML = '<option value="all">全部标签</option>';
    for (const tag of tags) {
      const option = document.createElement('option');
      option.value = tag;
      option.textContent = tag;
      tagSelect.append(option);
    }
    tagSelect.value = tags.includes(keepTag) ? keepTag : 'all';
    state.vocabTag = tagSelect.value;
    const sourceSelect = $('#vocab-source-filter');
    const sources = articlesById();
    const keepSource = state.vocabSource;
    sourceSelect.innerHTML = '<option value="all">全部来源</option>';
    for (const article of state.articles.filter((entry) => !entry.deletedAt)) {
      const option = document.createElement('option');
      option.value = article.id;
      option.textContent = `《${article.title}》${article.kind === 'excerpt' ? ' · 摘录' : ''}`;
      sourceSelect.append(option);
    }
    sourceSelect.value = keepSource === 'all' || sources.has(keepSource) ? keepSource : 'all';
    state.vocabSource = sourceSelect.value;
  }

  $('#vocab-search').addEventListener('input', (event) => { state.vocabSearch = event.target.value; renderVocab(); });
  $('#vocab-search').addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.target.value = ''; state.vocabSearch = ''; renderVocab(); }
  });
  $('#vocab-tag-filter').addEventListener('change', (event) => { state.vocabTag = event.target.value; renderVocab(); });
  $('#vocab-source-filter').addEventListener('change', (event) => { state.vocabSource = event.target.value; renderVocab(); });

  async function removeItem(item) {
    const yes = await askConfirm({
      title: `删除「${item.text.slice(0, 30)}」`,
      message: '词句会先移入回收站，可随时恢复。',
      option: null,
    });
    if (yes === null) return;
    await bridge.deleteItem(item.id);
    await refresh();
    renderVocab();
    toast('词句已移入回收站');
  }

  async function saveItemToQuickNotes(item, button) {
    button.disabled = true;
    try {
      const source = articlesById().get(item.context.articleId);
      const lines = [];
      if (item.context.sentence) lines.push(`> ${item.context.sentence}`);
      if (item.meaning) lines.push(`释义：${item.meaning}`);
      if (item.translation) lines.push(`译文 / 理解：${item.translation}`);
      if (item.note) lines.push(`备注：${item.note}`);
      lines.push(`来源：${source ? `《${source.title}》` : '原文已删除'} · 英语阅读模块`);
      const result = await bridge.saveNoteToQuickNotes({
        title: item.text.slice(0, 200),
        body: lines.join('\n'),
        tags: ['生词', ...item.tags],
        link: { moduleId: 'english', route: '/vocab', label: `词句本 · ${item.text.slice(0, 40)}` },
      });
      toast(`已保存到随心记：《${result.title}》`);
    } catch (err) {
      toast(`保存到随心记失败：${err.message}`);
    } finally {
      button.disabled = false;
    }
  }

  // —— 复习 ——
  function liveItems() { return state.items.filter((item) => !item.deletedAt); }

  function renderReviewHome() {
    const live = liveItems();
    const due = live.filter((item) => item.review.due <= state.today);
    const overdue = live.filter((item) => item.review.due < state.today);
    $('#entry-due-num').textContent = due.length;
    $('#entry-overdue-num').textContent = overdue.length;
    $('#entry-all-num').textContent = live.length;
    $('#review-empty-hint').hidden = due.length > 0 || live.length === 0;
    const reviewedToday = state.reviewedLog[state.today] ?? 0;
    $('#review-stats').textContent = live.length
      ? `今天已复习 ${reviewedToday} 张 · 到期 ${due.length} 张（其中逾期 ${overdue.length} 张）`
      : '收藏词句后即可开始复习。';
  }

  function setMode(mode) {
    state.mode = mode;
    $('#mode-flip').setAttribute('aria-selected', String(mode === 'flip'));
    $('#mode-spell').setAttribute('aria-selected', String(mode === 'spell'));
    $('#mode-hint').textContent = mode === 'flip'
      ? '正面是词句与原句，先主动回忆，再翻面查看释义并反馈。'
      : '正面是释义与挖空原句，凭记忆拼写英文；答对推荐记「记得」，答错推荐记「忘记」。';
  }
  $('#mode-flip').addEventListener('click', () => setMode('flip'));
  $('#mode-spell').addEventListener('click', () => setMode('spell'));

  function startSession(queue) {
    if (!queue.length) { toast('没有可复习的词句'); return; }
    const order = [...queue].sort((a, b) => a.review.due.localeCompare(b.review.due) || a.createdAt.localeCompare(b.createdAt));
    state.session = { queue: order.map((item) => item.id), index: 0, mode: state.mode, stats: { remember: 0, fuzzy: 0, forgot: 0 }, lastResult: null };
    $('#review-home').hidden = true;
    $('#review-done').hidden = true;
    $('#review-session').hidden = false;
    showCard();
  }

  function showCard() {
    const session = state.session;
    const item = itemsById().get(session.queue[session.index]);
    const card = $('#session-card');
    $('#session-progress').textContent = `${session.index + 1} / ${session.queue.length}`;
    $('#session-mode-label').textContent = session.mode === 'flip' ? '翻卡回忆' : '拼写自测';
    $('#card-front').hidden = false;
    $('#card-back').hidden = true;
    for (const button of document.querySelectorAll('.grade')) button.disabled = false;
    card.dataset.id = item.id;
    const source = articlesById().get(item.context.articleId);
    if (session.mode === 'flip') {
      $('#card-text').textContent = item.text;
      renderContextSentence($('#card-context'), item, false);
      $('#spell-area').hidden = true;
      $('#btn-reveal').hidden = false;
    } else {
      $('#card-text').textContent = item.meaning || item.translation || '（无释义，请翻面查看）';
      renderContextSentence($('#card-context'), item, true);
      $('#spell-area').hidden = false;
      $('#btn-reveal').hidden = true;
      $('#spell-input').value = '';
      $('#spell-result').hidden = true;
      session.lastResult = null;
      setTimeout(() => $('#spell-input').focus(), 30);
    }
    card.focus({ preventScroll: true });
  }

  // 拼写模式下把原句中的目标词句遮住，保留语境线索。
  function renderContextSentence(target, item, hideTarget) {
    target.textContent = '';
    const sentence = item.context.sentence;
    if (!sentence) {
      target.textContent = hideTarget ? '（无原句语境）' : '';
      target.hidden = !sentence;
      return;
    }
    target.hidden = false;
    const text = item.text.trim();
    if (!hideTarget || !text) { target.textContent = `“${sentence}”`; return; }
    const pattern = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const wordPart = /[\p{L}\p{N}_’'\-]/u;
    let offset = 0;
    target.append('“');
    for (const match of sentence.matchAll(pattern)) {
      const end = match.index + match[0].length;
      // 撇号和连字符属于词内字符；不遮词内子串，也不扩展到其他词形。
      if ((match.index > 0 && wordPart.test(sentence[match.index - 1])) ||
          (end < sentence.length && wordPart.test(sentence[end]))) continue;
      target.append(sentence.slice(offset, match.index));
      const hole = document.createElement('span');
      hole.className = 'ctx-hidden';
      hole.textContent = '█'.repeat(Math.min(match[0].length, 20));
      target.append(hole);
      offset = end;
    }
    target.append(sentence.slice(offset), '”');
  }

  function revealCard() {
    const session = state.session;
    const item = itemsById().get(session.queue[session.index]);
    $('#card-front').hidden = true;
    $('#card-back').hidden = false;
    $('#card-text-back').textContent = item.text;
    const answer = $('#card-answer');
    answer.textContent = '';
    for (const [label, value] of [['释义', item.meaning], ['译文 / 理解', item.translation]]) {
      if (!value) continue;
      const row = document.createElement('p');
      row.className = 'a-row';
      const name = document.createElement('span');
      name.className = 'a-label';
      name.textContent = label;
      row.append(name, value);
      answer.append(row);
    }
    if (!item.meaning && !item.translation) {
      const empty = document.createElement('p');
      empty.className = 'a-row';
      empty.textContent = '这条词句还没有填写释义，点「结束」后可在词句本中编辑补充。';
      answer.append(empty);
    }
    $('#card-note').textContent = item.note ?? '';
    // 拼写模式：显示对错结论；并按结果推荐反馈（答对→记得，答错→忘记）。
    for (const button of document.querySelectorAll('.grade')) button.classList.remove('recommended');
    if (session.mode === 'spell' && session.lastResult !== null) {
      const ok = session.lastResult;
      $('#spell-result').hidden = false;
      $('#spell-result').className = `spell-result ${ok ? 'ok' : 'bad'}`;
      $('#spell-result').textContent = ok ? '拼写正确 ✓' : `再看看：正确拼写是「${item.text}」`;
      $(ok ? '#grade-remember' : '#grade-forgot').classList.add('recommended');
    } else {
      $('#spell-result').hidden = true;
    }
    $('#next-due-hint').textContent = '';
  }

  async function checkSpelling() {
    const session = state.session;
    if (!session || !$('#card-back').hidden) return; // 背面已显示时忽略重复检查
    const item = itemsById().get(session.queue[session.index]);
    const guess = $('#spell-input').value.trim().toLowerCase().replace(/\s+/g, ' ');
    const answer = item.text.trim().toLowerCase().replace(/\s+/g, ' ');
    const ok = guess.length > 0 && guess === answer;
    session.lastResult = ok;
    revealCard();
  }

  async function submitGrade(grade) {
    const session = state.session;
    if (!session || session.pending || $('#card-back').hidden) return;
    // 键盘反馈也经过这里；锁保持到下一张，避免禁用按钮后仍重复提交。
    session.pending = true;
    const itemId = session.queue[session.index];
    for (const button of document.querySelectorAll('.grade')) button.disabled = true;
    try {
      const result = await bridge.grade({ id: itemId, grade });
      if (state.session !== session) { await refresh(); return; }
      if (result.repeated) {
        toast('这条刚刚已经反馈过了，本次不再重复计算');
      } else {
        session.stats[grade]++;
        const item = itemsById().get(itemId);
        if (item) item.review = result.review;
        $('#next-due-hint').textContent =
          `已反馈：下次复习 ${result.review.due}（${INTERVALS[result.review.box]} 天后）`;
      }
      await refresh();
      if (state.session !== session) return;
      setTimeout(() => {
        if (state.session !== session) return;
        session.pending = false;
        for (const button of document.querySelectorAll('.grade')) button.disabled = false;
        session.index++;
        if (session.index >= session.queue.length) finishSession();
        else showCard();
      }, result.repeated ? 0 : 260);
    } catch (err) {
      if (state.session !== session) return;
      session.pending = false;
      for (const button of document.querySelectorAll('.grade')) button.disabled = false;
      toast(`反馈失败：${err.message}`);
    }
  }

  function finishSession() {
    const session = state.session;
    $('#review-session').hidden = true;
    $('#review-done').hidden = false;
    $('#done-summary').textContent =
      `共 ${session.queue.length} 张：记得 ${session.stats.remember} · 模糊 ${session.stats.fuzzy} · 忘记 ${session.stats.forgot}。` +
      '忘记的词句明天会再次到期，记得的按间隔规则顺延。';
    state.session = null;
    renderBadges();
  }

  $('#btn-reveal').addEventListener('click', () => { $('#card-front').hidden = true; revealCard(); });
  $('#btn-spell-check').addEventListener('click', () => void checkSpelling());
  $('#spell-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); void checkSpelling(); }
  });
  for (const [id, grade] of [['#grade-forgot', 'forgot'], ['#grade-fuzzy', 'fuzzy'], ['#grade-remember', 'remember']]) {
    $(id).addEventListener('click', () => void submitGrade(grade));
  }
  $('#btn-session-exit').addEventListener('click', () => {
    if (state.session && state.session.index < state.session.queue.length) {
      state.session = null;
      $('#review-session').hidden = true;
      $('#review-home').hidden = false;
      renderReviewHome();
      renderBadges();
      toast('已结束本次复习，未复习的词句保持原到期日');
    }
  });
  $('#btn-done-back').addEventListener('click', () => {
    $('#review-done').hidden = true;
    $('#review-home').hidden = false;
    renderReviewHome();
    renderBadges();
  });
  $('#entry-due').addEventListener('click', () => startSession(liveItems().filter((item) => item.review.due <= state.today)));
  $('#entry-overdue').addEventListener('click', () => startSession(liveItems().filter((item) => item.review.due < state.today)));
  $('#entry-all').addEventListener('click', () => startSession(liveItems()));

  // 复习卡片键盘：翻卡模式空格翻面，背面 1/2/3 反馈；拼写模式 Enter 检查（输入框内处理）。
  document.addEventListener('keydown', (event) => {
    if (state.view !== 'review' || !state.session || $('#review-session').hidden) return;
    if (event.target instanceof Element && ['INPUT', 'TEXTAREA'].includes(event.target.tagName)) return;
    if (event.key === ' ' && state.session.mode === 'flip' && $('#card-back').hidden) {
      event.preventDefault();
      $('#card-front').hidden = true;
      revealCard();
      return;
    }
    if ($('#card-back').hidden) return;
    if (event.key === '1') void submitGrade('forgot');
    if (event.key === '2') void submitGrade('fuzzy');
    if (event.key === '3') void submitGrade('remember');
  });

  // —— 回收站 ——
  function renderTrash() {
    const articles = state.articles.filter((article) => article.deletedAt);
    const items = state.items.filter((item) => item.deletedAt);
    const articleList = $('#trash-articles');
    articleList.textContent = '';
    for (const article of articles) {
      const row = document.createElement('div');
      row.className = 'article-item';
      row.setAttribute('role', 'listitem');
      const title = document.createElement('span');
      title.className = 'item-title';
      title.textContent = `${article.kind === 'excerpt' ? '［摘录］' : ''}${article.title}`;
      const meta = document.createElement('span');
      meta.className = 'item-meta';
      meta.textContent = `删除于 ${fmtDate(article.deletedAt)} · ${article.charCount} 字`;
      const actions = document.createElement('div');
      actions.className = 'trash-actions';
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.textContent = '恢复';
      restore.addEventListener('click', () => void restoreEntry('article', article.id));
      const purge = document.createElement('button');
      purge.type = 'button';
      purge.className = 'danger';
      purge.textContent = '彻底删除';
      purge.addEventListener('click', () => void purgeEntry('article', article.id));
      actions.append(restore, purge);
      row.append(title, meta, actions);
      articleList.append(row);
    }
    $('#trash-articles-empty').hidden = articles.length > 0;
    const itemList = $('#trash-items');
    itemList.textContent = '';
    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'article-item';
      row.setAttribute('role', 'listitem');
      const title = document.createElement('span');
      title.className = 'item-title';
      title.textContent = item.text.slice(0, 60);
      const meta = document.createElement('span');
      meta.className = 'item-meta';
      const source = articlesById().get(item.context.articleId);
      meta.textContent = `删除于 ${fmtDate(item.deletedAt)} · ` +
        (source ? `来自《${source.title}》` : item.context.sentence ? '原文章已彻底删除（原句已保留在词句上）' : '原文章已删除');
      const actions = document.createElement('div');
      actions.className = 'trash-actions';
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.textContent = '恢复';
      restore.addEventListener('click', () => void restoreEntry('item', item.id));
      const purge = document.createElement('button');
      purge.type = 'button';
      purge.className = 'danger';
      purge.textContent = '彻底删除';
      purge.addEventListener('click', () => void purgeEntry('item', item.id));
      actions.append(restore, purge);
      row.append(title, meta, actions);
      itemList.append(row);
    }
    $('#trash-items-empty').hidden = items.length > 0;
  }

  async function restoreEntry(kind, id) {
    try {
      await bridge.restore(kind, id);
      await refresh();
      if (state.view === 'trash') renderTrash();
      toast('已恢复');
    } catch (err) { toast(err.message); }
  }

  async function purgeEntry(kind, id) {
    const message = kind === 'article'
      ? '彻底删除会连同其收藏的全部词句、译文与检查建议一起删除（无论是否在回收站），不可恢复。'
      : '彻底删除后不可恢复。';
    const yes = await askConfirm({ title: '彻底删除', message, option: null });
    if (yes === null) return;
    try {
      await bridge.purge(kind, id);
      await refresh();
      renderTrash();
      toast('已彻底删除');
    } catch (err) { toast(err.message); }
  }

  $('#btn-purge-all').addEventListener('click', async () => {
    const yes = await askConfirm({
      title: '清空回收站',
      message: '回收站中的全部文章、摘录与词句将被彻底删除；被删文章的未删除词句也会一并删除。不可恢复。',
      option: null,
    });
    if (yes === null) return;
    await bridge.purge('all', null);
    await refresh();
    renderTrash();
    toast('回收站已清空');
  });

  // —— 导出 / 导入 ——
  $('#btn-export').addEventListener('click', async () => {
    try {
      const result = await bridge.exportFile();
      if (!result.canceled) toast(`已导出 ${result.articles} 篇文章与摘录、${result.items} 条词句`);
    } catch (err) { toast(`导出失败：${err.message}`); }
  });

  const dlgImport = $('#dlg-import');
  const dlgLibrary = $('#dlg-reading-library');
  const readingLibraryEntries = () => Array.isArray(window.FE_READING_LIBRARY) ? window.FE_READING_LIBRARY : [];
  function findLibraryArticle(entry) {
    return state.articles.find((article) => !article.deletedAt && entry.pack.articles.some((original) =>
      article.kind !== 'excerpt' && article.text === original.text));
  }
  function renderReadingLibrary() {
    const list = $('#reading-library-list');
    list.textContent = '';
    const entries = readingLibraryEntries();
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'dialog-note';
      empty.textContent = '精选阅读目录暂不可用，可继续通过「导入备份」手动选择阅读包。';
      list.append(empty);
    }
    for (const entry of entries) {
      const card = document.createElement('article');
      card.className = 'reading-library-card';
      card.dataset.libraryId = entry.id;
      const title = document.createElement('h3');
      title.textContent = entry.title;
      const meta = document.createElement('p');
      meta.className = 'reader-meta';
      const words = entry.pack.articles.reduce((count, article) => count + (article.text.match(WORD_RE) || []).length, 0);
      meta.textContent = `${entry.topic} · 难度 ${entry.level}（教学估计） · ${words} 词 · ${entry.pack.items.length} 张词句卡`;
      const summary = document.createElement('p');
      summary.className = 'library-summary';
      summary.textContent = entry.summary;
      card.append(title, meta, summary);
      for (const article of entry.pack.articles) {
        const source = document.createElement('p');
        source.className = 'library-source';
        source.textContent = `来源：${[article.author, article.source, article.link].filter(Boolean).join(' · ')}`;
        card.append(source);
      }
      const actions = document.createElement('div');
      actions.className = 'library-actions';
      const existing = findLibraryArticle(entry);
      if (existing) {
        const read = document.createElement('button');
        read.type = 'button';
        read.textContent = '阅读已导入文章';
        read.addEventListener('click', () => { closeReadingLibrary('read'); setView('read'); void openArticle(existing.id); });
        actions.append(read);
      }
      const preview = document.createElement('button');
      preview.type = 'button';
      preview.className = 'primary library-preview';
      preview.dataset.libraryId = entry.id;
      preview.textContent = existing ? '再次预览导入（会新增副本）' : '预览导入';
      preview.addEventListener('click', () => void previewLibraryEntry(entry, preview));
      actions.append(preview);
      card.append(actions);
      list.append(card);
    }
  }
  let libraryGeneration = 0;
  let libraryPreviewPending = null;
  function invalidateLibraryPreview() { libraryGeneration++; libraryPreviewPending = null; }
  function closeReadingLibrary(reason) { invalidateLibraryPreview(); dlgLibrary.close(reason); }
  async function previewLibraryEntry(entry, button) {
    if (importConfirmPending || libraryPreviewPending !== null) return;
    const generation = libraryGeneration;
    libraryPreviewPending = generation;
    button.disabled = true;
    try {
      // 仅传静态目录白名单 ID，正文和导入校验均由主进程取可信目录执行。
      const preview = await bridge.importLibraryPreview(entry.id);
      if (generation !== libraryGeneration || !dlgLibrary.open || importConfirmPending) return;
      closeReadingLibrary('preview');
      showImportPreview(preview, `导入精选阅读：${entry.title}`, entry.id);
    } catch (err) {
      if (generation === libraryGeneration) toast(`预览失败：${err.message}`);
    } finally {
      if (libraryPreviewPending === generation) libraryPreviewPending = null;
      button.disabled = false;
    }
  }
  $('#btn-reading-library').addEventListener('click', () => {
    if (importConfirmPending) return;
    invalidateLibraryPreview();
    renderReadingLibrary();
    dlgLibrary.showModal();
  });
  $('#reading-library-close').addEventListener('click', () => closeReadingLibrary('cancel'));
  dlgLibrary.addEventListener('cancel', invalidateLibraryPreview);

  function showImportPreview(preview, title = '导入备份', libraryId = null) {
    if (importConfirmPending) return;
    dlgImport.dataset.token = preview.token;
    if (libraryId) dlgImport.dataset.libraryId = libraryId;
    else delete dlgImport.dataset.libraryId;
    $('#dlg-import-title').textContent = title;
    $('#import-summary').textContent =
      `共 ${preview.articles} 篇文章与摘录、${preview.items} 条词句${preview.translations ? `、${preview.translations} 条译文记录` : ''}。` +
      (preview.articleConflicts || preview.itemConflicts
        ? `与现有内容编号冲突：文章 ${preview.articleConflicts} 篇、词句 ${preview.itemConflicts} 条，将保存为新副本。`
        : '') +
      (preview.orphanItems ? `${preview.orphanItems} 条词句的原文章不在文件中，将显示“原文不存在”。` : '');
    // 正文重复提醒：只提示篇数与可核对的标题，不自动跳过、覆盖或删除。
    const duplicates = $('#import-duplicates');
    const dupCount = Number(preview.duplicates) || 0;
    const dupTitles = Array.isArray(preview.duplicateTitles) ? preview.duplicateTitles : [];
    if (dupCount) {
      const more = dupCount - dupTitles.length;
      duplicates.textContent = `正文重复提醒：${dupCount} 篇与当前库中未删除的同类型文章正文相同` +
        (dupTitles.length ? `（${dupTitles.join('、')}${more > 0 ? ` 等 ${dupCount} 篇` : ''}）` : '') +
        '。仅提醒，确认导入后仍会全部入库，可先取消并清理备份文件。';
      duplicates.hidden = false;
    } else {
      duplicates.hidden = true;
      duplicates.textContent = '';
    }
    const titles = $('#import-titles');
    titles.textContent = '';
    for (const name of preview.titles) {
      const line = document.createElement('li');
      line.textContent = name;
      titles.append(line);
    }
    dlgImport.showModal();
  }
  $('#btn-import').addEventListener('click', async () => {
    if (importConfirmPending) return;
    try {
      const preview = await bridge.importPick();
      if (!preview?.canceled) showImportPreview(preview);
    } catch (err) {
      toast(`导入失败：${err.message}`);
    }
  });
  function clearImportPreview() {
    delete dlgImport.dataset.token;
    delete dlgImport.dataset.libraryId;
  }
  $('#import-cancel').addEventListener('click', () => {
    if (importConfirmPending) return;
    clearImportPreview();
    dlgImport.close('cancel');
  });
  dlgImport.addEventListener('cancel', (event) => {
    if (importConfirmPending) { event.preventDefault(); return; }
    clearImportPreview();
  });
  let importConfirmPending = false;
  function setImportPending(pending) {
    importConfirmPending = pending;
    for (const id of ['#import-confirm', '#import-cancel', '#btn-import', '#btn-reading-library']) $(id).disabled = pending;
  }
  $('#import-confirm').addEventListener('click', async () => {
    if (importConfirmPending || !dlgImport.dataset.token) return;
    // 确认无法撤销已发出的合并；完成前锁住取消和新预览，令牌始终归属当前确认。
    setImportPending(true);
    const libraryId = dlgImport.dataset.libraryId;
    try {
      const result = await bridge.importConfirm(dlgImport.dataset.token);
      clearImportPreview();
      dlgImport.close('ok');
      await refresh();
      if (libraryId) {
        const entry = readingLibraryEntries().find((candidate) => candidate.id === libraryId);
        const article = entry && findLibraryArticle(entry);
        if (article) { setView('read'); await openArticle(article.id); }
      }
      toast(`已导入 ${result.articles} 篇文章与摘录、${result.items} 条词句`);
    } catch (err) {
      toast(`导入失败：${err.message}`);
    } finally {
      setImportPending(false);
    }
  });

  // —— 复习任务联动学习计划 ——
  const dlgTask = $('#dlg-task');
  function openTaskDialog(title) {
    $('#task-title').value = title ?? (liveItems().some((item) => item.review.due <= state.today)
      ? `复习：英语到期词句 ${liveItems().filter((item) => item.review.due <= state.today).length} 个`
      : '英语阅读 30 分钟');
    $('#task-priority').value = '1';
    $('#task-due').value = '';
    $('#task-tags').value = '英语';
    dlgTask.showModal();
    $('#task-title').focus();
  }
  $('#btn-task').addEventListener('click', () => openTaskDialog());
  dlgTask.addEventListener('cancel', () => dlgTask.close('cancel'));
  $('#task-cancel').addEventListener('click', () => dlgTask.close('cancel'));
  dlgTask.querySelector('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const draft = {
      title: $('#task-title').value.trim(),
      priority: Number($('#task-priority').value),
      dueDate: $('#task-due').value || null,
      tags: $('#task-tags').value.split(/[\s,，、]+/).filter(Boolean),
    };
    if (!draft.title) { toast('请先填写任务标题'); return; }
    $('#task-confirm').disabled = true;
    try {
      const result = await bridge.addReviewTask(draft);
      dlgTask.close('ok');
      if (result.ok) toast('任务已写入学习计划');
      else toast(`学习计划返回：${result.error ?? '未知原因'}`);
    } catch (err) {
      toast(`创建任务失败：${err.message}`);
    } finally {
      $('#task-confirm').disabled = false;
    }
  });

  // —— 全局键盘 ——
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (state.view === 'read' && state.selectedId) void flushProgress();
    }
    if (event.key === 'Escape' && selectButtons && !selectButtons.hidden) hideSelectButtons();
  });

  // 工作台退出前钩子：把挂起的阅读进度落盘。
  window.__studyToolsFlush = async () => {
    await flushProgress({ capture: state.view === 'read', strict: true });
  };

  // 从其他模块切回时刷新数据（例如在随心记编辑后回来）；模型状态也可能在助手设置中变化。
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      invalidateAiStatus();
      void aiReady().then(() => resumePrepareAfterStatus()).catch(() => {});
      void refresh().catch(() => {});
    } else void window.__studyToolsFlush().catch(() => {});
  });

  // 后台词义准备依赖的模型状态刷新后，若当前文档有未完成队列则继续。
  function resumePrepareAfterStatus() {
    if (!prepare.docId || !prepare.words.length) return;
    if (prepare.index >= prepare.words.length) return;
    void pumpAutoPrepare();
  }

  (async () => {
    try {
      await refresh();
      void aiReady().catch(() => {});
      await applyRoute();
    } catch (err) {
      toast(`英语模块初始化失败：${err?.message ?? err}`);
    }
  })();
})();
