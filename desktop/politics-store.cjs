'use strict';
// 政治理论（广东普通专升本）主进程存储与桥接。
// 数据保存在 <dataDir>/politics/politics.json：
//   settings      复习设置（每日上限、延后天数、暂停新增）
//   pointStates   各考点的学习状态与复习调度（含安排理由）
//   recallAnswers 闭卷回忆作答（首学/延迟复测/当场纠错三种模式分开记录）
//   quizAnswers   客观题作答（所选、判定、信心、错因）
//   shortAnswers  短答/辨析作答（原答、改答、自评）
//   materialWork  材料训练四步草稿与提交
//   structureResults 结构练习结果
//   reviewLog     每日复习计数（保留最近 90 天）
// 写入使用串行队列 + 临时文件改名，与英语、随心记同一套原子写策略。
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { createImportConfirmation } = require('./import-confirmation.cjs');

const SCHEMA_VERSION = 1;
const STORE_FORMAT = 'study-tools/politics';
const EXPORT_FORMAT = 'study-tools/politics-export';
const MAX_RECALL_ANSWERS = 20000;
const MAX_QUIZ_ANSWERS = 30000;
const MAX_TEXT_CHARS = 20000;
const MAX_ERROR_KINDS = 4;
const MAX_IMPORT_BYTES = 100 * 1024 * 1024;
const LOG_KEEP_DAYS = 90;
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9-]{1,40}$/;
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// —— 复习调度（可解释的产品规则）——
// 间隔天数 [1, 3, 7, 16, 35]：首学完成后次日巩固，随后逐步拉长。
// 这是本模块的产品规则，未经政治学科学习效果实验验证，界面上须如实标注；
// 不沿用英语模块的间隔数值，也不宣称其为最佳算法。
const REVIEW_INTERVALS = [1, 3, 7, 16, 35];
const GRADES = ['forgot', 'fuzzy', 'remember'];
// 同一考点两次复习反馈的最小间隔（毫秒），防止误触把间隔连推两次。
const GRADE_DEBOUNCE_MS = 2000;
const CONFIDENCES = ['sure', 'unsure', 'guess'];
const SELF_GRADES = ['good', 'partial', 'poor'];
const RECALL_MODES = ['first', 'delayed', 'correction'];

const nowIso = () => new Date().toISOString();
const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${randomBytes(5).toString('hex')}`;

function pad2(value) { return String(value).padStart(2, '0'); }

// 本地时区的今天（YYYY-MM-DD）；复习到期按本地日期计算。
function localToday(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const shifted = new Date(y, m - 1, d + days);
  return `${shifted.getFullYear()}-${pad2(shifted.getMonth() + 1)}-${pad2(shifted.getDate())}`;
}

// 复习推进：记得 box+1、模糊 box 不变、忘记归 0。到期日 = 今天 + 间隔[box]（忘记固定次日）。
function scheduleReview(review, grade, today, at = nowIso()) {
  if (!GRADES.includes(grade)) throw new Error('未知的复习反馈');
  const currentBox = Number.isInteger(review?.box) ? Math.min(Math.max(review.box, 0), REVIEW_INTERVALS.length - 1) : 0;
  const box = grade === 'remember' ? Math.min(currentBox + 1, REVIEW_INTERVALS.length - 1)
    : grade === 'forgot' ? 0 : currentBox;
  return {
    box,
    due: addDays(today, grade === 'forgot' ? 1 : REVIEW_INTERVALS[box]),
    lastResult: grade,
    lastReviewedAt: at,
    lastReviewedOn: today,
    reason: review?.reason ?? null,
  };
}

function safeText(value, max, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const text = value.replace(/[\x00\r]/g, '').replace(/\n{3,}/g, '\n\n');
  return text.length > max ? text.slice(0, max) : text;
}

function sanitizeTags(value) {
  if (!Array.isArray(value)) return [];
  const tags = [];
  for (const raw of value.slice(0, 12)) {
    if (typeof raw !== 'string') continue;
    const tag = raw.replace(/^#/, '').replace(/[\x00\s#]/g, '').slice(0, 40).toLowerCase();
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return tags.slice(0, 12);
}

function emptyStore(now) {
  return {
    format: STORE_FORMAT, version: SCHEMA_VERSION, savedAt: now.toISOString(),
    settings: { dailyLimit: 20, deferDays: 1, pauseNew: false },
    pointStates: {},
    recallAnswers: [], quizAnswers: [], shortAnswers: [], materialWork: [], structureResults: [],
    reviewLog: {},
  };
}

function createPoliticsStore({ dataDir, now = () => new Date() }) {
  const directory = path.resolve(dataDir);
  const storeFile = path.join(directory, 'politics.json');
  const nowIso = () => now().toISOString();
  const today = () => localToday(now());
  let queue = Promise.resolve();
  const enqueue = (operation) => {
    const run = () => operation();
    queue = queue.then(run, run);
    return queue;
  };

  function readStore() {
    fs.mkdirSync(directory, { recursive: true });
    if (!fs.existsSync(storeFile)) {
      const store = emptyStore(now());
      writeStore(store);
      return store;
    }
    if (fs.lstatSync(storeFile).isSymbolicLink()) throw new Error('政治模块数据文件不能是链接');
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
    } catch {
      // 损坏文件必须明确报错并保留原文件（交给导出备份或人工修复），绝不静默重置。
      throw new Error('政治模块数据文件格式无效（JSON 解析失败），请用导出的备份恢复');
    }
    if (raw.format !== STORE_FORMAT || typeof raw.pointStates !== 'object' || !Array.isArray(raw.recallAnswers)) {
      throw new Error('政治模块数据文件格式无效');
    }
    raw.settings = { ...emptyStore(now()).settings, ...(raw.settings ?? {}) };
    for (const key of ['quizAnswers', 'shortAnswers', 'materialWork', 'structureResults']) {
      raw[key] = Array.isArray(raw[key]) ? raw[key] : [];
    }
    raw.reviewLog = raw.reviewLog ?? {};
    return raw;
  }

  function writeStore(store) {
    fs.mkdirSync(directory, { recursive: true });
    const payload = { ...store, format: STORE_FORMAT, version: SCHEMA_VERSION, savedAt: nowIso() };
    const temp = `${storeFile}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(payload, null, 1)}\n`, 'utf8');
    fs.renameSync(temp, storeFile);
  }

  function publicStore(store) {
    const log = { ...store.reviewLog };
    const keys = Object.keys(log).filter((key) => DATE_PATTERN.test(key)).sort().slice(-LOG_KEEP_DAYS);
    return {
      version: store.version, savedAt: store.savedAt,
      settings: { ...store.settings },
      pointStates: JSON.parse(JSON.stringify(store.pointStates)),
      recallAnswers: store.recallAnswers.map((item) => ({ ...item })),
      quizAnswers: store.quizAnswers.map((item) => ({ ...item })),
      shortAnswers: store.shortAnswers.map((item) => ({ ...item })),
      materialWork: store.materialWork.map((item) => ({ ...item })),
      structureResults: store.structureResults.map((item) => ({ ...item })),
      reviewLog: Object.fromEntries(keys.map((key) => [key, log[key]])),
      today: today(),
    };
  }

  function findPointState(store, pointId) {
    if (!pointId || !ID_PATTERN.test(String(pointId))) throw new Error('考点编号无效');
    let state = store.pointStates[pointId];
    if (!state) {
      state = store.pointStates[pointId] = {
        firstLearnedAt: null, firstLearnedOn: null,
        readingDone: false, recallDone: false,
        review: null,
      };
    }
    return state;
  }

  // —— 学习进度：读完考点、完成首学闭卷自测后自动安排复习 ——
  function recordLearn(input) {
    return enqueue(() => {
      if (!input || typeof input !== 'object') throw new Error('学习记录无效');
      const store = readStore();
      const state = findPointState(store, String(input.pointId));
      const at = nowIso();
      if (input.readingDone === true) {
        if (!state.firstLearnedAt) { state.firstLearnedAt = at; state.firstLearnedOn = today(); }
        state.readingDone = true;
      }
      if (input.recallDone === true) {
        if (!state.firstLearnedAt) { state.firstLearnedAt = at; state.firstLearnedOn = today(); }
        state.recallDone = true;
        // 首学完成（读+闭卷）即进入复习队列：次日到期，理由为产品规则，界面如实标注。
        // 暂停新增时不自动排期，但学习状态照常记录。
        if (!state.review && !store.settings.pauseNew) {
          state.review = {
            box: 0, due: addDays(today(), 1), lastResult: null, lastReviewedAt: null, lastReviewedOn: null,
            reason: '首学完成：次日巩固（本产品复习规则）',
          };
        } else if (!state.review && store.settings.pauseNew) {
          state.review = null;
        }
      }
      writeStore(store);
      return { pointId: input.pointId, state: JSON.parse(JSON.stringify(state)) };
    });
  }

  // 手动把某个考点加入复习队列（例如错题回归）。
  function schedulePoint(input) {
    return enqueue(() => {
      const store = readStore();
      const state = findPointState(store, String(input?.pointId));
      const days = Math.min(Math.max(Number(input?.days) || 1, 1), 60);
      state.review = {
        box: 0, due: addDays(today(), days), lastResult: null, lastReviewedAt: null, lastReviewedOn: null,
        reason: safeText(input?.reason, 120) || `手动安排：${days} 天后复习（本产品复习规则）`,
      };
      writeStore(store);
      return { pointId: input.pointId, review: { ...state.review } };
    });
  }

  // —— 闭卷回忆作答：mode 区分首学/延迟复测/当场纠错，提示层级与"暂时不会"如实落盘 ——
  function recordRecall(input) {
    return enqueue(() => {
      if (!input || typeof input !== 'object') throw new Error('作答内容无效');
      const store = readStore();
      if (store.recallAnswers.length >= MAX_RECALL_ANSWERS) throw new Error('作答记录已达上限');
      const pointId = String(input.pointId ?? '');
      const questionId = String(input.questionId ?? '');
      if (!ID_PATTERN.test(pointId) || !ID_PATTERN.test(questionId)) throw new Error('考点或问题编号无效');
      const mode = RECALL_MODES.includes(input.mode) ? input.mode : 'first';
      const hintLevel = [0, 1, 2, 3].includes(Number(input.hintLevel)) ? Number(input.hintLevel) : 0;
      const selfGrade = SELF_GRADES.includes(input.selfGrade) ? input.selfGrade : null;
      const entry = {
        id: newId('ra'),
        pointId, questionId, mode,
        answer: safeText(input.answer, MAX_TEXT_CHARS),
        hintLevel,
        cantAnswer: input.cantAnswer === true,
        selfGrade,
        revisedAnswer: safeText(input.revisedAnswer, MAX_TEXT_CHARS),
        contentVersion: safeText(input.contentVersion, 40),
        at: nowIso(),
      };
      store.recallAnswers.push(entry);
      writeStore(store);
      return entry;
    });
  }

  // —— 客观题作答：记录所选、机器判定（确定性）、信心与错因 ——
  function recordQuiz(input) {
    return enqueue(() => {
      if (!input || typeof input !== 'object') throw new Error('作答内容无效');
      // 补记只能更新已有作答；尚未建库时直接拒绝，避免读取操作创建空库。
      if (Object.hasOwn(input, 'answerId') && !fs.existsSync(storeFile)) throw new Error('作答记录不存在');
      const store = readStore();
      // 已保存作答仅补充注释；原选项、判分、信心、时间和版本保持不变，不新增提交。
      if (Object.hasOwn(input, 'answerId')) {
        const entry = typeof input.answerId === 'string'
          ? store.quizAnswers.find((item) => item.id === input.answerId) : null;
        if (!entry) throw new Error('作答记录不存在');
        if (entry.questionId !== String(input.questionId ?? '')) throw new Error('作答记录与题目编号不匹配');
        if (Object.hasOwn(input, 'errorKinds')) {
          entry.errorKinds = entry.correct ? [] : sanitizeTags(input.errorKinds).slice(0, MAX_ERROR_KINDS);
        }
        if (Object.hasOwn(input, 'wantsReview')) entry.wantsReview = input.wantsReview === true;
        writeStore(store);
        return entry;
      }
      if (store.quizAnswers.length >= MAX_QUIZ_ANSWERS) throw new Error('作答记录已达上限');
      const questionId = String(input.questionId ?? '');
      if (!ID_PATTERN.test(questionId)) throw new Error('题目编号无效');
      const selected = Array.isArray(input.selected)
        ? [...new Set(input.selected.map((key) => safeText(String(key).toUpperCase(), 4)))].filter((key) => /^[A-E]$/.test(key)).sort()
        : [];
      if (!selected.length) throw new Error('至少选择一个选项');
      const confidence = CONFIDENCES.includes(input.confidence) ? input.confidence : null;
      const errorKinds = sanitizeTags(input.errorKinds).slice(0, MAX_ERROR_KINDS);
      const entry = {
        id: newId('qa'),
        questionId, selected,
        correct: input.correct === true,
        confidence,
        errorKinds: input.correct === true ? [] : errorKinds,
        wantsReview: input.wantsReview === true,
        contentVersion: safeText(input.contentVersion, 40),
        at: nowIso(),
      };
      store.quizAnswers.push(entry);
      writeStore(store);
      return entry;
    });
  }

  // —— 短答/辨析：原答、改答、是否看过参考、自评（自评性质如实记录） ——
  function recordShortAnswer(input) {
    return enqueue(() => {
      if (!input || typeof input !== 'object') throw new Error('作答内容无效');
      const store = readStore();
      const itemId = String(input.itemId ?? '');
      if (!ID_PATTERN.test(itemId)) throw new Error('题目编号无效');
      // 同一题的后续提交保留为同一条记录的修订（保留修改前版本），不覆盖历史。
      const existing = store.shortAnswers.find((item) => item.itemId === itemId);
      if (existing) {
        existing.history = existing.history ?? [];
        existing.history.push({ answer: existing.original, selfGrade: existing.selfGrade, at: existing.updatedAt });
        existing.original = safeText(input.original, MAX_TEXT_CHARS) || existing.original;
        existing.revised = safeText(input.revised, MAX_TEXT_CHARS);
        existing.selfGrade = SELF_GRADES.includes(input.selfGrade) ? input.selfGrade : existing.selfGrade;
        if (typeof input.viewedReference === 'boolean') existing.viewedReference = input.viewedReference;
        existing.updatedAt = nowIso();
        writeStore(store);
        return existing;
      }
      const entry = {
        id: newId('sa'),
        itemId,
        original: safeText(input.original, MAX_TEXT_CHARS),
        revised: safeText(input.revised, MAX_TEXT_CHARS),
        selfGrade: SELF_GRADES.includes(input.selfGrade) ? input.selfGrade : null,
        viewedReference: input.viewedReference === true,
        history: [],
        contentVersion: safeText(input.contentVersion, 40),
        createdAt: nowIso(), updatedAt: nowIso(),
      };
      store.shortAnswers.push(entry);
      writeStore(store);
      return entry;
    });
  }

  // —— 材料训练四步草稿：未提交也可保存（防丢），提交与查看参考状态分开 ——
  function saveMaterial(input) {
    return enqueue(() => {
      if (!input || typeof input !== 'object') throw new Error('材料作答无效');
      const store = readStore();
      const groupId = String(input.groupId ?? '');
      const questionId = String(input.questionId ?? '');
      if (!ID_PATTERN.test(groupId) || !ID_PATTERN.test(questionId)) throw new Error('材料组或设问编号无效');
      const steps = {
        evidence: safeText(input.steps?.evidence, MAX_TEXT_CHARS),
        theory: safeText(input.steps?.theory, MAX_TEXT_CHARS),
        link: safeText(input.steps?.link, MAX_TEXT_CHARS),
        answer: safeText(input.steps?.answer, MAX_TEXT_CHARS),
      };
      let entry = store.materialWork.find((item) => item.questionId === questionId);
      if (entry) {
        entry.steps = steps;
        if (typeof input.viewedReference === 'boolean') entry.viewedReference = input.viewedReference || entry.viewedReference;
        if (input.submitted === true) entry.submittedAt = entry.submittedAt ?? nowIso();
        if (SELF_GRADES.includes(input.selfGrade)) entry.selfGrade = input.selfGrade;
        entry.savedAt = nowIso();
      } else {
        entry = {
          id: newId('mw'),
          groupId, questionId, steps,
          viewedReference: input.viewedReference === true,
          submittedAt: input.submitted === true ? nowIso() : null,
          selfGrade: SELF_GRADES.includes(input.selfGrade) ? input.selfGrade : null,
          contentVersion: safeText(input.contentVersion, 40),
          savedAt: nowIso(),
        };
        store.materialWork.push(entry);
      }
      writeStore(store);
      return entry;
    });
  }

  // —— 结构练习结果 ——
  function recordStructure(input) {
    return enqueue(() => {
      if (!input || typeof input !== 'object') throw new Error('结构练习内容无效');
      const store = readStore();
      const itemId = String(input.itemId ?? '');
      if (!ID_PATTERN.test(itemId)) throw new Error('练习编号无效');
      const response = Array.isArray(input.response)
        ? input.response.slice(0, 20).map((item) => safeText(item, 400)) : [];
      const entry = {
        id: newId('st'),
        itemId, response,
        correct: input.correct === true,
        contentVersion: safeText(input.contentVersion, 40),
        at: nowIso(),
      };
      store.structureResults.push(entry);
      writeStore(store);
      return entry;
    });
  }

  // —— 到期复习反馈：推进调度；刚看完参考后的当场重答应走 recordRecall(correction)，不经过这里 ——
  function gradeReview(input) {
    return enqueue(() => {
      const store = readStore();
      const state = store.pointStates[String(input?.pointId ?? '')];
      if (!state?.review) throw new Error('该考点尚未加入复习队列');
      const at = nowIso();
      const lastMs = state.review.lastReviewedAt ? Date.parse(state.review.lastReviewedAt) : NaN;
      const repeated = Number.isFinite(lastMs) &&
        (lastMs > Date.parse(at) || Date.parse(at) - lastMs < GRADE_DEBOUNCE_MS);
      if (repeated) return { repeated: true, review: { ...state.review } };
      state.review = scheduleReview(state.review, input.grade, today(), at);
      state.review.reason = '到期复习反馈推进（本产品复习规则）';
      const day = today();
      store.reviewLog[day] = (store.reviewLog[day] ?? 0) + 1;
      const keys = Object.keys(store.reviewLog).sort();
      while (keys.length > LOG_KEEP_DAYS) delete store.reviewLog[keys.shift()];
      writeStore(store);
      return { repeated: false, review: { ...state.review } };
    });
  }

  // —— 复习操作：延后（不删除记录）、暂停新增、每日上限 ——
  function updateSettings(patch) {
    return enqueue(() => {
      const store = readStore();
      if (!patch || typeof patch !== 'object') throw new Error('设置无效');
      if (patch.dailyLimit !== undefined) {
        const limit = Number(patch.dailyLimit);
        if (!Number.isInteger(limit) || limit < 5 || limit > 200) throw new Error('每日上限必须是 5～200');
        store.settings.dailyLimit = limit;
      }
      if (patch.deferDays !== undefined) {
        const days = Number(patch.deferDays);
        if (!Number.isInteger(days) || days < 1 || days > 30) throw new Error('延后天数必须是 1～30');
        store.settings.deferDays = days;
      }
      if (patch.pauseNew !== undefined) store.settings.pauseNew = patch.pauseNew === true;
      writeStore(store);
      return { ...store.settings };
    });
  }

  function deferPoint(input) {
    return enqueue(() => {
      const store = readStore();
      const state = store.pointStates[String(input?.pointId ?? '')];
      if (!state?.review) throw new Error('该考点尚未加入复习队列');
      const days = Number.isInteger(input?.days) ? Math.min(Math.max(input.days, 1), 30) : store.settings.deferDays;
      const base = state.review.due > today() ? state.review.due : today();
      state.review.due = addDays(base, days);
      state.review.reason = `用户延后 ${days} 天（原到期日 ${base}）`;
      writeStore(store);
      return { pointId: input.pointId, review: { ...state.review } };
    });
  }

  function buildExport() {
    const store = readStore();
    return {
      format: EXPORT_FORMAT, version: SCHEMA_VERSION, exportedAt: nowIso(),
      settings: { ...store.settings },
      pointStates: JSON.parse(JSON.stringify(store.pointStates)),
      recallAnswers: store.recallAnswers.map((item) => ({ ...item })),
      quizAnswers: store.quizAnswers.map((item) => ({ ...item })),
      shortAnswers: store.shortAnswers.map((item) => ({ ...item })),
      materialWork: store.materialWork.map((item) => ({ ...item })),
      structureResults: store.structureResults.map((item) => ({ ...item })),
    };
  }

  function parseImport(raw) {
    if (!raw || typeof raw !== 'object' || raw.format !== EXPORT_FORMAT ||
      typeof raw.pointStates !== 'object' || !Array.isArray(raw.recallAnswers)) {
      throw new Error('不是有效的政治模块导出文件');
    }
    if (raw.version > SCHEMA_VERSION) throw new Error(`导出文件版本（v${raw.version}）高于当前程序支持`);
    const store = readStore();
    const takenAnswerIds = new Set(store.recallAnswers.map((item) => item.id));
    const recallAnswers = raw.recallAnswers.slice(0, MAX_RECALL_ANSWERS).map((entry) => ({
      id: !entry?.id || takenAnswerIds.has(entry.id) ? newId('ra') : String(entry.id),
      pointId: ID_PATTERN.test(String(entry?.pointId)) ? String(entry.pointId) : 'unknown-point',
      questionId: ID_PATTERN.test(String(entry?.questionId)) ? String(entry.questionId) : 'unknown-question',
      mode: RECALL_MODES.includes(entry?.mode) ? entry.mode : 'first',
      answer: safeText(entry?.answer, MAX_TEXT_CHARS),
      hintLevel: [0, 1, 2, 3].includes(Number(entry?.hintLevel)) ? Number(entry.hintLevel) : 0,
      cantAnswer: entry?.cantAnswer === true,
      selfGrade: SELF_GRADES.includes(entry?.selfGrade) ? entry.selfGrade : null,
      revisedAnswer: safeText(entry?.revisedAnswer, MAX_TEXT_CHARS),
      contentVersion: safeText(entry?.contentVersion, 40),
      at: ISO_PATTERN.test(entry?.at) ? entry.at : nowIso(),
    }));
    for (const id of recallAnswers) takenAnswerIds.add(id.id);
    const quizAnswers = raw.quizAnswers.slice(0, MAX_QUIZ_ANSWERS).map((entry) => ({
      id: newId('qa'),
      questionId: ID_PATTERN.test(String(entry?.questionId)) ? String(entry.questionId) : 'unknown-question',
      selected: Array.isArray(entry?.selected) ? entry.selected.filter((key) => /^[A-E]$/.test(key)).sort() : [],
      correct: entry?.correct === true,
      confidence: CONFIDENCES.includes(entry?.confidence) ? entry.confidence : null,
      errorKinds: Array.isArray(entry?.errorKinds) ? entry.errorKinds.slice(0, MAX_ERROR_KINDS).map((kind) => safeText(kind, 40)) : [],
      wantsReview: entry?.wantsReview === true,
      contentVersion: safeText(entry?.contentVersion, 40),
      at: ISO_PATTERN.test(entry?.at) ? entry.at : nowIso(),
    }));
    const shortAnswers = (raw.shortAnswers ?? []).map((entry) => ({
      id: newId('sa'),
      itemId: ID_PATTERN.test(String(entry?.itemId)) ? String(entry.itemId) : 'unknown-item',
      original: safeText(entry?.original, MAX_TEXT_CHARS),
      revised: safeText(entry?.revised, MAX_TEXT_CHARS),
      selfGrade: SELF_GRADES.includes(entry?.selfGrade) ? entry.selfGrade : null,
      viewedReference: entry?.viewedReference === true,
      history: [],
      contentVersion: safeText(entry?.contentVersion, 40),
      createdAt: ISO_PATTERN.test(entry?.createdAt) ? entry.createdAt : nowIso(),
      updatedAt: ISO_PATTERN.test(entry?.updatedAt) ? entry.updatedAt : nowIso(),
    }));
    const materialWork = (raw.materialWork ?? []).map((entry) => ({
      id: newId('mw'),
      groupId: ID_PATTERN.test(String(entry?.groupId)) ? String(entry.groupId) : 'unknown-group',
      questionId: ID_PATTERN.test(String(entry?.questionId)) ? String(entry.questionId) : 'unknown-question',
      steps: {
        evidence: safeText(entry?.steps?.evidence, MAX_TEXT_CHARS),
        theory: safeText(entry?.steps?.theory, MAX_TEXT_CHARS),
        link: safeText(entry?.steps?.link, MAX_TEXT_CHARS),
        answer: safeText(entry?.steps?.answer, MAX_TEXT_CHARS),
      },
      viewedReference: entry?.viewedReference === true,
      submittedAt: ISO_PATTERN.test(entry?.submittedAt) ? entry.submittedAt : null,
      selfGrade: SELF_GRADES.includes(entry?.selfGrade) ? entry.selfGrade : null,
      contentVersion: safeText(entry?.contentVersion, 40),
      savedAt: ISO_PATTERN.test(entry?.savedAt) ? entry.savedAt : nowIso(),
    }));
    const structureResults = (raw.structureResults ?? []).map((entry) => ({
      id: newId('st'),
      itemId: ID_PATTERN.test(String(entry?.itemId)) ? String(entry.itemId) : 'unknown-item',
      response: Array.isArray(entry?.response) ? entry.response.slice(0, 20).map((item) => safeText(item, 400)) : [],
      correct: entry?.correct === true,
      contentVersion: safeText(entry?.contentVersion, 40),
      at: ISO_PATTERN.test(entry?.at) ? entry.at : nowIso(),
    }));
    // 考点状态冲突策略：默认保留现有数据；导入的复习状态仅在不与现有冲突（无该考点）时并入。
    let stateConflicts = 0;
    let statesAdded = 0;
    const pointStates = JSON.parse(JSON.stringify(store.pointStates));
    for (const [pointId, incoming] of Object.entries(raw.pointStates ?? {})) {
      if (!ID_PATTERN.test(pointId)) continue;
      if (pointStates[pointId]) { stateConflicts++; continue; }
      const review = incoming?.review;
      pointStates[pointId] = {
        firstLearnedAt: ISO_PATTERN.test(incoming?.firstLearnedAt) ? incoming.firstLearnedAt : null,
        firstLearnedOn: DATE_PATTERN.test(incoming?.firstLearnedOn ?? '') ? incoming.firstLearnedOn : null,
        readingDone: incoming?.readingDone === true,
        recallDone: incoming?.recallDone === true,
        review: review && DATE_PATTERN.test(String(review.due ?? ''))
          ? {
            box: Math.min(Math.max(Number(review.box) || 0, 0), REVIEW_INTERVALS.length - 1),
            due: String(review.due),
            lastResult: GRADES.includes(review.lastResult) ? review.lastResult : null,
            lastReviewedAt: ISO_PATTERN.test(review.lastReviewedAt ?? '') ? review.lastReviewedAt : null,
            lastReviewedOn: DATE_PATTERN.test(review.lastReviewedOn ?? '') ? review.lastReviewedOn : null,
            reason: safeText(review.reason, 120) || '导入的复习安排',
          }
          : null,
      };
      statesAdded++;
    }
    return {
      bundle: {
        format: EXPORT_FORMAT, version: SCHEMA_VERSION, exportedAt: safeText(raw.exportedAt, 40, nowIso()),
        settings: {
          dailyLimit: Math.min(Math.max(Number(raw.settings?.dailyLimit) || 20, 5), 200),
          deferDays: Math.min(Math.max(Number(raw.settings?.deferDays) || 1, 1), 30),
          pauseNew: raw.settings?.pauseNew === true,
        },
        pointStates, recallAnswers, quizAnswers, shortAnswers, materialWork, structureResults,
      },
      preview: {
        recallAnswers: recallAnswers.length,
        quizAnswers: quizAnswers.length,
        shortAnswers: shortAnswers.length,
        materialWork: materialWork.length,
        structureResults: structureResults.length,
        statesAdded, stateConflicts,
        exportDate: safeText(raw.exportedAt, 40),
      },
    };
  }

  function applyImport(bundle) {
    return enqueue(() => {
      if (!bundle || bundle.format !== EXPORT_FORMAT || !Array.isArray(bundle.recallAnswers)) {
        throw new Error('导入内容无效或已过期');
      }
      const store = readStore();
      if (store.recallAnswers.length + bundle.recallAnswers.length > MAX_RECALL_ANSWERS) throw new Error('导入后超过作答记录上限');
      if (store.quizAnswers.length + bundle.quizAnswers.length > MAX_QUIZ_ANSWERS) throw new Error('导入后超过作答记录上限');
      store.settings = bundle.settings;
      // 预览里的考点快照可能过时；以确认时重新读取的现有状态为准，导入只补当前缺失的考点。
      store.pointStates = { ...bundle.pointStates, ...store.pointStates };
      store.recallAnswers.push(...bundle.recallAnswers);
      store.quizAnswers.push(...bundle.quizAnswers);
      store.shortAnswers.push(...bundle.shortAnswers);
      store.materialWork.push(...bundle.materialWork);
      store.structureResults.push(...bundle.structureResults);
      writeStore(store);
      return {
        recallAnswers: bundle.recallAnswers.length, quizAnswers: bundle.quizAnswers.length,
        shortAnswers: bundle.shortAnswers.length, materialWork: bundle.materialWork.length,
      };
    });
  }

  return {
    dataDirectory: directory,
    list: () => publicStore(readStore()),
    recordLearn, schedulePoint, recordRecall, recordQuiz, recordShortAnswer,
    saveMaterial, recordStructure, gradeReview, updateSettings, deferPoint,
    buildExport, parseImport, applyImport,
    drain: () => queue,
  };
}

// —— 桌面桥接：只信任政治模块页面的主框架请求 ——
function registerPoliticsBridge({
  ipcMain, store, dialog, isTrusted, manifest, notesStore, createPlannerTask, openModule, getWindow, textbooks,
}) {
  const imports = createImportConfirmation({
    applyImport: bundle => store.applyImport(bundle), createToken: () => newId('t'),
    invalidMessage: '导入会话已失效，请重新选择文件',
  });
  const moduleIds = manifest.map((item) => item.id);
  const handle = (channel, callback) => ipcMain.handle(channel, (event, ...args) => {
    if (!isTrusted(event)) throw new Error('拒绝不可信的政治模块请求。');
    return callback(...args);
  });

  handle('politics:list', () => store.list());
  if (textbooks) {
    handle('politics:textbook', (id) => textbooks.readBook(id));
    handle('politics:textbook-image', (id, name) => textbooks.readImage(id, name));
  }
  handle('politics:record-learn', (input) => store.recordLearn(input));
  handle('politics:schedule-point', (input) => store.schedulePoint(input));
  handle('politics:record-recall', (input) => store.recordRecall(input));
  handle('politics:record-quiz', (input) => store.recordQuiz(input));
  handle('politics:record-shortanswer', (input) => store.recordShortAnswer(input));
  handle('politics:save-material', (input) => store.saveMaterial(input));
  handle('politics:record-structure', (input) => store.recordStructure(input));
  handle('politics:grade-review', (input) => store.gradeReview(input));
  handle('politics:update-settings', (patch) => store.updateSettings(patch));
  handle('politics:defer-point', (input) => store.deferPoint(input));

  handle('politics:export', async () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const choice = await dialog.showSaveDialog(getWindow(), {
      title: '导出政治学习数据',
      defaultPath: `政治学习-${stamp}.politics.json`,
      filters: [{ name: '政治学习导出文件', extensions: ['json'] }],
    });
    if (choice.canceled || !choice.filePath) return { canceled: true };
    const bundle = store.buildExport();
    fs.writeFileSync(choice.filePath, JSON.stringify(bundle), 'utf8');
    return {
      canceled: false, filePath: choice.filePath,
      recallAnswers: bundle.recallAnswers.length, quizAnswers: bundle.quizAnswers.length,
    };
  });

  handle('politics:import-pick', async () => {
    const choice = await dialog.showOpenDialog(getWindow(), {
      title: '导入政治学习数据',
      properties: ['openFile'],
      filters: [{ name: '政治学习导出文件', extensions: ['json'] }],
    });
    if (choice.canceled || !choice.filePaths?.length) return { canceled: true };
    const file = choice.filePaths[0];
    const stat = fs.statSync(file);
    if (stat.size > MAX_IMPORT_BYTES) throw new Error('导出文件超过 100 MB，无法导入');
    const parsed = store.parseImport(JSON.parse(fs.readFileSync(file, 'utf8')));
    const token = imports.preview(parsed.bundle);
    return { canceled: false, file, size: stat.size, ...parsed.preview, token };
  });

  handle('politics:import-confirm', (token) => imports.confirm(token));

  // 随心记联动：在主进程直接调用笔记存储，带上政治模块上下文，可返回原学习位置。
  handle('politics:save-note', async (draft) => {
    if (!notesStore) throw new Error('随心记模块不可用');
    const title = safeText(draft?.title, 200, '').trim();
    if (!title) throw new Error('请先填写笔记标题');
    const link = draft?.link && typeof draft.link === 'object'
      ? {
        moduleId: 'politics',
        // 路由格式与平台一致：以 / 开头且不含 #，供随心记一键返回。
        ...(typeof draft.link.route === 'string' && draft.link.route.startsWith('/') && !draft.link.route.includes('#')
          ? { route: draft.link.route } : {}),
        label: safeText(draft.link.label, 80) || '政治学习内容',
        ...(typeof draft.link.resource === 'string' && draft.link.resource.trim()
          ? { resource: safeText(draft.link.resource, 120) } : {}),
      }
      : null;
    const saved = await notesStore.saveNote({
      title,
      body: safeText(draft?.body, 200000),
      tags: sanitizeTags(draft?.tags),
      subject: '政治',
      link,
    });
    return { ok: true, id: saved.id, title: saved.title };
  });

  // 学习计划联动：先展示可编辑草稿，用户确认后创建；重复点击由计划模块自身的 addTask 幂等处理。
  handle('politics:add-plan-task', async (draft) => {
    const title = safeText(draft?.title, 200, '').trim();
    if (!title) throw new Error('请先填写任务标题');
    const priority = Number(draft.priority ?? 0);
    if (!Number.isInteger(priority) || priority < 0 || priority > 3) throw new Error('优先级必须是 0～3');
    const tags = sanitizeTags(draft.tags).slice(0, 6);
    let dueDate = null;
    if (draft.dueDate) {
      if (!DATE_PATTERN.test(String(draft.dueDate))) throw new Error('截止日期格式无效');
      dueDate = String(draft.dueDate);
    }
    if (!createPlannerTask) throw new Error('学习计划模块不可用');
    return createPlannerTask({ title, priority, dueDate, tags, isQuick: false });
  });

  handle('politics:open-module', (moduleId, route) => {
    if (!moduleIds.includes(moduleId)) throw new Error('未知的学习模块');
    return openModule(moduleId, route);
  });

  return { drain: () => store.drain() };
}

module.exports = {
  createPoliticsStore, registerPoliticsBridge,
  STORE_FORMAT, EXPORT_FORMAT, SCHEMA_VERSION,
  REVIEW_INTERVALS, GRADES, GRADE_DEBOUNCE_MS,
  localToday, addDays, scheduleReview,
};
