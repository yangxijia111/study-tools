import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

// 政治理论模块源码桌面验收：真实启动工作台，覆盖第一章基础单元、第二章内容与来源展示、考点检索、
// 闭卷先答再看与辅助状态落盘、客观题判定与错因、短答/对照/结构练习、材料训练草稿与提交、
// 到期队列（隔离测试数据推进日期）与延后、随心记与学习计划联动、导出导入预览与冲突、
// 旧版升级参考防泄漏、保存失败草稿保留与重试、刷新重载与重启恢复、新用户推荐与小窗口布局。
if (!buildsReady()) throw new Error('请先执行 npm run build。');
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const executablePath = benchRequire('electron');
const reportDir = inside('artifacts/politics-e2e');
const profileArg = 'artifacts/politics-e2e/profile';
const profileDir = inside('artifacts/politics-e2e/profile');
// 测试使用隔离数据目录，绝不触碰真实 .study-tools-data。
fs.rmSync(profileDir, { recursive: true, force: true });
fs.mkdirSync(reportDir, { recursive: true });
const results = [];
const logs = [];
const pageErrors = [];
let application;

const readStore = () => JSON.parse(fs.readFileSync(path.join(profileDir, 'politics', 'politics.json'), 'utf8'));
const writeStore = (store) => fs.writeFileSync(path.join(profileDir, 'politics', 'politics.json'), `${JSON.stringify(store, null, 1)}\n`, 'utf8');

async function check(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, durationMs: Date.now() - started, detail });
    console.log(`PASS ${name}`, detail === undefined ? '' : JSON.stringify(detail));
    return detail;
  } catch (err) {
    results.push({ name, ok: false, error: err.stack });
    throw err;
  }
}

async function launch() {
  const app = await _electron.launch({
    executablePath, args: [root, `--study-data=${profileArg}`], cwd: root, env: localEnv(), timeout: 30000,
  });
  app.process().stdout?.on('data', (data) => logs.push(data.toString()));
  app.process().stderr?.on('data', (data) => logs.push(data.toString()));
  app.context().on('page', (page) => {
    page.on('pageerror', (error) => pageErrors.push({ url: page.url(), message: error.message }));
    page.on('console', (message) => {
      if (message.type() === 'error') logs.push(`\n[renderer ${page.url()}] ${message.text()}`);
    });
  });
  return app;
}

async function getModulePage(id) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const page = application.context().pages().find((p) => p.url().startsWith(`study://${id}/`));
    if (page) { await page.waitForLoadState('domcontentloaded'); return page; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`没有发现 ${id} 的页面。页面：${application.context().pages().map((p) => p.url()).join(', ')}`);
}

async function openPolitics(hub) {
  const result = await hub.evaluate(() => window.studyTools.open('politics'));
  assert.equal(result.ok, true);
  const page = await getModulePage('politics');
  await page.waitForSelector('#app .po-main');
  return page;
}

function localDate(days = 0) {
  const target = new Date();
  target.setDate(target.getDate() + days);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
}
const tomorrow = () => localDate(1);

async function openQuiz(page, questionId) {
  // 从公开筛选器进入题目；不假设整个题库同时渲染，也不绕过 UI 调用作答 bridge。
  const question = await page.evaluate((id) => [...window.POLITICS_QUESTIONS_MAODANG, ...window.POLITICS_QUESTIONS_XIGAI].find((item) => item.id === id), questionId);
  assert(question, `题库不存在 ${questionId}`);
  await page.locator('.po-tabs button', { hasText: '专项练习' }).click();
  await page.locator('#quiz-clear-filters').click();
  await expect(page.locator('#quiz-filter-chapter')).toHaveValue('');
  await page.locator('#quiz-filter-chapter').selectOption(question.chapterId);
  await expect(page.locator('#quiz-filter-chapter')).toHaveValue(question.chapterId);
  await page.locator('#quiz-filter-point').selectOption(question.pointIds[0]);
  await expect(page.locator('#quiz-filter-point')).toHaveValue(question.pointIds[0]);
  const card = page.locator(`#quiz-${questionId}`);
  for (let attempt = 0; attempt < 30 && !(await card.count()); attempt++) {
    const next = page.locator('#quiz-page-next');
    assert(await next.isEnabled(), `筛选与分页未找到题目 ${questionId}`);
    const previous = await page.locator('#quiz-result-count').textContent();
    await next.click();
    await expect(page.locator('#quiz-result-count')).not.toHaveText(previous);
  }
  await expect(card).toBeVisible();
  return card;
}

async function visibleQuizIds(page) {
  return page.locator('[data-testid="quiz-card"]').evaluateAll((cards) => cards.map((card) => card.dataset.questionId));
}

async function contentCoverage(page) {
  return page.evaluate(() => {
    const chapters = window.POLITICS_COURSES.flatMap((course) => course.chapters);
    const ready = chapters.filter((chapter) => chapter.status === 'ready');
    return {
      courses: window.POLITICS_COURSES.length, directoryItems: chapters.length,
      ready: ready.length, pending: chapters.length - ready.length,
      sections: ready.reduce((total, chapter) => total + chapter.sections.length, 0),
      points: window.POLITICS_POINTS_MAODANG.length + window.POLITICS_POINTS_XIGAI.length,
      questions: window.POLITICS_QUESTIONS_MAODANG.length + window.POLITICS_QUESTIONS_XIGAI.length,
    };
  });
}

async function expectReviewLocked(page, point, drafts = []) {
  await expect(page.locator('#view h1')).toHaveText(`闭卷复测 · ${point.title}`);
  await expect(page.locator('[data-testid="review-answer"]')).toHaveCount(point.recall.length);
  await expect(page.locator('[data-testid="review-submit-all"]')).toBeVisible();
  await expect(page.locator('[data-testid="review-submit-all"]')).toBeEnabled();
  await expect(page.locator('[data-testid="review-reference"]')).toBeHidden();
  await expect(page.locator('[data-testid="review-reference"]')).toBeEmpty();
  // 检查整个考场 DOM，而非仅检查参考容器的可见性，防止答案被藏在折叠区或其他节点。
  await expect(page.locator('#view .po-ref, #view .po-compare')).toHaveCount(0);
  await expect(page.locator('[data-testid^="review-grade-"]')).toHaveCount(0);
  const forbidden = point.recall.flatMap((recall) => [...recall.reference, ...recall.commonMisses]);
  assert(forbidden.length > 0, '防泄漏检查必须使用真实参考要点与常见遗漏');
  const leaked = await page.locator('#view').evaluate((node, texts) => texts.filter((text) => node.textContent.includes(text)), forbidden);
  assert.deepEqual(leaked, [], '未真实提交全部闭卷回答前，隐藏 DOM 中也不能出现参考原句或常见遗漏');
  for (const [index, recall] of point.recall.entries()) {
    const answer = page.locator(`[data-testid="review-answer"][data-question-id="${recall.id}"]`);
    await expect(answer).toBeEnabled();
    await expect(answer).toHaveValue(drafts[index] ?? '');
    await expect(page.locator(`[data-testid="review-cant"][data-question-id="${recall.id}"]`)).not.toBeChecked();
  }
}

async function expectReviewSubmitted(page, point, records) {
  const reference = page.locator('[data-testid="review-reference"]');
  await expect(reference).toBeVisible();
  await expect(reference.locator('.po-ref')).toHaveCount(point.recall.length);
  await expect(reference.locator('.po-compare')).toHaveCount(point.recall.length);
  await expect(page.locator('[data-testid="review-submit-all"]')).toBeHidden();
  for (const [index, recall] of point.recall.entries()) {
    const record = records.find((entry) => entry.questionId === recall.id);
    assert(record, `已解锁参考的每一问都必须有真实新闭卷记录：${recall.id}`);
    const answer = page.locator(`[data-testid="review-answer"][data-question-id="${recall.id}"]`);
    await expect(answer).toHaveValue(record.answer);
    await expect(answer).toBeDisabled();
    const compare = reference.locator('.po-compare').nth(index);
    await expect(compare.locator('.po-mine')).toContainText(record.answer);
    for (const line of recall.reference) await expect(compare.locator('.po-ref')).toContainText(line);
    for (const miss of recall.commonMisses) await expect(compare.locator('.po-ref')).toContainText(miss);
  }
  for (const grade of ['remember', 'fuzzy', 'forgot']) {
    await expect(page.locator(`[data-testid="review-grade-${grade}"]`)).toBeEnabled();
  }
}

async function reloadPoliticsFromHub(hub, page) {
  // 同时覆盖工作台公开重载入口；等待实际文档加载，不用固定延时掩盖恢复竞态。
  await Promise.all([page.waitForEvent('domcontentloaded'), hub.locator('#reload').click()]);
  await page.waitForSelector('#app .po-main');
}

let completedReview;

try {
  application = await launch();
  const hub = await waitForBoot(application);
  await hub.waitForSelector('.module-card');

  await check('总览：政治理论作为第 9 个模块展示、可搜索、快捷入口可达', async () => {
    assert.equal(await hub.locator('.module-card').count(), modules.length);
    const card = hub.locator('.module-card[data-id="politics"]');
    await expect(card).toBeVisible();
    assert.equal(await hub.locator('#tabs button[data-module="politics"]').count(), 1);
    await hub.locator('#search').fill('政治理论');
    assert.equal(await hub.locator('.module-card:visible').count(), 1);
    await hub.locator('#search').fill('');
    return { modules: modules.length };
  });

  let politics = await openPolitics(hub);
  await check('学习首页：诚实状态横幅与空队列状态正常渲染', async () => {
    await expect(politics.locator('#view h1')).toHaveText('政治理论 · 学习首页');
    await expect(politics.locator('.po-banner').first()).toContainText('未经教师审校');
    await expect(politics.locator('#view')).toContainText('当前没有到期考点');
    const coverage = await contentCoverage(politics);
    assert.equal(coverage.courses, 2);
    assert.equal(coverage.directoryItems, 29, '目录项包含导论与结语');
    assert.ok(coverage.ready >= 4 && coverage.ready <= coverage.directoryItems, '既有四章必须继续开放');
    assert.equal(coverage.pending, coverage.directoryItems - coverage.ready);
    assert.ok(coverage.sections >= 12 && coverage.points >= 38 && coverage.questions >= 92, '基础章节、旧考点和旧题目不能因扩充减少');
    const summary = politics.locator('[data-testid="home-content-coverage"]');
    await expect(summary).toContainText(`已开放章节目录项 ${coverage.ready}/${coverage.directoryItems}`);
    await expect(summary).toContainText(`当前可学考点 ${coverage.points} 个`);
    await expect(summary).toContainText(`客观题 ${coverage.questions} 道`);
    await expect(summary).toContainText('章节目录项（含导论、结语）');
    await expect(summary).not.toContainText('试点两章');
    await expect(summary.locator('p').first()).not.toContainText('全部章节');
    await expect(summary).toContainText('内容开放不等于教材全覆盖或考试覆盖');
    await expect(politics.locator('#view article.po-card.clickable')).toHaveCount(coverage.ready);
    await politics.screenshot({ path: path.join(reportDir, 'home.png') });
    return { banner: true, coverage };
  });

  await check('新档首页建议：按课程目录首个可学章首节开始', async () => {
    const untouched = readStore();
    assert.deepEqual(untouched.pointStates, {}, '必须在没有学习进度的新用户库上验收推荐顺序');
    assert.deepEqual(untouched.recallAnswers, [], '新用户不能预先带有历史回忆记录');
    const expected = await politics.evaluate(() => {
      const course = window.POLITICS_COURSES[0];
      const chapter = course.chapters.find((item) => item.status === 'ready');
      const points = [...window.POLITICS_POINTS_MAODANG, ...window.POLITICS_POINTS_XIGAI];
      const point = chapter.sections.flatMap((section) => points.filter((item) => item.chapterId === chapter.id && item.sectionId === section.id))[0];
      return { courseId: course.id, chapterId: chapter.id, pointId: point.id, title: point.title };
    });
    assert.equal(expected.courseId, 'maodang');
    const firstReadyChapter = await politics.evaluate(() => window.POLITICS_COURSES[0].chapters.find((item) => item.status === 'ready').id);
    assert.equal(expected.chapterId, firstReadyChapter, '新增导论等章节后仍按课程目录首个可学章推荐');
    await expect(politics.locator('[data-testid="home-study-suggestion"]')).toContainText(expected.title);
    await politics.locator('[data-testid="home-continue-point"]').click();
    await expect(politics).toHaveURL(new RegExp(`#/point/${expected.pointId}$`));
    await expect(politics.locator('#view h1')).toHaveText(expected.title);
    await politics.locator('.po-tabs button', { hasText: '学习首页' }).click();
    await expect(politics.locator('#view h1')).toHaveText('政治理论 · 学习首页');
    await politics.reload();
    await expect(politics.locator('[data-testid="home-study-suggestion"]')).toContainText(expected.title);
    await politics.locator('[data-testid="home-continue-point"]').click();
    await expect(politics).toHaveURL(new RegExp(`#/point/${expected.pointId}$`));
    await expect(politics.locator('#view h1')).toHaveText(expected.title);
    assert.deepEqual(readStore().pointStates, untouched.pointStates, '仅浏览与刷新不能虚构已开始学习进度');
    assert.deepEqual(readStore().recallAnswers, untouched.recallAnswers);
    await politics.locator('.po-tabs button', { hasText: '学习首页' }).click();
    await expect(politics.locator('#view h1')).toHaveText('政治理论 · 学习首页');
    return { ...expected, survivesReload: true, progressUnchanged: true };
  });

  await check('系统学习：已制作章节开放入口可见，未制作章节如实显示待制作', async () => {
    await politics.locator('.po-tabs button', { hasText: '系统学习' }).click();
    await expect(politics.locator('#view')).toContainText('毛泽东思想和中国特色社会主义理论体系概论');
    await expect(politics.locator('#view')).toContainText('习近平新时代中国特色社会主义思想概论');
    const coverage = await contentCoverage(politics);
    await expect(politics.locator('#view')).toContainText(`当前课程目录共 ${coverage.courses} 门课程、${coverage.directoryItems} 个章节目录项（含导论、结语）`);
    await expect(politics.locator('#view')).toContainText(`已开放 ${coverage.ready} 项、待制作 ${coverage.pending} 项`);
    await expect(politics.locator('#view')).toContainText(`开放内容共 ${coverage.sections} 个学习小节`);
    await expect(politics.locator('#view')).toContainText('内容开放不代表教材全覆盖');
    await expect(politics.locator('#view')).not.toContainText('个项目学习单元');
    await expect(politics.getByRole('button', { name: '进入章节', exact: true })).toHaveCount(coverage.ready);
    const pending = politics.locator('.po-status-pending');
    assert.equal(await pending.count(), coverage.pending, '待制作数量必须按当前实际内容计算');
    await expect(pending).toHaveCount(coverage.pending);
    await politics.screenshot({ path: path.join(reportDir, 'courses.png') });
    return { pendingChapters: await pending.count(), coverage };
  });

  await check('基础两章：第一章入口可点击，新增考点与配套题可真实判分', async () => {
    const chapters = await politics.evaluate(() => window.POLITICS_COURSES.flatMap((course) => course.chapters)
      .filter((chapter) => ['ch-mg-1', 'ch-xg-1'].includes(chapter.id)));
    assert.equal(chapters.length, 2);
    const covered = [];
    for (const chapter of chapters) {
      await politics.locator('.po-tabs button', { hasText: '系统学习' }).click();
      await politics.locator('.po-card', { hasText: chapter.title }).getByRole('button', { name: '进入章节' }).click();
      await expect(politics.locator('#view h1')).toHaveText(chapter.title);
      const points = await politics.evaluate((chapterId) => [...window.POLITICS_POINTS_MAODANG, ...window.POLITICS_POINTS_XIGAI].filter((point) => point.chapterId === chapterId), chapter.id);
      assert(points.length > 0);
      await expect(politics.locator('.po-grid .po-card')).toHaveCount(points.length);
      await politics.locator('.po-grid .po-card', { hasText: points[0].title }).first().click();
      await expect(politics.locator('#view h1')).toHaveText(points[0].title);
      await politics.getByRole('button', { name: '去做配套练习', exact: true }).click();
      await expect(politics.locator('#quiz-filter-point')).toHaveValue(points[0].id);
      const scoped = await politics.evaluate((pointId) => [...window.POLITICS_QUESTIONS_MAODANG, ...window.POLITICS_QUESTIONS_XIGAI].filter((question) => question.pointIds.includes(pointId)), points[0].id);
      const ids = await visibleQuizIds(politics);
      assert.deepEqual(ids, scoped.slice(0, 10).map((question) => question.id), '考点配套练习只显示相关题目');
      assert(scoped.length > 0);
      const question = scoped[0];
      const quiz = politics.locator(`#quiz-${question.id}`);
      const before = readStore().quizAnswers.length;
      for (const option of question.options.filter((item) => item.correct)) await quiz.locator(`.po-option input[value="${option.key}"]`).check();
      await quiz.locator('[data-testid="quiz-submit"]').click();
      await expect(quiz.locator('[data-testid="quiz-verdict"]')).toContainText('判定：正确');
      assert.equal(readStore().quizAnswers.length, before + 1);
      assert.equal(readStore().quizAnswers.at(-1).questionId, question.id);
      covered.push({ chapterId: chapter.id, pointId: points[0].id, questionId: question.id });
    }
    await politics.locator('.po-tabs button', { hasText: '系统学习' }).click();
    return covered;
  });

  await check('毛概章节：13 个考点按节列出，点击进入学习页', async () => {
    await politics.locator('.po-card', { hasText: '第二章 新民主主义革命理论' }).getByRole('button', { name: '进入章节' }).click();
    await expect(politics.locator('#view h1')).toContainText('第二章 新民主主义革命理论');
    const cards = politics.locator('.po-grid .po-card');
    assert.equal(await cards.count(), 13, '毛概第二章应有 13 个考点');
    await politics.screenshot({ path: path.join(reportDir, 'chapter-mg.png') });
    return { points: await cards.count() };
  });

  await check('毛概考点页：要点带来源定位、原创解释与"原创练习·待教师审校"标识', async () => {
    await politics.locator('.po-card.clickable', { hasText: '近代中国的国情' }).first().click();
    await expect(politics.locator('#view h1')).toContainText('近代中国的国情');
    await expect(politics.locator('.po-badge-original')).toHaveText('原创练习');
    await expect(politics.locator('.po-badge-review')).toHaveText('待教师审校');
    await expect(politics.locator('.po-keypoint .po-locator').first()).toContainText('S1');
    await expect(politics.locator('#view')).toContainText('原创解释');
    await politics.screenshot({ path: path.join(reportDir, 'point-mg.png') });
    return { sourced: true };
  });

  await check('首学空答：普通提交提示且不落盘、不展示参考或首学完成入口', async () => {
    const card = politics.locator('#recall-mg-pt-guoqing-r1');
    await expect(card.locator('textarea')).toHaveValue('');
    const before = readStore().recallAnswers;
    const dialogs = [];
    // 若旧逻辑仍弹确认框则主动确认，避免默认取消掩盖空答也能提交的问题。
    const acceptLegacyConfirm = async (dialog) => { dialogs.push(dialog.type()); await dialog.accept(); };
    politics.on('dialog', acceptLegacyConfirm);
    try {
      await card.getByRole('button', { name: '提交回答', exact: true }).click();
      await expect(politics.locator('#toast')).toBeVisible();
      await expect(politics.locator('#toast')).toContainText(/(?:请|先).*(?:回答|作答)/);
      await expect(politics.locator('#toast')).toContainText('暂时不会');
      assert.deepEqual(readStore().recallAnswers, before, '普通空答不能新增回忆记录');
      await expect(card.locator('.po-compare')).toHaveCount(0);
      await expect(politics.locator('[data-testid="point-finish"]')).toHaveCount(0);
      await expect(politics.locator('[data-testid="point-finished"]')).toHaveCount(0);
      await expect(card.getByRole('button', { name: '提交回答', exact: true })).toBeEnabled();
      assert.deepEqual(dialogs, [], '普通空答应直接提示，不能再靠确认框通过');
    } finally { politics.off('dialog', acceptLegacyConfirm); }
    return { rejectedEmpty: true, recordsUnchanged: true };
  });

  await check('闭卷回忆：先作答、分层提示、对照与自评，辅助状态真实落盘', async () => {
    const card = politics.locator('.po-recall-card').first();
    const answer = card.locator('textarea');
    await answer.fill('主要矛盾是帝国主义和中华民族的矛盾、封建主义和人民大众的矛盾');
    // 分层提示两次，不直接看参考。
    await card.getByRole('button', { name: '需要提示' }).click();
    await card.getByRole('button', { name: '需要提示' }).click();
    await expect(card.locator('.po-hint-level')).toHaveCount(2);
    await card.getByRole('button', { name: '提交回答' }).click();
    await expect(card.locator('.po-compare .po-mine')).toContainText('主要矛盾');
    await expect(card.locator('.po-compare .po-ref')).toContainText('最主要的矛盾');
    await card.getByRole('button', { name: '基本答到' }).click();
    await expect(card.locator('.po-state-ok').first()).toBeVisible();
    const stored = readStore();
    const record = stored.recallAnswers.filter((item) => item.questionId === 'mg-pt-guoqing-r1').pop();
    assert(record, '闭卷作答应已落盘');
    assert.equal(record.hintLevel, 2, '提示层级应记录为 2');
    assert.equal(record.selfGrade, 'good');
    await politics.screenshot({ path: path.join(reportDir, 'recall.png') });
    return { hintLevel: record.hintLevel, selfGrade: record.selfGrade };
  });

  await check('闭卷回忆：第二问"暂时不会"如实记录，不编造作答', async () => {
    const card = politics.locator('.po-recall-card').nth(1);
    await card.getByRole('button', { name: '暂时不会' }).click();
    await expect(card.locator('.po-compare')).toBeVisible();
    const stored = readStore();
    const record = stored.recallAnswers.find((item) => item.questionId === 'mg-pt-guoqing-r2');
    assert.equal(record.cantAnswer, true);
    return { cantAnswer: true };
  });

  await check('学习操作：读完标记 + 首学完成自动安排次日复习（含安排理由）', async () => {
    await politics.getByRole('button', { name: '我读完了本考点' }).click();
    await politics.getByRole('button', { name: '标记首学完成并安排复习' }).click();
    await expect(politics.locator('#view')).toContainText('首学完成');
    const stored = readStore();
    const state = stored.pointStates['mg-pt-guoqing'];
    assert.equal(state.readingDone, true);
    assert.equal(state.recallDone, true);
    assert.equal(state.review.due, tomorrow(), '首学完成应安排次日复习');
    assert.match(state.review.reason, /首学完成/);
    return { due: state.review.due };
  });

  await check('习概章节：13 个考点与来源标识可用（第二试点章）', async () => {
    await politics.locator('.po-tabs button', { hasText: '系统学习' }).click();
    await politics.locator('.po-card', { hasText: '第二章 以中国式现代化全面推进中华民族伟大复兴' }).getByRole('button', { name: '进入章节' }).click();
    await expect(politics.locator('#view h1')).toContainText('第二章 以中国式现代化全面推进中华民族伟大复兴');
    const cards = politics.locator('.po-grid .po-card');
    assert.equal(await cards.count(), 13, '习概第二章应有 13 个考点');
    await cards.filter({ hasText: '中国式现代化的定义' }).first().click();
    await expect(politics.locator('#view h1')).toContainText('中国式现代化的定义');
    await expect(politics.locator('.po-keypoint .po-locator').first()).toContainText('S5');
    await politics.screenshot({ path: path.join(reportDir, 'point-xg.png') });
    return { points: 13 };
  });

  await check('新增中国梦考点：S11 原文定位、精神核心与来源表可追溯', async () => {
    await politics.locator('#global-search').fill('中华民族近代以来最伟大的梦想');
    await politics.locator('#global-search').press('Enter');
    await politics.locator('.po-grid .po-card', { hasText: '中华民族近代以来最伟大的梦想' }).first().click();
    await expect(politics.locator('#view h1')).toHaveText('中华民族近代以来最伟大的梦想');
    const sourcedPoint = politics.locator('.po-keypoint', { hasText: '弘扬中国精神' });
    await expect(sourcedPoint).toContainText('爱国主义');
    await expect(sourcedPoint).toContainText('改革创新');
    await expect(sourcedPoint.locator('.po-locator')).toContainText('S11');
    const refs = politics.locator('details', { hasText: '本考点的来源与核验状态' });
    await refs.locator('summary').click();
    await expect(refs).toContainText('S11');
    await expect(refs).toContainText('习近平：在十二届全国人大一次会议上的讲话');
    await politics.screenshot({ path: path.join(reportDir, 'point-xg-meng-source.png') });
    await politics.locator('.po-tabs button', { hasText: '来源与版本' }).click();
    const source = politics.locator('.po-table tr').filter({ has: politics.locator('td', { hasText: /^S11$/ }) });
    await expect(source).toContainText('https://www.gov.cn/ldhd/2013-03/17/content_2356344.htm');
    await expect(source).toContainText('已核对');
    const coverage = await contentCoverage(politics);
    const summary = politics.locator('#view p').filter({ hasText: '内容版本' });
    await expect(summary).toContainText(`当前课程目录 ${coverage.courses} 门课程、${coverage.directoryItems} 个章节目录项（含导论、结语）`);
    await expect(summary).toContainText(`已开放 ${coverage.ready} 项、待制作 ${coverage.pending} 项`);
    await expect(summary).toContainText(`已开放内容共 ${coverage.points} 个考点`);
    await expect(summary).toContainText(`客观题 ${coverage.questions} 道`);
    await expect(politics.locator('#view')).toContainText('内容开放不代表教材全覆盖或考试覆盖');
    await expect(politics.locator('#view')).not.toContainText('试点两章');
    return { pointId: 'xg-pt-meng', sourceId: 'S11', traceable: true, coverage };
  });

  await check('客观题筛选与分页：每页十题、翻页不重复，章节/题型/目标/状态组合准确', async () => {
    await politics.locator('.po-tabs button', { hasText: '专项练习' }).click();
    await politics.locator('#quiz-clear-filters').click();
    await expect(politics.locator('#quiz-filter-chapter')).toHaveValue('');
    const questions = await politics.evaluate(() => [...window.POLITICS_QUESTIONS_MAODANG, ...window.POLITICS_QUESTIONS_XIGAI]);
    await expect(politics.locator('[data-testid="quiz-card"]')).toHaveCount(10);
    assert.deepEqual(await visibleQuizIds(politics), questions.slice(0, 10).map((question) => question.id));
    await politics.locator('#quiz-page-next').click();
    await expect(politics.locator('#quiz-result-count')).toContainText('第 2/');
    assert.deepEqual(await visibleQuizIds(politics), questions.slice(10, 20).map((question) => question.id));
    await politics.locator('#quiz-page-prev').click();
    await expect(politics.locator('#quiz-result-count')).toContainText('第 1/');
    assert.deepEqual(await visibleQuizIds(politics), questions.slice(0, 10).map((question) => question.id));
    const sample = questions.find((question) => question.chapterId === 'ch-mg-2' && question.type === 'multi');
    assert(sample);
    for (const [key, value] of [['chapter', sample.chapterId], ['type', sample.type], ['goal', sample.goal], ['status', 'unanswered']]) {
      await politics.locator(`#quiz-filter-${key}`).selectOption(value);
      await expect(politics.locator(`#quiz-filter-${key}`)).toHaveValue(value);
    }
    const answered = new Set(readStore().quizAnswers.map((entry) => entry.questionId));
    const expected = questions.filter((question) => question.chapterId === sample.chapterId && question.type === sample.type && question.goal === sample.goal && !answered.has(question.id));
    await expect(politics.locator('#quiz-result-count')).toContainText(`符合条件 ${expected.length} 题`);
    assert.deepEqual(await visibleQuizIds(politics), expected.slice(0, 10).map((question) => question.id));
    return { total: questions.length, pageSize: 10, filtered: expected.length };
  });

  await check('新增原创题 q-xg-033：双核心判定、S11 答案依据与作答落盘', async () => {
    const quiz = await openQuiz(politics, 'q-xg-033');
    await expect(quiz).toContainText('实现中国梦要弘扬中国精神。民族精神与时代精神的核心依次是什么？');
    await quiz.locator('.po-option', { hasText: '爱国主义、改革创新' }).click();
    await quiz.getByRole('button', { name: '确定', exact: true }).click();
    await expect(quiz.locator('.po-state-ok')).toContainText('判定：正确');
    await expect(quiz.locator('.po-muted', { hasText: '答案依据' })).toContainText('S11');
    await expect.poll(() => readStore().quizAnswers.some((item) => item.questionId === 'q-xg-033' && item.correct)).toBe(true);
    const record = readStore().quizAnswers.find((item) => item.questionId === 'q-xg-033');
    assert.deepEqual(record.selected, ['B']);
    await politics.screenshot({ path: path.join(reportDir, 'quiz-xg-033.png') });
    return { questionId: 'q-xg-033', selected: record.selected, correct: record.correct };
  });

  await check('检索：顶栏搜索"总路线"命中考点并可进入', async () => {
    await politics.locator('#global-search').fill('总路线');
    await politics.locator('#global-search').press('Enter');
    await expect(politics.locator('#view')).toContainText('命中');
    const hit = politics.locator('.po-grid .po-card', { hasText: '新民主主义革命总路线' }).first();
    await expect(hit).toBeVisible();
    await hit.click();
    await expect(politics.locator('#view h1')).toContainText('总路线');
    return { hit: 'mg-pt-zongluxian' };
  });

  await check('专项练习·客观题：单选判定正确并落盘（含答案依据）', async () => {
    // 第一道单选 q-mg-001：正确项 A；筛选准确定位，不依赖初始页顺序。
    const quiz = await openQuiz(politics, 'q-mg-001');
    await expect(quiz).toContainText('近代中国社会的主要矛盾是');
    await expect(politics.locator('#view')).toContainText('完整命中');
    await quiz.locator('.po-option', { hasText: '帝国主义和中华民族的矛盾，封建主义和人民大众的矛盾' }).click();
    await quiz.getByRole('button', { name: '确定', exact: true }).click();
    await expect(quiz.locator('.po-state-ok')).toContainText('判定：正确');
    await expect(quiz.locator('.po-muted', { hasText: '答案依据' })).toContainText('答案依据');
    const stored = readStore();
    const record = stored.quizAnswers.find((item) => item.questionId === 'q-mg-001');
    assert.deepEqual(record.selected, ['A']);
    assert.equal(record.correct, true);
    return { question: 'q-mg-001', selected: record.selected };
  });

  await check('专项练习·多选：完整命中规则与错因记录', async () => {
    // 多选 q-mg-007：正确 A、B、C；先做完整命中。
    const quiz = await openQuiz(politics, 'q-mg-007');
    await expect(quiz).toContainText('其构成要素包括');
    await quiz.locator('.po-option', { hasText: '无产阶级领导' }).locator('input').check();
    await quiz.locator('.po-option', { hasText: '人民大众参加' }).locator('input').check();
    await quiz.locator('.po-option', { hasText: '反对帝国主义、封建主义和官僚资本主义' }).locator('input').check();
    await quiz.getByRole('button', { name: '提交多选' }).click();
    await expect(quiz.locator('.po-state-ok')).toContainText('完整命中');
    // 再做一道错选：多选 q-mg-023 正确 A、B、C，故意加选 D。
    const wrong = await openQuiz(politics, 'q-mg-023');
    await expect(wrong).toContainText('关于民主主义革命与社会主义革命的关系');
    const submissionsBefore = readStore().quizAnswers.length;
    await wrong.locator('.po-option', { hasText: '性质不同的两个革命过程' }).locator('input').check();
    await wrong.locator('.po-option', { hasText: '为社会主义革命准备条件' }).locator('input').check();
    await wrong.locator('.po-option', { hasText: '社会主义革命是民主革命的必然趋势' }).locator('input').check();
    await wrong.locator('.po-option', { hasText: '资产阶级专政的过渡时期' }).locator('input').check();
    await wrong.getByRole('button', { name: '提交多选' }).click();
    await expect(wrong.locator('.po-state-bad')).toContainText('不正确');
    const firstSubmission = readStore().quizAnswers.filter((item) => item.questionId === 'q-mg-023').at(-1);
    assert.equal(readStore().quizAnswers.length, submissionsBefore + 1, '首次真实提交只新增一条');
    // 勾选错因后更新同一次提交，不新增记录。
    await wrong.locator('.po-check', { hasText: '概念混淆' }).locator('input').check();
    await wrong.getByRole('button', { name: '记录错因' }).click();
    await expect(wrong.locator('[data-testid="quiz-save-status"]')).toContainText('错因已记录');
    const stored = readStore();
    assert.equal(stored.quizAnswers.length, submissionsBefore + 1, '追加错因不能增加提交数');
    assert.equal(stored.quizAnswers.filter((item) => item.questionId === 'q-mg-023').at(-1).id, firstSubmission.id, '错因应更新原 answerId');
    const record = stored.quizAnswers.filter((item) => item.questionId === 'q-mg-023' && item.correct === false).pop();
    assert(record, '错答应已记录');
    assert.deepEqual(record.errorKinds, ['概念混淆']);
    await politics.screenshot({ path: path.join(reportDir, 'practice.png') });
    return { multiCorrect: true, errorKinds: record.errorKinds };
  });

  await check('错题回练：最近错答可进入，重答正确只新增一次并清出错题', async () => {
    await politics.locator('#quiz-wrong-practice').click();
    await expect(politics.locator('#quiz-filter-status')).toHaveValue('wrong');
    const wrong = politics.locator('#quiz-q-mg-023');
    await expect(wrong).toBeVisible();
    const before = readStore().quizAnswers.length;
    for (const key of ['A', 'B', 'C']) await wrong.locator(`.po-option input[value="${key}"]`).check();
    await wrong.locator('input[name="conf-q-mg-023"][value="sure"]').check();
    await wrong.locator('[data-testid="quiz-submit"]').click();
    await expect(wrong.locator('[data-testid="quiz-verdict"]')).toContainText('判定：正确');
    assert.equal(readStore().quizAnswers.length, before + 1, '重答正确只新增本次提交');
    const history = readStore().quizAnswers.filter((item) => item.questionId === 'q-mg-023');
    assert.equal(history.at(-1).correct, true);
    assert.deepEqual(history.at(-2).errorKinds, ['概念混淆'], '重答保留原错误历史');
    await politics.locator('#quiz-clear-filters').click();
    await expect(politics.locator('#quiz-filter-status')).toHaveValue('');
    await politics.locator('#quiz-wrong-practice').click();
    await expect(politics.locator('#quiz-filter-status')).toHaveValue('wrong');
    await expect(politics.locator('#quiz-q-mg-023')).toHaveCount(0);
    return { attempts: history.length, clearedFromWrong: true };
  });

  await check('低信心答对：加入复习更新原记录，筛选入口能找到该题', async () => {
    const quiz = await openQuiz(politics, 'q-xg-033');
    await quiz.locator('.po-option input[value="B"]').check();
    await quiz.locator('input[name="conf-q-xg-033"][value="guess"]').check();
    const before = readStore().quizAnswers.length;
    await quiz.locator('[data-testid="quiz-submit"]').click();
    await expect(quiz.locator('[data-testid="quiz-verdict"]')).toContainText('判定：正确');
    const submitted = readStore().quizAnswers.at(-1);
    await quiz.locator('[data-testid="quiz-wants-review"]').click();
    await expect(quiz.locator('[data-testid="quiz-save-status"]')).toContainText('未新增作答次数');
    const after = readStore();
    assert.equal(after.quizAnswers.length, before + 1, '加入复习不能重复统计作答');
    const updated = after.quizAnswers.find((item) => item.id === submitted.id);
    assert.equal(updated.wantsReview, true);
    assert.equal(updated.confidence, 'guess');
    assert.match(after.pointStates['xg-pt-meng'].review.reason, /低信心/);
    await politics.locator('#quiz-filter-status').selectOption('uncertain');
    await expect(politics.locator('#quiz-filter-status')).toHaveValue('uncertain');
    await expect(politics.locator('#quiz-q-xg-033')).toBeVisible();
    return { answerId: submitted.id, countUnchanged: true };
  });

  await check('客观题保存失败：不提前判分，选项与信心保留，恢复后重试只新增一次', async () => {
    const quiz = await openQuiz(politics, 'q-mg-002');
    const question = await politics.evaluate(() => window.POLITICS_QUESTIONS_MAODANG.find((item) => item.id === 'q-mg-002'));
    const selected = question.options.filter((option) => option.correct).map((option) => option.key);
    for (const key of selected) await quiz.locator(`.po-option input[value="${key}"]`).check();
    await quiz.locator('input[name="conf-q-mg-002"][value="unsure"]').check();
    const snapshot = readStore();
    try {
      fs.writeFileSync(path.join(profileDir, 'politics', 'politics.json'), '不是 JSON', 'utf8');
      await quiz.locator('[data-testid="quiz-submit"]').click();
      await expect(quiz.locator('[data-testid="quiz-save-status"]')).toContainText('保存失败');
      await expect(quiz.locator('[data-testid="quiz-verdict"]')).toHaveCount(0);
      for (const key of selected) await expect(quiz.locator(`.po-option input[value="${key}"]`)).toBeChecked();
      await expect(quiz.locator('input[name="conf-q-mg-002"][value="unsure"]')).toBeChecked();
      await expect(quiz.locator('[data-testid="quiz-submit"]')).toBeEnabled();
    } finally { writeStore(snapshot); }
    await quiz.locator('[data-testid="quiz-submit"]').click();
    await expect(quiz.locator('[data-testid="quiz-verdict"]')).toContainText('判定：正确');
    assert.equal(readStore().quizAnswers.length, snapshot.quizAnswers.length + 1);
    assert.deepEqual(readStore().quizAnswers.at(-1).selected, selected);
    return { selectionKept: true, retry: true };
  });

  await check('专项练习·短答：原答保存、查看参考标记辅助状态、改答与自评', async () => {
    await politics.locator('.po-tabs button', { hasText: '专项练习' }).click();
    await politics.locator('#quiz-clear-filters').click();
    await politics.locator('.po-subtabs button', { hasText: '短答与辨析' }).click();
    await politics.locator('#short-sa-mg-01').waitFor();
    const card = politics.locator('#short-sa-mg-01');
    await card.locator('textarea').first().fill('判断：错误。混淆了世界归属与革命性质两个层次……');
    await card.getByRole('button', { name: '提交并查看参考' }).click();
    await expect(card.locator('details')).toHaveAttribute('open', '');
    const revise = card.locator('textarea').nth(1);
    await revise.fill('补充：正确表述是新式的特殊的资产阶级民主主义革命。');
    await card.getByRole('button', { name: '要点基本覆盖' }).click();
    await expect(politics.locator('#toast')).toContainText('自评已记录');
    const stored = readStore();
    const record = stored.shortAnswers.find((item) => item.itemId === 'sa-mg-01');
    assert.equal(record.viewedReference, true);
    assert.equal(record.selfGrade, 'good');
    assert.ok(record.revised.includes('新式的特殊'));
    return { viewedReference: true, selfGrade: 'good' };
  });

  await check('专项练习·易混对照与结构重建：表格、自测展开与排序核对', async () => {
    await politics.locator('.po-subtabs button', { hasText: '易混对照' }).click();
    await politics.locator('.po-table').first().waitFor();
    await expect(politics.locator('.po-table').first()).toBeVisible();
    await politics.locator('.po-recall-card').first().getByRole('button', { name: '先判断，再展开参考' }).click();
    await expect(politics.locator('.po-recall-card .po-block').first()).toBeVisible();
    await politics.locator('.po-subtabs button', { hasText: '结构重建' }).click();
    await politics.locator('.po-card', { hasText: '新民主主义革命理论框架重建' }).waitFor();
    // 排序练习：按 items.order 逐项选择正确次序。
    const orderCard = politics.locator('.po-card', { hasText: '新民主主义革命理论框架重建' });
    const orderMap = [
      ['认清国情', '1'], ['时代判断', '2'], ['总路线', '3'],
      ['基本纲领', '4'], ['革命道路', '5'], ['基本经验', '6'],
    ];
    for (const [label, order] of orderMap) {
      await orderCard.locator('.po-order-item', { hasText: label }).locator('select').selectOption(order);
    }
    await orderCard.getByRole('button', { name: '提交排序' }).click();
    await expect(orderCard.locator('.po-state-ok')).toContainText('全部正确');
    // 填空练习：填入正确答案。
    const blankCard = politics.locator('.po-card', { hasText: '中国式现代化理论框架补全' });
    const answers = ['中国式现代化', '社会主义；中国特色', '人口规模', '共同富裕', '精神文明', '和谐共生', '和平发展', '中国共产党', '人类文明', '美丽'];
    const inputs = blankCard.locator('.po-field input');
    for (let i = 0; i < answers.length; i++) await inputs.nth(i).fill(answers[i]);
    await blankCard.getByRole('button', { name: '提交核对' }).click();
    await expect(blankCard.locator('.po-state-ok')).toContainText('全部正确');
    await politics.screenshot({ path: path.join(reportDir, 'structure.png') });
    const stored = readStore();
    assert.equal(stored.structureResults.length, 2);
    return { order: true, blanks: answers.length };
  });

  await check('基础结构题：毛概“抗战”和习概“不平衡、不充分”替代表述均判全对并落盘', async () => {
    const cases = [
      { itemId: 'st-mg-found-01', chapterId: 'ch-mg-1', blankId: 'st-mg-found-01-b1', alternate: '抗战' },
      { itemId: 'st-xg-found-01', chapterId: 'ch-xg-1', blankId: 'st-xg-found-b2', alternate: '不平衡、不充分' },
    ];
    const covered = [];
    for (const scenario of cases) {
      const structure = await politics.evaluate((id) => window.POLITICS_STRUCTURES.find((item) => item.id === id), scenario.itemId);
      assert(structure, `缺少基础结构题：${scenario.itemId}`);
      const alternateBlank = structure.blanks.find((blank) => blank.id === scenario.blankId);
      assert(alternateBlank, `缺少替代表述对应的空：${scenario.blankId}`);
      assert.notEqual(alternateBlank.answer, scenario.alternate, '必须实际填写替代表述而非标准答案');
      assert(alternateBlank.alternates.includes(scenario.alternate), '公开内容应明确接受本例的固定替代表述');
      await politics.locator('.po-tabs button', { hasText: '专项练习' }).click();
      await politics.locator('#quiz-clear-filters').click();
      await expect(politics.locator('#quiz-filter-chapter')).toHaveValue('');
      await politics.locator('#quiz-filter-chapter').selectOption(scenario.chapterId);
      await expect(politics.locator('#quiz-filter-chapter')).toHaveValue(scenario.chapterId);
      await politics.locator('.po-subtabs button', { hasText: '结构重建' }).click();
      const card = politics.locator('article.po-card', { hasText: structure.title });
      const inputs = card.locator('.po-field input');
      await expect(inputs).toHaveCount(structure.blanks.length);
      const expectedResponse = [];
      for (const [index, blank] of structure.blanks.entries()) {
        const answer = blank.id === scenario.blankId ? scenario.alternate : blank.answer;
        await inputs.nth(index).fill(answer);
        expectedResponse.push(`${blank.id}=${answer}`);
      }
      const before = readStore().structureResults.length;
      await card.getByRole('button', { name: '提交核对', exact: true }).click();
      await expect(card.locator('.po-state-ok')).toContainText('全部正确');
      await expect(card.locator('.po-state-bad')).toHaveCount(0);
      await expect.poll(() => readStore().structureResults.length).toBe(before + 1);
      const record = readStore().structureResults.at(-1);
      assert.equal(record.itemId, scenario.itemId);
      assert.equal(record.correct, true, '替代表述不能只显示正确而落盘为错误');
      assert.deepEqual(record.response, expectedResponse, '落盘须保留实际填写的替代表述');
      covered.push({ itemId: scenario.itemId, alternate: scenario.alternate, correct: record.correct });
    }
    return covered;
  });

  await check('材料训练：四步引导填写、草稿自动保存、提交与查看参考', async () => {
    await politics.locator('.po-tabs button', { hasText: '材料训练' }).click();
    await politics.locator('.po-card.clickable', { hasText: '从二十大报告五个特色看中国式现代化的国情依据' }).click();
    await expect(politics.locator('.po-material-text')).toContainText('中国式现代化，是中国共产党领导的社会主义现代化');
    const card = politics.locator('.po-card', { hasText: '说明中国式现代化的"中国特色"' });
    const boxes = card.locator('textarea');
    await boxes.nth(0).fill('材料二中的量级句：十四亿多人口、超过发达国家人口总和');
    await boxes.nth(1).fill('定义句结构：共同特征＋中国特色');
    // 等待草稿防抖落盘（900ms 防抖 + 序列化写盘）。
    await expect.poll(() => {
      try { return readStore().materialWork.length; } catch { return 0; }
    }, { timeout: 8000 }).toBe(1);
    const draft = readStore().materialWork[0];
    assert.equal(draft.submittedAt, null, '未提交前是草稿');
    await boxes.nth(2).fill('人口规模直接基于基本国情，共同富裕基于社会主义性质');
    await boxes.nth(3).fill('组织：定义框架—逐个特色（引材料＋说国情）—总结');
    await card.getByRole('button', { name: '提交本问作答' }).click();
    await expect(card.locator('details')).toHaveAttribute('open', '');
    await card.getByRole('button', { name: '切题、理论、证据、联系都较好' }).click();
    await expect(politics.locator('#toast')).toContainText('自评已记录');
    const saved = readStore().materialWork[0];
    assert.ok(saved.submittedAt, '提交时间应落盘');
    assert.equal(saved.viewedReference, true);
    await politics.screenshot({ path: path.join(reportDir, 'material.png') });
    return { draftKept: true, submitted: true };
  });

  await check('复习队列：明日到期显示、延后与设置保存', async () => {
    await politics.locator('.po-tabs button', { hasText: '闭卷复习' }).click();
    await expect(politics.locator('#view')).toContainText('队列为空');
    // 用隔离测试数据把到期日改为今天（不修改系统时间）。
    const store = readStore();
    // publicStore 的 today 字段不落盘，此处用本地日期构造（不修改系统时间，只改隔离数据）。
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    store.pointStates['mg-pt-guoqing'].review.due = todayStr;
    writeStore(store);
    await politics.locator('.po-tabs button', { hasText: '学习首页' }).click();
    await politics.locator('.po-tabs button', { hasText: '闭卷复习' }).click();
    await expect(politics.locator('#view')).toContainText('近代中国的国情');
    await expect(politics.locator('.po-reason').first()).toContainText('首学完成');
    // 设置每日上限并保存。
    const settings = politics.locator('details.po-card', { hasText: '复习设置' });
    await settings.locator('summary').click();
    await settings.locator('input[type="number"]').first().fill('15');
    await settings.getByRole('button', { name: '保存设置' }).click();
    await expect(politics.locator('#toast')).toContainText('复习设置已保存');
    // 延后该考点。
    await politics.locator('.po-review-item', { hasText: '近代中国的国情' }).getByRole('button', { name: '延后' }).click();
    await expect(politics.locator('#view')).toContainText('队列为空', { timeout: 8000 });
    const after = readStore();
    const review = after.pointStates['mg-pt-guoqing'].review;
    assert.match(review.reason, /延后/);
    assert.equal(after.settings.dailyLimit, 15);
    await politics.screenshot({ path: path.join(reportDir, 'review.png') });
    return { deferredTo: review.due, dailyLimit: after.settings.dailyLimit };
  });

  await check('闭卷复测：全部原答保存前无参考，记得后推进排期并退出队列', async () => {
    const pointId = 'mg-pt-zongluxian';
    const point = await politics.evaluate((id) => window.POLITICS_POINTS_MAODANG.find((item) => item.id === id), pointId);
    assert(point.recall.length >= 2);
    const store = readStore();
    assert.equal(store.recallAnswers.filter((entry) => entry.pointId === pointId).length, 0, '升级夹具所在考点不能混入其他新闭卷提交');
    const day = localDate();
    const initialLog = store.reviewLog[day] ?? 0;
    const lastReviewedAt = new Date(Date.now() - 86400000).toISOString();
    store.pointStates[pointId] = {
      firstLearnedAt: lastReviewedAt, firstLearnedOn: localDate(-1),
      readingDone: true, recallDone: true,
      review: { box: 0, due: day, lastResult: 'forgot', lastReviewedAt, lastReviewedOn: localDate(-1), reason: '隔离验收：独立到期考点' },
    };
    // 按旧版普通原文页提交并自评的完整保存形态建档，不克隆新版记录后单改版本号。
    // 所有问题均有同日、晚于上次评级的有效 delayed 历史，不能因缺题或时间过旧侥幸锁住参考。
    const legacyRecords = point.recall.map((recall, index) => ({
      id: `ra-legacy-zongluxian-${index + 1}`, pointId, questionId: recall.id, mode: 'delayed',
      answer: `旧版看原文回答第 ${index + 1} 问`, hintLevel: 0, cantAnswer: false,
      selfGrade: 'good', revisedAnswer: '', contentVersion: 'v1.0.0', at: new Date().toISOString(),
    }));
    const legacyIds = new Set(legacyRecords.map((record) => record.id));
    const currentAttemptRecords = (state) => state.recallAnswers.filter((entry) => entry.pointId === pointId && entry.mode === 'delayed' && !legacyIds.has(entry.id));
    assert.equal(legacyRecords.length, 2);
    assert.deepEqual(legacyRecords.map((entry) => entry.questionId), point.recall.map((recall) => recall.id), '旧版记录必须完整覆盖当前考点所有回忆问题');
    for (const record of legacyRecords) {
      assert(record.at > lastReviewedAt, '旧版记录必须晚于上次评级，覆盖恢复误判条件');
      const at = new Date(record.at);
      assert.equal(`${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`, day, '旧版记录必须发生在本轮到期日');
    }
    store.recallAnswers.push(...legacyRecords);
    writeStore(store);
    await politics.locator('.po-tabs button', { hasText: '学习首页' }).click();
    await politics.locator('.po-tabs button', { hasText: '闭卷复习' }).click();
    await politics.locator(`[data-testid="review-start"][data-point-id="${pointId}"]`).click();
    await expect(politics).toHaveURL(new RegExp(`#/review\\?point=${pointId}$`));
    await expect(politics.locator('[data-testid="review-answer"]')).toHaveCount(point.recall.length);
    await expect(politics.locator('[data-testid="review-reference"] .po-ref')).toHaveCount(0);
    await expect(politics.locator('[data-testid="review-grade-remember"]')).toHaveCount(0);
    await expectReviewLocked(politics, point);
    await politics.screenshot({ path: path.join(reportDir, 'review-legacy-locked.png'), fullPage: true });
    await politics.reload();
    await expectReviewLocked(politics, point);
    await reloadPoliticsFromHub(hub, politics);
    await expectReviewLocked(politics, point);
    assert.deepEqual(readStore().recallAnswers, store.recallAnswers, '旧档进入、刷新和工作台重载均不能伪造新闭卷回答');
    assert.deepEqual(readStore().pointStates[pointId], store.pointStates[pointId], '旧档不能静默推进复习安排');
    assert.deepEqual(readStore().reviewLog, store.reviewLog, '旧档不能静默增加每日复习计数');

    // 当前版本也必须经专用闭卷入口作答；普通原文页的真实回答只能成为纠错记录。
    await politics.locator('#global-search').fill(point.title);
    await politics.locator('#global-search').press('Enter');
    await politics.locator('.po-grid .po-card', { hasText: point.title }).first().click();
    await expect(politics.locator('#view h1')).toHaveText(point.title);
    const ordinaryAnswers = point.recall.map((recall, index) => `新版普通原文页回答第 ${index + 1} 问，不作为独立闭卷提交。`);
    for (const [index, recall] of point.recall.entries()) {
      const card = politics.locator(`#recall-${recall.id}`);
      await card.locator('textarea').first().fill(ordinaryAnswers[index]);
      await card.getByRole('button', { name: '提交回答', exact: true }).click();
      await expect(card.locator('.po-compare .po-mine')).toContainText(ordinaryAnswers[index]);
    }
    const afterOrdinary = readStore();
    const ordinaryRecords = afterOrdinary.recallAnswers.slice(store.recallAnswers.length);
    assert.equal(ordinaryRecords.length, point.recall.length, '原文页每问仅增加一次真实纠错回答');
    assert.deepEqual(ordinaryRecords.map((record) => record.questionId), point.recall.map((recall) => recall.id));
    for (const [index, record] of ordinaryRecords.entries()) {
      assert.equal(record.mode, 'correction', '已展示原文后的回答不能冒充独立 delayed 复测');
      assert.equal(record.contentVersion, 'v1.1.0');
      assert.equal(record.answer, ordinaryAnswers[index]);
    }
    assert.equal(currentAttemptRecords(afterOrdinary).length, 0, '新版原文页真实提交也不能新增独立闭卷记录');
    await politics.locator('.po-tabs button', { hasText: '闭卷复习' }).click();
    await politics.locator(`[data-testid="review-start"][data-point-id="${pointId}"]`).click();
    await expectReviewLocked(politics, point);
    await politics.reload();
    await expectReviewLocked(politics, point);
    const assertNoClosedBookSubmission = () => {
      const current = readStore();
      assert.deepEqual(current.recallAnswers, afterOrdinary.recallAnswers, '进入、填写或刷新闭卷草稿不能新增或改写已落盘回答');
      assert.deepEqual(current.pointStates[pointId], store.pointStates[pointId], '原文页提交或闭卷草稿不能推进排期');
      assert.deepEqual(current.reviewLog, store.reviewLog, '尚未闭卷反馈不能累计每日复习次数');
    };
    assertNoClosedBookSubmission();
    const partialAnswer = '先回忆领导、动力、对象与革命性质，逐项区分。';
    await politics.locator(`[data-testid="review-answer"][data-question-id="${point.recall[0].id}"]`).fill(partialAnswer);
    await politics.locator('[data-testid="review-submit-all"]').click();
    await expect(politics.locator('[data-testid="review-save-status"]')).toContainText('请完成所有回忆回答');
    await expect(politics.locator('[data-testid="review-reference"] .po-ref')).toHaveCount(0);
    assert.equal(currentAttemptRecords(readStore()).length, 0, '缺一问不能保存为已完成复测，旧版 delayed 历史不算本次作答');
    await expectReviewLocked(politics, point, [partialAnswer]);
    assertNoClosedBookSubmission();
    await politics.reload();
    await expectReviewLocked(politics, point, [partialAnswer]);
    await reloadPoliticsFromHub(hub, politics);
    await expectReviewLocked(politics, point, [partialAnswer]);
    assertNoClosedBookSubmission();
    const answers = point.recall.map((recall, index) => `独立回忆第 ${index + 1} 问：无产阶级领导，人民大众参加，反帝反封建反官僚资本主义。`);
    for (const [index, recall] of point.recall.entries()) {
      await politics.locator(`[data-testid="review-answer"][data-question-id="${recall.id}"]`).fill(answers[index]);
    }
    await expectReviewLocked(politics, point, answers);
    await politics.reload();
    await expectReviewLocked(politics, point, answers);
    assertNoClosedBookSubmission();
    await politics.locator('[data-testid="review-submit-all"]').click();
    await expect(politics.locator('[data-testid="review-reference"] .po-ref')).toHaveCount(point.recall.length);
    const submitted = readStore();
    const records = currentAttemptRecords(submitted);
    assert.equal(records.length, point.recall.length);
    assert.equal(submitted.recallAnswers.length, afterOrdinary.recallAnswers.length + point.recall.length, '真实闭卷提交每问只新增一次');
    assert.deepEqual(submitted.recallAnswers.slice(0, afterOrdinary.recallAnswers.length), afterOrdinary.recallAnswers, '新版闭卷提交不得覆盖旧版历史或普通原文纠错');
    assert.deepEqual(submitted.recallAnswers.filter((entry) => legacyIds.has(entry.id)), legacyRecords, '新版复测须保留旧版作答历史');
    for (const record of records) { assert.equal(record.hintLevel, 0); assert.equal(record.cantAnswer, false); assert.match(record.answer, /独立回忆/); }
    assert.deepEqual(records.map((record) => record.questionId), point.recall.map((recall) => recall.id));
    for (const [index, record] of records.entries()) {
      assert.equal(record.contentVersion, 'v1.1.0', '解锁参考必须对应真实新版闭卷提交');
      assert.equal(record.answer, answers[index]);
    }
    assert.equal(submitted.pointStates[pointId].review.due, day, '保存回答不等于自评推进');
    assert.equal(submitted.reviewLog[day] ?? 0, initialLog);
    await expectReviewSubmitted(politics, point, records);
    await politics.screenshot({ path: path.join(reportDir, 'review-submitted.png'), fullPage: true });
    // 刷新、工作台重载、离开再进入均只恢复已保存原答和参考，不新增独立复测或提前评级。
    const assertSubmittedUnchanged = () => {
      const current = readStore();
      assert.deepEqual(current.recallAnswers, submitted.recallAnswers, '恢复参考不能新增或改写任何已保存回答');
      assert.deepEqual(current.pointStates[pointId], submitted.pointStates[pointId]);
      assert.deepEqual(current.reviewLog, submitted.reviewLog);
    };
    await politics.reload();
    await expect(politics.locator('[data-testid="review-reference"] .po-ref')).toHaveCount(point.recall.length);
    assert.equal(currentAttemptRecords(readStore()).length, records.length);
    await expectReviewSubmitted(politics, point, records);
    assertSubmittedUnchanged();
    await reloadPoliticsFromHub(hub, politics);
    await expectReviewSubmitted(politics, point, records);
    assertSubmittedUnchanged();
    await politics.getByRole('button', { name: '返回到期队列', exact: true }).click();
    await politics.locator(`[data-testid="review-start"][data-point-id="${pointId}"]`).click();
    await expectReviewSubmitted(politics, point, records);
    assertSubmittedUnchanged();
    await politics.locator('[data-testid="review-grade-remember"]').click();
    await expect(politics.locator('[data-testid="review-due"]')).toContainText(localDate(3));
    const after = readStore();
    const review = after.pointStates[pointId].review;
    assert.equal(review.box, 1);
    assert.equal(review.due, localDate(3));
    assert.equal(review.lastResult, 'remember');
    assert.equal(review.lastReviewedOn, day);
    assert.ok(review.lastReviewedAt);
    assert.equal(after.reviewLog[day], initialLog + 1);
    await expect(politics.locator('[data-testid="review-grade-remember"]')).toBeDisabled();
    completedReview = { pointId, review, day, log: after.reviewLog[day], recallIds: records.map((record) => record.id), records, legacyRecords, ordinaryRecords };
    await politics.getByRole('button', { name: '返回队列继续复习', exact: true }).click();
    await expect(politics.locator(`[data-testid="review-start"][data-point-id="${pointId}"]`)).toHaveCount(0);
    await expect(politics.locator('#view')).toContainText('队列为空');
    await politics.screenshot({ path: path.join(reportDir, 'review-completed.png') });
    return { pointId, due: review.due, box: review.box, reviewLog: after.reviewLog[day], answers: records.length, legacyRecords: legacyRecords.length, ordinaryCorrections: ordinaryRecords.length, lockedUntilSubmitted: true, reloadsPreserveRecords: true };
  });

  await check('联动：考点存为随心记（可返回原位置），计划取消不创建、确认只创建一次', async () => {
    // 经系统学习 → 章节 → 考点页触发上下文。
    await politics.locator('.po-tabs button', { hasText: '系统学习' }).click();
    await politics.locator('.po-card', { hasText: '第二章 新民主主义革命理论' }).getByRole('button', { name: '进入章节' }).click();
    await politics.locator('.po-card.clickable', { hasText: '近代中国的国情' }).first().click();
    await expect(politics.locator('#view h1')).toContainText('近代中国的国情');
    await politics.getByRole('button', { name: '✎ 存为随心记' }).click();
    await expect(politics.locator('#dlg-note')).toBeVisible();
    await expect(politics.locator('#note-context-hint')).toContainText('mg-pt-guoqing');
    await politics.locator('#note-confirm').click();
    await expect(politics.locator('#toast')).toContainText('已保存到随心记');
    const notesStore = JSON.parse(fs.readFileSync(path.join(profileDir, 'notes', 'notes.json'), 'utf8'));
    const note = notesStore.notes.find((item) => item.title === '近代中国的国情：半殖民地半封建社会与主要矛盾');
    assert(note, '随心记中应出现考点笔记');
    assert.equal(note.subject, '政治');
    assert.equal(note.link.moduleId, 'politics');
    assert.equal(note.link.route, '/point/mg-pt-guoqing');
    assert.match(note.link.resource, /mg-pt-guoqing/);
    // 学习计划：先取消，不创建。
    await politics.getByRole('button', { name: '✓ 加入学习计划' }).click();
    await expect(politics.locator('#dlg-task')).toBeVisible();
    await politics.locator('#task-title').fill('周末复习政治两章考点');
    await politics.locator('#dlg-task .po-ghost').click();
    await expect(politics.locator('#dlg-task')).not.toBeVisible();
    // 确认创建。
    await politics.getByRole('button', { name: '✓ 加入学习计划' }).click();
    await politics.locator('#task-title').fill('周末复习政治两章考点');
    await politics.locator('#task-confirm').click();
    await expect.poll(() => hub.evaluate(() => window.studyTools.getState().then((state) => state.active)), { timeout: 15000 }).toBe('planner');
    const planner = await getModulePage('planner');
    await planner.waitForFunction(() => typeof DB !== 'undefined' && DB?._data && Array.isArray(DB.tasks), null, { timeout: 15000 });
    // addTask 在页面内异步落盘，轮询等待任务出现且恰好一条。
    await expect.poll(() => planner.evaluate((title) => DB.tasks.filter((item) => item.title === title).length, '周末复习政治两章考点'), { timeout: 15000 }).toBe(1);
    const created = await planner.evaluate((title) => {
      const tasks = DB.tasks.filter((item) => item.title === title);
      return { count: tasks.length, priority: tasks[0]?.priority };
    }, '周末复习政治两章考点');
    assert.equal(created.count, 1, '取消不创建，确认后只创建一次');
    assert.equal(created.priority, 1);
    return { noteSaved: true, tasks: created.count };
  });

  const exportFile = path.join(reportDir, 'politics-export.politics.json');
  await check('导出导入：预览后取消不变，确认合并写入；无效文件被拒绝', async () => {
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, exportFile);
    await hub.evaluate(() => window.studyTools.open('politics'));
    politics = await getModulePage('politics');
    await politics.locator('#btn-export').click();
    await expect.poll(() => fs.existsSync(exportFile) ? fs.statSync(exportFile).size : 0, { timeout: 10000 }).toBeGreaterThan(100);
    const bundle = JSON.parse(fs.readFileSync(exportFile, 'utf8'));
    assert.equal(bundle.format, 'study-tools/politics-export');
    const before = readStore();
    await politics.locator('#btn-import').click();
    await expect(politics.locator('#dlg-import')).toBeVisible();
    await expect(politics.locator('#import-summary')).toContainText('闭卷作答');
    await politics.locator('#dlg-import .po-ghost').click();
    await expect(politics.locator('#dlg-import')).not.toBeVisible();
    assert.equal(readStore().recallAnswers.length, before.recallAnswers.length, '取消导入不应改动数据');
    // 确认导入：作答合并为副本。
    await politics.locator('#btn-import').click();
    await politics.locator('#import-confirm-btn').click();
    await expect(politics.locator('#toast')).toContainText('导入完成', { timeout: 10000 });
    const after = readStore();
    assert.equal(after.recallAnswers.length, before.recallAnswers.length + bundle.recallAnswers.length, '导入应合并作答副本');
    assert.equal(after.pointStates['mg-pt-guoqing'].review.due, before.pointStates['mg-pt-guoqing'].review.due, '既有复习安排保留');
    // 无效文件：明确报错且不破坏记录。
    const badFile = path.join(reportDir, 'bad.json');
    fs.writeFileSync(badFile, JSON.stringify({ format: '别的软件' }));
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, badFile);
    await politics.locator('#btn-import').click();
    await expect(politics.locator('#toast')).toContainText('不是有效的政治模块导出文件');
    assert.equal(readStore().recallAnswers.length, after.recallAnswers.length);
    return { exported: bundle.recallAnswers.length, merged: after.recallAnswers.length };
  });

  await check('保存失败：数据文件损坏时明确报错、草稿保留、恢复后重试成功', async () => {
    // 进入短答页并把答案写在本地草稿。
    await politics.locator('.po-tabs button', { hasText: '专项练习' }).click();
    await politics.locator('.po-subtabs button', { hasText: '短答与辨析' }).click();
    await politics.locator('#short-sa-xg-01').waitFor();
    const card = politics.locator('#short-sa-xg-01');
    await card.locator('textarea').first().fill('五个特色是人口规模巨大、共同富裕、两文明协调、人与自然、和平发展（草稿防丢失测试）');
    // 写坏数据文件再提交：保存应报错，草稿仍在输入框；保留完整快照以免丢失 reviewLog。
    const intactStore = readStore();
    fs.writeFileSync(path.join(profileDir, 'politics', 'politics.json'), '不是 JSON', 'utf8');
    await card.getByRole('button', { name: '提交并查看参考' }).click();
    await expect(politics.locator('#toast')).toContainText('格式无效（JSON 解析失败）');
    assert.equal(await card.locator('textarea').first().inputValue().then((value) => value.includes('草稿防丢失测试')), true, '写失败时草稿应保留在输入框');
    // 恢复故障前的完整隔离数据再重试，导出包不包含每日复习计数，不能代替原库快照。
    writeStore(intactStore);
    await card.getByRole('button', { name: '提交并查看参考' }).click();
    await expect(card.locator('details')).toHaveAttribute('open', '');
    const final = readStore();
    assert(final.shortAnswers.some((item) => item.itemId === 'sa-xg-01'), '恢复后重试应成功写入');
    return { errorShown: true, draftKept: true, retry: true };
  });

  await check('关闭重启：学习状态、材料草稿与复习安排从真实落盘数据恢复', async () => {
    await application.close();
    application = await launch();
    const nextHub = await waitForBoot(application);
    politics = await openPolitics(nextHub);
    // 学习首页应显示已开始考点与到期提示（延后后的日期）。
    await expect(politics.locator('#view')).toContainText('已开始学习的考点');
    const stat = politics.locator('.po-stat', { hasText: '已开始学习的考点' }).locator('b');
    assert(Number(await stat.textContent()) >= 1, '重启后学习状态应恢复');
    // 材料草稿恢复。
    await politics.locator('.po-tabs button', { hasText: '材料训练' }).click();
    await politics.locator('.po-card.clickable', { hasText: '从二十大报告五个特色' }).click();
    const card = politics.locator('.po-card', { hasText: '说明中国式现代化的"中国特色"' });
    await expect(card.locator('textarea').first()).toHaveValue(/十四亿多人口/, { timeout: 8000 });
    // 考点状态与复习安排。
    const stored = readStore();
    assert.equal(stored.pointStates['mg-pt-guoqing'].recallDone, true);
    assert.match(stored.pointStates['mg-pt-guoqing'].review.reason, /延后/);
    assert(completedReview, '本轮必须完成独立闭卷复测');
    assert.deepEqual(stored.pointStates[completedReview.pointId].review, completedReview.review, '重启必须保留复测级别、到期日与记得反馈');
    assert.equal(stored.reviewLog[completedReview.day], completedReview.log, '重启保留每日复习计数');
    for (const id of completedReview.recallIds) assert(stored.recallAnswers.some((entry) => entry.id === id && entry.mode === 'delayed'), '重启保留原独立复测回答');
    for (const record of [...completedReview.legacyRecords, ...completedReview.ordinaryRecords, ...completedReview.records]) {
      assert.deepEqual(stored.recallAnswers.find((entry) => entry.id === record.id), record, '重启须完整保留旧版历史、普通原文纠错与新版独立闭卷记录，不能只保留记录编号');
    }
    await politics.locator('.po-tabs button', { hasText: '闭卷复习' }).click();
    await expect(politics.locator(`[data-testid="review-start"][data-point-id="${completedReview.pointId}"]`)).toHaveCount(0);
    await politics.screenshot({ path: path.join(reportDir, 'restarted.png') });
    return { restored: true };
  });

  await check('小窗口：无横向溢出、主要按钮可见可操作、无未捕获页面异常', async () => {
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1120, 800));
    await politics.locator('.po-tabs button', { hasText: '学习首页' }).click();
    await politics.waitForTimeout(300);
    const overflow = await politics.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false);
    await expect(politics.locator('#global-search')).toBeVisible();
    await expect(politics.locator('.po-tabs button').first()).toBeVisible();
    await politics.screenshot({ path: path.join(reportDir, 'small-window.png') });
    assert.deepEqual(pageErrors, []);
    return { overflow: false, pageErrors: 0 };
  });
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  if (application) {
    try { await application.close(); } catch (closeError) { logs.push(String(closeError)); }
  }
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({ date: new Date().toISOString(), results, pageErrors }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'app.log'), logs.join(''));
}
