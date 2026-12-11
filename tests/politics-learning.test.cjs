'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const moduleDir = path.resolve(__dirname, '../2026_10_25_Politics');
const appSource = fs.readFileSync(path.join(moduleDir, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(moduleDir, 'index.html'), 'utf8');
const contentFiles = [...html.matchAll(/<script\b[^>]*\bsrc=["'](content\/[^"']+)["'][^>]*>/g)]
  .map((match) => match[1]);
const copy = (value) => JSON.parse(JSON.stringify(value));
const day = '2026-11-26';
const at = new Date(2026, 10, 26, 12).toISOString();

class Element {
  constructor(tag) {
    this.tag = tag;
    this.className = '';
    this.textContent = '';
    this.children = [];
    this.dataset = {};
    this.events = new Map();
    this.attributes = new Map();
    this.value = '';
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  addEventListener(name, callback) { this.events.set(name, callback); }
  fire(name) { return this.events.get(name)?.({ target: this }); }
  focus() { this.focused = true; }
  all() { return this.children.flatMap((node) => [node, ...node.all()]); }
}

function nodes(root, testId) {
  return root.all().filter((node) => node.dataset.testid === testId);
}

function node(root, testId) {
  const matches = nodes(root, testId);
  assert.equal(matches.length, 1, `应存在唯一的 ${testId}`);
  return matches[0];
}

function fixture({ database, drafts = new Map(), source = appSource } = {}) {
  const persisted = database ?? { today: day, pointStates: {}, recallAnswers: [],
    quizAnswers: [], materialWork: [], settings: { dailyLimit: 20 } };
  const writes = [];
  const window = {};
  const elements = new Map();
  const context = vm.createContext({ window, URLSearchParams,
    location: { hash: '#/home' },
    document: {
      createElement: (tag) => new Element(tag),
      querySelector: (selector) => {
        if (!elements.has(selector)) elements.set(selector, new Element('div'));
        return elements.get(selector);
      },
      querySelectorAll: () => [],
    },
    localStorage: {
      getItem: (key) => drafts.get(key) ?? null,
      setItem: (key, value) => drafts.set(key, value),
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
  });
  window.studyPolitics = {
    list: async () => copy(persisted),
    recordRecall: async (payload) => {
      writes.push(copy(payload));
      const entry = { ...copy(payload), id: `recall-${persisted.recallAnswers.length + 1}`,
        at: new Date(new Date(at).getTime() + writes.length).toISOString() };
      persisted.recallAnswers.push(entry);
      return copy(entry);
    },
    gradeReview: async ({ pointId, grade }) => {
      writes.push({ pointId, grade });
      const review = { ...persisted.pointStates[pointId].review,
        due: '2026-11-29', lastReviewedAt: at, reason: '测试复习反馈' };
      persisted.pointStates[pointId].review = review;
      return { review: copy(review) };
    },
  };
  for (const file of contentFiles) {
    vm.runInContext(fs.readFileSync(path.join(moduleDir, file), 'utf8'), context, { filename: file });
  }
  // 保留真实应用的闭包与函数，只跳过页面启动和无关的导入导出事件绑定。
  const end = source.indexOf('  // ============ 导出导入 ============');
  assert.ok(end > 0, '必须定位真实应用的启动边界');
  vm.runInContext(`${source.slice(0, end)}\nwindow.__learning = {
    buildHome, buildCourses, buildAbout, buildReviewAttempt, refreshStore, points: POINTS, learningPoints,
    courses: COURSES, questions: QUESTIONS, shortAnswers: SHORTANSWERS,
    materials: MATERIALS, contrasts: CONTRASTS, structures: STRUCTURES, contentVersion: CONTENT_VERSION,
  };\n})();`, context, { filename: 'app.js' });
  const app = window.__learning;
  return { ...app, database: persisted, drafts, writes, context,
    async review(point = app.points[0]) {
      await app.refreshStore();
      const root = new Element('main');
      await app.buildReviewAttempt(root, point);
      return root;
    },
    async home() {
      const root = new Element('main');
      await app.buildHome(root);
      return root;
    },
  };
}

function schedule(f, point = f.points[0], review = {}) {
  f.database.pointStates[point.id] = { readingDone: true, recallDone: true,
    review: { due: day, box: 1, ...review } };
  return point;
}

function records(f, point, contentVersion = 'v1.0.0', extra = {}) {
  return Array.from(point.recall, (recall, index) => ({ id: `historical-${index}`, pointId: point.id,
    questionId: recall.id, mode: 'delayed', answer: `普通原文页已查看参考后的原答 ${index + 1}`,
    hintLevel: 0, cantAnswer: false, contentVersion, at, ...extra }));
}

function assertLocked(root, point) {
  assert.equal(node(root, 'review-reference').hidden, true, '未完成本轮闭卷时不能显示参考');
  assert.equal(nodes(root, 'review-grade-remember').length, 0, '未完成闭卷时不能推进复习');
  assert.equal(node(root, 'review-submit-all').hidden, false, '应要求提交本轮闭卷原答');
  assert.equal(root.all().filter((item) => item.className === 'po-ref').length, 0, '参考节点在提交前不能进入文档树');
  for (const recall of point?.recall ?? []) {
    for (const reference of recall.reference) {
      assert.ok(!root.all().some((item) => item.textContent === reference), '参考原句在提交前不能进入文档树');
    }
  }
}

function firstLearningPoint(f) {
  const chapter = f.courses.find((course) => course.id === 'maodang').chapters
    .find((item) => item.status === 'ready');
  assert.ok(chapter?.sections?.length, '目录首个开放章节必须有学习小节');
  const point = f.points.find((item) => item.chapterId === chapter.id
    && item.sectionId === chapter.sections[0].id);
  assert.ok(point, '真实题库必须包含目录首个开放章节的首节考点');
  return point;
}

async function recommendedPoint(f) {
  const root = await f.home();
  await node(root, 'home-continue-point').fire('click');
  return vm.runInContext('location.hash', f.context);
}

test('旧 v1.0.0 普通原文页 delayed 记录不能冒充新版闭卷完成', async () => {
  const f = fixture();
  const point = schedule(f);
  f.database.recallAnswers.push(...records(f, point));
  const before = copy(f.database);
  const root = await f.review(point);
  assertLocked(root, point);
  assert.ok(nodes(root, 'review-answer').every((box) => !box.disabled && box.value === ''), '旧答案不能填入并锁死本轮原答');
  assert.deepEqual(f.database, before, '旧记录与排期必须原样保留');
  assert.equal(f.writes.length, 0, '进入复测不得写入学习记录');
});

test('新用户按目录推荐导论首节考点，不跟随旧考点的追加存储顺序', async () => {
  const f = fixture();
  const firstPoint = firstLearningPoint(f);
  assert.equal(firstPoint.chapterId, 'ch-mg-0', '新增导论开放后应成为毛概的学习起点');
  assert.notEqual(f.points[0].chapterId, firstPoint.chapterId, '保留原第二章先存储、导论后追加的真实回归场景');
  const before = copy(f.database);
  assert.equal(await recommendedPoint(f), `#/point/${firstPoint.id}`);
  assert.equal(await recommendedPoint(f), `#/point/${firstPoint.id}`, '刷新后推荐仍从目录首个开放章节开始');
  const reopened = fixture({ database: copy(f.database) });
  assert.equal(await recommendedPoint(reopened), `#/point/${firstPoint.id}`, '全新 VM 重载后推荐仍从目录首个开放章节开始');
  assert.deepEqual(f.database, before, '推荐不能修改原考点顺序或学习数据');
  assert.equal(f.writes.length + reopened.writes.length, 0, '新用户推荐不应产生学习记录');
});

for (const contentVersion of ['v1.0.0', undefined]) {
  test(`${contentVersion ?? '无版本'}旧记录在刷新与全新 VM 重载后仍保持锁定并保留原数据`, async () => {
    const f = fixture();
    const point = schedule(f);
    const legacy = records(f, point);
    for (const entry of legacy) {
      if (contentVersion === undefined) delete entry.contentVersion;
    }
    f.database.recallAnswers.push(...legacy);
    const before = copy(f.database);
    assertLocked(await f.review(point), point);
    assertLocked(await f.review(point), point);
    const reopened = fixture({ database: copy(f.database), drafts: new Map(f.drafts) });
    assertLocked(await reopened.review(), point);
    assert.deepEqual(f.database, before, '刷新不能迁移、清除或改写旧记录');
    assert.deepEqual(reopened.database, before, '重载不能迁移、清除或改写旧记录');
    assert.equal(f.writes.length + reopened.writes.length, 0);
  });
}

test('有效新版完整提交追加原答，提示与不会如实保存，刷新和重载恢复参考且不重复新增', async () => {
  const f = fixture();
  const point = schedule(f);
  const legacy = records(f, point);
  f.database.recallAnswers.push(...legacy);
  const root = await f.review(point);
  const answers = nodes(root, 'review-answer');
  for (const [index, box] of answers.entries()) box.value = `新版独立原答 ${index + 1}`;
  await nodes(root, 'review-hint')[0].fire('click');
  answers[1].value = '';
  nodes(root, 'review-cant')[1].checked = true;
  await node(root, 'review-submit-all').fire('click');
  assert.equal(node(root, 'review-reference').hidden, false, '全部原答保存成功后才展示参考');
  assert.equal(nodes(root, 'review-grade-remember').length, 1);
  const submitted = f.database.recallAnswers.slice(legacy.length);
  assert.equal(submitted.length, point.recall.length);
  assert.ok(submitted.every((entry) => entry.mode === 'delayed' && entry.contentVersion === f.contentVersion));
  assert.equal(submitted[0].answer, '新版独立原答 1');
  assert.equal(submitted[0].hintLevel, 1);
  assert.equal(submitted[1].answer, '');
  assert.equal(submitted[1].cantAnswer, true);
  assert.deepEqual(f.database.recallAnswers.slice(0, legacy.length), legacy, '新版提交必须保留全部旧记录');
  const after = copy(f.database);
  const refreshed = await f.review(point);
  assert.equal(node(refreshed, 'review-reference').hidden, false);
  assert.equal(nodes(refreshed, 'review-answer')[0].value, submitted[0].answer);
  assert.equal(nodes(refreshed, 'review-cant')[1].checked, true);
  const reopened = fixture({ database: copy(f.database), drafts: new Map() });
  const restored = await reopened.review();
  assert.equal(node(restored, 'review-reference').hidden, false, '清空草稿的全新 VM 应从已保存记录恢复参考');
  assert.ok(nodes(restored, 'review-answer').every((box) => box.disabled));
  assert.deepEqual(f.database, after);
  assert.deepEqual(reopened.database, after);
  assert.equal(f.writes.length, point.recall.length, '刷新不得重复提交原答');
  assert.equal(reopened.writes.length, 0, '重载不得新增独立复测');
});

test('未提交草稿在刷新与全新 VM 重载后仅恢复输入，不能解锁参考', async () => {
  const f = fixture();
  const point = schedule(f);
  const root = await f.review(point);
  for (const [index, box] of nodes(root, 'review-answer').entries()) {
    box.value = `尚未提交的草稿 ${index + 1}`;
    await box.fire('input');
  }
  assertLocked(root, point);
  const refreshed = await f.review(point);
  assertLocked(refreshed, point);
  const reopened = fixture({ database: copy(f.database), drafts: new Map(f.drafts) });
  const restored = await reopened.review();
  assertLocked(restored, point);
  assert.equal(nodes(restored, 'review-answer')[0].value, '尚未提交的草稿 1');
  assert.equal(f.writes.length + reopened.writes.length, 0);
});

test('旧记录与新版部分提交混合时仅恢复新版已保存题，其余必须完成后才解锁', async () => {
  const f = fixture();
  const point = schedule(f);
  const old = records(f, point);
  const valid = records(f, point, f.contentVersion, { answer: '本轮已保存的新版原答' })[0];
  f.database.recallAnswers.push(...old, valid);
  const before = copy(f.database.recallAnswers);
  const root = await f.review(point);
  assertLocked(root, point);
  const answers = nodes(root, 'review-answer');
  assert.equal(answers[0].value, valid.answer);
  assert.equal(answers[0].disabled, true);
  assert.ok(answers.slice(1).every((box) => !box.disabled && box.value === ''));
  await node(root, 'review-submit-all').fire('click');
  assertLocked(root, point);
  assert.equal(f.writes.length, 0, '其余题尚未回答时不能提交或借用旧答案');
  for (const box of answers.slice(1)) box.value = '本轮剩余独立原答';
  await node(root, 'review-submit-all').fire('click');
  assert.equal(node(root, 'review-reference').hidden, false);
  assert.equal(f.writes.length, point.recall.length - 1, '已保存的新版原答不能重复提交');
  assert.deepEqual(f.database.recallAnswers.slice(0, before.length), before);
});

for (const scenario of [
  { name: '当场纠错', entry: { mode: 'correction' } },
  { name: '首学原答', entry: { mode: 'first' } },
  { name: '到期前保存', entry: { at: new Date(2026, 10, 25, 12).toISOString() } },
  { name: '未来保存', entry: { at: new Date(2026, 10, 27, 12).toISOString() } },
  { name: '上轮已反馈', review: { lastReviewedAt: at } },
]) {
  test(`新版${scenario.name}不能冒充本轮到期闭卷完成`, async () => {
    const f = fixture();
    const point = schedule(f, f.points[0], scenario.review);
    f.database.recallAnswers.push(...records(f, point, f.contentVersion, scenario.entry));
    const before = copy(f.database);
    assertLocked(await f.review(point), point);
    assert.deepEqual(f.database, before);
    assert.equal(f.writes.length, 0);
  });
}

test('尚未到期时即使存在完整新版记录也不能展示参考或反馈', async () => {
  const f = fixture();
  const point = schedule(f, f.points[0], { due: '2026-11-27' });
  f.database.recallAnswers.push(...records(f, point, f.contentVersion));
  const root = await f.review(point);
  assert.equal(nodes(root, 'review-ineligible').length, 1);
  assert.equal(nodes(root, 'review-reference').length, 0);
  assert.equal(nodes(root, 'review-grade-remember').length, 0);
  assert.equal(f.writes.length, 0);
});

test('推荐仍优先续学已有未完成考点，不因新增基础单元丢失旧进度', async () => {
  const f = fixture();
  const existing = f.points[0];
  f.database.pointStates[existing.id] = { readingDone: true, recallDone: false };
  const before = copy(f.database);
  assert.equal(await recommendedPoint(f), `#/point/${existing.id}`);
  assert.deepEqual(f.database, before);
  assert.equal(f.writes.length, 0);
});

function coverage(f) {
  const chapters = Array.from(f.courses).flatMap((course) => Array.from(course.chapters));
  const ready = chapters.filter((chapter) => chapter.status === 'ready');
  return { total: chapters.length, opened: ready.length, pending: chapters.length - ready.length,
    sections: ready.reduce((count, chapter) => count + (chapter.sections?.length ?? 0), 0) };
}

function renderedText(root) { return root.all().map((item) => item.textContent).join('\n'); }

test('首页覆盖卡将分母明确为含导论结语的章节目录项', async () => {
  const f = fixture();
  const counts = coverage(f);
  const root = await f.home();
  const text = renderedText(node(root, 'home-content-coverage'));
  assert.ok(text.includes(`已开放章节目录项 ${counts.opened}/${counts.total}`), '首页分母必须明确为章节目录项');
  assert.ok(text.includes(`当前可学考点 ${f.points.length} 个`));
  assert.ok(text.includes(`客观题 ${f.questions.length} 道`));
  assert.ok(text.includes('含导论、结语'));
  assert.ok(text.includes('不等于教材全覆盖或考试覆盖'));
});

test('课程目录区分章节目录项与学习小节并动态列出开放及待制作数量', async () => {
  const f = fixture();
  const counts = coverage(f);
  const root = new Element('main');
  await f.buildCourses(root);
  const text = renderedText(root);
  assert.ok(text.includes(`${f.courses.length} 门课程、${counts.total} 个章节目录项（含导论、结语）`));
  assert.ok(text.includes(`已开放 ${counts.opened} 项、待制作 ${counts.pending} 项`));
  assert.ok(text.includes(`开放内容共 ${counts.sections} 个学习小节`));
  assert.ok(text.includes('内容开放不代表教材全覆盖'));
  assert.ok(!text.includes('个项目学习单元'), '目录项不能混称项目学习单元');
});

test('来源统计采用全库动态数据，不再宣称只有试点两章各十三考点', async () => {
  const f = fixture();
  const counts = coverage(f);
  const root = new Element('main');
  await f.buildAbout(root);
  const text = renderedText(root);
  assert.ok(!text.includes('试点两章'), '旧试点范围不能混入全库统计');
  assert.ok(text.includes(`${f.courses.length} 门课程、${counts.total} 个章节目录项（含导论、结语）`));
  assert.ok(text.includes(`已开放 ${counts.opened} 项、待制作 ${counts.pending} 项`));
  assert.ok(text.includes(`已开放内容共 ${f.points.length} 个考点`));
  for (const [label, count, unit] of [
    ['客观题', f.questions.length, '道'], ['短答/辨析', f.shortAnswers.length, '道'],
    ['材料训练', f.materials.length, '组'], ['易混对照', f.contrasts.length, '组'],
    ['结构练习', f.structures.length, '组'],
  ]) assert.ok(text.includes(`${label} ${count} ${unit}`), `${label} 必须按真实数组计数`);
  assert.ok(text.includes('内容开放不代表教材全覆盖或考试覆盖'));
});

test('内存变异移除版本门槛时，旧版误解锁必须触发回归断言', async (t) => {
  const source = appSource.replace(' && entry.contentVersion === CONTENT_VERSION', '');
  assert.notEqual(source, appSource, '必须确实移除真实应用的版本门槛');
  const f = fixture({ source });
  const point = schedule(f);
  f.database.recallAnswers.push(...records(f, point));
  const root = await f.review(point);
  assert.throws(() => assertLocked(root, point), /未完成本轮闭卷时不能显示参考/);
  t.diagnostic('已复现原缺陷：仅在内存移除版本门槛，旧 v1.0.0 delayed 即误解锁参考。');
});

test('内存变异恢复原数组推荐时，第二章抢先推荐必须触发回归断言', async (t) => {
  const source = appSource.replace('const next = started ?? learningPoints.find', 'const next = started ?? POINTS.find');
  assert.notEqual(source, appSource, '必须确实将真实推荐恢复为存储数组顺序');
  const f = fixture({ source });
  const actual = await recommendedPoint(f);
  const expected = `#/point/${firstLearningPoint(f).id}`;
  assert.equal(actual, `#/point/${f.points[0].id}`, '变异后应复现旧第二章优先');
  assert.throws(() => assert.equal(actual, expected), assert.AssertionError);
  t.diagnostic('已复现原缺陷：仅在内存恢复 POINTS 推荐，旧第二章再次排在目录首章前。');
});
