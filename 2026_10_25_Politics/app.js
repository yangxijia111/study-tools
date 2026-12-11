'use strict';
/* 政治理论模块前端逻辑。
   数据来源：content/ 目录静态内容（window.POLITICS_*）+ 主进程存储（window.studyPolitics）。
   设计原则：先答再看的闭卷流程、辅助状态如实落盘、自评明确标注"自评"、
   复习规则标注"产品规则"、内容标注"原创练习·待教师审校"。 */
(() => {
  const bridge = window.studyPolitics;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const view = $('#view');

  const SOURCES = window.POLITICS_SOURCES;
  const COURSES = window.POLITICS_COURSES;
  const EXAM = window.POLITICS_EXAM_CONFIG;
  const POINTS = [...window.POLITICS_POINTS_MAODANG, ...window.POLITICS_POINTS_XIGAI];
  const QUESTIONS = [...window.POLITICS_QUESTIONS_MAODANG, ...window.POLITICS_QUESTIONS_XIGAI];
  const SHORTANSWERS = window.POLITICS_SHORTANSWERS;
  const MATERIALS = window.POLITICS_MATERIALS;
  const CONTRASTS = window.POLITICS_CONTRASTS;
  const STRUCTURES = window.POLITICS_STRUCTURES;
  const CONTENT_VERSION = 'v1.1.0';

  const pointById = new Map(POINTS.map((point) => [point.id, point]));
  const questionById = new Map(QUESTIONS.map((question) => [question.id, question]));
  const chapterById = new Map();
  const courseByChapter = new Map();
  for (const course of COURSES) for (const chapter of course.chapters) {
    chapterById.set(chapter.id, chapter); courseByChapter.set(chapter.id, course);
  }
  const pointsOfChapter = (chapterId) => POINTS.filter((point) => point.chapterId === chapterId);
  // 导航遵循课程目录与节次；只排序派生数组，同节保留原有考点顺序。
  const learningPoints = COURSES.flatMap((course) => course.chapters.flatMap((chapter) => {
    const sections = chapter.sections ?? [];
    const sectionOrder = new Map(sections.map((section, index) => [section.id, index]));
    return pointsOfChapter(chapter.id).sort((a, b) =>
      (sectionOrder.get(a.sectionId) ?? sections.length) - (sectionOrder.get(b.sectionId) ?? sections.length));
  }));

  // —— 页面状态（学习记录来自主进程存储） ——
  let store = null;
  let route = { name: 'home', params: {} };

  function toast(message) {
    const node = $('#toast');
    node.textContent = message;
    node.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { node.hidden = true; }, 5000);
  }

  async function refreshStore() {
    store = await bridge.list();
  }

  function pointState(pointId) {
    return store?.pointStates?.[pointId] ?? null;
  }

  function isRecallAttempt(entry) {
    return entry.cantAnswer === true || (typeof entry.answer === 'string' && Boolean(entry.answer.trim()));
  }

  function firstLearnComplete(point) {
    const state = pointState(point.id);
    return Boolean(state?.readingDone && state?.recallDone && point.recall.every((recall) =>
      (store?.recallAnswers ?? []).some((entry) => entry.pointId === point.id
        && entry.questionId === recall.id && isRecallAttempt(entry))));
  }

  function latestQuizAnswers() {
    const latest = new Map();
    for (const entry of store?.quizAnswers ?? []) {
      const previous = latest.get(entry.questionId);
      if (!previous || String(entry.at) >= String(previous.at)) latest.set(entry.questionId, entry);
    }
    return latest;
  }

  function quizStatus(entry) {
    if (!entry) return 'unanswered';
    if (!entry.correct) return 'wrong';
    return entry.confidence === 'unsure' || entry.confidence === 'guess' || entry.wantsReview ? 'uncertain' : 'correct';
  }

  function practiceHash(patch = {}) {
    const params = new URLSearchParams(route.name === 'practice' ? route.params : {});
    for (const [key, value] of Object.entries(patch)) {
      if (value === '' || value === null || value === undefined) params.delete(key);
      else params.set(key, String(value));
    }
    return `#/practice?${params}`;
  }

  function inPracticeScope(item) {
    return (!route.params.chapter || item.chapterId === route.params.chapter)
      && (!route.params.point || item.pointIds?.includes(route.params.point));
  }

  function testId(node, value) { node.dataset.testid = value; return node; }

  function localDraftKey(kind, id) { return `po-draft:${kind}:${id}`; }
  function saveLocalDraft(kind, id, text) {
    try { localStorage.setItem(localDraftKey(kind, id), text ?? ''); } catch { /* 存储不可用时静默，提交仍走主进程 */ }
  }
  function loadLocalDraft(kind, id) {
    try { return localStorage.getItem(localDraftKey(kind, id)) ?? ''; } catch { return ''; }
  }

  // 每个草稿键只保留最新的待存快照；同键在途任务串行，失败保留供重试。
  const pendingFlush = new Map();
  const inFlightSaves = new Map();
  const latestSaves = new Map();
  function startSave(key, job) {
    const previous = inFlightSaves.get(key) ?? Promise.resolve();
    const promise = previous.catch(() => {}).then(job.run);
    inFlightSaves.set(key, promise);
    promise.then(() => {
      if (inFlightSaves.get(key) === promise) inFlightSaves.delete(key);
      if (latestSaves.get(key) === job) latestSaves.delete(key);
    }, () => {
      if (inFlightSaves.get(key) === promise) inFlightSaves.delete(key);
      if (latestSaves.get(key) === job) pendingFlush.set(key, job);
    });
    return promise;
  }
  function debounce(key, run, ms = 700) {
    clearTimeout(pendingFlush.get(key)?.timer);
    const job = { run, timer: 0 };
    latestSaves.set(key, job);
    pendingFlush.set(key, job);
    job.timer = setTimeout(() => {
      if (pendingFlush.get(key) !== job) return;
      pendingFlush.delete(key);
      void startSave(key, job).catch((err) => toast(err.message));
    }, ms);
  }
  window.__studyToolsFlush = async () => {
    do {
      const jobs = [...pendingFlush];
      pendingFlush.clear();
      for (const [key, job] of jobs) {
        clearTimeout(job.timer);
        startSave(key, job);
      }
      const results = await Promise.allSettled([...inFlightSaves.values()]);
      const failure = results.find((result) => result.status === 'rejected');
      if (failure) throw new Error(`政治草稿保存失败：${failure.reason?.message ?? failure.reason}`);
    } while (pendingFlush.size || inFlightSaves.size);
  };

  // —— 小工具 ——
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function escapeText(text) { return String(text ?? ''); }
  function sourceLabel(sourceId) {
    const source = SOURCES.find((item) => item.id === sourceId);
    return source ? `${source.id} ${source.title}` : sourceId;
  }
  function fmtDate(iso) { return iso ? iso.slice(0, 16).replace('T', ' ') : ''; }
  const today = () => store?.today ?? new Date().toISOString().slice(0, 10);

  function honestBanner() {
    const banner = el('div', 'po-banner');
    banner.textContent = '本模块内容为模型辅助制作的原创学习资料，依据可追溯的权威原文编写，未经教师审校；'
      + '当年广东专升本政治理论的正式考试范围、指定教材与题型分值尚未核验，请以省考试院当年正式文件为准。';
    return banner;
  }

  // —— 路由 ——
  function parseRoute() {
    const hash = location.hash.replace(/^#/, '') || '/home';
    const [path, query] = hash.split('?');
    const parts = path.split('/').filter(Boolean);
    const params = Object.fromEntries(new URLSearchParams(query ?? ''));
    const name = { home: 'home', courses: 'courses', chapter: 'chapter', point: 'point', review: 'review',
      practice: 'practice', materials: 'materials', material: 'material', records: 'records', about: 'about', search: 'search', textbooks: 'textbooks', textbook: 'textbook' }[parts[0]] ?? 'home';
    return { name, params, parts };
  }

  async function render() {
    route = parseRoute();
    $$('.po-tabs button').forEach((button) => {
      const target = button.dataset.route.replace('#/', '');
      if (route.name === target || (route.name === 'chapter' && target === 'courses') ||
        (route.name === 'point' && target === 'courses') || (route.name === 'material' && target === 'materials') ||
        (route.name === 'search' && target === 'home') || (route.name === 'textbook' && target === 'textbooks')) {
        button.setAttribute('aria-current', 'page');
      } else button.removeAttribute('aria-current');
    });
    view.replaceChildren();
    const builders = { home: buildHome, courses: buildCourses, chapter: buildChapter, point: buildPoint,
      review: buildReview, practice: buildPractice, materials: buildMaterials, material: buildMaterial,
      records: buildRecords, about: buildAbout, search: buildSearch, textbooks: buildTextbooks, textbook: buildTextbook };
    try {
      await (builders[route.name] ?? buildHome)(view);
    } catch (err) {
      view.append(el('div', 'po-banner', `页面加载失败：${err.message}`));
    }
  }

  // ============ 学习首页 ============
  async function buildHome(root) {
    await refreshStore();
    root.append(el('h1', null, '政治理论 · 学习首页'));
    root.append(honestBanner());
    const due = dueQueue();
    const stats = el('div', 'po-stat-grid');
    const learning = Object.entries(store?.pointStates ?? {}).filter(([, state]) => state.readingDone || state.recallDone);
    stats.append(
      statCard(due.length, `今日到期（上限 ${store?.settings?.dailyLimit ?? 20}）`),
      statCard(learning.length, '已开始学习的考点'),
      statCard(store?.recallAnswers?.length ?? 0, '闭卷作答记录'),
      statCard(store?.quizAnswers?.length ?? 0, '客观题作答'),
      statCard(store?.materialWork?.length ?? 0, '材料训练草稿/提交'),
    );
    root.append(el('h2', null, '学习概览'), stats);
    const chapters = [...chapterById.values()];
    const readyChapters = chapters.filter((chapter) => chapter.status === 'ready');
    const coverage = testId(el('div', 'po-card'), 'home-content-coverage');
    coverage.append(el('h2', null, '内容覆盖'), el('p', null,
      `已开放章节目录项 ${readyChapters.length}/${chapters.length} · 当前可学考点 ${POINTS.length} 个 · 客观题 ${QUESTIONS.length} 道`),
    el('p', 'po-muted', '分母为当前课程目录全部章节目录项（含导论、结语）；待制作目录项不计入已开放。内容开放不等于教材全覆盖或考试覆盖，首学完成不等于掌握。'));
    root.append(coverage);
    const latest = latestQuizAnswers();
    const wrongCount = [...latest.values()].filter((entry) => questionById.has(entry.questionId) && quizStatus(entry) === 'wrong').length;
    const uncertainCount = [...latest.values()].filter((entry) => questionById.has(entry.questionId) && quizStatus(entry) === 'uncertain').length;
    const suggestion = testId(el('div', 'po-card'), 'home-study-suggestion');
    suggestion.append(el('h2', null, '建议下一步'));
    if (due.length) {
      suggestion.append(el('p', null, `优先处理 ${due.length} 个到期考点，先闭卷回忆再对照。`),
        goButton(`#/review?point=${encodeURIComponent(due[0].point.id)}`, '开始到期闭卷复测'));
    }
    if (wrongCount || uncertainCount) {
      suggestion.append(el('p', null, `按最近一次作答：错题 ${wrongCount} 道，答对但低信心 / 想复习 ${uncertainCount} 道。`));
      if (wrongCount) suggestion.append(testId(goButton('#/practice?tab=quiz&status=wrong', '错题回练'), 'home-wrong-practice'));
      if (uncertainCount) suggestion.append(goButton('#/practice?tab=quiz&status=uncertain', '巩固低信心题'));
    }
    const started = learningPoints.find((point) => !firstLearnComplete(point)
      && (pointState(point.id)?.readingDone || (store?.recallAnswers ?? []).some((entry) => entry.pointId === point.id
        && point.recall.some((recall) => recall.id === entry.questionId) && isRecallAttempt(entry))));
    const next = started ?? learningPoints.find((point) => !firstLearnComplete(point));
    if (next) suggestion.append(el('p', null, `${started ? '继续未完成考点' : '开始下一个考点'}：${next.title}`),
      testId(goButton(`#/point/${next.id}`, started ? '继续学习此考点' : '开始学习此考点'), 'home-continue-point'));
    if (!due.length && !wrongCount && !uncertainCount && !next) suggestion.append(el('p', 'po-muted', '当前首学已完成，按到期队列继续巩固；完成不等于掌握。'));
    root.append(suggestion);
    root.append(el('h2', null, '今日到期复习'));
    if (!due.length) {
      root.append(el('p', 'po-muted', '当前没有到期考点。完成一个考点的"阅读 + 闭卷自测"后，会按本产品复习规则安排次日复习。'));
    } else {
      const list = el('div', null);
      for (const { point, state } of due.slice(0, store?.settings?.dailyLimit ?? 20)) {
        list.append(reviewRow(point, state));
      }
      root.append(list);
      root.append(goButton('#/review', '进入闭卷复习'));
    }
    root.append(el('h2', null, '继续学习'));
    const grid = el('div', 'po-grid');
    for (const chapter of [...chapterById.values()].filter((item) => item.status === 'ready')) {
      const course = courseByChapter.get(chapter.id);
      const points = pointsOfChapter(chapter.id);
      const done = points.filter(firstLearnComplete).length;
      const card = el('article', 'po-card clickable');
      card.append(el('h3', null, chapter.title), el('p', 'po-muted', `${course.shortName} · ${points.length} 个考点 · 已完成首学 ${done}/${points.length}`));
      card.addEventListener('click', () => { location.hash = `#/chapter/${chapter.id}`; });
      grid.append(card);
    }
    root.append(grid);
  }

  function statCard(value, label) {
    const node = el('div', 'po-stat');
    node.append(el('b', null, String(value)), el('span', null, label));
    return node;
  }
  function goButton(hash, label) {
    const button = el('button', 'po-primary', label);
    button.addEventListener('click', () => { location.hash = hash; });
    return button;
  }

  function dueQueue() {
    const todayStr = today();
    return Object.entries(store?.pointStates ?? {})
      .filter(([pointId, state]) => pointById.has(pointId) && state.review && state.review.due <= todayStr)
      .map(([pointId, state]) => ({ point: pointById.get(pointId), state }))
      .sort((a, b) => a.state.review.due.localeCompare(b.state.review.due));
  }

  // ============ 课程目录 ============
  async function buildCourses(root) {
    const chapters = [...chapterById.values()];
    const readyChapters = chapters.filter((chapter) => chapter.status === 'ready');
    root.append(el('h1', null, '系统学习 · 课程目录'));
    root.append(el('p', 'po-muted',
      `课程结构依据高教社公开教材目录（毛概 2023 年版、习概 2023 年），仅用于组织学习，不代表广东某年考试的指定版本。当前课程目录共 ${COURSES.length} 门课程、${chapters.length} 个章节目录项（含导论、结语），已开放 ${readyChapters.length} 项、待制作 ${chapters.length - readyChapters.length} 项，开放内容共 ${readyChapters.reduce((count, chapter) => count + (chapter.sections?.length ?? 0), 0)} 个学习小节。内容开放不代表教材全覆盖。`));
    for (const course of COURSES) {
      root.append(el('h2', null, `${course.name}（${course.shortName}）`));
      const list = el('div', null);
      for (const chapter of course.chapters) {
        const row = el('div', 'po-card');
        const title = el('h3', null, chapter.title);
        row.append(title);
        if (chapter.status === 'ready') {
          const points = pointsOfChapter(chapter.id);
          const done = points.filter(firstLearnComplete).length;
          row.append(el('p', 'po-muted', `已制作：${points.length} 个考点、${chapter.sections.length} 节 · 首学完成 ${done}/${points.length}`));
          row.append(goButton(`#/chapter/${chapter.id}`, '进入章节'));
        } else {
          row.append(el('p', 'po-status-pending', '本章考点与练习待制作，可阅读教材原文。'));
        }
        const chapterKey = chapter.title.split(' ')[0];
        row.append(goButton(`#/textbook/${course.id}?chapter=${encodeURIComponent(chapterKey)}`, '阅读教材'));
        list.append(row);
      }
      root.append(list);
    }
  }

  // ============ 章节页 ============
  async function buildChapter(root) {
    const chapter = chapterById.get(route.params.id ?? route.parts[1]);
    if (!chapter || chapter.status !== 'ready') {
      root.append(el('div', 'po-banner', '章节不存在或尚未制作。'));
      return;
    }
    const course = courseByChapter.get(chapter.id);
    root.append(el('h1', null, chapter.title));
    root.append(el('p', 'po-muted', `${course.name} · 项目学习单元（原创讲解，待教师审校）`));
    const chapterPoints = pointsOfChapter(chapter.id);
    root.append(testId(el('p', 'po-muted', `章节首学进度 ${chapterPoints.filter(firstLearnComplete).length}/${chapterPoints.length} · 完成不等于掌握`), 'chapter-progress'));
    root.append(goButton(`#/textbook/${course.id}?chapter=${encodeURIComponent(chapter.title.split(' ')[0])}`, '阅读对应教材'));
    const sections = chapter.sections ?? [];
    for (const section of sections) {
      root.append(el('h2', null, section.title));
      const grid = el('div', 'po-grid');
      for (const point of pointsOfChapter(chapter.id).filter((item) => item.sectionId === section.id)) {
        grid.append(pointCard(point));
      }
      if (!grid.childElementCount) root.append(el('p', 'po-muted', '本节考点整理中。'));
      root.append(grid);
    }
    const chapterContrasts = CONTRASTS.filter((item) => item.chapterId === chapter.id);
    const chapterStructures = STRUCTURES.filter((item) => item.chapterId === chapter.id);
    if (chapterContrasts.length) {
      root.append(el('h2', null, '易混概念对照'));
      for (const contrast of chapterContrasts) {
        const card = el('article', 'po-card clickable');
        card.append(el('h3', null, contrast.title), el('p', 'po-muted', `按 ${contrast.dimensions.length} 个维度比较 ${contrast.concepts.join(' 与 ')}`));
        card.addEventListener('click', () => { location.hash = `#/practice?tab=contrast&id=${contrast.id}`; });
        root.append(card);
      }
    }
    if (chapterStructures.length) {
      root.append(el('h2', null, '结构重建练习'));
      for (const structure of chapterStructures) {
        const card = el('article', 'po-card clickable');
        card.append(el('h3', null, structure.title), el('p', 'po-muted', structure.kind === 'order' ? '从记忆完成阶段排序' : '从记忆补全框架关键词'));
        card.addEventListener('click', () => { location.hash = `#/practice?tab=structure&id=${structure.id}`; });
        root.append(card);
      }
    }
  }

  function pointCard(point) {
    const state = pointState(point.id);
    const card = el('article', 'po-card clickable');
    const status = firstLearnComplete(point) ? '✓ 首学完成（不等于掌握）' : state?.readingDone ? '已读，闭卷自测未完成' : '未学习';
    card.append(
      el('h3', null, point.title),
      el('p', 'po-muted', point.learnQuestion),
      el('p', 'po-muted', `状态：${status}${state?.review ? ` · 下次复习 ${state.review.due}` : ''}`),
    );
    for (const tag of point.tags) card.append(el('span', 'po-tag', tag));
    card.addEventListener('click', () => { location.hash = `#/point/${point.id}`; });
    return card;
  }

  // ============ 考点学习页 ============
  async function buildPoint(root) {
    const point = pointById.get(route.params.id ?? route.parts[1]);
    if (!point) {
      root.append(el('div', 'po-banner', '考点不存在。'));
      return;
    }
    const chapter = chapterById.get(point.chapterId);
    const course = courseByChapter.get(point.chapterId);
    root.append(el('p', 'po-muted', `${chapter.title} · ${course.shortName}`));
    root.append(el('h1', null, point.title));
    const marks = el('div', 'po-row');
    marks.append(el('span', 'po-badge-original', '原创练习'), el('span', 'po-badge-review', '待教师审校'));
    root.append(marks);

    const question = el('div', 'po-point-question');
    question.append(el('p', null, `学完本考点，你要能回答：${point.learnQuestion}`));
    root.append(question);

    // 准确要点（附来源定位）
    root.append(el('h2', null, '准确要点（可回溯来源）'));
    for (const key of point.keyPoints) {
      const block = el('div', 'po-keypoint');
      block.append(el('p', null, key.text));
      const locator = el('span', 'po-locator', `来源 ${key.sourceId} · ${key.locator}`);
      block.append(locator);
      root.append(block);
    }

    // 原创解释
    root.append(el('h2', null, '原创解释（辅助理解）'));
    for (const paragraph of point.explanation) root.append(el('p', 'po-block', paragraph));

    // 例子
    root.append(el('h2', null, point.example.kind === 'sourced' ? '例子（有来源）' : '例子（原创教学情境）'));
    root.append(el('p', 'po-block', point.example.text));
    if (point.example.kind === 'sourced') {
      root.append(el('p', 'po-muted', `来源：${sourceLabel(point.example.sourceId)}`));
    }

    // 关系与辨析
    root.append(el('h2', null, '关系与辨析'));
    const relationText = el('p', 'po-block', point.relations.notes);
    const relatedRow = el('p', null, '关联考点：');
    for (const relatedId of point.relations.relatedIds) {
      const related = pointById.get(relatedId);
      if (related) {
        const link = el('button', 'po-source-label', related.title);
        link.addEventListener('click', () => { location.hash = `#/point/${relatedId}`; });
        relatedRow.append(link, el('span', null, '　'));
      }
    }
    root.append(relatedRow, relationText);

    // 前置考点
    if (point.prerequisiteIds?.length) {
      const pre = el('p', null, '前置考点：');
      for (const preId of point.prerequisiteIds) {
        const target = pointById.get(preId);
        if (target) {
          const link = el('button', 'po-source-label', target.title);
          link.addEventListener('click', () => { location.hash = `#/point/${preId}`; });
          pre.append(link, el('span', null, '　'));
        }
      }
      root.append(pre);
    }

    // 来源与状态
    const sourceDetails = el('details', null);
    sourceDetails.append(el('summary', null, '本考点的来源与核验状态'));
    for (const ref of point.sourceRefs) {
      sourceDetails.append(el('p', 'po-muted', `${sourceLabel(ref.sourceId)} · 定位：${ref.locator}`));
    }
    sourceDetails.append(el('p', 'po-muted',
      `来源记录：${point.sourceStatus === 'verified' ? '沿用历史核对记录' : point.sourceStatus}；`
      + `教师审校：${point.teacherReview ?? '未送审'}；考试适用：通用学习参考（当年范围待核验）；内容版本 ${point.version}`));
    root.append(sourceDetails);

    // 阅读完成 + 联动
    const actions = el('div', 'po-row');
    const state = pointState(point.id);
    const readButton = testId(el('button', state?.readingDone ? 'po-ghost po-small' : 'po-primary', state?.readingDone ? '✓ 已标记读完' : '我读完了本考点'), 'point-reading-done');
    readButton.disabled = Boolean(state?.readingDone);
    readButton.addEventListener('click', async () => {
      try {
        await bridge.recordLearn({ pointId: point.id, readingDone: true });
        await refreshStore();
        readButton.textContent = '✓ 已标记读完';
        readButton.disabled = true;
        refreshFinish();
        toast('已记录阅读完成。');
      } catch (err) { toast(err.message); }
    });
    actions.append(readButton);
    const noteButton = el('button', 'po-ghost po-small', '✎ 存为随心记');
    noteButton.addEventListener('click', () => openNoteDialog(point));
    const taskButton = el('button', 'po-ghost po-small', '✓ 加入学习计划');
    taskButton.addEventListener('click', () => openTaskDialog(`复习政治考点：${point.title}`));
    actions.append(noteButton, taskButton);
    root.append(el('h2', null, '学习操作'), actions);

    // 闭卷回忆（核心：先答再看）；首学完成区块随作答动态出现。
    root.append(el('h2', null, '闭卷回忆（先自己回答，再展开参考）'));
    const container = el('div', null);
    const finishHost = el('div', null);
    finishHost.id = 'finish-host';
    const refreshFinish = () => {
      finishHost.replaceChildren();
      const answers = (store?.recallAnswers ?? []).filter((item) => item.pointId === point.id && isRecallAttempt(item));
      const allAnswered = point.recall.every((recall) => answers.some((item) => item.questionId === recall.id));
      const current = pointState(point.id);
      if (current?.readingDone && allAnswered && !firstLearnComplete(point)) {
        const finish = el('div', 'po-card');
        finish.append(el('p', null, '已标记阅读完成，且本考点的全部回忆问题都有记录。首学完成不等于掌握；标记后按本产品规则安排复习（可在设置中暂停新增）。'));
        const button = testId(el('button', 'po-primary', '标记首学完成并安排复习'), 'point-finish');
        button.addEventListener('click', async () => {
          if (button.disabled) return;
          button.disabled = true;
          try {
            const result = await bridge.recordLearn({ pointId: point.id, recallDone: true });
            await refreshStore();
            toast(result.state.review ? `已安排复习：${result.state.review.due}（${result.state.review.reason}）` : '已记录首学完成（复习新增已暂停）。');
            refreshFinish();
          } catch (err) { toast(err.message); button.disabled = false; }
        });
        finish.append(button);
        finishHost.append(finish);
      } else if (firstLearnComplete(point)) {
        finishHost.append(testId(el('p', 'po-state-ok', `✓ 首学完成，完成不等于掌握${current.review ? ` · 下次复习 ${current.review.due}（${current.review.reason}）` : ''}`), 'point-finished'));
        const currentIndex = learningPoints.findIndex((item) => item.id === point.id);
        const next = learningPoints.slice(currentIndex + 1).find((item) => !firstLearnComplete(item))
          ?? learningPoints.find((item) => item.id !== point.id && !firstLearnComplete(item));
        if (next) finishHost.append(testId(goButton(`#/point/${next.id}`, `下一个考点：${next.title}`), 'point-next'));
      } else {
        finishHost.append(el('p', 'po-muted', `首学完成需要：${current?.readingDone ? '✓' : '未完成'} 阅读标记 + ${allAnswered ? '✓' : '未完成'} 全部回忆记录。完成不等于掌握。`));
      }
    };
    point.recall.forEach((recall, index) => {
      container.append(buildRecallCard(point, recall, index, refreshFinish));
    });
    root.append(container, finishHost);
    refreshFinish();

    // 相关练习
    const relatedQuestions = QUESTIONS.filter((question) => question.pointIds.includes(point.id));
    const relatedShort = SHORTANSWERS.filter((item) => item.pointIds.includes(point.id));
    if (relatedQuestions.length || relatedShort.length) {
      root.append(el('h2', null, '配套练习'));
      const info = el('p', 'po-muted',
        `客观题 ${relatedQuestions.length} 道（记忆 / 辨析 / 迁移）、短答或辨析 ${relatedShort.length} 道，进入专项练习作答。`);
      root.append(info, testId(goButton(`#/practice?chapter=${encodeURIComponent(point.chapterId)}&point=${encodeURIComponent(point.id)}`, '去做配套练习'), 'point-practice'));
    }
  }

  // 闭卷问题卡：先答 → 分层提示 → 暂时不会 → 对照与自评 → 修改保留前版。onAnswered 在每次落盘后回调。
  function buildRecallCard(point, recall, index, onAnswered) {
    const card = el('div', 'po-recall-card');
    card.id = `recall-${recall.id}`;
    const kindLabel = recall.kind === 'recall' ? '回忆要点' : '解释 / 辨析';
    card.append(el('h3', null, `问题 ${index + 1}（${kindLabel}）：${recall.question}`));
    // 本页已展示原考点：首学保留 first，后续作答只能算当场纠错。
    const mode = pointState(point.id)?.recallDone ? 'correction' : 'first';
    const answerBox = el('textarea');
    answerBox.rows = 4;
    answerBox.placeholder = '先不看要点，用自己的话回答……';
    answerBox.value = loadLocalDraft('recall', recall.id);
    answerBox.addEventListener('input', () => saveLocalDraft('recall', recall.id, answerBox.value));
    const hintArea = el('div', null);
    let hintLevel = 0;
    let saving = false;
    let answered = false;
    const buttons = el('div', 'po-grade-row');
    const hintButton = el('button', 'po-ghost po-small', '需要提示');
    const cantButton = el('button', 'po-ghost po-small', '暂时不会');
    const submitButton = el('button', 'po-primary po-small', '提交回答');
    buttons.append(hintButton, cantButton, submitButton);
    const resultArea = el('div', null);

    hintButton.addEventListener('click', () => {
      if (hintLevel < recall.hints.length) {
        const hint = el('div', 'po-hint-level', `提示 ${hintLevel + 1}：${recall.hints[hintLevel]}`);
        hintArea.append(hint);
        hintLevel += 1;
      } else {
        toast('提示已全部展示。下一条即参考要点，可提交回答后对照。');
      }
    });
    const submitRecall = async (cantAnswer) => {
      if (saving || answered) return;
      if (!cantAnswer && !answerBox.value.trim()) { toast('先写回答或选暂时不会'); return; }
      saveLocalDraft('recall', recall.id, answerBox.value);
      saving = true;
      submitButton.disabled = true; cantButton.disabled = true; hintButton.disabled = true;
      answerBox.disabled = true;
      try {
        const entry = await bridge.recordRecall({ pointId: point.id, questionId: recall.id, mode,
          hintLevel, cantAnswer, answer: answerBox.value, contentVersion: CONTENT_VERSION });
        store.recallAnswers.push(entry);
        answered = true;
        showReference(cantAnswer);
        onAnswered?.();
        if (cantAnswer) toast('已记录“暂时不会”。看参考后可补充，作为纠错记录。');
      } catch (err) { toast(`保存失败：${err.message}；草稿已保留，可重试。`); }
      finally {
        saving = false;
        submitButton.disabled = answered; cantButton.disabled = answered; hintButton.disabled = answered;
        answerBox.disabled = answered;
      }
    };
    cantButton.addEventListener('click', () => { void submitRecall(true); });
    submitButton.addEventListener('click', () => { void submitRecall(false); });

    function showReference(cantAnswer) {
      resultArea.replaceChildren();
      const compare = el('div', 'po-compare');
      const mine = el('div', 'po-mine');
      mine.append(el('strong', null, '我的回答'), el('p', null, answerBox.value || '（暂时不会）'));
      const ref = el('div', 'po-ref');
      ref.append(el('strong', null, '参考要点（依据来源，见考点上方）'));
      for (const line of recall.reference) ref.append(el('p', null, line));
      compare.append(mine, ref);
      resultArea.append(compare);
      const miss = el('p', 'po-muted', `常见遗漏：${recall.commonMisses.join('；')}`);
      resultArea.append(miss);
      // 自评（明确标注为自评）+ 修改答案（保留前版）
      const gradeRow = el('div', 'po-grade-row');
      gradeRow.append(el('span', 'po-muted', '自评（仅作个人记录，不是官方评分）：'));
      for (const [value, label] of [['good', '基本答到'], ['partial', '部分答到'], ['poor', '没答到']]) {
        const button = el('button', 'po-ghost po-small', label);
        button.addEventListener('click', async () => {
          try {
            await bridge.recordRecall({ pointId: point.id, questionId: recall.id, mode: 'correction', hintLevel, answer: answerBox.value, selfGrade: value, revisedAnswer: reviseBox.value, contentVersion: CONTENT_VERSION });
            await refreshStore();
            gradeRow.querySelectorAll('button').forEach((item) => item.classList.remove('po-state-ok'));
            button.classList.add('po-state-ok');
            toast('已记录自评。');
          } catch (err) { toast(err.message); }
        });
        gradeRow.append(button);
      }
      const reviseLabel = el('p', 'po-muted', '看完参考后的补充或修改（将作为纠错记录保留，原答不丢失）：');
      const reviseBox = el('textarea');
      reviseBox.rows = 3;
      reviseBox.value = loadLocalDraft('recall-revise', recall.id);
      reviseBox.addEventListener('input', () => saveLocalDraft('recall-revise', recall.id, reviseBox.value));
      resultArea.append(gradeRow, reviseLabel, reviseBox);
      buttons.querySelector('.po-primary').disabled = true;
    }

    const past = (store?.recallAnswers ?? []).filter((item) => item.questionId === recall.id).sort((a, b) => b.at.localeCompare(a.at));
    if (past.length) {
      const details = el('details', null);
      details.append(el('summary', null, `作答历史（${past.length} 条）`));
      for (const record of past.slice(0, 5)) {
        const modeLabel = { first: '首学', delayed: '延迟复测', correction: '纠错重答' }[record.mode] ?? record.mode;
        const hintLabel = record.cantAnswer ? '暂时不会' : record.hintLevel ? `用了 ${record.hintLevel} 层提示` : '未用提示';
        details.append(el('p', 'po-muted', `${fmtDate(record.at)} · ${modeLabel} · ${hintLabel}${record.selfGrade ? ` · 自评 ${record.selfGrade}` : ''}\n${record.answer || '（空）'}${record.revisedAnswer ? `\n补充：${record.revisedAnswer}` : ''}`));
      }
      card.append(details);
    }

    card.append(answerBox, buttons, hintArea, resultArea);
    return card;
  }

  // ============ 闭卷复习 ============
  async function buildReview(root) {
    await refreshStore();
    if (route.params.point) {
      await buildReviewAttempt(root, pointById.get(route.params.point));
      return;
    }
    root.append(el('h1', null, '闭卷复习 · 到期队列'));
    root.append(el('p', 'po-muted',
      '复习规则说明：首学完成后次日到期；反馈"记得"间隔 [1,3,7,16,35] 天逐步拉长，"模糊"间隔不变，"忘记"回到次日。'
      + '这是本模块的产品规则，未经学习效果实验验证。刚看完参考后的当场重答只算纠错，不作为独立复测。'));
    // 设置
    const settings = el('details', 'po-card');
    settings.append(el('summary', null, '复习设置'));
    const row1 = el('label', 'po-field', `每日复习上限：`);
    const limitInput = el('input');
    limitInput.type = 'number'; limitInput.min = 5; limitInput.max = 200;
    limitInput.value = store?.settings?.dailyLimit ?? 20;
    row1.append(limitInput);
    const row2 = el('label', 'po-field', '默认延后天数：');
    const deferInput = el('input');
    deferInput.type = 'number'; deferInput.min = 1; deferInput.max = 30;
    deferInput.value = store?.settings?.deferDays ?? 1;
    row2.append(deferInput);
    const row3 = el('label', 'po-check');
    const pauseCheck = el('input');
    pauseCheck.type = 'checkbox';
    pauseCheck.checked = Boolean(store?.settings?.pauseNew);
    row3.append(pauseCheck, el('span', null, '暂停新增复习（新完成首学的考点暂不进入队列）'));
    const saveSettings = el('button', 'po-primary po-small', '保存设置');
    saveSettings.addEventListener('click', async () => {
      try {
        store.settings = await bridge.updateSettings({ dailyLimit: Number(limitInput.value), deferDays: Number(deferInput.value), pauseNew: pauseCheck.checked });
        toast('复习设置已保存。');
      } catch (err) { toast(err.message); }
    });
    settings.append(row1, row2, row3, saveSettings);
    root.append(settings);

    const due = dueQueue();
    if (!due.length) {
      root.append(el('div', 'po-card', '队列为空：当前没有到期考点。这不是"全部掌握"，只是没有安排到今天的复习。'));
      return;
    }
    const limit = store?.settings?.dailyLimit ?? 20;
    root.append(el('p', null, `今日到期 ${due.length} 个${due.length > limit ? `，按每日上限显示前 ${limit} 个（其余明天仍会列出）` : ''}。`));
    const list = el('div', null);
    for (const { point, state } of due.slice(0, limit)) list.append(reviewRow(point, state));
    root.append(list);
  }

  function reviewRow(point, state) {
    const row = el('div', 'po-review-item');
    row.append(el('strong', null, point.title));
    row.append(el('span', 'po-muted', `到期 ${state.review.due} · 间隔级别 ${state.review.box}`));
    const go = el('button', 'po-primary po-small', '闭卷复测');
    testId(go, 'review-start');
    go.dataset.pointId = point.id;
    go.addEventListener('click', () => { location.hash = `#/review?point=${encodeURIComponent(point.id)}`; });
    const defer = el('button', 'po-ghost po-small', '延后');
    defer.addEventListener('click', async () => {
      try {
        await bridge.deferPoint({ pointId: point.id });
        await refreshStore();
        toast('已延后（默认 1 天，可在设置中调整）。');
        render();
      } catch (err) { toast(err.message); }
    });
    const reason = el('span', 'po-reason reason', `安排理由：${state.review.reason ?? '—'}`);
    row.append(go, defer, reason);
    return row;
  }

  // 独立到期复测：全部原答持久保存后才创建参考节点；本轮到期后记录用于刷新与重启恢复。
  async function buildReviewAttempt(root, point) {
    root.append(el('h1', null, point ? `闭卷复测 · ${point.title}` : '闭卷复测'));
    root.append(goButton('#/review', '返回到期队列'));
    const review = point && pointState(point.id)?.review;
    if (!point || !review || review.due > today()) {
      root.append(testId(el('p', 'po-banner', '该考点未排期或尚未到期，不能推进复习。请返回队列选择到期考点。'), 'review-ineligible'));
      return;
    }
    const attemptDay = today();
    const prior = (store?.recallAnswers ?? []).filter((entry) => entry.pointId === point.id
      && entry.mode === 'delayed' && entry.contentVersion === CONTENT_VERSION
      && localDayOf(entry.at) >= review.due && localDayOf(entry.at) <= attemptDay
      && (!review.lastReviewedAt || entry.at > review.lastReviewedAt));
    const saved = new Map();
    for (const entry of prior) if (!saved.has(entry.questionId)) saved.set(entry.questionId, entry);
    const draftId = `${point.id}:${review.due}:${review.lastReviewedAt ?? 'initial'}`;
    let draft;
    try { draft = JSON.parse(loadLocalDraft('review-session', draftId) || '{}'); } catch { draft = {}; }
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) draft = {};
    const draftRows = draft.answers && typeof draft.answers === 'object' ? draft.answers : {};
    const rows = new Map();
    let submitting = false;
    let graded = false;
    const persist = () => saveLocalDraft('review-session', draftId, JSON.stringify({
      answers: Object.fromEntries([...rows].map(([id, row]) => [id, {
        answer: row.box.value, hintLevel: row.hintLevel, cantAnswer: row.cant.checked,
      }])),
    }));
    root.append(el('p', 'po-muted', '先独立完成本考点的所有回忆问题，再一次提交查看参考。提示使用和“暂时不会”会如实记录；当场纠错不推进复习。'));
    const form = el('div');
    for (const [index, recall] of point.recall.entries()) {
      const record = saved.get(recall.id);
      const previous = record ?? draftRows[recall.id] ?? {};
      const card = el('section', 'po-recall-card');
      card.append(el('h3', null, `问题 ${index + 1}：${recall.question}`));
      const box = testId(el('textarea'), 'review-answer');
      box.dataset.questionId = recall.id;
      box.rows = 4;
      box.setAttribute('aria-label', `问题 ${index + 1}的回忆回答`);
      box.value = previous.answer ?? '';
      box.placeholder = '用自己的话回答；暂时不会可勾选下方选项。';
      const hintArea = el('div');
      const hint = testId(el('button', 'po-ghost po-small', '需要提示'), 'review-hint');
      hint.dataset.questionId = recall.id;
      const cant = testId(el('input'), 'review-cant');
      cant.type = 'checkbox';
      cant.dataset.questionId = recall.id;
      cant.checked = previous.cantAnswer === true;
      const cantLabel = el('label', 'po-check');
      cantLabel.append(cant, el('span', null, '暂时不会'));
      const row = { box, hint, cant, hintLevel: Math.min(Math.max(Number(previous.hintLevel) || 0, 0), 3), recall };
      rows.set(recall.id, row);
      const showHints = () => {
        hintArea.replaceChildren();
        for (const [hintIndex, text] of recall.hints.slice(0, row.hintLevel).entries()) {
          hintArea.append(el('p', 'po-hint-level', `提示 ${hintIndex + 1}：${text}`));
        }
        hint.disabled = Boolean(record) || row.hintLevel >= Math.min(recall.hints.length, 3);
      };
      hint.addEventListener('click', () => { row.hintLevel += 1; persist(); showHints(); });
      box.addEventListener('input', persist);
      cant.addEventListener('change', persist);
      showHints();
      if (record) {
        box.disabled = true; cant.disabled = true;
        card.append(el('p', 'po-muted', '本次原答已保存，继续完成其余问题即可；不会重复提交。'));
      }
      card.append(box, cantLabel, hint, hintArea);
      form.append(card);
    }
    const submit = testId(el('button', 'po-primary', '提交全部回忆并查看参考'), 'review-submit-all');
    const status = testId(el('p', 'po-muted'), 'review-save-status');
    status.setAttribute('role', 'status');
    const referenceHost = testId(el('div'), 'review-reference');
    referenceHost.hidden = true;
    const gradeHost = el('div');
    root.append(form, submit, status, referenceHost, gradeHost);
    const showReferences = () => {
      submit.hidden = true;
      referenceHost.hidden = false;
      referenceHost.replaceChildren();
      for (const { recall, box, cant, hint } of rows.values()) {
        box.disabled = true; cant.disabled = true; hint.disabled = true;
        const record = saved.get(recall.id);
        const compare = el('div', 'po-compare');
        const mine = el('div', 'po-mine');
        mine.append(el('strong', null, recall.question), el('p', null, record.answer || '（暂时不会）'),
          el('p', 'po-muted', `延迟复测 · 提示 ${record.hintLevel} 层${record.cantAnswer ? ' · 暂时不会' : ''}`));
        const ref = el('div', 'po-ref');
        ref.append(el('strong', null, '参考要点'));
        for (const line of recall.reference) ref.append(el('p', null, line));
        ref.append(el('p', 'po-muted', `常见遗漏：${recall.commonMisses.join('；')}`));
        compare.append(mine, ref);
        referenceHost.append(compare);
      }
      status.textContent = '本次所有原答已保存。请对照后反馈；刷新会恢复本次对照，不会新增独立复测。';
      gradeHost.replaceChildren(el('p', 'po-muted', '自评反馈（本产品复习规则，不是官方评分）：'));
      const gradeButtons = [];
      for (const [grade, label] of [['remember', '记得'], ['fuzzy', '模糊'], ['forgot', '忘记']]) {
        const button = testId(el('button', 'po-ghost po-small', label), `review-grade-${grade}`);
        gradeButtons.push(button);
        button.addEventListener('click', async () => {
          if (submitting || graded) return;
          submitting = true;
          gradeButtons.forEach((item) => { item.disabled = true; });
          try {
            await refreshStore();
            const current = pointState(point.id)?.review;
            if (!current || current.due > today() || current.lastReviewedAt !== review.lastReviewedAt) {
              throw new Error('复习安排已更新，本次不能重复推进。请返回到期队列。');
            }
            const result = await bridge.gradeReview({ pointId: point.id, grade });
            graded = true;
            pointState(point.id).review = result.review;
            gradeHost.append(testId(el('p', 'po-state-ok', `${result.repeated ? '反馈已存在' : '反馈已保存'} · 下次到期 ${result.review.due}（${result.review.reason}）`), 'review-due'), goButton('#/review', '返回队列继续复习'));
          } catch (err) {
            status.textContent = `反馈未保存：${err.message}；本次原答已保留，可重试。`;
            toast(status.textContent);
          } finally {
            submitting = false;
            gradeButtons.forEach((item) => { item.disabled = graded; });
          }
        });
        gradeHost.append(button);
      }
      const correction = el('div', 'po-card');
      correction.append(el('p', 'po-muted', '对照后的补充只作当场纠错，不推进复习：'));
      for (const recall of point.recall) {
        const box = el('textarea');
        box.rows = 3;
        box.setAttribute('aria-label', `${recall.question}的纠错补充`);
        box.value = loadLocalDraft('review-correction', `${draftId}:${recall.id}`);
        box.addEventListener('input', () => saveLocalDraft('review-correction', `${draftId}:${recall.id}`, box.value));
        const save = el('button', 'po-ghost po-small', '保存纠错（不推进复习）');
        save.addEventListener('click', async () => {
          if (save.disabled) return;
          save.disabled = true;
          try {
            await bridge.recordRecall({ pointId: point.id, questionId: recall.id, mode: 'correction',
              answer: box.value, hintLevel: saved.get(recall.id).hintLevel, contentVersion: CONTENT_VERSION });
            toast('纠错已保存，未推进复习。');
          } catch (err) { toast(`纠错未保存：${err.message}`); }
          finally { save.disabled = false; }
        });
        correction.append(el('p', null, recall.question), box, save);
      }
      referenceHost.append(correction);
    };
    submit.addEventListener('click', async () => {
      if (submitting) return;
      for (const [id, row] of rows) {
        if (!saved.has(id) && !row.box.value.trim() && !row.cant.checked) {
          status.textContent = '请完成所有回忆回答，或为暂时不会的问题勾选“暂时不会”。';
          row.box.focus();
          return;
        }
      }
      persist();
      submitting = true;
      submit.disabled = true;
      rows.forEach((row) => { row.box.disabled = true; row.cant.disabled = true; row.hint.disabled = true; });
      try {
        await refreshStore();
        const current = pointState(point.id)?.review;
        if (!current || current.due > today() || current.lastReviewedAt !== review.lastReviewedAt) throw new Error('复习安排已变化，请返回队列。');
        for (const [id, row] of rows) {
          if (saved.has(id)) continue;
          const entry = await bridge.recordRecall({ pointId: point.id, questionId: id, mode: 'delayed',
            answer: row.box.value, hintLevel: row.hintLevel, cantAnswer: row.cant.checked, contentVersion: CONTENT_VERSION });
          saved.set(id, entry);
          store.recallAnswers.push(entry);
        }
        showReferences();
      } catch (err) {
        status.textContent = `提交未完成：${err.message}；草稿和已保存原答已保留，请重试。`;
        toast(status.textContent);
      } finally {
        submitting = false;
        submit.disabled = false;
        if (saved.size < point.recall.length) rows.forEach((row, id) => {
          row.box.disabled = saved.has(id); row.cant.disabled = saved.has(id);
          row.hint.disabled = saved.has(id) || row.hintLevel >= Math.min(row.recall.hints.length, 3);
        });
      }
    });
    if (point.recall.length && point.recall.every((recall) => saved.has(recall.id))) showReferences();
  }

  function localDayOf(iso) {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  // ============ 专项练习（客观题 / 短答 / 对照 / 结构） ============
  async function buildPractice(root) {
    await refreshStore();
    root.append(el('h1', null, '专项练习'));
    if (route.params.point || route.params.chapter) {
      root.append(el('p', 'po-muted', `练习范围：${pointById.get(route.params.point)?.title ?? chapterById.get(route.params.chapter)?.title ?? '指定范围'}（切换题签保留章节和考点）`));
    }
    // 注意：页内子导航不可复用 .po-tabs 类——render 的顶栏高亮逻辑会遍历 .po-tabs 按钮。
    const tabs = el('div', 'po-subtabs');
    const tabDefs = [['quiz', '客观题'], ['short', '短答与辨析'], ['contrast', '易混对照'], ['structure', '结构重建']];
    const current = route.params.tab ?? 'quiz';
    for (const [key, label] of tabDefs) {
      const button = el('button', null, label);
      if (key === current) button.setAttribute('aria-current', 'page');
      button.addEventListener('click', () => { location.hash = practiceHash({ tab: key, id: null, page: null }); });
      tabs.append(button);
    }
    root.append(tabs, el('p', 'po-muted', '所有题目为本模块原创练习（模型辅助制作，依据权威原文编写，非真题，未经教师审校）。多选题判定规则：完整命中——所选项与正确项完全一致才算正确。'));
    if (current === 'quiz') await buildQuizTab(root);
    else if (current === 'short') await buildShortTab(root);
    else if (current === 'contrast') await buildContrastTab(root);
    else await buildStructureTab(root);
  }

  async function buildQuizTab(root) {
    const filterRow = el('div', 'po-filter-grid');
    const controls = {};
    const addFilter = (key, label, options) => {
      const wrap = el('label', 'po-field', label);
      const select = el('select');
      select.id = `quiz-filter-${key}`;
      for (const [value, text] of options) {
        const option = el('option', null, text);
        option.value = value;
        select.append(option);
      }
      select.value = route.params[key] ?? '';
      controls[key] = select;
      select.addEventListener('change', () => {
        const patch = { [key]: select.value, page: null };
        if (key === 'chapter' && pointById.get(controls.point.value)?.chapterId !== select.value) patch.point = null;
        if (key === 'point' && select.value) patch.chapter = pointById.get(select.value)?.chapterId;
        location.hash = practiceHash(patch);
      });
      wrap.append(select);
      filterRow.append(wrap);
    };
    addFilter('chapter', '章节', [['', '全部章节'], ...[...chapterById.values()].filter((item) => item.status === 'ready').map((item) => [item.id, item.title])]);
    addFilter('point', '考点', [['', '全部考点'], ...POINTS.filter((item) => !route.params.chapter || item.chapterId === route.params.chapter).map((item) => [item.id, item.title])]);
    addFilter('type', '题型', [['', '全部题型'], ['single', '单选'], ['multi', '多选']]);
    addFilter('goal', '训练目标', [['', '全部训练目标'], ...[...new Set(QUESTIONS.map((item) => item.goal))].map((goal) => [goal, goalLabel(goal)])]);
    addFilter('status', '最近一次真实提交', [['', '全部状态'], ['unanswered', '未作答'], ['wrong', '最近答错'], ['uncertain', '答对但低信心 / 想复习'], ['correct', '正确且无低信心标记']]);
    const actions = el('div', 'po-row');
    const clear = el('button', 'po-ghost po-small', '清空筛选');
    clear.id = 'quiz-clear-filters';
    clear.addEventListener('click', () => { location.hash = '#/practice?tab=quiz'; });
    const wrong = goButton(practiceHash({ tab: 'quiz', status: 'wrong', page: null }), '错题回练');
    wrong.id = 'quiz-wrong-practice';
    actions.append(wrong, clear);
    const latest = latestQuizAnswers();
    const questions = QUESTIONS.filter((question) => inPracticeScope(question)
      && (!route.params.type || question.type === route.params.type)
      && (!route.params.goal || question.goal === route.params.goal)
      && (!route.params.status || quizStatus(latest.get(question.id)) === route.params.status));
    const pageCount = Math.max(1, Math.ceil(questions.length / 10));
    const page = Math.min(Math.max(Number.parseInt(route.params.page, 10) || 1, 1), pageCount);
    const count = el('p', 'po-muted', `符合条件 ${questions.length} 题 · 每页 10 题 · 第 ${page}/${pageCount} 页`);
    count.id = 'quiz-result-count';
    count.setAttribute('role', 'status');
    const list = testId(el('div'), 'quiz-list');
    for (const question of questions.slice((page - 1) * 10, page * 10)) list.append(quizCard(question));
    if (!questions.length) list.append(el('p', 'po-muted', '没有符合条件的题目，可清空筛选或切换范围。'));
    const pagination = el('div', 'po-row po-pagination');
    for (const [id, label, next] of [['prev', '上一页', page - 1], ['next', '下一页', page + 1]]) {
      const button = el('button', 'po-ghost po-small', label);
      button.id = `quiz-page-${id}`;
      button.disabled = next < 1 || next > pageCount;
      button.addEventListener('click', () => { location.hash = practiceHash({ page: next }); });
      pagination.append(button);
    }
    root.append(filterRow, actions, count, list, pagination);
  }

  function quizCard(question) {
    const card = testId(el('article', 'po-card'), 'quiz-card');
    card.id = `quiz-${question.id}`;
    card.dataset.questionId = question.id;
    const history = (store?.quizAnswers ?? []).filter((item) => item.questionId === question.id);
    card.append(el('p', 'po-muted', `${question.type === 'single' ? '单选' : '多选'} · ${goalLabel(question.goal)} · 难度 ${'★'.repeat(question.difficulty)}${history.length ? ` · 已作答 ${history.length} 次` : ''}`));
    card.append(el('p', null, question.stem));
    let draft;
    try { draft = JSON.parse(loadLocalDraft('quiz', question.id) || '{}'); } catch { draft = {}; }
    const answer = new Set(Array.isArray(draft?.selected) ? draft.selected.filter((key) => question.options.some((option) => option.key === key)) : []);
    let confidence = ['sure', 'unsure', 'guess'].includes(draft?.confidence) ? draft.confidence : null;
    let entry = null;
    let submitting = false;
    const inputs = [];
    const persist = () => saveLocalDraft('quiz', question.id, JSON.stringify({ selected: [...answer], confidence }));
    const optionNodes = new Map();
    for (const option of question.options) {
      const row = el('label', 'po-option');
      const input = el('input');
      input.type = question.type === 'single' ? 'radio' : 'checkbox';
      input.name = `q-${question.id}`;
      input.value = option.key;
      input.checked = answer.has(option.key);
      row.classList.toggle('selected', input.checked);
      inputs.push(input);
      input.addEventListener('change', () => {
        if (question.type === 'single') { answer.clear(); answer.add(option.key); }
        else if (input.checked) answer.add(option.key);
        else answer.delete(option.key);
        optionNodes.forEach((node, key) => node.classList.toggle('selected', answer.has(key)));
        persist();
        if (question.type === 'single') submitRow.hidden = false;
      });
      row.append(input, el('span', 'key', option.key), el('span', null, option.text));
      optionNodes.set(option.key, row);
      card.append(row);
    }
    const confidenceRow = el('div', 'po-row');
    confidenceRow.append(el('span', 'po-muted', '作答信心：'));
    for (const [value, label] of [['sure', '确定'], ['unsure', '犹豫'], ['guess', '猜的']]) {
      const radio = el('input');
      radio.type = 'radio'; radio.name = `conf-${question.id}`; radio.value = value;
      radio.checked = confidence === value;
      inputs.push(radio);
      radio.addEventListener('change', () => { confidence = value; persist(); });
      const wrap = el('label', 'po-check');
      wrap.append(radio, el('span', null, label));
      confidenceRow.append(wrap);
    }
    card.append(confidenceRow);
    const submitRow = el('div', 'po-row');
    submitRow.hidden = question.type === 'single' && !answer.size;
    const submit = testId(el('button', 'po-primary po-small', question.type === 'single' ? '确定' : '提交多选'), 'quiz-submit');
    const status = testId(el('p', 'po-hint'), 'quiz-save-status');
    status.setAttribute('role', 'status');
    const rememberEntry = (saved) => {
      const index = store.quizAnswers.findIndex((item) => item.id === saved.id);
      if (index >= 0) store.quizAnswers[index] = saved;
      else store.quizAnswers.push(saved);
    };
    const showResult = () => {
      const correctKeys = question.options.filter((option) => option.correct).map((option) => option.key);
      for (const [key, row] of optionNodes) {
        const option = question.options.find((item) => item.key === key);
        if (option.correct) row.classList.add('correct');
        else if (answer.has(key)) row.classList.add('wrong-pick');
        row.append(el('span', 'why', option.why));
      }
      submitRow.replaceChildren(testId(el('strong', entry.correct ? 'po-state-ok' : 'po-state-bad', entry.correct ? '✓ 判定：正确（完整命中）' : `✗ 判定：不正确（正确答案 ${correctKeys.join('、')}）`), 'quiz-verdict'));
      status.textContent = '本次作答已保存。';
      const related = el('p', null, '考查考点：');
      for (const pointId of question.pointIds) {
        const point = pointById.get(pointId);
        if (!point) continue;
        const link = el('button', 'po-source-label', point.title);
        link.addEventListener('click', () => { location.hash = `#/point/${pointId}`; });
        related.append(link, el('span', null, '　'));
      }
      submitRow.append(el('p', 'po-muted', question.explain), related,
        el('p', 'po-muted', `答案依据：${question.sourceRefs.map((ref) => `${ref.sourceId} ${ref.locator}`).join('；')}`));
      if (!entry.correct) {
        const errorRow = el('div', 'po-row');
        errorRow.append(el('span', 'po-muted', '错因（可选，将计入本次记录）：'));
        let draftKinds;
        try { draftKinds = JSON.parse(loadLocalDraft('quiz-errors', entry.id) || '[]'); } catch { draftKinds = []; }
        const kinds = new Set(Array.isArray(draftKinds) ? draftKinds : entry.errorKinds ?? []);
        for (const kind of ['概念混淆', '阶段错位', '漏条件', '材料对应不上', '记错表述']) {
          const check = el('input');
          check.type = 'checkbox';
          check.checked = kinds.has(kind);
          check.addEventListener('change', () => {
            if (check.checked) kinds.add(kind); else kinds.delete(kind);
            saveLocalDraft('quiz-errors', entry.id, JSON.stringify([...kinds]));
          });
          const label = el('label', 'po-check');
          label.append(check, el('span', null, kind));
          errorRow.append(label);
        }
        const record = testId(el('button', 'po-ghost po-small', '记录错因'), 'quiz-save-errors');
        record.addEventListener('click', async () => {
          if (record.disabled) return;
          record.disabled = true;
          try {
            entry = await bridge.recordQuiz({ answerId: entry.id, questionId: question.id, errorKinds: [...kinds] });
            rememberEntry(entry);
            status.textContent = '错因已记录，未新增作答次数。';
            toast(status.textContent);
          } catch (err) { status.textContent = `错因未保存：${err.message}，可重试。`; toast(status.textContent); }
          finally { record.disabled = false; }
        });
        errorRow.append(record);
        submitRow.append(errorRow);
      } else {
        const wantsReview = testId(el('button', 'po-ghost po-small', '答对但不确定？加入复习'), 'quiz-wants-review');
        wantsReview.addEventListener('click', async () => {
          if (wantsReview.disabled) return;
          wantsReview.disabled = true;
          try {
            if (!entry.wantsReview) {
              entry = await bridge.recordQuiz({ answerId: entry.id, questionId: question.id, wantsReview: true });
              rememberEntry(entry);
            }
            await bridge.schedulePoint({ pointId: question.pointIds[0], days: 2, reason: '练习反馈：低信心答对，安排复习' });
            status.textContent = '已记录并将该考点加入复习队列（2 天后），未新增作答次数。';
            wantsReview.textContent = '已加入复习';
            toast(status.textContent);
          } catch (err) {
            status.textContent = `加入复习未完成：${err.message}；本次作答已保存，可重试。`;
            toast(status.textContent);
            wantsReview.disabled = false;
          }
        });
        submitRow.append(wantsReview);
      }
    };
    submit.addEventListener('click', async () => {
      if (submitting || entry) return;
      if (!answer.size) { toast('请先选择选项。'); return; }
      persist();
      const correctKeys = question.options.filter((option) => option.correct).map((option) => option.key);
      const hit = correctKeys.length === answer.size && correctKeys.every((key) => answer.has(key));
      submitting = true;
      submit.disabled = true;
      inputs.forEach((input) => { input.disabled = true; });
      status.textContent = '正在保存本次作答……';
      try {
        entry = await bridge.recordQuiz({ questionId: question.id, selected: [...answer], correct: hit, confidence, contentVersion: CONTENT_VERSION });
        rememberEntry(entry);
        saveLocalDraft('quiz', question.id, '');
        showResult();
      } catch (err) {
        status.textContent = `保存失败：${err.message}；选择已保留，请重试。`;
        toast(status.textContent);
        inputs.forEach((input) => { input.disabled = false; });
      } finally {
        submitting = false;
        submit.disabled = Boolean(entry);
      }
    });
    submitRow.append(submit);
    card.append(submitRow, status);
    return card;
  }

  function goalLabel(goal) {
    return { memory: '记忆', discriminate: '辨析', explain: '理解', transfer: '迁移' }[goal] ?? goal;
  }

  async function buildShortTab(root) {
    const items = SHORTANSWERS.filter(inPracticeScope);
    if (!items.length) root.append(el('p', 'po-muted', '当前章节 / 考点范围没有短答或辨析练习。'));
    for (const item of items) {
      const card = el('article', 'po-card');
      card.id = `short-${item.id}`;
      card.append(el('p', 'po-muted', `${item.type === 'discriminate' ? '辨析' : '短答'} · ${goalLabel(item.goal)} · 训练要点：${item.trainingPoints.join('／')}`));
      card.append(el('p', null, item.stem));
      const saved = (store?.shortAnswers ?? []).find((entry) => entry.itemId === item.id);
      const answerBox = el('textarea');
      answerBox.rows = 6;
      answerBox.placeholder = '写出你的答案（判断题先给判断，再说明理由）……';
      answerBox.value = loadLocalDraft('short', item.id) || saved?.original || '';
      answerBox.addEventListener('input', () => saveLocalDraft('short', item.id, answerBox.value));
      card.append(answerBox);
      const actions = el('div', 'po-grade-row');
      const submit = el('button', 'po-primary po-small', '提交并查看参考');
      const refDetails = el('details', null);
      refDetails.append(el('summary', null, '参考要点（默认折叠；主动查看后会记录辅助状态）'));
      for (const line of item.reference) refDetails.append(el('p', null, line));
      refDetails.append(el('p', 'po-muted', `常见问题：${item.commonMisses.join('；')} · 参考组织方式仅为一种，允许符合题意的不同表达。`));
      refDetails.addEventListener('toggle', async () => {
        if (refDetails.open) {
          try {
            await bridge.recordShortAnswer({ itemId: item.id, original: answerBox.value, viewedReference: true, contentVersion: CONTENT_VERSION });
            await refreshStore();
          } catch { /* 折叠展开记录失败不阻塞阅读 */ }
        }
      });
      submit.addEventListener('click', async () => {
        if (!answerBox.value.trim()) { toast('请先写下你的答案。'); return; }
        try {
          await bridge.recordShortAnswer({ itemId: item.id, original: answerBox.value, viewedReference: refDetails.open, contentVersion: CONTENT_VERSION });
          await refreshStore();
          refDetails.open = true;
          toast('已保存原答。看参考后可修改补充，原答保留。');
          reviseWrap.hidden = false;
        } catch (err) { toast(err.message); }
      });
      const reviseWrap = el('div', null);
      reviseWrap.hidden = true;
      const reviseLabel = el('p', 'po-muted', '对照参考后的修改（保留修改前版本）：');
      const reviseBox = el('textarea');
      reviseBox.rows = 4;
      reviseBox.value = loadLocalDraft('short-revise', item.id) || saved?.revised || '';
      reviseBox.addEventListener('input', () => saveLocalDraft('short-revise', item.id, reviseBox.value));
      reviseWrap.append(reviseLabel, reviseBox);
      const gradeRow = el('div', 'po-grade-row');
      gradeRow.append(el('span', 'po-muted', '自评（个人记录，非官方评分）：'));
      for (const [value, label] of [['good', '要点基本覆盖'], ['partial', '覆盖一部分'], ['poor', '差距较大']]) {
        const button = el('button', 'po-ghost po-small', label);
        button.addEventListener('click', async () => {
          try {
            await bridge.recordShortAnswer({ itemId: item.id, original: answerBox.value, revised: reviseBox.value, selfGrade: value, viewedReference: true, contentVersion: CONTENT_VERSION });
            await refreshStore();
            toast('自评已记录。');
          } catch (err) { toast(err.message); }
        });
        gradeRow.append(button);
      }
      reviseWrap.append(gradeRow);
      if (saved) { reviseWrap.hidden = false; }
      actions.append(submit);
      card.append(actions, refDetails, reviseWrap);
      root.append(card);
    }
  }

  async function buildContrastTab(root) {
    const target = route.params.id ? CONTRASTS.find((item) => item.id === route.params.id) : null;
    const groups = (target ? [target] : CONTRASTS).filter(inPracticeScope);
    if (!groups.length) root.append(el('p', 'po-muted', '当前章节 / 考点范围没有易混对照练习。'));
    for (const contrast of groups) {
      const card = el('article', 'po-card');
      card.append(el('h3', null, contrast.title));
      const table = el('table', 'po-table');
      const head = el('tr', null);
      head.append(el('th', null, '维度'));
      for (const concept of contrast.concepts) head.append(el('th', null, concept));
      table.append(head);
      for (const dimension of contrast.dimensions) {
        const row = el('tr', null);
        row.append(el('td', null, dimension.name));
        for (const concept of contrast.concepts) row.append(el('td', null, dimension.values[concept] ?? '—'));
        table.append(row);
      }
      card.append(table);
      // 自测：先隐藏判断
      const practice = el('div', 'po-recall-card');
      practice.append(el('p', null, `自测：${contrast.practice.question}`));
      const reveal = el('button', 'po-ghost po-small', '先判断，再展开参考');
      const refBox = el('div', null);
      refBox.hidden = true;
      reveal.addEventListener('click', () => {
        refBox.hidden = false;
        reveal.disabled = true;
        for (const line of contrast.practice.reference) refBox.append(el('p', 'po-block', line));
      });
      practice.append(reveal, refBox);
      card.append(practice);
      card.append(el('p', 'po-muted', `依据：${contrast.sourceRefs.map((ref) => ref.sourceId).join('、')} · ${contrast.version}`));
      root.append(card);
    }
  }

  async function buildStructureTab(root) {
    const target = route.params.id ? STRUCTURES.find((item) => item.id === route.params.id) : null;
    const groups = (target ? [target] : STRUCTURES).filter(inPracticeScope);
    if (!groups.length) root.append(el('p', 'po-muted', '当前章节 / 考点范围没有结构重建练习。'));
    for (const structure of groups) {
      const card = el('article', 'po-card');
      card.append(el('h3', null, structure.title));
      card.append(el('p', 'po-muted', structure.instruction));
      const resultArea = el('div', null);
      if (structure.kind === 'order') {
        // 打乱展示，从记忆选择次序（键盘路径：select 可聚焦）
        const shuffled = [...structure.items].sort(() => Math.random() - 0.5);
        const selects = new Map();
        for (const item of shuffled) {
          const row = el('div', 'po-order-item');
          const select = el('select');
          for (let i = 1; i <= structure.items.length; i++) {
            const option = el('option', null, `第 ${i} 步`);
            option.value = String(i);
            select.append(option);
          }
          selects.set(item.id, { select, item });
          row.append(select, el('span', null, item.label));
          card.append(row);
        }
        const submit = el('button', 'po-primary po-small', '提交排序');
        submit.addEventListener('click', async () => {
          let allCorrect = true;
          for (const { select, item } of selects.values()) {
            const chosen = Number(select.value);
            const ok = chosen === item.order;
            if (!ok) allCorrect = false;
            select.disabled = true;
            select.closest('.po-order-item').classList.add(ok ? 'locked-ok' : 'locked-bad');
          }
          submit.disabled = true;
          const feedback = el('p', allCorrect ? 'po-state-ok' : 'po-state-bad',
            allCorrect ? '✓ 全部正确。' : '有错位，正确顺序见下方参考。');
          const ref = el('details', null);
          ref.append(el('summary', null, '正确顺序与逻辑链'));
          ref.open = !allCorrect;
          for (const line of structure.reference) ref.append(el('p', null, line));
          resultArea.append(feedback, ref);
          try {
            await bridge.recordStructure({ itemId: structure.id, kind: 'order', response: [...selects.values()].map(({ select, item }) => `${select.value}:${item.id}`), correct: allCorrect, contentVersion: CONTENT_VERSION });
            await refreshStore();
          } catch (err) { toast(err.message); }
        });
        card.append(submit, resultArea);
      } else {
        // 框架填空（从记忆填写，可核对）
        const inputs = new Map();
        for (const blank of structure.blanks) {
          const field = el('label', 'po-field', blank.cue.replace('＿＿＿＿', '（　）'));
          const input = el('input');
          input.value = loadLocalDraft('structure', blank.id);
          input.addEventListener('input', () => saveLocalDraft('structure', blank.id, input.value));
          inputs.set(blank.id, { input, blank });
          field.append(input);
          card.append(field);
        }
        const submit = el('button', 'po-primary po-small', '提交核对');
        submit.addEventListener('click', async () => {
          let allCorrect = true;
          const lines = [];
          for (const { input, blank } of inputs.values()) {
            const normalize = (value) => String(value ?? '').trim();
            const ok = [blank.answer, ...(blank.alternates ?? [])]
              .some((candidate) => normalize(input.value) === normalize(candidate));
            if (!ok) allCorrect = false;
            input.disabled = true;
            input.style.borderColor = ok ? 'var(--ok)' : 'var(--bad)';
            lines.push(`${blank.cue} → ${blank.answer}${ok ? '' : `（你写的是：${input.value || '空'}）`}`);
          }
          submit.disabled = true;
          resultArea.append(el('p', allCorrect ? 'po-state-ok' : 'po-state-bad', allCorrect ? '✓ 全部正确。' : '存在偏差，逐空核对如下：'));
          const list = el('div', null);
          for (const line of lines) list.append(el('p', 'po-block', line));
          resultArea.append(list);
          try {
            await bridge.recordStructure({ itemId: structure.id, kind: 'outline', response: [...inputs.values()].map(({ input, blank }) => `${blank.id}=${input.value}`), correct: allCorrect, contentVersion: CONTENT_VERSION });
            await refreshStore();
          } catch (err) { toast(err.message); }
        });
        card.append(submit, resultArea);
      }
      card.append(el('p', 'po-muted', `依据：${structure.sourceRefs.map((ref) => ref.sourceId).join('、')} · ${structure.version}`));
      root.append(card);
    }
  }

  // ============ 材料训练 ============
  async function buildMaterials(root) {
    root.append(el('h1', null, '材料与主观题训练'));
    root.append(el('p', 'po-muted', '引导模式按"找材料证据 → 选理论 → 说明联系 → 组织答案"四步推进；练熟后用独立模式撤去提示。草稿自动保存，重启可恢复。反馈维度为训练参考，非官方阅卷标准。'));
    for (const group of MATERIALS) {
      const chapter = chapterById.get(group.chapterId);
      const card = el('article', 'po-card clickable');
      const savedCount = (store?.materialWork ?? []).filter((item) => item.groupId === group.id).length;
      card.append(el('h3', null, group.title),
        el('p', 'po-muted', `${chapter.title} · ${group.questions.length} 个设问${savedCount ? ` · 已有 ${savedCount} 份草稿` : ''}`));
      card.addEventListener('click', () => { location.hash = `#/material/${group.id}`; });
      root.append(card);
    }
  }

  async function buildMaterial(root) {
    // 按题保留当前页面会话中的未确认完整草稿。挂在函数自身，既跨路由重建，
    // 又让独立的生产函数测试能够完整截取这个 seam。
    const materialDraftSessions = (buildMaterial._draftSessions ??= new Map());
    const materialSteps = (entry) => ({
      evidence: entry?.steps?.evidence ?? '', theory: entry?.steps?.theory ?? '',
      link: entry?.steps?.link ?? '', answer: entry?.steps?.answer ?? '',
    });
    const materialSavedSignature = (entry) => entry ? JSON.stringify({
      savedAt: entry.savedAt ?? entry.updatedAt ?? null, steps: materialSteps(entry),
    }) : null;
    const group = MATERIALS.find((item) => item.id === (route.params.id ?? route.parts[1]));
    if (!group) {
      root.append(el('div', 'po-banner', '材料组不存在。'));
      return;
    }
    await refreshStore();
    root.append(el('h1', null, group.title));
    const chapter = chapterById.get(group.chapterId);
    root.append(el('p', 'po-muted', `${chapter.title} · 材料来源：${group.material.kind === 'sourced' ? `${sourceLabel(group.material.sourceId)}（${group.material.locator}）` : '原创教学情境（明确标注，非新闻事实）'}`));
    root.append(el('div', 'po-material-text', group.material.text));

    for (const question of group.questions) {
      const saved = (store?.materialWork ?? []).find((item) => item.questionId === question.id);
      const savedSignature = materialSavedSignature(saved);
      let draftSession = materialDraftSessions.get(question.id);
      if (draftSession && draftSession.savedSignature !== savedSignature) {
        // A persistence refresh/import supersedes an in-memory, unconfirmed snapshot.
        materialDraftSessions.delete(question.id);
        draftSession = null;
      }
      const card = el('article', 'po-card');
      card.append(el('h3', null, question.prompt));
      const modeRow = el('div', 'po-row');
      const guidedToggle = el('button', 'po-ghost po-small', '切换为独立作答（撤去引导）');
      let useGuided = true;
      guidedToggle.addEventListener('click', () => {
        useGuided = !useGuided;
        guidedToggle.textContent = useGuided ? '切换为独立作答（撤去引导）' : '返回引导模式';
        stepArea.replaceChildren();
        if (useGuided) buildGuidedSteps(); else buildIndependent();
      });
      modeRow.append(el('span', 'po-muted', '当前模式：'), guidedToggle);
      card.append(modeRow);

      const stepArea = el('div', null);
      const boxes = { evidence: null, theory: null, link: null, answer: null };
      // 每个问题只创建一组输入框；切换模式仅移动节点，未显示的步骤继续保留。
      const getBox = (key, rows) => {
        if (!boxes[key]) {
          const box = el('textarea');
          box.value = draftSession?.steps?.[key]
            ?? (saved?.steps?.[key] !== undefined ? saved.steps[key] : loadLocalDraft(`material-${question.id}`, key));
          box.addEventListener('input', () => {
            saveLocalDraft(`material-${question.id}`, key, box.value);
            autoSave();
          });
          boxes[key] = box;
        }
        boxes[key].rows = rows;
        return boxes[key];
      };
      const currentSteps = () => Object.fromEntries(Object.entries(boxes)
        .map(([key, box]) => [key, box?.value
          ?? materialDraftSessions.get(question.id)?.steps?.[key]
          ?? saved?.steps?.[key]
          ?? loadLocalDraft(`material-${question.id}`, key)
          ?? '']));
      const saveSnapshot = async (steps, options = {}, expectedSession = null) => {
        const snapshot = { ...steps };
        await refreshStore();
        const currentSaved = (store?.materialWork ?? []).find((item) => item.questionId === question.id);
        const currentSignature = materialSavedSignature(currentSaved);
        const activeSession = materialDraftSessions.get(question.id);
        if (expectedSession && activeSession !== expectedSession) return;
        if (activeSession && activeSession.savedSignature !== currentSignature) {
          // Import or another writer won after this snapshot was captured; never overwrite it.
          if (materialDraftSessions.get(question.id) === activeSession) materialDraftSessions.delete(question.id);
          return;
        }
        const signature = activeSession?.savedSignature ?? currentSignature;
        const session = activeSession ?? { steps: snapshot, savedSignature: signature };
        materialDraftSessions.set(question.id, session);
        await bridge.saveMaterial({ groupId: group.id, questionId: question.id, steps: snapshot,
          ...options, contentVersion: CONTENT_VERSION });
        await refreshStore();
        const persisted = (store?.materialWork ?? []).find((item) => item.questionId === question.id);
        if (!persisted || JSON.stringify(materialSteps(persisted)) !== JSON.stringify(snapshot)) return;
        const nextSignature = materialSavedSignature(persisted);
        if (materialDraftSessions.get(question.id) === session) {
          materialDraftSessions.delete(question.id);
        } else {
          const newerSession = materialDraftSessions.get(question.id);
          if (newerSession?.savedSignature === signature) newerSession.savedSignature = nextSignature;
        }
      };
      const autoSave = () => {
        const steps = currentSteps();
        const currentSaved = (store?.materialWork ?? []).find((item) => item.questionId === question.id);
        const session = { steps: { ...steps }, savedSignature: materialSavedSignature(currentSaved) };
        materialDraftSessions.set(question.id, session);
        debounce(`material-${question.id}`, async () => {
          if (materialDraftSessions.get(question.id) !== session) return;
          await saveSnapshot(steps, { viewedReference: false }, session);
        }, 900);
      };
      function buildGuidedSteps() {
        const steps = [['evidence', '第一步 · 找材料证据', question.guided.stepEvidence],
          ['theory', '第二步 · 选用理论', question.guided.stepTheory],
          ['link', '第三步 · 说明联系', question.guided.stepLink],
          ['answer', '第四步 · 组织答案', question.guided.stepCompose]];
        steps.forEach(([key, title, cue], index) => {
          const block = el('div', 'po-block');
          block.append(el('p', null, `${title}　`), el('p', 'po-muted', cue));
          block.append(getBox(key, 3));
          stepArea.append(block);
        });
      }
      function buildIndependent() {
        const block = el('div', 'po-block');
        block.append(el('p', null, '独立作答（不看步骤提示）'));
        block.append(getBox('answer', 8));
        stepArea.append(block);
      }
      buildGuidedSteps();
      card.append(stepArea);
      card.append(el('p', 'po-hint', '草稿会自动保存（含未提交内容）。'));

      const submit = el('button', 'po-primary po-small', '提交本问作答');
      const refDetails = el('details', null);
      refDetails.append(el('summary', null, '参考要点与常见问题（默认折叠；查看后标记为辅助状态）'));
      for (const line of question.reference) refDetails.append(el('p', null, line));
      refDetails.append(el('p', 'po-muted', `常见问题：${question.commonIssues.join('；')}`));
      refDetails.addEventListener('toggle', async () => {
        if (refDetails.open) {
          try {
            await saveSnapshot(currentSteps(), { viewedReference: true });
          } catch { /* 记录失败不阻塞阅读 */ }
        }
      });
      submit.addEventListener('click', async () => {
        try {
          const submittedSteps = currentSteps();
          await saveSnapshot(submittedSteps, { submitted: true });
          refDetails.open = true;
          toast('已提交。参考要点供对照，可继续修改后再次提交。');
          gradeWrap.hidden = false;
        } catch (err) { toast(err.message); }
      });
      const gradeWrap = el('div', 'po-grade-row');
      gradeWrap.hidden = !saved?.submittedAt;
      gradeWrap.append(el('span', 'po-muted', '按训练维度自评（个人记录）：'));
      for (const [value, label] of [['good', '切题、理论、证据、联系都较好'], ['partial', '部分维度欠缺'], ['poor', '需要重做']]) {
        const button = el('button', 'po-ghost po-small', label);
        button.addEventListener('click', async () => {
          try {
            await bridge.saveMaterial({ groupId: group.id, questionId: question.id, steps: {
              evidence: boxes.evidence.value, theory: boxes.theory.value, link: boxes.link.value, answer: boxes.answer.value,
            }, selfGrade: value, contentVersion: CONTENT_VERSION });
            await refreshStore();
            toast('自评已记录。');
          } catch (err) { toast(err.message); }
        });
        gradeWrap.append(button);
      }
      card.append(submit, refDetails, gradeWrap);
      if (saved?.submittedAt) refDetails.open = false;
      root.append(card);
    }

    // 独立模式任务（未见参考的新材料运用）
    if (group.independent) {
      const card = el('article', 'po-card');
      card.append(el('h3', null, '独立作答（撤去引导，不计入辅助前表现）'));
      card.append(el('p', null, group.independent.prompt));
      card.append(el('p', 'po-muted', group.independent.note));
      root.append(card);
    }
  }

  // ============ 学习记录 ============
  async function buildRecords(root) {
    root.append(el('h1', null, '学习记录'));
    root.append(el('p', 'po-muted', '以下为真实记录，样本量如实显示，不合成"掌握率"。阅读完成、当场作答、提示后作答、延迟复测、新材料运用分开统计。'));
    const states = Object.entries(store?.pointStates ?? {});
    const recall = store?.recallAnswers ?? [];
    const stats = el('div', 'po-stat-grid');
    stats.append(
      statCard(states.filter(([, state]) => state.readingDone).length, '标记读完的考点（阅读进度，不等于掌握）'),
      statCard(recall.filter((item) => item.mode === 'first' && !item.cantAnswer && item.hintLevel === 0).length, '当场独立作答（首学·无提示）'),
      statCard(recall.filter((item) => item.hintLevel > 0).length, '使用提示后作答'),
      statCard(recall.filter((item) => item.cantAnswer).length, '标记"暂时不会"'),
      statCard(recall.filter((item) => item.mode === 'delayed').length, '延迟复测（独立复测）'),
      statCard(recall.filter((item) => item.mode === 'correction').length, '纠错重答（看参考后）'),
      statCard((store?.quizAnswers ?? []).length, '客观题作答'),
      statCard((store?.quizAnswers ?? []).filter((item) => item.correct).length, '客观题答对'),
      statCard((store?.shortAnswers ?? []).length, '短答/辨析已作答'),
      statCard((store?.materialWork ?? []).filter((item) => item.submittedAt).length, '材料训练已提交'),
      statCard((store?.materialWork ?? []).filter((item) => !item.submittedAt).length, '材料训练草稿'),
      statCard(Object.values(store?.reviewLog ?? {}).reduce((sum, count) => sum + count, 0), '到期复习完成次数'),
    );
    root.append(stats);
    const details = el('details', null);
    details.append(el('summary', null, `最近作答明细（闭卷 ${recall.length} 条）`));
    for (const record of [...recall].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30)) {
      const point = pointById.get(record.pointId);
      details.append(el('p', 'po-muted', `${fmtDate(record.at)} · ${point?.title ?? record.pointId} · ${{ first: '首学', delayed: '延迟', correction: '纠错' }[record.mode]} · ${record.cantAnswer ? '不会' : record.hintLevel ? `提示${record.hintLevel}` : '独立'}`));
    }
    root.append(details);
  }

  // ============ 来源与版本 ============
  async function buildAbout(root) {
    root.append(el('h1', null, '来源与版本'));
    root.append(honestBanner());

    root.append(el('h2', null, '考试配置核验状态'));
    root.append(el('p', null, `${EXAM.region} · ${EXAM.examType} · ${EXAM.subject}`));
    for (const fact of EXAM.verifiedFacts) {
      root.append(el('p', null, `已核验（${fact.year}）：${fact.facts}（来源 ${fact.sourceId}，核验日期 ${fact.verifiedOn}）`));
    }
    for (const item of EXAM.pendingItems) {
      root.append(el('p', 'po-status-pending', `待核验 · ${item.key}：${item.note}`));
    }
    root.append(el('p', 'po-muted', EXAM.contentApplicability.statement));

    root.append(el('h2', null, '来源表（历史核对记录）'));
    const table = el('table', 'po-table');
    const head = el('tr', null);
    for (const label of ['ID', '来源', '类型', '记录范围', '状态']) head.append(el('th', null, label));
    table.append(head);
    const kindLabel = { 'official-exam': '正式考试材料', authority: '权威原文／教材结构', original: '原创', secondary: '二手' };
    for (const source of SOURCES) {
      const row = el('tr', null);
      row.append(
        el('td', null, source.id),
        el('td', null, `${source.title}${source.url ? `（${source.url}）` : ''}`),
        el('td', null, kindLabel[source.kind] ?? source.kind),
        el('td', null, source.accessedRanges.join('；')),
        el('td', null, `${source.status === 'verified' ? '已核对' : source.status}（${source.verifiedOn}）`),
      );
      table.append(row);
    }
    root.append(table);
    root.append(el('p', 'po-muted', '注：公开版提供自写学习概述，非文献或教材原文；来源链接与核对日期沿用历史记录，不表示本次重新核读或已获转载授权。教材目录仅用于课程结构，不证明指定版本或考试覆盖。'));

    const chapters = [...chapterById.values()];
    const readyChapters = chapters.filter((chapter) => chapter.status === 'ready');
    root.append(el('h2', null, '内容状态与统计'));
    root.append(el('p', null,
      `当前课程目录 ${COURSES.length} 门课程、${chapters.length} 个章节目录项（含导论、结语），已开放 ${readyChapters.length} 项、待制作 ${chapters.length - readyChapters.length} 项；已开放内容共 ${POINTS.length} 个考点；`
      + `客观题 ${QUESTIONS.length} 道（含多选 ${QUESTIONS.filter((item) => item.type === 'multi').length} 道）、短答/辨析 ${SHORTANSWERS.length} 道、材料训练 ${MATERIALS.length} 组、易混对照 ${CONTRASTS.length} 组、结构练习 ${STRUCTURES.length} 组。内容版本 ${CONTENT_VERSION}。内容开放不代表教材全覆盖或考试覆盖。`));
    root.append(el('p', null, '教师审校状态：全部内容尚未送审（teacherReview 为空）。界面中的"自评"均为个人记录，不是官方评分。'));
    root.append(el('p', null, '复习规则：首学次日到期，间隔 [1,3,7,16,35] 天（记得递进／模糊不变／忘记归零次日）。该规则为本产品规则，未经学习效果实验验证，不沿用英语模块数值。'));
  }

  // ============ 搜索 ============
  const textbookTitles = { maodang: '毛泽东思想和中国特色社会主义理论体系概论（2023年版）', xigai: '习近平新时代中国特色社会主义思想概论' };
  const bookCache = new Map();
  async function getBook(id) {
    if (!Object.hasOwn(textbookTitles, id)) throw new Error('未知教材');
    if (bookCache.has(id)) return bookCache.get(id);
    const raw = await bridge.textbook(id);
    const lines = raw.replace(/\r\n/g, '\n').split('\n');
    const chapters = [];
    for (let i = 0; i < lines.length; i++) {
      const match = /^# (.+)$/.exec(lines[i]);
      if (match && match[1] !== '目录（自动生成）') chapters.push({ title: match[1], start: i, end: lines.length });
    }
    chapters.forEach((chapter, index) => { chapter.end = chapters[index + 1]?.start ?? lines.length; });
    const book = { lines, chapters };
    bookCache.set(id, book);
    return book;
  }
  function textbookRoute(id, chapter, line) {
    const params = new URLSearchParams({ chapter: String(chapter) });
    if (line !== undefined) params.set('line', String(line));
    return `#/textbook/${id}?${params}`;
  }
  async function buildTextbooks(root) {
    root.append(el('h1', null, '教材阅读'));
    root.append(el('p', 'po-banner', '教材来自你提供的本地 Markdown 转换稿；文字和插图依赖原文件位置。转换内容尚未逐页核对原 PDF，考试范围以当年正式文件为准。'));
    for (const [id, title] of Object.entries(textbookTitles)) {
      const card = el('article', 'po-card');
      card.append(el('h2', null, title));
      try {
        const book = await getBook(id);
        card.append(el('p', 'po-muted', `${book.chapters.length} 个正文目录项 · 按章、节阅读`));
        let last = '';
        try { last = localStorage.getItem(`po-textbook:${id}`) ?? ''; } catch { /* 可继续阅读 */ }
        card.append(goButton(textbookRoute(id, last || 0), last ? '继续阅读' : '开始阅读'));
      } catch (error) { card.append(el('p', 'po-status-pending', error.message)); }
      root.append(card);
    }
  }
  async function buildTextbook(root) {
    const id = route.parts[1];
    const book = await getBook(id);
    const requested = route.params.chapter ?? '0';
    let index = /^\d+$/.test(requested) ? Number(requested) : book.chapters.findIndex((chapter) => chapter.title === requested || chapter.title.startsWith(`${requested} `));
    if (index < 0 || index >= book.chapters.length) { root.append(el('p', 'po-banner', '未找到对应教材章节，请从教材目录选择。')); return; }
    const chapter = book.chapters[index];
    try { localStorage.setItem(`po-textbook:${id}`, String(index)); } catch { /* 不影响阅读 */ }
    root.append(el('h1', null, textbookTitles[id]));
    root.append(el('p', 'po-muted', '本地教材转换稿 · 章节阅读位置保存在本机 · 原文未逐页核对'));
    const nav = el('div', 'po-row po-textbook-nav');
    const label = el('label', null, '章节目录 ');
    const select = el('select');
    select.setAttribute('aria-label', '选择教材章节');
    book.chapters.forEach((item, i) => { const option = el('option', null, item.title); option.value = String(i); select.append(option); });
    select.value = String(index);
    select.addEventListener('change', () => { location.hash = textbookRoute(id, select.value); });
    label.append(select);
    nav.append(goButton('#/textbooks', '返回教材'), label);
    if (index > 0) nav.append(goButton(textbookRoute(id, index - 1), '上一章'));
    if (index + 1 < book.chapters.length) nav.append(goButton(textbookRoute(id, index + 1), '下一章'));
    root.append(nav);
    const sections = el('nav', 'po-textbook-sections');
    sections.setAttribute('aria-label', '本章目录');
    for (let i = chapter.start + 1; i < chapter.end; i++) {
      const match = /^(#{2,3})\s+(.+)$/.exec(book.lines[i]);
      if (!match) continue;
      const button = el('button', 'po-ghost po-small', match[2]);
      button.addEventListener('click', () => document.getElementById(`book-line-${i}`)?.scrollIntoView({ block: 'start' }));
      sections.append(button);
    }
    if (sections.childElementCount) root.append(sections);
    const article = el('article', 'po-textbook-body');
    root.append(article);
    let paragraph = [];
    const flush = () => { if (paragraph.length) { article.append(el('p', null, paragraph.join(' '))); paragraph = []; } };
    for (let i = chapter.start; i < chapter.end; i++) {
      const line = book.lines[i].trim();
      const heading = /^(#{1,3})\s+(.+)$/.exec(line);
      const image = /^!\[([^\]]*)\]\((?:毛概插图|习概插图)\/([^/)]+)\)$/.exec(line);
      if (heading) { flush(); const node = el(`h${Math.min(heading[1].length + 1, 4)}`, null, heading[2]); node.id = `book-line-${i}`; article.append(node); }
      else if (image) {
        flush(); const figure = el('figure'); const img = el('img'); img.alt = image[1] || '教材插图'; img.loading = 'lazy'; figure.append(img); article.append(figure);
        bridge.textbookImage(id, image[2]).then((url) => { img.src = url; }).catch(() => { figure.replaceChildren(el('p', 'po-muted', `插图无法加载：${image[2]}`)); });
      } else if (!line) flush();
      else { if (!paragraph.length) { const marker = el('span'); marker.id = `book-line-${i}`; article.append(marker); } paragraph.push(line); }
    }
    flush();
    if (route.params.line && /^\d+$/.test(route.params.line)) requestAnimationFrame(() => document.getElementById(`book-line-${route.params.line}`)?.scrollIntoView({ block: 'center' }));
  }
  async function buildSearch(root) {
    const query = (route.params.q ?? '').trim();
    root.append(el('h1', null, `检索：${query}`));
    const lowered = query.toLowerCase();
    const hits = POINTS.filter((point) =>
      [point.title, point.learnQuestion, ...point.tags, ...point.keyPoints.map((key) => key.text),
        ...point.explanation, point.relations.notes].join(' ').toLowerCase().includes(lowered));
    root.append(el('p', 'po-muted', `命中 ${hits.length} 个考点：`));
    const grid = el('div', 'po-grid');
    for (const point of hits) grid.append(pointCard(point));
    root.append(grid);
    root.append(el('h2', null, '教材原文'));
    for (const [id, title] of Object.entries(textbookTitles)) {
      root.append(el('h3', null, title));
      try {
        const book = await getBook(id);
        let count = 0;
        for (let c = 0; c < book.chapters.length; c++) {
          const chapter = book.chapters[c];
          for (let i = chapter.start; i < chapter.end; i++) {
            const text = book.lines[i].trim();
            const at = text.toLowerCase().indexOf(lowered);
            if (at < 0 || /^!\[/.test(text)) continue;
            count++;
            if (count > 40) continue;
            const row = el('div', 'po-card');
            let anchor = i;
            while (anchor > chapter.start && book.lines[anchor - 1].trim() && !/^#{1,3}\s/.test(book.lines[anchor - 1].trim()) && !/^!\[/.test(book.lines[anchor - 1].trim())) anchor--;
            row.append(el('p', 'po-muted', chapter.title), el('p', null, `${at > 45 ? '…' : ''}${text.slice(Math.max(0, at - 45), at + query.length + 75)}${text.length > at + query.length + 75 ? '…' : ''}`), goButton(textbookRoute(id, c, anchor), '定位原文'));
            root.append(row);
          }
        }
        root.append(el('p', 'po-muted', count ? `命中 ${count} 处${count > 40 ? '，显示前 40 处' : ''}。` : '未找到相关原文。'));
      } catch (error) { root.append(el('p', 'po-status-pending', error.message)); }
    }
  }

  // ============ 联动对话框 ============
  function openNoteDialog(point) {
    const dialog = $('#dlg-note');
    $('#note-title').value = point.title;
    $('#note-body').value = `【学习问题】${point.learnQuestion}\n\n【准确要点】\n${point.keyPoints.map((key) => `- ${key.text}（${key.sourceId}）`).join('\n')}\n\n（来自政治模块 · 内容版本 ${CONTENT_VERSION} · 考点 ${point.id}）`;
    $('#note-tags').value = '政治 毛概';
    $('#note-context-hint').textContent = `将记录学习位置：政治模块 · 考点 ${point.id}（${point.title}），保存后可在随心记中一键返回。`;
    dialog.showModal();
    dialog.onclose = async () => {
      if (dialog.returnValue !== 'ok') return;
      try {
        const saved = await bridge.saveNoteToQuickNotes({
          title: $('#note-title').value,
          body: $('#note-body').value,
          tags: $('#note-tags').value.split(/\s+/).filter(Boolean),
          link: {
            // 模块路由格式与平台一致（不含 # 前缀），随心记可据此返回原学习位置。
            route: location.hash.startsWith('#') ? location.hash.slice(1) : location.hash,
            label: '政治学习内容',
            resource: `考点 ${point.id} · ${point.title} · ${CONTENT_VERSION}`,
          },
        });
        toast(`已保存到随心记：${saved.title}`);
      } catch (err) { toast(err.message); }
    };
  }

  function openTaskDialog(defaultTitle) {
    const dialog = $('#dlg-task');
    $('#task-title').value = defaultTitle;
    $('#task-priority').value = '1';
    $('#task-due').value = '';
    dialog.showModal();
    dialog.onclose = async () => {
      if (dialog.returnValue !== 'ok') return;
      try {
        const result = await bridge.addPlanTask({
          title: $('#task-title').value,
          priority: Number($('#task-priority').value),
          dueDate: $('#task-due').value || null,
          tags: ['政治'],
        });
        if (result?.ok) toast(`已创建学习计划任务：${result.title}`);
        else toast(`创建失败：${result?.error ?? '未知错误'}`);
      } catch (err) { toast(err.message); }
    };
  }

  // ============ 导出导入 ============
  $('#btn-export').addEventListener('click', async () => {
    try {
      const result = await bridge.exportFile();
      if (!result.canceled) toast(`已导出到 ${result.filePath}（闭卷作答 ${result.recallAnswers} 条、客观题 ${result.quizAnswers} 条）。`);
    } catch (err) { toast(err.message); }
  });
  $('#btn-import').addEventListener('click', async () => {
    try {
      const picked = await bridge.importPick();
      if (picked.canceled) return;
      const dialog = $('#dlg-import');
      $('#import-summary').textContent =
        `文件：${picked.file}\n导出时间：${picked.exportDate}\n闭卷作答 ${picked.recallAnswers} 条、客观题 ${picked.quizAnswers} 条、`
        + `短答 ${picked.shortAnswers} 条、材料 ${picked.materialWork} 份、考点状态新增 ${picked.statesAdded} 个`
        + `${picked.stateConflicts ? `（${picked.stateConflicts} 个已存在的考点状态按保留现有处理）` : ''}`;
      dialog.showModal();
      dialog.onclose = async () => {
        if (dialog.returnValue !== 'ok') return;
        try {
          const applied = await bridge.importConfirm(picked.token);
          toast(`导入完成：闭卷作答 ${applied.recallAnswers} 条、客观题 ${applied.quizAnswers} 条。`);
          await refreshStore();
          render();
        } catch (err) { toast(err.message); }
      };
    } catch (err) { toast(err.message); }
  });

  // ============ 顶栏与启动 ============
  $('#global-search').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.value.trim()) {
      location.hash = `#/search?q=${encodeURIComponent(event.target.value.trim())}`;
    }
  });
  $$('.po-topbar [data-route]').forEach((button) => {
    button.addEventListener('click', () => { location.hash = button.dataset.route; });
  });
  window.addEventListener('hashchange', () => { void render(); });

  (async () => {
    try {
      await refreshStore();
    } catch (err) {
      view.append(el('div', 'po-banner', `学习记录加载失败：${err.message}`));
    }
    await render();
  })();
})();
