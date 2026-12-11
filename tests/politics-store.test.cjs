'use strict';
// 政治模块数据层测试：保存恢复、闭卷记录、复习调度边界（注入时钟）、幂等、导入冲突与非法数据。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const {
  createPoliticsStore, registerPoliticsBridge,
  REVIEW_INTERVALS, localToday, addDays, scheduleReview,
} = require('../desktop/politics-store.cjs');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'politics-store-'));
}

// 固定时钟：2026-10-25 10:00 本地时间，保证日期断言稳定。
const fixedNow = () => new Date(2026, 9, 25, 10, 0, 0);

test('复习调度规则：记得递进、模糊不变、忘记归零次日', () => {
  const today = '2026-10-25';
  let review = { box: 0, due: today };
  review = scheduleReview(review, 'remember', today);
  assert.equal(review.box, 1);
  assert.equal(review.due, addDays(today, REVIEW_INTERVALS[1]));
  review = scheduleReview(review, 'fuzzy', today);
  assert.equal(review.box, 1, '模糊不升级');
  assert.equal(review.due, addDays(today, REVIEW_INTERVALS[1]), '模糊按当前级别间隔重排');
  review = scheduleReview(review, 'forgot', today);
  assert.equal(review.box, 0);
  assert.equal(review.due, addDays(today, 1));
  // 顶级别封顶。
  let top = { box: REVIEW_INTERVALS.length - 1 };
  top = scheduleReview(top, 'remember', today);
  assert.equal(top.box, REVIEW_INTERVALS.length - 1, '记得封顶');
  assert.throws(() => scheduleReview({}, 'unknown', today), /未知的复习反馈/);
  assert.equal(localToday(fixedNow()), '2026-10-25');
});

test('学习进度：阅读与首学闭卷完成自动安排次日复习；暂停新增时不排期', async () => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  await store.recordLearn({ pointId: 'mg-pt-guoqing', readingDone: true });
  let state = store.list().pointStates['mg-pt-guoqing'];
  assert.equal(state.readingDone, true);
  assert.equal(state.review, null, '只读未答不进入复习队列');
  await store.recordLearn({ pointId: 'mg-pt-guoqing', recallDone: true });
  state = store.list().pointStates['mg-pt-guoqing'];
  assert.equal(state.recallDone, true);
  assert.equal(state.review.due, '2026-10-26', '首学完成次日到期');
  assert.match(state.review.reason, /首学完成/);
  // 暂停新增：新考点不自动排期，已有排期不受影响。
  await store.updateSettings({ pauseNew: true });
  await store.recordLearn({ pointId: 'xg-pt-dingyi', recallDone: true });
  const next = store.list().pointStates['xg-pt-dingyi'];
  assert.equal(next.recallDone, true);
  assert.equal(next.review, null, '暂停新增时不自动排期');
  assert.notEqual(store.list().pointStates['mg-pt-guoqing'].review, null, '既有安排保留');
  await assert.rejects(async () => store.recordLearn({ pointId: 'bad id!' }), /考点编号无效/);
});

test('闭卷作答：模式、提示层级与"暂时不会"如实落盘，版本随记录保存', async () => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  const first = await store.recordRecall({ pointId: 'mg-pt-guoqing', questionId: 'mg-pt-guoqing-r1', mode: 'first', hintLevel: 0, answer: '两对矛盾：帝国主义与中华民族、封建主义与人民大众', contentVersion: 'v1.0.0' });
  assert.equal(first.mode, 'first');
  assert.equal(first.hintLevel, 0);
  const hinted = await store.recordRecall({ pointId: 'mg-pt-guoqing', questionId: 'mg-pt-guoqing-r2', mode: 'first', hintLevel: 2, cantAnswer: true, contentVersion: 'v1.0.0' });
  assert.equal(hinted.cantAnswer, true);
  assert.equal(hinted.hintLevel, 2);
  // 内容版本升级后新的作答保留各自版本，历史不回写。
  const later = await store.recordRecall({ pointId: 'mg-pt-guoqing', questionId: 'mg-pt-guoqing-r1', mode: 'delayed', answer: '（新版复测）……', selfGrade: 'good', contentVersion: 'v1.1.0' });
  const answers = store.list().recallAnswers;
  assert.equal(answers.length, 3);
  assert.deepEqual(new Set(answers.map((item) => item.contentVersion)), new Set(['v1.0.0', 'v1.1.0']));
  assert.equal(answers.find((item) => item.id === later.id).selfGrade, 'good');
  await assert.rejects(store.recordRecall({ pointId: 'bad id', questionId: 'x' }), /无效/);
});

test('客观题作答：选项清洗、空选拒绝、错因只在答错时保留', async () => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  const entry = await store.recordQuiz({ questionId: 'q-mg-001', selected: ['B', 'A', 'A', 'X', 'A'], correct: true, confidence: 'guess', contentVersion: 'v1.0.0' });
  assert.deepEqual(entry.selected, ['A', 'B'], '非法项被过滤、去重、排序');
  assert.deepEqual(entry.errorKinds, [], '答对不存错因');
  const wrong = await store.recordQuiz({ questionId: 'q-mg-007', selected: ['a', 'd'], correct: false, confidence: 'unsure', errorKinds: ['概念混淆', '记错表述'], contentVersion: 'v1.0.0' });
  assert.deepEqual(wrong.selected, ['A', 'D']);
  assert.equal(wrong.wantsReview, false);
  await assert.rejects(store.recordQuiz({ questionId: 'q-mg-001', selected: [] }), /至少选择一个选项/);
  await assert.rejects(store.recordQuiz({ questionId: 'bad id', selected: ['A'] }), /题目编号无效/);
});

test('客观题作答：追加错因按 answerId 更新原记录，不增加提交次数', async () => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  const original = await store.recordQuiz({ questionId: 'q-mg-001', selected: ['A'], correct: false, confidence: 'unsure', contentVersion: 'v1.0.0' });
  const updated = await store.recordQuiz({ answerId: original.id, questionId: original.questionId, errorKinds: ['概念混淆'] });
  assert.deepEqual(updated, { ...original, errorKinds: ['概念混淆'] });
  assert.deepEqual(store.list().quizAnswers, [updated], '追加错因仍只计一次作答');
});

test('客观题作答：注释字段独立更新，省略保留，显式空值可以清除', async () => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  const original = await store.recordQuiz({ questionId: 'q-mg-007', selected: ['D'], correct: false, errorKinds: ['概念混淆'], wantsReview: true });
  const target = { answerId: original.id, questionId: original.questionId };
  const errorsOnly = await store.recordQuiz({ ...target, errorKinds: ['#表述 记错', '表述记错', 42, '审题失误', '知识遗漏', '概念混淆', '其他'] });
  assert.deepEqual(errorsOnly, { ...original, errorKinds: ['表述记错', '审题失误', '知识遗漏', '概念混淆'] });
  const reviewOnly = await store.recordQuiz({ ...target, wantsReview: false });
  assert.deepEqual(reviewOnly, { ...errorsOnly, wantsReview: false }, '仅改复习标记时保留错因');
  const cleared = await store.recordQuiz({ ...target, errorKinds: [] });
  assert.deepEqual(cleared, { ...reviewOnly, errorKinds: [] }, '显式空数组清除错因');
  const unchanged = await store.recordQuiz(target);
  assert.deepEqual(unchanged, cleared, '省略两个注释字段时保留原值');
  assert.deepEqual(store.list().quizAnswers, [cleared]);
});

test('客观题作答：答对后加入复习只更新标记，不能追加错因或改判分', async () => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  const original = await store.recordQuiz({ questionId: 'q-mg-001', selected: ['B'], correct: true, confidence: 'sure', contentVersion: 'v1.0.0' });
  const updated = await store.recordQuiz({ answerId: original.id, questionId: original.questionId, wantsReview: true, errorKinds: ['概念混淆'], correct: false });
  assert.deepEqual(updated, { ...original, wantsReview: true });
  assert.deepEqual(store.list().quizAnswers, [updated], '答对加入复习仍只计一次作答');
});

test('客观题作答：首次请求的错误 answerId 不创建数据目录或文件', async () => {
  for (const directory of [tempDir(), path.join(tempDir(), 'not-created')]) {
    const before = fs.existsSync(directory) ? fs.readdirSync(directory) : null;
    const store = createPoliticsStore({ dataDir: directory, now: fixedNow });
    await assert.rejects(store.recordQuiz({
      answerId: 'qa-forged', questionId: 'q-mg-001', selected: ['A'], correct: false,
    }), /作答记录不存在/);
    assert.deepEqual(fs.existsSync(directory) ? fs.readdirSync(directory) : null, before, '拒绝补记时不初始化学习库');
    const original = await store.recordQuiz({ questionId: 'q-mg-001', selected: ['B'], correct: true });
    assert.deepEqual(store.list().quizAnswers, [original], '拒绝后仍可正常新增首次作答');
  }
});

test('客观题作答：伪造作答编号或题号不匹配明确拒绝，不回退为新增', async (t) => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  const original = await store.recordQuiz({ questionId: 'q-mg-001', selected: ['A'], correct: false });
  const before = store.list();
  const writes = t.mock.method(fs, 'writeFileSync');
  const renames = t.mock.method(fs, 'renameSync');
  for (const answerId of ['qa-forged', '', null, undefined, 42]) {
    await assert.rejects(store.recordQuiz({ answerId, questionId: original.questionId, selected: ['B'], correct: true, wantsReview: true }), /作答记录不存在/);
    assert.deepEqual(store.list(), before, '拒绝非法编号时保留全部已有数据');
  }
  for (const questionId of ['q-mg-007', '', undefined]) {
    await assert.rejects(store.recordQuiz({ answerId: original.id, questionId, selected: ['B'], correct: true, errorKinds: ['概念混淆'] }), /作答记录与题目编号不匹配/);
    assert.deepEqual(store.list(), before, '题号不匹配时不更新或新增作答');
  }
  assert.equal(writes.mock.calls.length, 0, '错误编号或题号不匹配时不写临时文件');
  assert.equal(renames.mock.calls.length, 0, '错误编号或题号不匹配时不替换数据文件');
  const updated = await store.recordQuiz({ answerId: original.id, questionId: original.questionId, wantsReview: true });
  assert.deepEqual(updated, { ...original, wantsReview: true }, '被拒绝的操作不阻塞后续合法更新');
  assert.equal(writes.mock.calls.length, 1, '后续合法更新正常保存');
  assert.equal(renames.mock.calls.length, 1, '后续合法更新正常替换数据文件');
});

test('客观题作答：不传 answerId 保留每次新增合同，注释不能篡改原结果且重启保持', async () => {
  let clock = fixedNow();
  const store = createPoliticsStore({ dataDir: tempDir(), now: () => clock });
  const original = await store.recordQuiz({ questionId: 'q-mg-001', selected: ['A'], correct: false, confidence: 'unsure', contentVersion: 'v1.0.0' });
  const repeated = await store.recordQuiz({ questionId: original.questionId, selected: ['A'], correct: false, confidence: 'unsure', contentVersion: 'v1.0.0' });
  assert.notEqual(repeated.id, original.id, '相同题号与答案不自动合并，只有 answerId 定位注释更新');
  assert.deepEqual(store.list().quizAnswers, [original, repeated]);
  clock = new Date(2026, 9, 26, 11, 30, 0);
  const updated = await store.recordQuiz({
    answerId: original.id, questionId: original.questionId,
    id: 'qa-forged', selected: ['E'], correct: true, confidence: 'sure',
    at: clock.toISOString(), contentVersion: 'v9.0.0',
    errorKinds: ['审题失误'], wantsReview: true,
  });
  assert.deepEqual(updated, { ...original, errorKinds: ['审题失误'], wantsReview: true }, '更新只影响注释，保留原结果及其身份');
  assert.deepEqual(store.list().quizAnswers, [updated, repeated], '只更新指定作答，同题其他历史保留');
  const restarted = createPoliticsStore({ dataDir: store.dataDirectory, now: () => clock });
  assert.deepEqual(restarted.list().quizAnswers, [updated, repeated], '重启后数量、原结果与注释均保持');
  assert.deepEqual(restarted.buildExport().quizAnswers, [updated, repeated], '导出仍保留历史与注释');
  const next = await restarted.recordQuiz({ answerId: original.id, questionId: original.questionId, wantsReview: false });
  assert.deepEqual(next, { ...updated, wantsReview: false }, '重启后仍可通过原编号继续注释更新');
  assert.deepEqual(restarted.list().quizAnswers, [next, repeated]);
});

test('到期反馈：注入时钟验证日期边界，2 秒内重复反馈幂等', async () => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  await store.recordLearn({ pointId: 'mg-pt-fabao', recallDone: true });
  // 模拟次日复习：now 前进一天。
  let clock = new Date(2026, 9, 26, 9, 0, 0);
  const dayStore = createPoliticsStore({ dataDir: store.dataDirectory, now: () => clock });
  const first = await dayStore.gradeReview({ pointId: 'mg-pt-fabao', grade: 'remember' });
  assert.equal(first.repeated, false);
  const review = dayStore.list().pointStates['mg-pt-fabao'].review;
  assert.equal(review.box, 1);
  assert.equal(review.due, '2026-10-29', `记得后 ${REVIEW_INTERVALS[1]} 天到期`);
  // 立即重复反馈：幂等，不推进。
  const again = await dayStore.gradeReview({ pointId: 'mg-pt-fabao', grade: 'forgot' });
  assert.equal(again.repeated, true);
  assert.equal(dayStore.list().pointStates['mg-pt-fabao'].review.due, '2026-10-29');
  assert.equal(dayStore.list().reviewLog['2026-10-26'], 1, '重复反馈不重复计数');
  // 忘记：归零次日。
  clock = new Date(2026, 9, 29, 9, 0, 0);
  const third = await dayStore.gradeReview({ pointId: 'mg-pt-fabao', grade: 'forgot' });
  assert.equal(third.repeated, false);
  assert.equal(dayStore.list().pointStates['mg-pt-fabao'].review.box, 0);
  assert.equal(dayStore.list().pointStates['mg-pt-fabao'].review.due, '2026-10-30');
  await assert.rejects(dayStore.gradeReview({ pointId: 'mg-pt-none', grade: 'remember' }), /尚未加入复习队列/);
});

test('到期反馈：公共接口的三种枚举、完整返回、2 秒边界与重启持久化', async () => {
  let clock = new Date(2026, 9, 26, 9, 0, 0);
  const store = createPoliticsStore({ dataDir: tempDir(), now: () => clock });
  await store.recordLearn({ pointId: 'mg-pt-fabao', recallDone: true });
  const remembered = await store.gradeReview({ pointId: 'mg-pt-fabao', grade: 'remember' });
  assert.deepEqual(remembered, {
    repeated: false,
    review: {
      box: 1, due: '2026-10-29', lastResult: 'remember',
      lastReviewedAt: clock.toISOString(), lastReviewedOn: '2026-10-26',
      reason: '到期复习反馈推进（本产品复习规则）',
    },
  });
  clock = new Date(2026, 9, 26, 9, 0, 1, 999);
  const repeated = await store.gradeReview({ pointId: 'mg-pt-fabao', grade: 'forgot' });
  assert.deepEqual(repeated, { repeated: true, review: remembered.review }, '不足两秒时返回原安排');
  assert.equal(store.list().reviewLog['2026-10-26'], 1);
  clock = new Date(2026, 9, 26, 9, 0, 2);
  const fuzzy = await store.gradeReview({ pointId: 'mg-pt-fabao', grade: 'fuzzy' });
  assert.deepEqual(fuzzy, {
    repeated: false,
    review: { ...remembered.review, lastResult: 'fuzzy', lastReviewedAt: clock.toISOString() },
  }, '恰好两秒可以反馈，模糊按原级别安排');
  clock = new Date(2026, 9, 26, 9, 0, 4);
  const forgot = await store.gradeReview({ pointId: 'mg-pt-fabao', grade: 'forgot' });
  assert.deepEqual(forgot, {
    repeated: false,
    review: { ...remembered.review, box: 0, due: '2026-10-27', lastResult: 'forgot', lastReviewedAt: clock.toISOString() },
  });
  const before = store.list();
  assert.equal(before.reviewLog['2026-10-26'], 3, '仅三个有效反馈计数');
  clock = new Date(2026, 9, 26, 9, 0, 6);
  await assert.rejects(store.gradeReview({ pointId: 'mg-pt-fabao', grade: 'good' }), /未知的复习反馈/, 'good 属于自评枚举，不是复习反馈');
  assert.deepEqual(store.list(), before, '错误枚举不改变复习安排或计数');
  const restarted = createPoliticsStore({ dataDir: store.dataDirectory, now: () => clock });
  assert.deepEqual(restarted.list().pointStates, before.pointStates);
  assert.deepEqual(restarted.list().reviewLog, { '2026-10-26': 3 });
  assert.deepEqual(restarted.buildExport().pointStates['mg-pt-fabao'].review, forgot.review);
});

test('延后与设置：日期基于 max(今天, 原到期日)，设置边界校验', async () => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  await store.recordLearn({ pointId: 'xg-pt-tese', recallDone: true }); // due 2026-10-26
  const result = await store.deferPoint({ pointId: 'xg-pt-tese', days: 3 });
  assert.equal(result.review.due, '2026-10-29', '原到期日未过则在其基础上延后');
  assert.match(result.review.reason, /延后 3 天/);
  await store.updateSettings({ dailyLimit: 30, deferDays: 2 });
  assert.deepEqual(store.list().settings, { dailyLimit: 30, deferDays: 2, pauseNew: false });
  await assert.rejects(store.updateSettings({ dailyLimit: 3 }), /每日上限/);
  await assert.rejects(store.updateSettings({ deferDays: 0 }), /延后天数/);
});

test('短答与材料：修订保留历史，草稿未提交也可保存', async () => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  await store.recordShortAnswer({ itemId: 'sa-mg-01', original: '第一版答案', contentVersion: 'v1.0.0' });
  await store.recordShortAnswer({ itemId: 'sa-mg-01', original: '第二版答案', revised: '补充判断句', selfGrade: 'partial', viewedReference: true, contentVersion: 'v1.0.0' });
  const short = store.list().shortAnswers;
  assert.equal(short.length, 1, '同一题保留为一条记录');
  assert.equal(short[0].original, '第二版答案');
  assert.equal(short[0].history.length, 1);
  assert.equal(short[0].history[0].answer, '第一版答案', '修改前版本保留');
  await store.saveMaterial({ groupId: 'mat-xg-01', questionId: 'mat-xg-01-q1', steps: { evidence: '圈出量级句', theory: '', link: '', answer: '' }, contentVersion: 'v1.0.0' });
  let material = store.list().materialWork[0];
  assert.equal(material.submittedAt, null, '草稿未提交');
  assert.equal(material.steps.evidence, '圈出量级句');
  await store.saveMaterial({ groupId: 'mat-xg-01', questionId: 'mat-xg-01-q1', steps: { evidence: '圈出量级句', theory: '定义句结构', link: '', answer: '完整答案' }, submitted: true, viewedReference: true, contentVersion: 'v1.0.0' });
  material = store.list().materialWork[0];
  assert.ok(material.submittedAt);
  assert.equal(material.viewedReference, true, '查看参考状态持久化');
});

test('导入导出：预览冲突计数、确认合并、非法文件拒绝、取消不落盘', async () => {
  const dirA = tempDir();
  const storeA = createPoliticsStore({ dataDir: dirA, now: fixedNow });
  await storeA.recordLearn({ pointId: 'mg-pt-guoqing', recallDone: true });
  await storeA.recordRecall({ pointId: 'mg-pt-guoqing', questionId: 'mg-pt-guoqing-r1', mode: 'first', answer: 'A 的回答', contentVersion: 'v1.0.0' });
  await storeA.recordQuiz({ questionId: 'q-mg-001', selected: ['A'], correct: true, confidence: 'sure', contentVersion: 'v1.0.0' });
  const bundle = storeA.buildExport();
  assert.equal(bundle.format, 'study-tools/politics-export');

  const storeB = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  // B 已有同考点状态 → 冲突保留现有；B 无该考点 → 并入。
  await storeB.recordLearn({ pointId: 'xg-pt-benzhi', recallDone: true });
  await storeB.recordLearn({ pointId: 'mg-pt-guoqing', readingDone: true });
  const parsed = storeB.parseImport(bundle);
  assert.equal(parsed.preview.recallAnswers, 1);
  assert.equal(parsed.preview.quizAnswers, 1);
  assert.equal(parsed.preview.stateConflicts, 1, '同考点状态冲突被计数');
  assert.equal(parsed.preview.statesAdded, 0, '无新增考点状态（唯一考点已存在）');
  // 现有复习安排不被导入覆盖。
  assert.equal(storeB.list().pointStates['mg-pt-guoqing'].review, null, '现有状态保留（未自动排期）');
  // 确认导入：作答合并、B 的设置以导入为准。
  const applied = await storeB.applyImport(parsed.bundle);
  assert.equal(applied.recallAnswers, 1);
  const merged = storeB.list();
  assert.equal(merged.recallAnswers.length, 1);
  assert.equal(merged.quizAnswers.length, 1);
  assert.equal(Object.keys(merged.pointStates).length, 2);
  // 非法文件。
  assert.throws(() => storeB.parseImport({ format: 'other' }), /不是有效的政治模块导出文件/);
  assert.throws(() => storeB.parseImport({ format: 'study-tools/politics-export', version: 99, pointStates: {}, recallAnswers: [] }), /高于当前程序支持/);
  // 含脏数据的导入被清洗而不是报错。
  const dirty = storeB.parseImport({
    format: 'study-tools/politics-export', version: 1,
    pointStates: { 'ok-point': { readingDone: true } },
    recallAnswers: [{ id: 'dup', pointId: 'bad id!', questionId: 'q', mode: 'weird', answer: 'x' }],
    quizAnswers: [{ questionId: 'q-xg-001', selected: ['A', 9], correct: 'yes' }],
  });
  assert.equal(dirty.bundle.recallAnswers[0].pointId, 'unknown-point');
  assert.equal(dirty.bundle.quizAnswers[0].correct, false);
});

test('桥接：不可信请求被拒绝，可信请求转发到存储', async () => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  const handlers = new Map();
  const trusted = { ok: true };
  registerPoliticsBridge({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    dialog: {}, store,
    isTrusted: (event) => event === trusted,
    manifest: [{ id: 'politics' }, { id: 'notes' }],
    notesStore: null, createPlannerTask: null,
    openModule: (id) => id,
    getWindow: () => null,
  });
  // handle 包装中的同步 throw 用 async 函数形式断言。
  await assert.rejects(async () => handlers.get('politics:list')({ ok: false }), /不可信/);
  const list = await handlers.get('politics:list')(trusted);
  assert.equal(list.today, '2026-10-25');
  await assert.rejects(async () => handlers.get('politics:open-module')(trusted, 'unknown'), /未知的学习模块/);
  await handlers.get('politics:open-module')(trusted, 'notes');
  assert.ok(handlers.get('politics:record-learn') && handlers.get('politics:export') && handlers.get('politics:save-note'));
});

test('损坏的数据文件被明确拒绝，不会静默重置', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'politics.json'), '不是 JSON', 'utf8');
  const store = createPoliticsStore({ dataDir: dir, now: fixedNow });
  assert.throws(() => store.list(), /格式无效|Unexpected token/, '损坏文件必须抛错而非清空重来');
});

test('结构练习与复习日志保留窗口', async () => {
  const store = createPoliticsStore({ dataDir: tempDir(), now: fixedNow });
  await store.recordLearn({ pointId: 'mg-pt-gangling', recallDone: true });
  await store.gradeReview({ pointId: 'mg-pt-gangling', grade: 'fuzzy' });
  const entry = await store.recordStructure({ itemId: 'st-mg-01', kind: 'order', response: ['1:a', '3:b'], correct: false, contentVersion: 'v1.0.0' });
  assert.equal(entry.correct, false);
  assert.equal(store.list().structureResults.length, 1);
  assert.equal(store.list().reviewLog['2026-10-25'], 1);
});
