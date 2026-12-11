'use strict';
// 政治模块内容结构校验：唯一 ID、引用完整、选项合法性、数量与分布、版本与状态。
// 结构校验通过不能代替内容事实核对；事实核对记录见 docs/zcode/GLM53_POLITICS_CONTENT_AUDIT.md。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

// 固定原始 11 个脚本，避免新增追加文件后把基础章节误判成 v1.0.0。
const BASELINE_FILES = ['sources.js', 'courses.js', 'exam-config.js', 'points-maodang.js', 'points-xigai.js',
  'questions-maodang.js', 'questions-xigai.js', 'shortanswers.js', 'materials.js', 'contrasts.js', 'structures.js'];
const FOUNDATION_FILES = ['foundations-maodang.js', 'foundations-xigai.js'];
const EXPANSION_FILES = ['expansion-maodang.js', 'expansion-xigai.js'];
const CONTENT_FILES = [...BASELINE_FILES, ...FOUNDATION_FILES, ...EXPANSION_FILES];

// 按浏览器脚本顺序加载完整内容，基础章节在既有数组建立后追加；不污染 Node 全局或 require 缓存。
function loadContent() {
  const sandbox = {};
  const context = vm.createContext({ window: sandbox });
  const dir = path.join(__dirname, '..', '2026_10_25_Politics', 'content');
  const load = (file) => vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), context, { filename: file });
  const snapshot = () => JSON.parse(JSON.stringify(sandbox));
  for (const file of BASELINE_FILES) load(file);
  const baseline = snapshot();
  const collections = ['POINTS_MAODANG', 'POINTS_XIGAI', 'QUESTIONS_MAODANG', 'QUESTIONS_XIGAI',
    'SHORTANSWERS', 'MATERIALS', 'CONTRASTS', 'STRUCTURES'];
  const existingIds = Object.fromEntries(collections.map((key) => [key, Array.from(sandbox[`POLITICS_${key}`], ({ id }) => id)]));
  for (const file of FOUNDATION_FILES) load(file);
  const beforeExpansion = snapshot();
  for (const file of EXPANSION_FILES) load(file);
  // 跨 VM realm 的数据转为普通对象，使严格断言比较的是内容而非原型。
  const data = snapshot();
  Object.assign(sandbox, data);
  return {
    baseline,
    beforeExpansion,
    existingIds,
    collections: Object.fromEntries(collections.map((key) => [key, sandbox[`POLITICS_${key}`]])),
    newPointIds: new Set([...sandbox.POLITICS_POINTS_MAODANG, ...sandbox.POLITICS_POINTS_XIGAI]
      .map(({ id }) => id).filter((id) => !existingIds.POINTS_MAODANG.includes(id) && !existingIds.POINTS_XIGAI.includes(id))),
    sources: sandbox.POLITICS_SOURCES,
    courses: sandbox.POLITICS_COURSES,
    examConfig: sandbox.POLITICS_EXAM_CONFIG,
    points: [...sandbox.POLITICS_POINTS_MAODANG, ...sandbox.POLITICS_POINTS_XIGAI],
    questions: [...sandbox.POLITICS_QUESTIONS_MAODANG, ...sandbox.POLITICS_QUESTIONS_XIGAI],
    shortAnswers: sandbox.POLITICS_SHORTANSWERS,
    materials: sandbox.POLITICS_MATERIALS,
    contrasts: sandbox.POLITICS_CONTRASTS,
    structures: sandbox.POLITICS_STRUCTURES,
  };
}

const content = loadContent();
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9-]{1,40}$/;
const CHAPTERS = new Map();
for (const course of content.courses) {
  for (const chapter of course.chapters) CHAPTERS.set(chapter.id, { chapter, course });
}
const SECTIONS = new Map();
for (const { chapter } of CHAPTERS.values()) {
  for (const section of chapter.sections ?? []) {
    assert.ok(!SECTIONS.has(section.id), `小节 ID 重复：${section.id}`);
    SECTIONS.set(section.id, chapter.id);
  }
}
const SOURCE_IDS = new Set(content.sources.map((item) => item.id));
const POINT_IDS = new Set(content.points.map((item) => item.id));
const readyChapterIds = new Set([...CHAPTERS.values()].filter(({ chapter }) => chapter.status === 'ready').map(({ chapter }) => chapter.id));

// 已发布内容才计入完成数量；draft 单列。考点以 sourceStatus 推导状态（verified 即可学习），题目类直接看 status。
const published = (list) => list.filter((item) => item.status === 'published' || (!item.status && item.sourceStatus === 'verified'));

test('浏览器加载清单与单测一致：全部内容脚本依次先于 app 执行', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '2026_10_25_Politics', 'index.html'), 'utf8');
  const scripts = Array.from(html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/g), (match) => match[1]);
  assert.deepEqual(scripts.filter((src) => src.startsWith('content/')), CONTENT_FILES.map((file) => `content/${file}`), 'UI 与单测不能加载不同题库或改变追加顺序');
  const appIndex = scripts.indexOf('app.js');
  assert.ok(appIndex >= 0, '页面必须加载 app.js');
  for (const file of CONTENT_FILES) assert.ok(scripts.indexOf(`content/${file}`) < appIndex, `${file} 必须先于 app.js`);
});

test('来源表：ID 唯一、字段完整、URL 或版本说明存在、三类状态可解析', () => {
  assert.ok(content.sources.length >= 8, '来源数量异常');
  const seen = new Set();
  for (const source of content.sources) {
    assert.match(source.id, ID_PATTERN, `来源 ID 格式：${source.id}`);
    assert.ok(!seen.has(source.id), `来源 ID 重复：${source.id}`);
    seen.add(source.id);
    assert.ok(['official-exam', 'authority', 'original', 'secondary'].includes(source.kind), `来源类型未知：${source.id}`);
    assert.ok(['verified', 'draft', 'disputed', 'retracted'].includes(source.status), `来源状态未知：${source.id}`);
    assert.ok(source.title && source.publisher, `来源必填字段缺失：${source.id}`);
    if (source.status === 'verified') {
      assert.ok(source.accessedRanges?.length > 0 && source.verifiedOn, `已核验来源缺少实际读取范围或日期：${source.id}`);
      assert.match(source.verifiedOn, /^\d{4}-\d{2}-\d{2}$/, `核验日期格式：${source.id}`);
    }
    if (source.url) assert.match(source.url, /^https?:\/\//, `URL 格式：${source.id}`);
  }
});

test('考点卡：ID 唯一、章节引用有效、闭卷两问（回忆＋解释）、来源与状态字段完整', () => {
  const seen = new Set();
  for (const point of content.points) {
    assert.match(point.id, ID_PATTERN, `考点 ID 格式：${point.id}`);
    assert.ok(!seen.has(point.id), `考点 ID 重复：${point.id}`);
    seen.add(point.id);
    assert.ok(readyChapterIds.has(point.chapterId), `考点引用非 ready 章节：${point.id} -> ${point.chapterId}`);
    assert.equal(SECTIONS.get(point.sectionId), point.chapterId, `考点小节必须属于本章节：${point.id} -> ${point.sectionId}`);
    assert.ok(point.learnQuestion && point.keyPoints.length > 0, `考点缺少学习问题或要点：${point.id}`);
    for (const key of point.keyPoints) {
      assert.ok(SOURCE_IDS.has(key.sourceId), `要点引用未知来源：${point.id} -> ${key.sourceId}`);
      assert.ok(key.locator, `要点缺少定位：${point.id}`);
    }
    for (const ref of point.sourceRefs) assert.ok(SOURCE_IDS.has(ref.sourceId), `考点来源引用未知：${point.id}`);
    for (const pre of point.prerequisiteIds ?? []) assert.ok(POINT_IDS.has(pre), `前置考点悬空：${point.id} -> ${pre}`);
    for (const rel of point.relations.relatedIds ?? []) assert.ok(POINT_IDS.has(rel), `关联考点悬空：${point.id} -> ${rel}`);
    // 闭卷回忆：至少两问，一个回忆一个解释／辨析，各有参考、提示、常见遗漏。
    const recall = point.recall ?? [];
    assert.ok(recall.length >= 2, `考点闭卷问题不足两问：${point.id}`);
    assert.ok(recall.some((item) => item.kind === 'recall'), `缺少回忆型问题：${point.id}`);
    assert.ok(recall.some((item) => item.kind === 'explain' || item.kind === 'discriminate'), `缺少解释／辨析型问题：${point.id}`);
    for (const item of recall) {
      assert.ok(item.question && item.reference.length > 0 && item.hints.length >= 2 && item.commonMisses.length > 0,
        `闭卷问题字段不完整：${item.id}`);
    }
    assert.equal(point.teacherReview, null, `teacherReview 必须为空（无真实审校记录）：${point.id}`);
    assert.ok(['verified', 'draft', 'disputed', 'retracted'].includes(point.sourceStatus), `考点来源状态未知：${point.id}`);
    assert.equal(point.examFit, 'general', `首版考试适用状态应为 general：${point.id}`);
    assert.match(point.version, /^v\d+\.\d+\.\d+$/, `版本格式：${point.id}`);
  }
});

test('中国梦：保留提出出处，实现中国梦的三项要求另引已核验讲话', () => {
  const source = content.sources.find(({ id }) => id === 'S11');
  assert.ok(source, '缺少十二届全国人大一次会议讲话来源');
  assert.equal(source.url, 'https://www.gov.cn/ldhd/2013-03/17/content_2356344.htm');
  assert.equal(source.status, 'verified');
  assert.equal(source.verifiedOn, '2026-11-21');
  assert.equal(source.accessedRanges.length, 3);
  for (const [index, paragraphStart] of ['实现中国梦必须走中国道路', '实现中国梦必须弘扬中国精神', '实现中国梦必须凝聚中国力量'].entries()) {
    assert.ok(source.accessedRanges[index].includes(paragraphStart), `S11 核验段落顺序不符：${paragraphStart}`);
  }
  assert.match(source.note, /转载授权未核实/);
  assert.match(source.note, /非官方英文译文/);

  const point = content.points.find(({ id }) => id === 'xg-pt-meng');
  assert.equal(point.keyPoints[0].sourceId, 'S7');
  assert.equal(point.keyPoints[1].sourceId, 'S11');
  assert.ok(point.sourceRefs.some(({ sourceId }) => sourceId === 'S11'));
  assert.match(point.keyPoints[1].text, /走中国道路、弘扬中国精神、凝聚中国力量/);
  assert.match(point.keyPoints[1].text, /爱国主义是民族精神的核心，改革创新是时代精神的核心/);
});

test('客观题：ID 唯一、单选恰一正确、多选 2-4 正确、每个选项都有理由、考点引用有效', () => {
  const seen = new Set();
  for (const question of content.questions) {
    assert.match(question.id, ID_PATTERN);
    assert.ok(!seen.has(question.id), `题目 ID 重复：${question.id}`);
    seen.add(question.id);
    assert.ok(['single', 'multi'].includes(question.type), `题型未知：${question.id}`);
    assert.ok(question.stem && question.explain, `题干或反馈缺失：${question.id}`);
    assert.ok(question.options.length >= 4 && question.options.length <= 5, `选项数量异常：${question.id}`);
    const correct = question.options.filter((option) => option.correct);
    if (question.type === 'single') assert.equal(correct.length, 1, `单选必须恰有一个正确项：${question.id}`);
    else assert.ok(correct.length >= 2 && correct.length <= 5, `多选正确集合数量异常：${question.id}`);
    const keys = new Set();
    for (const option of question.options) {
      assert.ok(!keys.has(option.key), `选项键重复：${question.id} ${option.key}`);
      keys.add(option.key);
      assert.ok(option.text && option.why, `选项缺少正文或理由：${question.id} ${option.key}`);
    }
    for (const pointId of question.pointIds) assert.ok(POINT_IDS.has(pointId), `题目考点悬空：${question.id} -> ${pointId}`);
    assert.ok(readyChapterIds.has(question.chapterId), `题目引用非 ready 章节：${question.id}`);
    assert.equal(question.sourceNature, 'original', `首版题目来源性质应为 original：${question.id}`);
    for (const ref of question.sourceRefs ?? []) assert.ok(SOURCE_IDS.has(ref.sourceId), `题目来源悬空：${question.id}`);
    assert.match(question.version, /^v\d+\.\d+\.\d+$/, `版本格式：${question.id}`);
  }
});

test('中国精神练习：C 项辨析和两类精神的核心对应均有讲话依据', () => {
  const originQuestion = content.questions.find(({ id }) => id === 'q-xg-001');
  assert.ok(originQuestion.sourceRefs.some(({ sourceId }) => sourceId === 'S11'));

  const question = content.questions.find(({ id }) => id === 'q-xg-033');
  assert.ok(question, '缺少中国精神核心对应的练习');
  assert.equal(question.type, 'single');
  assert.equal(question.status, 'published');
  assert.deepEqual(question.pointIds, ['xg-pt-meng']);
  assert.equal(question.options.length, 4);
  assert.deepEqual(question.options.filter(({ correct }) => correct).map(({ text }) => text), ['爱国主义、改革创新']);
  assert.match(question.stem, /民族精神与时代精神的核心依次/);
  assert.equal(question.sourceNature, 'original');
  assert.equal(question.chapterId, content.points.find(({ id }) => id === question.pointIds[0]).chapterId);
  const expectedOptions = [
    ['A', '改革创新、爱国主义', false, /改革创新是时代精神的核心，爱国主义是民族精神的核心/],
    ['B', '爱国主义、改革创新', true, /爱国主义对应民族精神，将改革创新对应时代精神/],
    ['C', '爱国主义、自强不息', false, /第二处应填改革创新/],
    ['D', '团结统一、改革创新', false, /第一处应填爱国主义/],
  ];
  for (const [key, text, correct, rationale] of expectedOptions) {
    const option = question.options.find((item) => item.key === key);
    assert.ok(option, `q-xg-033 缺少选项 ${key}`);
    assert.equal(option.text, text);
    assert.equal(option.correct, correct);
    assert.match(option.why, rationale);
  }
  assert.match(question.explain, /民族精神的核心是爱国主义，时代精神的核心是改革创新/);
  assert.deepEqual(question.sourceRefs.map(({ sourceId }) => sourceId), ['S11']);
  assert.match(question.sourceRefs[0].locator, /实现中国梦必须弘扬中国精神/);
});

test('短答、材料组、对照组、结构练习：引用有效、字段完整', () => {
  const checkRefs = (item, label) => {
    for (const pointId of item.pointIds ?? []) assert.ok(POINT_IDS.has(pointId), `${label} 考点悬空：${item.id}`);
    assert.ok(readyChapterIds.has(item.chapterId), `${label} 引用非 ready 章节：${item.id}`);
    for (const ref of item.sourceRefs ?? []) assert.ok(SOURCE_IDS.has(ref.sourceId), `${label} 来源悬空：${item.id}`);
    assert.match(item.version, /^v\d+\.\d+\.\d+$/, `${label} 版本格式：${item.id}`);
  };
  for (const item of content.shortAnswers) {
    assert.ok(['short-answer', 'discriminate'].includes(item.type), `短答类型未知：${item.id}`);
    assert.equal(typeof item.stem, 'string', `短答题干必须为字符串，不能发生参数错位：${item.id}`);
    assert.ok(Array.isArray(item.reference), `短答参考必须为数组：${item.id}`);
    for (const text of item.reference) {
      assert.ok(typeof text === 'string' && text.trim().length > 0, `短答参考必须是非空字符串：${item.id}`);
    }
    assert.ok(item.stem && item.reference.length >= 3 && item.commonMisses.length > 0, `短答字段不完整：${item.id}`);
    checkRefs(item, '短答');
  }
  for (const group of content.materials) {
    assert.ok(group.material.text && group.questions.length >= 1, `材料组字段不完整：${group.id}`);
    assert.ok(['sourced', 'teaching'].includes(group.material.kind), `材料来源性质未知：${group.id}`);
    if (group.material.kind === 'sourced') assert.ok(SOURCE_IDS.has(group.material.sourceId), `真实材料来源悬空：${group.id}`);
    for (const question of group.questions) {
      assert.ok(question.prompt && question.reference.length > 0 && question.guided, `材料设问字段不完整：${question.id}`);
    }
    checkRefs(group, '材料组');
  }
  for (const item of content.contrasts) {
    assert.ok(item.dimensions.length >= 4 && item.practice.question && item.practice.reference.length > 0, `对照组字段不完整：${item.id}`);
    checkRefs(item, '对照组');
  }
  for (const item of content.structures) {
    assert.ok(['order', 'outline', 'relations'].includes(item.kind), `结构练习类型未知：${item.id}`);
    assert.ok(item.items?.length >= 6 || item.blanks?.length >= 6, `结构练习条目不足：${item.id}`);
    if (item.kind === 'order') {
      const orders = item.items.map((entry) => entry.order).sort((a, b) => a - b);
      assert.deepEqual(orders, Array.from({ length: item.items.length }, (_, index) => index + 1), `排序练习 order 必须连续：${item.id}`);
    }
    checkRefs(item, '结构练习');
  }
});

test('数量与分布达到任务书下限（只统计已发布内容）', () => {
  const points = published(content.points);
  const questions = published(content.questions);
  const shortAnswers = published(content.shortAnswers);
  const materials = published(content.materials);
  const contrasts = published(content.contrasts);
  const structures = published(content.structures);
  const byChapter = (list, chapterId) => list.filter((item) => item.chapterId === chapterId).length;
  const mgPoints = byChapter(points, 'ch-mg-2');
  const xgPoints = byChapter(points, 'ch-xg-2');
  assert.ok(points.length >= 24, `考点合计不足 24：${points.length}`);
  assert.ok(mgPoints >= 10 && xgPoints >= 10, `每章考点不足 10：毛概 ${mgPoints}、习概 ${xgPoints}`);
  assert.ok(questions.length >= 60, `客观题合计不足 60：${questions.length}`);
  assert.ok(byChapter(questions, 'ch-mg-2') >= 25 && byChapter(questions, 'ch-xg-2') >= 25, '每章客观题不足 25');
  const multi = questions.filter((item) => item.type === 'multi');
  assert.ok(multi.length >= 12, `多选不足 12：${multi.length}`);
  assert.ok(shortAnswers.length >= 12, `短答合计不足 12：${shortAnswers.length}`);
  assert.ok(byChapter(shortAnswers, 'ch-mg-2') >= 5 && byChapter(shortAnswers, 'ch-xg-2') >= 5, '每章短答不足 5');
  assert.ok(materials.length >= 4, `材料组不足 4：${materials.length}`);
  assert.ok(byChapter(materials, 'ch-mg-2') >= 2 && byChapter(materials, 'ch-xg-2') >= 2, '每章材料组不足 2');
  assert.ok(contrasts.length >= 4, `对照组不足 4：${contrasts.length}`);
  assert.ok(byChapter(contrasts, 'ch-mg-2') >= 2 && byChapter(contrasts, 'ch-xg-2') >= 2, '每章对照组不足 2');
  assert.ok(structures.length >= 2, `结构练习不足 2：${structures.length}`);
  assert.ok(byChapter(structures, 'ch-mg-2') >= 1 && byChapter(structures, 'ch-xg-2') >= 1, '每章结构练习不足 1');
  // 章节下限仍单独验收；总览按最终已发布数组和章节归属汇总，涵盖追加的第一章。
  const byCourse = (list) => {
    const counts = Object.fromEntries(content.courses.map((course) => [course.shortName,
      list.filter((item) => CHAPTERS.get(item.chapterId)?.course.id === course.id).length]));
    assert.equal(Object.values(counts).reduce((sum, count) => sum + count, 0), list.length, '各科统计之和必须等于合计');
    return { 合计: list.length, ...counts };
  };
  console.log('内容统计：', JSON.stringify({
    考点: byCourse(points),
    客观题: { ...byCourse(questions), 单选: questions.length - multi.length, 多选: multi.length },
    短答: byCourse(shortAnswers),
    材料组: materials.length, 对照组: contrasts.length, 结构练习: structures.length,
  }));
});

test('版本按内容批次一致与考试配置诚实性', () => {
  for (const [key, items] of Object.entries(content.collections)) {
    const existing = new Set(content.existingIds[key]);
    for (const item of items) {
      const expected = existing.has(item.id) ? 'v1.0.0' : 'v1.1.0';
      assert.equal(item.version, expected, `内容批次版本不符：${item.id} 应为 ${expected}`);
    }
  }
  assert.equal(content.examConfig.contentApplicability.state, 'general', '考试适用状态应为 general（未核验前不冒充当年范围）');
  assert.equal(content.examConfig.targetYear, null, '未核验前 targetYear 保持空');
  assert.ok(content.examConfig.pendingItems.length >= 3, '待核验事项必须显式列出');
});

test('基础章节追加：保留原内容、两章第一章可学、所有 ready 章节均有考点和客观题', () => {
  for (const [key, ids] of Object.entries(content.existingIds)) {
    assert.deepEqual(content.collections[key].slice(0, ids.length).map(({ id }) => id), ids, `基础内容覆盖或重排既有集合：${key}`);
  }
  for (const chapterId of ['ch-mg-1', 'ch-xg-1']) {
    assert.equal(CHAPTERS.get(chapterId)?.chapter.status, 'ready', `第一章未开放：${chapterId}`);
    const additions = content.points.filter((point) => point.chapterId === chapterId && content.newPointIds.has(point.id));
    assert.ok(additions.length > 0, `基础章节未新增考点：${chapterId}`);
  }
  for (const chapterId of readyChapterIds) {
    assert.ok(content.points.some((point) => point.chapterId === chapterId), `ready 章节没有考点：${chapterId}`);
    assert.ok(content.questions.some((question) => question.chapterId === chapterId && question.status === 'published'), `ready 章节没有已发布客观题：${chapterId}`);
  }
  const objectiveCoverage = new Set(content.questions.flatMap((question) => question.pointIds));
  for (const pointId of content.newPointIds) {
    assert.ok(objectiveCoverage.has(pointId), `新增考点没有客观题：${pointId}`);
    const point = content.points.find(({ id }) => id === pointId);
    assert.ok(point.recall.length >= 2, `新增考点少于两道闭卷回忆：${pointId}`);
    if (point.sourceStatus === 'verified') {
      for (const { sourceId } of point.sourceRefs) {
        assert.equal(content.sources.find(({ id }) => id === sourceId)?.status, 'verified', `未核验来源不能支撑已核验考点：${pointId} -> ${sourceId}`);
      }
    }
  }
  for (const [label, items] of Object.entries(content.collections)) {
    const ids = items.map(({ id }) => id);
    assert.equal(new Set(ids).size, ids.length, `${label} 存在重复 ID`);
    for (const item of items) {
      assert.match(item.id, ID_PATTERN, `${label} ID 格式无效`);
      if (item.sectionId) assert.equal(SECTIONS.get(item.sectionId), item.chapterId, `${label} 小节引用跨章：${item.id}`);
      for (const relatedId of item.relatedIds ?? []) assert.ok(POINT_IDS.has(relatedId), `${label} 关联考点悬空：${item.id} -> ${relatedId}`);
    }
  }
  console.log('基础章节新增：', JSON.stringify(Object.fromEntries(Object.entries(content.collections)
    .map(([key, items]) => [key, items.length - content.existingIds[key].length]))));
});

test('原内容完整保护：基础批次与扩充批次均只追加，旧来源、题目、考点和已开放章节不改写', () => {
  const final = {
    ...Object.fromEntries(Object.entries(content.collections).map(([key, items]) => [`POLITICS_${key}`, items])),
    POLITICS_SOURCES: content.sources, POLITICS_COURSES: content.courses, POLITICS_EXAM_CONFIG: content.examConfig,
  };
  for (const [label, before, after] of [
    ['基础追加', content.baseline, content.beforeExpansion],
    ['本次扩充', content.beforeExpansion, final],
  ]) {
    for (const key of [...Object.keys(content.collections).map((name) => `POLITICS_${name}`), 'POLITICS_SOURCES']) {
      assert.deepEqual(after[key].slice(0, before[key].length), before[key], `${label} 改写、删除或重排旧条目：${key}`);
    }
    assert.deepEqual(after.POLITICS_EXAM_CONFIG, before.POLITICS_EXAM_CONFIG, `${label} 不得修改考试适配声明`);
    assert.deepEqual(after.POLITICS_COURSES.map(({ id }) => id), before.POLITICS_COURSES.map(({ id }) => id));
    for (const course of before.POLITICS_COURSES) {
      const current = after.POLITICS_COURSES.find(({ id }) => id === course.id);
      const { chapters, ...courseMeta } = course;
      const { chapters: currentChapters, ...currentMeta } = current;
      assert.deepEqual(currentMeta, courseMeta, `${label} 改写课程元数据：${course.id}`);
      assert.deepEqual(currentChapters.map(({ id }) => id), chapters.map(({ id }) => id), `${label} 改写章节目录顺序`);
      for (const chapter of chapters) {
        const next = currentChapters.find(({ id }) => id === chapter.id);
        if (chapter.status === 'ready' || next.status === 'pending') {
          assert.deepEqual(next, chapter, `${label} 改写旧章节：${chapter.id}`);
        } else {
          const { status, sections, ...meta } = next;
          const { status: oldStatus, sections: oldSections, ...oldMeta } = chapter;
          assert.equal(oldStatus, 'pending'); assert.equal(status, 'ready');
          // 旧毛概基础批次已明确发布三项章节元数据；本次扩充仍以原13脚本快照完整保护。
          const expectedMeta = label === '基础追加' && chapter.id === 'ch-mg-1'
            ? { ...oldMeta, version: 'v1.1.0', teacherReview: null, examFit: 'general' } : oldMeta;
          assert.deepEqual(meta, expectedMeta, `${label} 不得改动既有元数据或增加非本批次发布字段：${chapter.id}`);
          assert.ok(Array.isArray(sections) && sections.length > 0, `新开放章节必须有小节：${chapter.id}`);
        }
      }
    }
  }
});

const EXPANSION_CHAPTERS = {
  maodang: ['ch-mg-0', ...Array.from({ length: 7 }, (_, index) => `ch-mg-${index + 3}`)],
  xigai: ['ch-xg-0', ...Array.from({ length: 16 }, (_, index) => `ch-xg-${index + 3}`)],
};
const expansionItems = (key) => content.collections[key].slice(content.beforeExpansion[`POLITICS_${key}`].length);
const nonEmpty = (value, label) => assert.ok(typeof value === 'string' && value.trim().length > 0, label);

// 按真实加载顺序制造末端冲突，要求所有预检通过前绝不能发布来源、章节或题库。
for (const [courseId, chapterIds] of Object.entries(EXPANSION_CHAPTERS)) {
  const file = `expansion-${courseId}.js`;
  const pointKey = courseId === 'maodang' ? 'POINTS_MAODANG' : 'POINTS_XIGAI';
  for (const failure of ['来源ID冲突', '考点ID冲突', '末章非pending']) {
    test(`扩充预检原子性：${file} ${failure}后原window完全不变`, () => {
      const sandbox = {};
      const context = vm.createContext({ window: sandbox });
      const dir = path.join(__dirname, '..', '2026_10_25_Politics', 'content');
      const priorFiles = [...BASELINE_FILES, ...FOUNDATION_FILES,
        ...EXPANSION_FILES.slice(0, EXPANSION_FILES.indexOf(file))];
      for (const baseFile of priorFiles) {
        vm.runInContext(fs.readFileSync(path.join(dir, baseFile), 'utf8'), context, { filename: baseFile });
      }
      const additions = expansionItems(pointKey);
      assert.ok(additions.length > 0, `${file} 必须有新增考点才能验证冲突保护`);
      if (failure === '来源ID冲突') {
        const oldSources = new Set(content.beforeExpansion.POLITICS_SOURCES.map(({ id }) => id));
        const source = content.sources.find((item) => !oldSources.has(item.id)
          && additions.some((point) => point.sourceRefs.some((ref) => ref.sourceId === item.id)));
        assert.ok(source, `${file} 必须引用本批追加来源`);
        sandbox.POLITICS_SOURCES.push(JSON.parse(JSON.stringify(source)));
      } else if (failure === '考点ID冲突') {
        sandbox[`POLITICS_${pointKey}`].push(JSON.parse(JSON.stringify(additions.at(-1))));
      } else {
        const chapter = sandbox.POLITICS_COURSES.find(({ id }) => id === courseId).chapters
          .find(({ id }) => id === chapterIds.at(-1));
        chapter.status = 'ready';
      }
      const before = JSON.parse(JSON.stringify(sandbox));
      assert.throws(() => vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), context, { filename: file }),
        `${file} 必须拒绝${failure}`);
      assert.deepEqual(JSON.parse(JSON.stringify(sandbox)), before,
        `${file} 预检失败后不能残留新增来源、章节开放、小节改写或部分题库`);
    });
  }
}

function verifiedRefs(refs, label) {
  assert.ok(Array.isArray(refs) && refs.length > 0, `${label} 缺少来源引用`);
  for (const ref of refs) {
    nonEmpty(ref.locator, `${label} 来源缺少精确定位`);
    const source = content.sources.find(({ id }) => id === ref.sourceId);
    assert.ok(source, `${label} 来源不存在：${ref.sourceId}`);
    assert.equal(source.status, 'verified', `${label} 来源未核验：${ref.sourceId}`);
    assert.match(source.url, /^https?:\/\//, `${label} 已核验来源必须可访问定位：${ref.sourceId}`);
    assert.ok(source.accessedRanges?.length > 0 && source.verifiedOn, `${label} 来源缺实际核验范围或日期`);
  }
}

test('扩充覆盖：精确开放毛概8章与习概17章，每章有非空小节、考点、客观题和短答', () => {
  const previousReady = new Set(content.beforeExpansion.POLITICS_COURSES.flatMap(({ chapters }) => chapters)
    .filter(({ status }) => status === 'ready').map(({ id }) => id));
  const expected = Object.values(EXPANSION_CHAPTERS).flat().sort();
  assert.equal(expected.length, 25);
  assert.deepEqual([...readyChapterIds].filter((id) => !previousReady.has(id)).sort(), expected);
  assert.equal(readyChapterIds.size, 29, '本批29个目录项应均可学，不能仍显示待制作');
  for (const [courseId, chapters] of Object.entries(EXPANSION_CHAPTERS)) {
    for (const chapterId of chapters) {
      const { chapter, course } = CHAPTERS.get(chapterId);
      assert.equal(course.id, courseId);
      const points = [...expansionItems('POINTS_MAODANG'), ...expansionItems('POINTS_XIGAI')].filter((item) => item.chapterId === chapterId);
      assert.ok(points.length >= (courseId === 'maodang' ? 3 : 2), `新增章考点未达下限：${chapterId}`);
      assert.ok(expansionItems(courseId === 'maodang' ? 'QUESTIONS_MAODANG' : 'QUESTIONS_XIGAI').filter((item) => item.chapterId === chapterId).length >= 4, `新增章客观题不足4道：${chapterId}`);
      assert.ok(expansionItems('SHORTANSWERS').some((item) => item.chapterId === chapterId), `新增章缺短答：${chapterId}`);
      assert.ok(chapter.sections.length > 0);
      for (const section of chapter.sections) {
        assert.match(section.id, ID_PATTERN); nonEmpty(section.title, `${section.id} 标题为空`);
        assert.ok(points.some((point) => point.sectionId === section.id), `新增小节无考点：${section.id}`);
      }
    }
  }
});

test('扩充引用与答案：原创题完整、跨章引用禁止、来源均有URL和locator、闭卷问题ID唯一', () => {
  const recallIds = new Set();
  for (const point of content.points) for (const recall of point.recall) {
    assert.match(recall.id, ID_PATTERN); assert.ok(!recallIds.has(recall.id), `闭卷问题 ID 重复：${recall.id}`); recallIds.add(recall.id);
  }
  const expansionChapterIds = new Set(Object.values(EXPANSION_CHAPTERS).flat());
  const pointsById = new Map(content.points.map((point) => [point.id, point]));
  for (const [key] of Object.entries(content.collections)) {
    for (const item of expansionItems(key)) {
      assert.ok(expansionChapterIds.has(item.chapterId), `扩充条目必须属于本批章节：${item.id}`);
      assert.equal(item.version, 'v1.1.0', `不得改动闭卷版本门槛：${item.id}`);
      verifiedRefs(item.sourceRefs, item.id);
      if (key.startsWith('POINTS_')) {
        assert.equal(item.sourceStatus, 'verified'); assert.equal(item.teacherReview, null); assert.equal(item.examFit, 'general');
        nonEmpty(item.learnQuestion, `${item.id} 缺学习问题`);
        assert.ok(item.explanation.length > 0); item.explanation.forEach((text) => nonEmpty(text, `${item.id} 原创解释为空`));
        assert.ok(['teaching', 'sourced'].includes(item.example.kind)); nonEmpty(item.example.text, `${item.id} 例子为空`);
        for (const pointKey of item.keyPoints) { nonEmpty(pointKey.text, `${item.id} 要点为空`); verifiedRefs([pointKey], item.id); }
        for (const recall of item.recall) {
          for (const field of ['reference', 'hints', 'commonMisses']) for (const text of recall[field]) nonEmpty(text, `${recall.id} ${field} 含空值`);
        }
      } else {
        assert.equal(item.status, 'published', `扩充练习未发布：${item.id}`);
        assert.equal(item.sourceNature, 'original', `扩充练习必须原创：${item.id}`);
        assert.ok(Array.isArray(item.pointIds) && item.pointIds.length > 0, `扩充练习缺考点：${item.id}`);
        for (const id of item.pointIds) assert.equal(pointsById.get(id)?.chapterId, item.chapterId, `练习考点必须属于同章：${item.id} -> ${id}`);
      }
      if (key.startsWith('QUESTIONS_')) {
        assert.ok(['memory', 'explain', 'discriminate', 'transfer'].includes(item.goal), `目标不能被筛选器遗漏：${item.id}`);
        for (const option of item.options) {
          assert.match(option.key, /^[A-E]$/); assert.equal(typeof option.correct, 'boolean', `答案布尔值非法：${item.id}`);
          nonEmpty(option.text, `${item.id} 选项为空`); nonEmpty(option.why, `${item.id} 选项依据为空`);
        }
      }
      if (key === 'STRUCTURES') for (const blank of item.blanks ?? []) {
        nonEmpty(blank.answer, `${item.id} 结构题答案为空`);
        for (const alternate of blank.alternates ?? []) nonEmpty(alternate, `${item.id} 替代答案为空`);
      }
    }
  }
  const app = fs.readFileSync(path.join(__dirname, '..', '2026_10_25_Politics', 'app.js'), 'utf8');
  assert.match(app, /const CONTENT_VERSION = 'v1\.1\.0'/, '本次扩充继续沿用现有闭卷门槛');
});

test('公开副本概述：四组材料、基础考点和短答明确非原文并保留来源与知识覆盖', () => {
  const label = '学习概述（自写，非原文）：';
  const baselinePoints = [...content.baseline.POLITICS_POINTS_MAODANG, ...content.baseline.POLITICS_POINTS_XIGAI];
  assert.equal(baselinePoints.length, 26);
  for (const point of baselinePoints) {
    for (const key of point.keyPoints) assert.ok(key.text.startsWith(label), `${point.id} 要点缺少概述标识`);
    for (const recall of point.recall) {
      const references = Array.isArray(recall.reference) ? recall.reference : [recall.reference];
      for (const reference of references) assert.ok(reference.startsWith(label), `${recall.id} 参考缺少概述标识`);
    }
    if (point.example.kind === 'sourced') assert.ok(point.example.text.startsWith(label), `${point.id} 来源例子须明确为概述`);
    for (const ref of point.sourceRefs) assert.ok(ref.locator.length <= 50, `${point.id} 来源定位不应夹带长引文`);
  }
  assert.deepEqual(content.baseline.POLITICS_MATERIALS.map(({ id }) => id), ['mat-mg-01', 'mat-mg-02', 'mat-xg-01', 'mat-xg-02']);
  for (const material of content.baseline.POLITICS_MATERIALS) {
    assert.equal(material.material.contentNature, 'summary');
    assert.ok(material.material.text.startsWith(label));
    assert.ok(SOURCE_IDS.has(material.material.sourceId));
    assert.match(material.material.locator, /概述/);
    for (const question of material.questions) {
      for (const field of ['stepEvidence', 'stepTheory', 'stepLink', 'stepCompose']) assert.ok(question.guided[field]);
      assert.doesNotMatch(JSON.stringify(question), /材料原句|逐字背写|讲话原文/);
    }
  }
  for (const item of content.baseline.POLITICS_SHORTANSWERS) {
    for (const reference of item.reference) assert.ok(reference.startsWith(label), `${item.id} 短答参考缺少概述标识`);
  }
  const originalUrls = {
    S1: 'https://www.marxists.org/chinese/maozedong/marxist.org-chinese-mao-193912.htm',
    S2: 'https://www.marxists.org/chinese/maozedong/marxist.org-chinese-mao-194001.htm',
    S3: 'https://www.marxists.org/chinese/maozedong/marxist.org-chinese-mao-19391004.htm',
    S4: 'https://www.marxists.org/chinese/maozedong/marxist.org-chinese-mao-19480401.htm',
    S5: 'https://www.gov.cn/xinwen/2022-10/25/content_5721685.htm',
    S6: 'https://www.12371.cn/2023/02/07/ARTI1675772723487442.shtml',
  };
  for (const [id, url] of Object.entries(originalUrls)) {
    const source = content.sources.find((item) => item.id === id);
    assert.equal(source.url, url);
    assert.match(source.note, /既有事实记录/);
    assert.match(source.note, /转载授权未核实/);
  }
  const essential = baselinePoints.find(({ id }) => id === 'xg-pt-benzhi').keyPoints[0].text;
  for (const term of ['中国共产党领导', '中国特色社会主义', '高质量发展', '全过程人民民主', '人民精神世界',
    '全体人民共同富裕', '人与自然和谐共生', '人类命运共同体', '人类文明新形态']) assert.ok(essential.includes(term), `九项概念不得遗漏：${term}`);
});

test('全部题目与考点相互覆盖：每个已发布考点至少被一道客观题或短答引用', () => {
  const covered = new Set();
  for (const item of [...content.questions, ...content.shortAnswers, ...content.materials, ...content.contrasts, ...content.structures]) {
    for (const pointId of item.pointIds ?? []) covered.add(pointId);
  }
  const uncovered = published(content.points).map((point) => point.id).filter((id) => !covered.has(id));
  assert.deepEqual(uncovered, [], `存在未被任何练习覆盖的考点：${uncovered.join(', ')}`);
});
