'use strict';

// 工作台学习档案、最近位置与反馈草稿的本地串行存储。
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { TextDecoder } = require('node:util');
const { validRoute } = require('./paths.cjs');

const STORE_FORMAT = 'study-tools/workbench-learning';
const STORE_VERSION = 1;
const MAX_STORE_BYTES = 64 * 1024;
const MODULE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const FEEDBACK_IMAGE_TOKEN_PATTERN = /^fbimg_[a-f0-9]{32}$/;
const PROFILE_LIMITS = Object.freeze({ exam: 80, subjectCount: 12, subject: 40, chapter: 120, minutes: 1440 });
const FEEDBACK_LIMITS = Object.freeze({ field: 4000, summary: 120, totalBytes: 24000 });
const LOCATION_LABEL_MAX = 100;
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function assertPlainObject(value, message) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error(message);
  }
}

function rejectUnknownKeys(value, allowed, message) {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`${message}：不支持字段 ${key}`);
}

function validateModuleId(value, moduleIds, message = '学习模块无效') {
  if (typeof value !== 'string' || !MODULE_ID_PATTERN.test(value) || !moduleIds.has(value)) throw new Error(message);
  return value;
}

function validateProfile(profile) {
  assertPlainObject(profile, '学习档案无效');
  rejectUnknownKeys(profile, ['exam', 'subjects', 'chapter', 'minutes', 'skipped'], '学习档案无效');
  if (typeof profile.exam !== 'string' || profile.exam.length > PROFILE_LIMITS.exam || /[\x00-\x1f\x7f]/.test(profile.exam)) {
    throw new Error(`考试目标必须是 ${PROFILE_LIMITS.exam} 字符以内的文本`);
  }
  if (!Array.isArray(profile.subjects) || profile.subjects.length > PROFILE_LIMITS.subjectCount ||
      profile.subjects.some(value => typeof value !== 'string' || !value.trim() || value.length > PROFILE_LIMITS.subject || /[\x00-\x1f]/.test(value)) ||
      new Set(profile.subjects.map(value => value.trim())).size !== profile.subjects.length) {
    throw new Error(`科目须为不重复的文本列表，最多 ${PROFILE_LIMITS.subjectCount} 项、每项 ${PROFILE_LIMITS.subject} 字符`);
  }
  if (typeof profile.chapter !== 'string' || profile.chapter.length > PROFILE_LIMITS.chapter || /[\x00-\x1f\x7f]/.test(profile.chapter)) {
    throw new Error(`当前章节必须是 ${PROFILE_LIMITS.chapter} 字符以内的文本`);
  }
  if (!Number.isInteger(profile.minutes) || profile.minutes < 0 || profile.minutes > PROFILE_LIMITS.minutes) {
    throw new Error(`可用时间须为 0 到 ${PROFILE_LIMITS.minutes} 分钟的整数`);
  }
  if (typeof profile.skipped !== 'boolean') throw new Error('跳过档案设置必须是布尔值');
  return {
    exam: profile.exam,
    subjects: profile.subjects.map(value => value.trim()),
    chapter: profile.chapter,
    minutes: profile.minutes,
    skipped: profile.skipped,
  };
}

function internalRoute(route) {
  if (typeof route !== 'string' || !validRoute(route) || /[\x7f]/.test(route)) throw new Error('学习页面路由无效');
  let decoded;
  try { decoded = decodeURIComponent(route); }
  catch { throw new Error('学习页面路由编码无效'); }
  if (!validRoute(decoded) || /[\x7f]/.test(decoded) || decoded.split(/[?#]/, 1)[0].split('/').some(part => part === '.' || part === '..')) {
    throw new Error('学习页面路由不能包含越界路径');
  }
  return route;
}

function validIso(value) {
  if (typeof value !== 'string' || !ISO_PATTERN.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value.replace(/(?:\.(\d{1,3}))?Z$/, (_, fraction = '') => `.${fraction.padEnd(3, '0')}Z`);
}

function validateLocation(location, moduleIds, now = () => new Date()) {
  assertPlainObject(location, '最近学习位置无效');
  rejectUnknownKeys(location, ['moduleId', 'route', 'label', 'updatedAt'], '最近学习位置无效');
  const moduleId = validateModuleId(location.moduleId, moduleIds);
  const route = internalRoute(location.route === undefined ? '/' : location.route);
  if (typeof location.label !== 'string' || !location.label.trim() || location.label.length > LOCATION_LABEL_MAX || /[\x00-\x1f]/.test(location.label)) {
    throw new Error(`学习位置名称须为 1 到 ${LOCATION_LABEL_MAX} 字符`);
  }
  const updatedAt = location.updatedAt === undefined ? now().toISOString() : location.updatedAt;
  if (!validIso(updatedAt)) throw new Error('学习位置更新时间无效');
  return { moduleId, route, label: location.label.trim(), updatedAt };
}

function validateFeedback(draft, moduleIds) {
  assertPlainObject(draft, '反馈草稿无效');
  rejectUnknownKeys(draft, ['goal', 'actual', 'impact', 'includeContext', 'moduleId', 'screenshotToken', 'category', 'summary', 'steps'], '反馈草稿无效');
  for (const [key, label] of [['goal', '预期结果'], ['actual', '内容'], ['steps', '复现步骤']]) {
    const value = draft[key];
    if (key === 'steps' && value === undefined) continue;
    if (typeof value !== 'string' || value.length > FEEDBACK_LIMITS.field || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) {
      throw new Error(`反馈${label}须为 ${FEEDBACK_LIMITS.field} 字符以内的文本`);
    }
  }
  if (draft.category !== undefined && !['problem', 'suggestion', 'other'].includes(draft.category)) throw new Error('反馈类型无效');
  if (draft.summary !== undefined && (typeof draft.summary !== 'string' || draft.summary.length > FEEDBACK_LIMITS.summary || /[\x00-\x1f\x7f]/.test(draft.summary))) {
    throw new Error(`反馈标题须为 ${FEEDBACK_LIMITS.summary} 字符以内的单行文本`);
  }
  if (!['low', 'medium', 'high'].includes(draft.impact)) throw new Error('影响程度必须为 low、medium 或 high');
  const totalBytes = [draft.goal, draft.actual, draft.impact, draft.summary, draft.steps]
    .reduce((total, value) => total + Buffer.byteLength(value?.trim() ?? '', 'utf8'), 0);
  if (totalBytes > FEEDBACK_LIMITS.totalBytes) {
    throw new Error(`反馈内容总计不能超过 ${FEEDBACK_LIMITS.totalBytes} 字节`);
  }
  if (draft.includeContext !== undefined && typeof draft.includeContext !== 'boolean') throw new Error('是否附加上下文必须是布尔值');
  let moduleId;
  if (draft.moduleId !== undefined) moduleId = validateModuleId(draft.moduleId, moduleIds, '反馈中的学习模块无效');
  let screenshotToken = null;
  if (draft.screenshotToken !== undefined && draft.screenshotToken !== null) {
    if (typeof draft.screenshotToken !== 'string' || !FEEDBACK_IMAGE_TOKEN_PATTERN.test(draft.screenshotToken)) {
      throw new Error('反馈截图令牌无效');
    }
    screenshotToken = draft.screenshotToken;
  }
  return {
    goal: draft.goal,
    actual: draft.actual,
    impact: draft.impact,
    includeContext: draft.includeContext === true,
    ...(moduleId ? { moduleId } : {}),
    screenshotToken,
    ...(draft.category !== undefined ? { category: draft.category } : {}),
    ...(draft.summary !== undefined ? { summary: draft.summary } : {}),
    ...(draft.steps !== undefined ? { steps: draft.steps } : {}),
  };
}

function createWorkbenchLearningStore({ dataDir, moduleIds = [] }) {
  if (typeof dataDir !== 'string' || !dataDir.trim()) throw new Error('学习数据目录无效');
  const directory = path.resolve(dataDir);
  const storeFile = path.join(directory, 'workbench-learning.json');
  const knownModuleIds = new Set(moduleIds.map(String));
  if ([...knownModuleIds].some(id => !MODULE_ID_PATTERN.test(id))) throw new Error('学习模块清单无效');
  let queue = Promise.resolve();
  const enqueue = operation => {
    const run = () => operation();
    queue = queue.then(run, run);
    return queue;
  };

  function assertSafePath(createDirectory = false) {
    const chain = [];
    for (let current = directory; ; current = path.dirname(current)) {
      chain.push(current);
      if (path.dirname(current) === current) break;
    }
    for (const target of chain.reverse()) {
      let stat;
      try { stat = fs.lstatSync(target); }
      catch (error) { if (error.code !== 'ENOENT') throw error; continue; }
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('工作台学习数据目录不能包含链接或非目录路径');
    }
    if (createDirectory) fs.mkdirSync(directory, { recursive: true });
    if (fs.existsSync(storeFile) && fs.lstatSync(storeFile).isSymbolicLink()) throw new Error('工作台学习数据文件不能是链接');
    const tempFiles = (() => {
      try { return fs.readdirSync(directory).filter(name => name.startsWith('workbench-learning.json.') && name.endsWith('.tmp')); }
      catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    })();
    for (const name of tempFiles) if (fs.lstatSync(path.join(directory, name)).isSymbolicLink()) throw new Error('工作台学习临时文件不能是链接');
  }

  function emptyState() { return { profile: null, lastLocation: null, feedback: null }; }

  function validateState(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.format !== STORE_FORMAT || raw.version !== STORE_VERSION ||
        !Object.hasOwn(raw, 'profile') || !Object.hasOwn(raw, 'lastLocation') || !Object.hasOwn(raw, 'feedback')) {
      throw new Error('工作台学习数据文件格式无效');
    }
    rejectUnknownKeys(raw, ['format', 'version', 'savedAt', 'profile', 'lastLocation', 'feedback'], '工作台学习数据文件格式无效');
    if (raw.lastLocation !== null && !Object.hasOwn(raw.lastLocation, 'updatedAt')) throw new Error('工作台学习位置缺少更新时间');
    if (raw.profile !== null) validateProfile(raw.profile);
    if (raw.lastLocation !== null) validateLocation(raw.lastLocation, knownModuleIds);
    if (raw.feedback !== null) validateFeedback(raw.feedback, knownModuleIds);
    if (!validIso(raw.savedAt)) throw new Error('工作台学习保存时间无效');
    return { profile: raw.profile, lastLocation: raw.lastLocation, feedback: raw.feedback };
  }

  function readState() {
    assertSafePath(false);
    let stat;
    try { stat = fs.statSync(storeFile); }
    catch (error) { if (error.code === 'ENOENT') return emptyState(); throw new Error(`工作台学习数据读取失败：${error.message}`); }
    if (!stat.isFile()) throw new Error('工作台学习数据文件无效');
    if (stat.size > MAX_STORE_BYTES) throw new Error(`工作台学习数据文件超过 ${MAX_STORE_BYTES} 字节上限`);
    let raw;
    let descriptor;
    try {
      descriptor = fs.openSync(storeFile, 'r');
      const bytes = Buffer.alloc(MAX_STORE_BYTES + 1);
      let size = 0;
      while (size < bytes.length) {
        const read = fs.readSync(descriptor, bytes, size, bytes.length - size, null);
        if (!read) break;
        size += read;
      }
      if (size > MAX_STORE_BYTES) throw new Error(`工作台学习数据文件超过 ${MAX_STORE_BYTES} 字节上限`);
      raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
    } catch (error) { throw new Error(`工作台学习数据文件损坏，未覆盖原文件：${error.message}`); }
    finally { if (descriptor !== undefined) fs.closeSync(descriptor); }
    try { return validateState(raw); }
    catch (error) { throw new Error(`工作台学习数据文件无效，未覆盖原文件：${error.message}`); }
  }

  function writeState(state) {
    assertSafePath(true);
    const payload = { format: STORE_FORMAT, version: STORE_VERSION, savedAt: new Date().toISOString(), ...state };
    const text = `${JSON.stringify(payload, null, 2)}\n`;
    if (Buffer.byteLength(text, 'utf8') > MAX_STORE_BYTES) throw new Error(`工作台学习数据超过 ${MAX_STORE_BYTES} 字节上限`);
    const temp = `${storeFile}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`;
    try {
      const fd = fs.openSync(temp, 'wx', 0o600);
      try { fs.writeFileSync(fd, text, 'utf8'); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      if (fs.existsSync(storeFile) && fs.lstatSync(storeFile).isSymbolicLink()) throw new Error('工作台学习数据文件不能是链接');
      fs.renameSync(temp, storeFile);
    } catch (error) {
      try { fs.rmSync(temp, { force: true }); } catch { /* 保留原始写入错误 */ }
      throw new Error(`工作台学习数据保存失败：${error.message}`);
    }
  }

  function update(patch) {
    return enqueue(() => {
      const current = readState();
      const next = { ...current, ...patch };
      writeState(next);
      return structuredClone(next);
    });
  }

  return {
    dataDirectory: directory,
    get: () => structuredClone(readState()),
    saveProfile(profile) { return update({ profile: validateProfile(profile) }); },
    rememberLocation(location) { return update({ lastLocation: validateLocation(location, knownModuleIds, () => new Date()) }); },
    saveFeedback(draft) { return update({ feedback: validateFeedback(draft, knownModuleIds) }); },
    drain: () => queue,
  };
}

module.exports = {
  createWorkbenchLearningStore,
  validateProfile,
  validateLocation,
  validateFeedback,
  PROFILE_LIMITS,
  FEEDBACK_LIMITS,
  MAX_STORE_BYTES,
  FEEDBACK_IMAGE_TOKEN_PATTERN,
};
