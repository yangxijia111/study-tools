'use strict';

// 纯数据规范化函数单独暴露，便于无浏览器环境校验。
(function installLearningHelpers(root) {
  const text = (value, limit = 240) => typeof value === 'string' && value.length <= limit ? value.trim() : '';
  const isSafeRoute = (value) => typeof value === 'string' && value.length <= 4096 && value.startsWith('/') &&
    !value.startsWith('//') && !/[\\\x00-\x1f]/.test(value);

  function normalizeProfile(profile = {}) {
    if (typeof profile.exam === 'string' && profile.exam.length > 80) throw new RangeError('考试或学习目标不能超过 80 个字符。');
    if (typeof profile.chapter === 'string' && profile.chapter.length > 120) throw new RangeError('当前章节或主题不能超过 120 个字符。');
    if (Array.isArray(profile.subjects) && profile.subjects.length > 12) throw new RangeError('科目最多选择 12 项。');
    if (Array.isArray(profile.subjects) && profile.subjects.some((item) => typeof item === 'string' && item.length > 40)) {
      throw new RangeError('科目名称不能超过 40 个字符。');
    }
    const subjects = Array.isArray(profile.subjects)
      ? [...new Set(profile.subjects.filter((item) => typeof item === 'string').map((item) => item.trim()).filter(Boolean))]
      : [];
    const minutes = profile.minutes == null || profile.minutes === '' ? 0 : Number(profile.minutes);
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) throw new RangeError('可用时间须为 0 到 1440 分钟的整数。');
    return {
      exam: typeof profile.exam === 'string' ? profile.exam.trim() : '',
      subjects,
      chapter: typeof profile.chapter === 'string' ? profile.chapter.trim() : '',
      minutes: Math.round(minutes),
      skipped: profile.skipped === true,
    };
  }

  function normalizeSearchResults(results) {
    if (!Array.isArray(results)) return [];
    return results.slice(0, 30).filter((item) => item && typeof item === 'object' &&
      ['notes', 'english'].includes(item.moduleId) && isSafeRoute(item.route) && typeof item.title === 'string' && item.title.length <= 200)
      .map((item) => ({
        id: text(item.id, 120),
        title: item.title.trim() || '未命名内容',
        snippet: text(item.snippet, 180),
        type: ({ note: '笔记', article: '英语文章', excerpt: '英语摘录' })[item.type] || text(item.type, 40) || '内容',
        source: text(item.source, 200) || '本地内容',
        moduleId: item.moduleId,
        route: item.route,
      }));
  }

  function normalizeOverview(overview = {}) {
    const planner = overview?.planner && typeof overview.planner === 'object' ? overview.planner : {};
    const english = overview?.english && typeof overview.english === 'object' ? overview.english : {};
    return {
      planner: {
        ready: planner.ready === true,
        todayCount: Number.isInteger(planner.todayCount) && planner.todayCount >= 0 ? planner.todayCount : null,
        overdueCount: Number.isInteger(planner.overdueCount) && planner.overdueCount >= 0 ? planner.overdueCount : null,
        today: Array.isArray(planner.today) ? planner.today.slice(0, 100) : [],
      },
      english: {
        dueCount: Number.isInteger(english.dueCount) && english.dueCount >= 0 ? english.dueCount : null,
        recentArticle: english.recentArticle && typeof english.recentArticle === 'object' ? english.recentArticle : null,
      },
    };
  }

  function createSearchController({ search, render, delay = 240, setTimer = setTimeout, clearTimer = clearTimeout }) {
    let timer = null;
    let generation = 0;
    function request(value) {
      const requestId = ++generation;
      if (timer !== null) clearTimer(timer);
      timer = null;
      if (typeof value === 'string' && value.length > 100) {
        render({ phase: 'too-long', query: '', results: [] });
        return;
      }
      const query = typeof value === 'string' ? value.trim() : '';
      if (!query) {
        render({ phase: 'idle', query, results: [] });
        return;
      }
      if (query.length < 2) {
        render({ phase: 'short', query, results: [] });
        return;
      }
      render({ phase: 'loading', query, results: [] });
      timer = setTimer(async () => {
        timer = null;
        try {
          const results = await search(query);
          if (requestId !== generation) return;
          const safeResults = normalizeSearchResults(results);
          render({ phase: safeResults.length ? 'results' : 'empty', query, results: safeResults });
        } catch (error) {
          if (requestId !== generation) return;
          render({ phase: 'error', query, results: [], error });
        }
      }, delay);
    }
    return { request, cancel() { generation++; if (timer !== null) clearTimer(timer); timer = null; } };
  }

  const isComputerModule = module => module?.subject === '编程';
  root.studyToolsLearningHelpers = Object.freeze({ normalizeProfile, normalizeSearchResults, normalizeOverview, isSafeRoute, createSearchController, isComputerModule });
})(window);

if (!new URLSearchParams(location.search).has('settings-overlay')) {
  const bridge = window.studyTools;
  const helpers = window.studyToolsLearningHelpers;
  const $ = (selector) => document.querySelector(selector);
  const isUtilityOverlay = new URLSearchParams(location.search).has('utility-overlay');
  const utilityDialogs = {
    computer: { toggle: '#computer-menu-toggle', dialog: '#computer-menu-dialog' },
    search: { toggle: '#global-search-toggle', dialog: '#global-search-dialog', close: '#global-search-close' },
    help: { toggle: '#global-help-toggle', dialog: '#global-help-dialog', close: '#global-help-close' },
    feedback: { toggle: '#feedback-toggle', dialog: '#feedback-dialog', close: '#feedback-close' },
  };
  const knownModules = new Map();
  let latestLearningState = null;
  let activeModule = null;
  let visibleUtility = null;
  let loadGeneration = 0;
  let feedbackScreenshot = null;
  let feedbackContext = null;
  let feedbackLocalDraft = null;
  let feedbackOpenGeneration = 0;
  let profileSaving = false;
  let feedbackSaving = false;

  function announce(message) {
    if (isUtilityOverlay && visibleUtility === 'search') {
      setText($('#utility-search-hint'), message);
      $('#utility-search-hint').hidden = false;
      return;
    }
    const toast = $('#toast');
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(announce.timer);
    announce.timer = setTimeout(() => { toast.hidden = true; }, 5000);
  }

  function setText(node, value) { node.textContent = value == null ? '' : String(value); }
  function makeButton(label, className, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', action);
    return button;
  }

  function showOpenFailure(result, fallback) {
    if (!result || typeof result !== 'object' || result.ok !== false) return false;
    const message = typeof result.message === 'string' && result.message.trim() ? result.message : fallback;
    announce(message);
    return true;
  }

  async function openModule(moduleId, route) {
    if (!moduleId || !knownModules.has(moduleId) || !bridge?.open) return;
    const safeRoute = typeof route === 'string' && helpers.isSafeRoute(route) ? route : undefined;
    try {
      const result = await bridge.open(moduleId, safeRoute);
      showOpenFailure(result, '无法打开该学习内容。');
    } catch (error) {
      announce(error.message || '无法打开该学习内容。');
    }
  }

  function appendEmpty(container, message) {
    const paragraph = document.createElement('p');
    paragraph.className = 'learning-empty';
    paragraph.textContent = message;
    container.append(paragraph);
  }

  function renderLastLocation(location) {
    const container = $('#learning-last-location');
    container.textContent = '';
    if (!location || !knownModules.has(location.moduleId)) {
      appendEmpty(container, '还没有保存的学习位置。进入任意模块后，工作台会为你保留继续学习的入口。');
      return;
    }
    const module = knownModules.get(location.moduleId);
    if (typeof location.route !== 'string' || !helpers.isSafeRoute(location.route)) {
      appendEmpty(container, '最近的学习位置暂时无法打开。');
      return;
    }
    const label = typeof location.label === 'string' && location.label.trim() ? location.label.trim().slice(0, 100) : module.name;
    const button = makeButton('', 'learning-resource-link', () => openModule(location.moduleId, location.route));
    const title = document.createElement('strong');
    title.textContent = label;
    const meta = document.createElement('span');
    meta.textContent = `${module.name} · 最近学习`;
    const arrow = document.createElement('span');
    arrow.className = 'learning-link-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '↗';
    button.append(title, meta, arrow);
    container.append(button);
  }

  function renderToday(planner) {
    const container = $('#learning-today-list');
    container.textContent = '';
    $('#learning-today-count').textContent = planner.ready && planner.todayCount !== null ? String(planner.todayCount) : '—';
    if (!planner.ready) {
      appendEmpty(container, '学习计划暂时不可用。你仍可直接进入学习计划查看安排。');
      container.append(makeButton('打开学习计划', 'learning-inline-link', () => openModule('planner', '/today')));
      return;
    }
    const items = planner.today.filter((item) => item && typeof item === 'object' && typeof item.title === 'string').slice(0, 3);
    if (!items.length) {
      appendEmpty(container, planner.todayCount === null ? '暂时无法读取今日任务列表。' : '今天还没有安排任务。需要时可以在学习计划中添加。');
    } else {
      for (const task of items) {
        const moduleId = knownModules.has(task.moduleId) ? task.moduleId : 'planner';
        const route = helpers.isSafeRoute(task.route) ? task.route : '/today';
        const button = makeButton('', 'learning-task-link', () => openModule(moduleId, route));
        const title = document.createElement('span');
        title.textContent = task.title.trim().slice(0, 120) || '未命名任务';
        button.append(title);
        const detail = document.createElement('small');
        if (moduleId === 'planner' && route === '/today') {
          detail.textContent = '打开今日任务 ↗';
        } else {
          const minutes = Number(task.estimatedMinutes);
          detail.textContent = Number.isFinite(minutes) && minutes > 0 ? `约 ${Math.min(1440, Math.round(minutes))} 分钟` : '打开学习内容 ↗';
        }
        button.append(detail);
        container.append(button);
      }
    }
    if (planner.todayCount === null || planner.todayCount > items.length || items.length === 0 || planner.overdueCount > 0) {
      if (planner.todayCount === null) {
        const note = document.createElement('p');
        note.className = 'learning-empty';
        note.textContent = '任务数量暂不可用。';
        container.append(note);
      } else if (planner.overdueCount > 0) {
        appendEmpty(container, `另有 ${planner.overdueCount} 项任务已逾期，可在学习计划中调整。`);
      }
      container.append(makeButton('打开今日任务', 'learning-inline-link', () => openModule('planner', '/today')));
    }
  }

  function makeEnglishArticleRoute(article) {
    if (article && helpers.isSafeRoute(article.route)) return article.route;
    if (article && typeof article.id === 'string' && article.id.length <= 120) return `/read?article=${encodeURIComponent(article.id)}`;
    return '/read';
  }

  function renderDue(english) {
    const container = $('#learning-due-list');
    container.textContent = '';
    $('#learning-due-count').textContent = english.dueCount === null ? '—' : String(english.dueCount);
    if (english.dueCount === null) {
      appendEmpty(container, '英语复习信息暂不可用。');
      container.append(makeButton('打开英语阅读', 'learning-inline-link', () => openModule('english', '/review')));
    } else if (english.dueCount > 0) {
      const note = document.createElement('p');
      note.className = 'learning-empty';
      note.textContent = `${english.dueCount} 条英语词句已到复习时间。`;
      container.append(note, makeButton('开始今日复习', 'learning-inline-link', () => openModule('english', '/review')));
    } else {
      appendEmpty(container, '目前没有到期的英语复习。');
      container.append(makeButton('打开英语阅读', 'learning-inline-link', () => openModule('english', '/read')));
    }
    const article = english.recentArticle;
    if (article && typeof article.title === 'string' && article.title.trim()) {
      const button = makeButton(`最近阅读：${article.title.trim().slice(0, 90)}`, 'learning-secondary-link', () =>
        openModule('english', makeEnglishArticleRoute(article)));
      container.append(button);
    }
  }

  function renderLearningState(state) {
    latestLearningState = state && typeof state === 'object' ? state : {};
    if (isUtilityOverlay) return;
    renderLastLocation(latestLearningState.lastLocation);
    const overview = helpers.normalizeOverview(latestLearningState.overview);
    renderToday(overview.planner);
    renderDue(overview.english);
    renderProfileHint(latestLearningState.profile);
    if (!$('#feedback-dialog').open && !feedbackLocalDraft) feedbackScreenshot = normalizeScreenshot(latestLearningState.feedbackScreenshot);
  }

  async function refreshLearningState() {
    if (!bridge || typeof bridge.learningState !== 'function') return;
    const request = ++loadGeneration;
    try {
      const state = await bridge.learningState();
      if (request !== loadGeneration) return;
      renderLearningState(state);
    } catch (error) {
      if (request !== loadGeneration) return;
      appendStatusError(error);
    }
  }

  function appendStatusError(error) {
    if (isUtilityOverlay) return;
    for (const id of ['learning-last-location', 'learning-today-list', 'learning-due-list']) {
      const node = $(`#${id}`);
      if (!node.textContent.trim() || node.querySelector('.learning-empty')?.textContent.includes('正在读取')) {
        node.textContent = '';
        appendEmpty(node, `暂时无法读取学习信息：${error.message || '请稍后重试。'}`);
      }
    }
  }

  function renderProfileHint(profile) {
    const button = $('#learning-profile-open');
    button.textContent = profile && profile.skipped !== true && (profile.subjects || []).length
      ? '修改学习档案' : '设置学习档案';
  }

  function renderSearchState(state) {
    const section = $('#content-search');
    const status = $('#content-search-status');
    const results = $('#content-search-results');
    const retry = $('#content-search-retry');
    section.hidden = state.phase === 'idle' && !state.query;
    results.textContent = '';
    retry.hidden = state.phase !== 'error';
    if (state.phase === 'idle') {
      setText(status, '输入关键词搜索随心记和英语阅读');
    } else if (state.phase === 'too-long') {
      setText(status, '搜索词超过 100 个字符，请缩短关键词后再搜索。');
    } else if (state.phase === 'short') {
      setText(status, '至少输入 2 个字符以搜索本地内容');
    } else if (state.phase === 'loading') {
      setText(status, `正在搜索“${state.query}”…`);
    } else if (state.phase === 'error') {
      setText(status, `搜索失败：${state.error?.message || '请稍后重试。'}`);
    } else if (state.phase === 'empty') {
      setText(status, `没有找到与“${state.query}”匹配的笔记或英语内容`);
    } else {
      setText(status, `${state.results.length} 条本地内容结果`);
      for (const item of state.results) {
        const module = knownModules.get(item.moduleId);
        if (!module || !['notes', 'english'].includes(item.moduleId)) continue;
        const card = document.createElement('article');
        card.className = 'content-result';
        const button = makeButton('', 'content-result-main', () => openModule(item.moduleId, item.route));
        const title = document.createElement('strong');
        title.textContent = item.title;
        const snippet = document.createElement('span');
        snippet.className = 'content-result-snippet';
        snippet.textContent = item.snippet || '打开以查看内容。';
        button.append(title, snippet);
        const meta = document.createElement('div');
        meta.className = 'content-result-meta';
        const source = document.createElement('span');
        source.textContent = `${item.type} · ${module.name} · 来源：${item.source}`;
        meta.append(source);
        if (!isUtilityOverlay) {
          const id = document.createElement('code');
          id.textContent = `ID ${item.id || '—'}`;
          meta.append(id);
        }
        card.append(button, meta);
        results.append(card);
      }
      if (!results.childElementCount) setText(status, '没有可打开的随心记或英语结果');
    }
  }

  const searchController = helpers.createSearchController({
    search: (query) => {
      if (typeof bridge?.searchLearning !== 'function') throw new Error('本版本暂不支持本地内容搜索。');
      return bridge.searchLearning(query);
    },
    render: renderSearchState,
  });

  function hideDialog(dialog) {
    if (dialog.open) dialog.close();
  }

  function requestUtilitySearch() {
    const value = $('#global-search-input').value;
    const query = value.trim().toLowerCase();
    const container = $('#utility-module-results');
    container.textContent = '';
    for (const module of knownModules.values()) {
      if (!query || !module.searchText.includes(query)) continue;
      const button = makeButton('', 'utility-module-result', () => openModule(module.id));
      const title = document.createElement('strong');
      const subject = document.createElement('span');
      title.textContent = module.name;
      subject.textContent = module.subject;
      button.append(title, subject);
      container.append(button);
    }
    $('#utility-module-search').hidden = container.childElementCount === 0;
    const hint = $('#utility-search-hint');
    hint.textContent = '输入关键词，查找学习模块、随心记和英语内容。';
    hint.hidden = Boolean(query);
    searchController.request(value);
  }

  function requestUtility(kind, expected, anchor) {
    bridge.showUtility(kind, expected, anchor).catch(error => announce(error.message || '无法切换工作台弹窗。'));
  }

  function trackModules(state) {
    for (const module of Array.isArray(state?.modules) ? state.modules : []) {
      if (!module || typeof module.id !== 'string') continue;
      const name = String(module.name || module.id);
      const searchText = [name, module.subject, module.original, module.description,
        ...(module.features || []), ...(module.shortcuts || []).map(shortcut => shortcut.label)].join(' ').toLowerCase();
      knownModules.set(module.id, { id: module.id, name, subject: module.subject, searchText });
    }
  }

  function renderComputerMenu(dialog, state) {
    const items = $('#computer-menu-items');
    items.textContent = '';
    const anchor = Number.isFinite(state.utilityAnchor) ? state.utilityAnchor : 0;
    dialog.style.setProperty('--computer-menu-x', `${anchor}px`);
    for (const [index, module] of state.modules.entries()) {
      if (!helpers.isComputerModule(module)) continue;
      const button = makeButton('', 'computer-menu-item', () => openModule(module.id));
      button.dataset.module = module.id;
      if (module.id === state.active) button.setAttribute('aria-current', 'page');
      const label = document.createElement('span');
      label.className = 'computer-menu-label';
      label.id = `computer-menu-label-${module.id}`;
      label.textContent = module.name;
      button.setAttribute('aria-labelledby', label.id);
      const entry = document.createElement('span');
      entry.className = 'computer-menu-entry';
      entry.append(label);
      const overview = {
        algorithms: '单步看算法，按学习路线练习',
        'c-visualizer': '运行 C 示例，逐步观察变量',
        codebench: '写代码，用样例验证并提交判题',
        structures: '跟章节学数据结构，再做实验',
        'c-library': '查 C 语言与数据结构讲义、例题',
      }[module.id];
      if (overview) {
        const description = document.createElement('small');
        description.id = `computer-menu-description-${module.id}`;
        description.textContent = overview;
        entry.append(description);
        button.setAttribute('aria-describedby', description.id);
      }
      button.append(entry);
      if (index < 9) {
        const shortcut = document.createElement('kbd');
        shortcut.textContent = `Alt + ${index + 1}`;
        button.append(shortcut);
      }
      const check = document.createElement('span');
      check.className = 'computer-menu-check';
      check.setAttribute('aria-hidden', 'true');
      check.textContent = '✓';
      button.append(check);
      items.append(button);
    }
    dialog.showModal();
    (items.querySelector('[aria-current]') ?? items.firstElementChild)?.focus();
  }

  function moveComputerMenuFocus(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const items = [...$('#computer-menu-items').children];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement);
    let next;
    switch (event.key) {
      case 'ArrowDown': next = (index + 1) % items.length; break;
      case 'ArrowUp': next = index > 0 ? index - 1 : items.length - 1; break;
      case 'Home': next = 0; break;
      case 'End': next = items.length - 1; break;
      default: return;
    }
    event.preventDefault();
    items[next].focus();
  }

  function renderUtilityOverlay(state) {
    trackModules(state);
    activeModule = state.active;
    const next = Object.hasOwn(utilityDialogs, state.utilityOpen) ? state.utilityOpen : null;
    if (next === visibleUtility) return;
    const previous = visibleUtility;
    visibleUtility = next;
    if (previous) hideDialog($(utilityDialogs[previous].dialog));
    if (previous === 'search') searchController.cancel();
    if (!next) return;
    const dialog = $(utilityDialogs[next].dialog);
    if (next === 'computer') {
      renderComputerMenu(dialog, state);
      return;
    }
    dialog.showModal();
    if (next === 'search') {
      $('#global-search-input').focus();
      requestUtilitySearch();
    } else if (next === 'feedback') {
      void openFeedback();
    } else {
      $('#global-help-body').scrollTop = 0;
      $('#global-help-close').focus();
    }
  }

  const feedbackPrompts = {
    problem: '描述实际发生了什么，例如页面表现或错误提示。',
    suggestion: '描述想新增或改进的功能，以及它能帮你完成什么。',
    other: '写下你想反馈的内容。',
  };

  function updateFeedbackPrompt() {
    $('#feedback-actual').placeholder = feedbackPrompts[$('#feedback-category').value];
  }

  function populateFeedbackForm(source) {
    $('#feedback-category').value = Object.hasOwn(feedbackPrompts, source?.category) ? source.category : 'problem';
    for (const field of ['summary', 'actual', 'steps', 'goal']) {
      $(`#feedback-${field}`).value = typeof source?.[field] === 'string' ? source[field] : '';
    }
    $('#feedback-impact').value = ['low', 'medium', 'high'].includes(source?.impact) ? source.impact : 'low';
    $('#feedback-details').open = Boolean(source?.steps || source?.goal || (source?.impact && source.impact !== 'low'));
    $('#feedback-include-context').checked = source?.includeContext === true;
    if (!source?.screenshotToken) feedbackScreenshot = null;
    else if (feedbackScreenshot?.token !== source.screenshotToken) {
      const savedScreenshot = normalizeScreenshot(latestLearningState?.feedbackScreenshot);
      feedbackScreenshot = savedScreenshot?.token === source.screenshotToken ? savedScreenshot : {
        token: source.screenshotToken, name: '草稿所选截图（预览暂不可用）', previewUrl: '',
      };
    }
    updateFeedbackPrompt();
    renderFeedbackScreenshot();
  }

  function feedbackModuleId() {
    return feedbackContext?.moduleId || latestLearningState?.feedback?.moduleId;
  }

  function renderFeedbackContext() {
    const name = knownModules.get(feedbackModuleId())?.name || '工作台总览';
    const version = feedbackContext?.version;
    setText($('#feedback-context-source'), version ? `${name} · v${version}` : name);
  }

  async function openFeedback() {
    const request = ++feedbackOpenGeneration;
    const dialog = $('#feedback-dialog');
    const actual = $('#feedback-actual');
    feedbackContext = { moduleId: activeModule };
    const initialSource = feedbackLocalDraft || latestLearningState?.feedback;
    populateFeedbackForm(initialSource);
    renderFeedbackContext();
    actual.removeAttribute('aria-invalid');
    actual.focus({ preventScroll: true });
    $('#feedback-body').scrollTop = 0;
    setText($('#feedback-status'), feedbackScreenshot?.token && !feedbackScreenshot.previewUrl ? latestLearningState?.feedbackScreenshotError : '');

    const contextRequest = typeof bridge?.feedbackContext === 'function' ? bridge.feedbackContext() : null;
    const stateRequest = !feedbackLocalDraft && !latestLearningState ? refreshLearningState() : null;
    const [contextResult] = await Promise.allSettled([contextRequest, stateRequest]);
    if (request !== feedbackOpenGeneration || !dialog.open) return;
    const context = contextResult.status === 'fulfilled' ? contextResult.value : null;
    if (context && typeof context === 'object') {
      feedbackContext = {
        moduleId: knownModules.has(context.moduleId) ? context.moduleId : null,
        version: typeof context.version === 'string' ? context.version : '',
      };
    }
    if (stateRequest && !feedbackLocalDraft && latestLearningState?.feedback) {
      populateFeedbackForm(latestLearningState.feedback);
      if (!$('#feedback-status').textContent) setText($('#feedback-status'), latestLearningState.feedbackScreenshotError);
    }
    renderFeedbackContext();
  }

  function normalizeScreenshot(screenshot) {
    if (!screenshot || typeof screenshot !== 'object') return null;
    const previewUrl = typeof screenshot.previewUrl === 'string' && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(screenshot.previewUrl) && screenshot.previewUrl.length <= 3_000_000
      ? screenshot.previewUrl : '';
    return {
      token: typeof screenshot.token === 'string' ? screenshot.token.slice(0, 160) : '',
      name: typeof screenshot.name === 'string' ? screenshot.name.slice(0, 160) : '已选截图',
      mime: typeof screenshot.mime === 'string' ? screenshot.mime.slice(0, 80) : 'image/png',
      previewUrl,
    };
  }

  function renderFeedbackScreenshot() {
    const container = $('#feedback-screenshot-preview');
    $('#feedback-attachment-selected').hidden = !feedbackScreenshot?.token;
    container.textContent = '';
    if (!feedbackScreenshot?.token) return;
    const name = document.createElement('span');
    name.textContent = feedbackScreenshot.name || '已选择截图';
    container.append(name);
    if (feedbackScreenshot.previewUrl) {
      const image = document.createElement('img');
      image.src = feedbackScreenshot.previewUrl;
      image.alt = '主动选择的反馈截图预览';
      container.append(image);
    }
  }

  function feedbackDraft() {
    const draft = {
      category: $('#feedback-category').value,
      summary: $('#feedback-summary').value,
      goal: $('#feedback-goal').value,
      actual: $('#feedback-actual').value,
      steps: $('#feedback-steps').value,
      impact: $('#feedback-impact').value,
      includeContext: $('#feedback-include-context').checked,
      screenshotToken: feedbackScreenshot?.token || null,
    };
    const moduleId = feedbackModuleId();
    if (draft.includeContext && moduleId) draft.moduleId = moduleId;
    return draft;
  }

  async function saveFeedbackDraft(exportFile) {
    if (feedbackSaving) return;
    const method = exportFile ? 'exportFeedback' : 'saveFeedback';
    const status = $('#feedback-status');
    if (typeof bridge?.[method] !== 'function') {
      setText(status, '反馈接口暂不可用，请稍后重试。');
      return;
    }
    const rawDraft = feedbackDraft();
    const draft = { ...rawDraft };
    for (const field of ['summary', 'goal', 'actual', 'steps']) draft[field] = draft[field].trim();
    if (exportFile && !draft.actual) {
      const actual = $('#feedback-actual');
      setText(status, '请填写反馈内容后再导出。');
      actual.setAttribute('aria-invalid', 'true');
      actual.focus();
      return;
    }
    feedbackSaving = true;
    feedbackLocalDraft = rawDraft;
    $('#feedback-save').disabled = $('#feedback-export').disabled = true;
    setText(status, exportFile ? '正在准备导出…' : '正在保存草稿…');
    try {
      const response = await bridge[method](draft);
      if (exportFile && (response?.canceled === true || response?.cancelled === true || response === null)) {
        setText(status, '已取消导出，输入内容仍保留。');
      } else {
        setText(status, exportFile ? '反馈文件已导出。' : '草稿已保存在本机。');
      }
      if (!exportFile) {
        if (!latestLearningState) latestLearningState = {};
        latestLearningState.feedback = response?.feedback || draft;
        void refreshLearningState();
      }
    } catch (error) {
      setText(status, `${exportFile ? '导出' : '保存'}失败：${error.message || '请重试。'}`);
    } finally {
      feedbackSaving = false;
      $('#feedback-save').disabled = $('#feedback-export').disabled = false;
    }
  }

  async function captureScreenshot() {
    if (typeof bridge?.captureFeedback !== 'function') {
      setText($('#feedback-status'), '截图选择功能暂不可用。');
      return;
    }
    $('#feedback-capture').disabled = true;
    try {
      const selected = await bridge.captureFeedback();
      if (selected) feedbackScreenshot = normalizeScreenshot(selected);
      renderFeedbackScreenshot();
      rememberFeedbackInput();
      if (selected) setText($('#feedback-status'), '截图已选择；保存或导出时会附上，可随时移除。');
    } catch (error) {
      setText($('#feedback-status'), `选择截图失败：${error.message || '请重试。'}`);
    } finally {
      $('#feedback-capture').disabled = false;
    }
  }

  function renderProfileHintText(profile) {
    const output = $('#learning-profile-suggestion');
    const normalized = helpers.normalizeProfile(profile || {});
    if (normalized.skipped || !normalized.subjects.length) {
      output.textContent = '建议仅用于安排今天的节奏：选好科目和可用时间后，会给出简单、可调整的学习分配。跳过也不会影响使用任何模块。';
      return;
    }
    const eachMinutes = normalized.minutes ? Math.floor(normalized.minutes / normalized.subjects.length) : 0;
    const timeText = normalized.minutes ? `约 ${eachMinutes} 分钟/科` : '尚未填写可用时间';
    output.textContent = `透明建议：${normalized.subjects.join('、')} 共 ${normalized.subjects.length} 科，当前均分为${timeText}。这是可调整的时间分配，不会锁定学习顺序或内容。`;
  }

  function profileDraft(skipped) {
    const subjects = [...document.querySelectorAll('[name="learning-subject"]:checked')].map((node) => node.value);
    return helpers.normalizeProfile({
      exam: $('#learning-exam').value,
      subjects,
      chapter: $('#learning-chapter').value,
      minutes: $('#learning-minutes').value,
      skipped,
    });
  }

  async function saveProfile(skipped) {
    if (profileSaving) return;
    if (typeof bridge?.saveLearningProfile !== 'function') {
      setText($('#learning-profile-status'), '学习档案接口暂不可用。');
      return;
    }
    const button = skipped ? $('#learning-profile-skip') : $('#learning-profile-save');
    let profile;
    try {
      profile = skipped ? { ...helpers.normalizeProfile(latestLearningState?.profile || {}), skipped: true } : profileDraft(false);
    }
    catch (error) {
      setText($('#learning-profile-status'), error.message);
      $('#learning-exam').focus();
      return;
    }
    profileSaving = true;
    button.disabled = true;
    $('#learning-profile-save').disabled = $('#learning-profile-skip').disabled = true;
    setText($('#learning-profile-status'), '正在保存…');
    try {
      await bridge.saveLearningProfile(profile);
      if (!latestLearningState) latestLearningState = {};
      latestLearningState.profile = profile;
      renderProfileHint(profile);
      renderProfileHintText(profile);
      setText($('#learning-profile-status'), skipped ? '已跳过设置，可随时再修改。' : '学习档案已保存在本机。');
      if (skipped) hideDialog($('#learning-profile-dialog'));
    } catch (error) {
      setText($('#learning-profile-status'), `保存失败：${error.message || '请重试。'}`);
    } finally {
      profileSaving = false;
      $('#learning-profile-save').disabled = $('#learning-profile-skip').disabled = false;
    }
  }

  function openProfileDialog() {
    const profile = helpers.normalizeProfile(latestLearningState?.profile || {});
    $('#learning-exam').value = profile.exam;
    $('#learning-chapter').value = profile.chapter;
    $('#learning-minutes').value = String(profile.minutes || '');
    document.querySelectorAll('[name="learning-subject"]').forEach((node) => { node.checked = profile.subjects.includes(node.value); });
    renderProfileHintText(profile);
    setText($('#learning-profile-status'), '档案仅保存在本机，可跳过或随时修改。');
    $('#learning-profile-dialog').showModal();
  }

  function bindDialogBackdrop(dialog, closeButton, close = () => hideDialog(dialog)) {
    closeButton?.addEventListener('click', close);
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
    });
  }

  function rememberFeedbackInput(event) {
    const actual = $('#feedback-actual');
    if (event?.target === actual && actual.hasAttribute('aria-invalid')) {
      actual.removeAttribute('aria-invalid');
      setText($('#feedback-status'), '');
    }
    feedbackLocalDraft = feedbackDraft();
  }

  function updateProfileSuggestion() {
    try { renderProfileHintText(profileDraft(false)); }
    catch (error) { setText($('#learning-profile-suggestion'), error.message); }
  }

  if (isUtilityOverlay) {
    document.documentElement.dataset.utilityOverlay = '';
    $('#global-help-body').append($('#guide-content'));
    $('#global-search-body').append($('#content-search'));
    $('#global-search-input').addEventListener('input', requestUtilitySearch);
    $('#global-search-input').addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        requestUtility(null, 'search');
        return;
      }
      if (event.key !== 'Enter') return;
      const results = document.querySelectorAll('.utility-module-result, .content-result-main');
      if (results.length === 1) results[0].click();
    });
    $('#content-search-retry').addEventListener('click', requestUtilitySearch);
    $('#computer-menu-dialog').addEventListener('keydown', moveComputerMenuFocus);
    for (const [kind, config] of Object.entries(utilityDialogs)) {
      const dialog = $(config.dialog);
      const close = () => requestUtility(null, kind);
      bindDialogBackdrop(dialog, config.close ? $(config.close) : null, close);
      dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    }
    bridge.onState(renderUtilityOverlay);
    bridge.getState().then(renderUtilityOverlay).catch(error => announce(error.message));
  } else {
    $('#search').addEventListener('input', (event) => searchController.request(event.target.value));
    $('#content-search-retry').addEventListener('click', () => searchController.request($('#search').value));
    for (const [kind, config] of Object.entries(utilityDialogs)) {
      const toggle = $(config.toggle);
      if (kind === 'computer') {
        const toggleComputerMenu = () => requestUtility(kind, undefined, Math.max(0, toggle.getBoundingClientRect().left));
        toggle.addEventListener('click', toggleComputerMenu);
        toggle.addEventListener('keydown', event => {
          if (event.key !== 'ArrowDown' || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
          event.preventDefault();
          if (toggle.getAttribute('aria-expanded') === 'false') toggleComputerMenu();
        });
      } else {
        toggle.addEventListener('click', () => requestUtility(kind));
      }
    }
  }
  $('#learning-profile-open').addEventListener('click', openProfileDialog);
  $('#learning-profile-save').addEventListener('click', () => void saveProfile(false));
  $('#learning-profile-skip').addEventListener('click', () => void saveProfile(true));
  $('#learning-exam').addEventListener('input', updateProfileSuggestion);
  $('#learning-chapter').addEventListener('input', updateProfileSuggestion);
  $('#learning-minutes').addEventListener('input', updateProfileSuggestion);
  document.querySelectorAll('[name="learning-subject"]').forEach((node) => node.addEventListener('change', updateProfileSuggestion));
  bindDialogBackdrop($('#learning-profile-dialog'), $('#learning-profile-close'));
  $('#feedback-category').addEventListener('change', (event) => {
    updateFeedbackPrompt();
    rememberFeedbackInput(event);
  });
  for (const field of ['summary', 'actual', 'steps', 'goal']) {
    $(`#feedback-${field}`).addEventListener('input', rememberFeedbackInput);
  }
  $('#feedback-impact').addEventListener('change', rememberFeedbackInput);
  $('#feedback-include-context').addEventListener('change', rememberFeedbackInput);
  $('#feedback-save').addEventListener('click', () => void saveFeedbackDraft(false));
  $('#feedback-export').addEventListener('click', () => void saveFeedbackDraft(true));
  $('#feedback-capture').addEventListener('click', () => void captureScreenshot());
  $('#feedback-screenshot-remove').addEventListener('click', () => {
    feedbackScreenshot = null;
    renderFeedbackScreenshot();
    rememberFeedbackInput();
    setText($('#feedback-status'), '截图已移除；保存草稿时也会清除之前选择的截图。');
    $('#feedback-capture').focus();
  });
  $('#learning-profile-dialog').addEventListener('cancel', () => setTimeout(() => { $('#learning-profile-open').focus(); }, 0));

  window.learningHub = {
    render(state) {
      trackModules(state);
      for (const [kind, config] of Object.entries(utilityDialogs)) {
        $(config.toggle).setAttribute('aria-expanded', String(state?.utilityOpen === kind));
      }
      const previousActive = activeModule;
      activeModule = state?.active ?? null;
      if (latestLearningState) {
        renderLastLocation(latestLearningState.lastLocation);
        const overview = helpers.normalizeOverview(latestLearningState.overview);
        renderToday(overview.planner);
        renderDue(overview.english);
      }
      if (!latestLearningState || (previousActive && !activeModule)) void refreshLearningState();
    },
    refresh: refreshLearningState,
  };

  if (!isUtilityOverlay) void refreshLearningState();
}
