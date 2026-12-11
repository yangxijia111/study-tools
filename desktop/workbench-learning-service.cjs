'use strict';

// 工作台学习聚合读取、受限搜索与反馈导出纯服务；不注册 IPC、不执行外部调用。
const { validRoute } = require('./paths.cjs');
const { validateProfile, validateLocation, validateFeedback, FEEDBACK_LIMITS, FEEDBACK_IMAGE_TOKEN_PATTERN } = require('./workbench-learning-store.cjs');

const MAX_QUERY_CHARS = 100;
const MAX_SEARCH_RESULTS = 20;
const MAX_SNIPPET_CHARS = 180;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{3,63}$/;
const MODULE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const FEEDBACK_VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/;

function plainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype);
}

function boundedText(value, limit) {
  return typeof value === 'string' ? value.slice(0, limit) : '';
}

function imageSignature(mime, bytes) {
  if (mime === 'image/png') return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === 'image/jpeg') return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
  return false;
}

function validateExportScreenshot(screenshot, token) {
  if (!screenshot) return null;
  if (token === null) throw new Error('反馈草稿未关联已主动选择的截图');
  if (!plainObject(screenshot)) throw new Error('反馈截图信息无效');
  const keys = ['token', 'name', 'mime', 'dataBase64'];
  if (Object.keys(screenshot).some(key => !keys.includes(key))) throw new Error('反馈截图信息包含不支持字段');
  if (screenshot.token !== token || !FEEDBACK_IMAGE_TOKEN_PATTERN.test(String(screenshot.token))) throw new Error('反馈截图与草稿令牌不匹配');
  if (!['image/png', 'image/jpeg'].includes(screenshot.mime)) throw new Error('反馈截图仅支持 PNG 或 JPEG');
  if (typeof screenshot.name !== 'string' || !screenshot.name.trim() || screenshot.name.length > 120 || /[\\/\x00-\x1f]/.test(screenshot.name)) {
    throw new Error('反馈截图文件名无效');
  }
  if (typeof screenshot.dataBase64 !== 'string' || screenshot.dataBase64.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(screenshot.dataBase64)) {
    throw new Error('反馈截图编码无效或超过 2 MB');
  }
  const bytes = Buffer.from(screenshot.dataBase64, 'base64');
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES || bytes.toString('base64') !== screenshot.dataBase64) {
    throw new Error('反馈截图无效或超过 2 MB');
  }
  if (!imageSignature(screenshot.mime, bytes)) throw new Error('反馈截图内容与 PNG/JPEG 类型不匹配');
  return { name: screenshot.name.trim(), mime: screenshot.mime, dataBase64: screenshot.dataBase64 };
}

function createWorkbenchLearningService({ store, notesStore, englishStore, modules = [], version = null, now = () => new Date() } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.saveProfile !== 'function' ||
      typeof store.rememberLocation !== 'function' || typeof store.saveFeedback !== 'function') {
    throw new Error('工作台学习存储接口无效');
  }
  const moduleList = Array.isArray(modules) ? modules : [];
  const modulesById = new Map(moduleList.filter(item => item && typeof item.id === 'string').map(item => [item.id, item]));
  const moduleIds = new Set(modulesById.keys());
  const requireModule = id => {
    if (typeof id !== 'string' || !MODULE_ID_PATTERN.test(id) || !moduleIds.has(id)) throw new Error('学习模块未注册');
    return modulesById.get(id);
  };

  function moduleRouteAllowed(module, route) {
    return route === undefined || (validRoute(route) && route.startsWith('/'));
  }

  function safeSearchRoute(moduleId, id) {
    requireModule(moduleId);
    if (!ID_PATTERN.test(id)) throw new Error(`模块 ${moduleId} 搜索结果编号无效`);
    if (moduleId === 'notes') return `/?note=${encodeURIComponent(id)}`;
    if (moduleId === 'english') return `/read?article=${encodeURIComponent(id)}`;
    throw new Error(`模块 ${moduleId} 尚未支持工作台搜索深链`);
  }

  function readProjection(source, label, query = '', limit = MAX_SEARCH_RESULTS) {
    if (!source || typeof source.learningProjection !== 'function') return null;
    try { return source.learningProjection(query, limit); }
    catch (error) { throw new Error(`${label}只读索引读取失败：${error.message}`); }
  }

  function state() {
    const saved = store.get();
    let english;
    try {
      english = readProjection(englishStore, '英语') ?? { dueCount: 0, recentArticle: null };
    } catch {
      // 英语概览不可用时，仍可读回本地档案、学习位置和反馈草稿。
      english = { dueCount: null, recentArticle: null };
    }
    let recentArticle = null;
    if (english.recentArticle) {
      const article = english.recentArticle;
      const id = String(article.id ?? '');
      if (ID_PATTERN.test(id) && moduleIds.has('english')) {
        recentArticle = {
          id, title: boundedText(article.title, 200), source: boundedText(article.source, 200),
          updatedAt: boundedText(article.updatedAt, 40), route: safeSearchRoute('english', id),
        };
      }
    }
    return {
      profile: saved.profile,
      lastLocation: saved.lastLocation,
      feedback: saved.feedback,
      overview: { english: { dueCount: Number.isInteger(english.dueCount) && english.dueCount >= 0 ? english.dueCount : null, recentArticle } },
    };
  }

  function search(query) {
    if (typeof query !== 'string' || query.length > MAX_QUERY_CHARS || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(query)) {
      throw new Error(`搜索词须为 ${MAX_QUERY_CHARS} 字符以内的文本`);
    }
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return [];
    const results = [];
    const noteItems = readProjection(notesStore, '随心记', needle, MAX_SEARCH_RESULTS) ?? [];
    const english = readProjection(englishStore, '英语', needle, MAX_SEARCH_RESULTS) ?? { articles: [] };
    const articleItems = Array.isArray(english.articles) ? english.articles : [];
    for (let index = 0; results.length < MAX_SEARCH_RESULTS && (index < noteItems.length || index < articleItems.length); index++) {
      const note = noteItems[index];
      if (plainObject(note) && ID_PATTERN.test(String(note.id))) {
        results.push({
          id: String(note.id), title: boundedText(note.title, 200), snippet: boundedText(note.summary, MAX_SNIPPET_CHARS),
          type: 'note', source: boundedText(note.source, 100) || '随心记', moduleId: 'notes',
          route: safeSearchRoute('notes', String(note.id)),
        });
      }
      if (results.length >= MAX_SEARCH_RESULTS) break;
      const article = articleItems[index];
      if (plainObject(article) && ID_PATTERN.test(String(article.id))) {
        const id = String(article.id);
        results.push({
          id, title: boundedText(article.title, 200), snippet: boundedText(article.summary, MAX_SNIPPET_CHARS),
          type: 'article', source: boundedText(article.source, 200) || '英语阅读', moduleId: 'english',
          route: safeSearchRoute('english', id),
        });
      }
    }
    return results;
  }

  function saveProfile(profile) {
    validateProfile(profile);
    return store.saveProfile(profile);
  }

  function saveFeedback(draft) {
    validateFeedback(draft, moduleIds);
    return store.saveFeedback(draft);
  }

  function feedbackExport(draft, { screenshot = null, context = null } = {}) {
    const clean = validateFeedback(draft, moduleIds);
    if (!clean.actual.trim()) throw new Error('请填写反馈内容后再导出。');
    const exported = {
      format: 'study-tools/feedback', version: 1, exportedAt: now().toISOString(),
      goal: clean.goal, actual: clean.actual, impact: clean.impact,
    };
    for (const key of ['category', 'summary', 'steps']) {
      if (clean[key]) exported[key] = clean[key];
    }
    if (clean.includeContext && context !== null) {
      if (!plainObject(context) || Object.keys(context).some(key => !['moduleId', 'version'].includes(key))) throw new Error('反馈上下文无效');
      if (typeof context.version !== 'string' || !FEEDBACK_VERSION_PATTERN.test(context.version)) throw new Error('反馈上下文版本无效');
      if (context.moduleId === null) exported.context = { moduleId: null, module: '工作台总览', version: context.version };
      else {
        const module = requireModule(context.moduleId);
        exported.context = { moduleId: module.id, module: boundedText(module.name ?? module.id, 100), version: context.version };
      }
    }
    const image = validateExportScreenshot(screenshot, clean.screenshotToken);
    if (image) exported.screenshot = image;
    return exported;
  }

  return {
    state,
    search,
    saveProfile,
    rememberLocation(location) {
      const normalized = { ...location, route: location?.route === undefined ? '/' : location.route };
      validateLocation(normalized, moduleIds, now);
      const module = requireModule(normalized.moduleId);
      if (!moduleRouteAllowed(module, normalized.route)) throw new Error('学习页面路由无效');
      return store.rememberLocation(normalized);
    },
    saveFeedback,
    feedbackExport,
    drain: () => store.drain?.() ?? Promise.resolve(),
  };
}

module.exports = {
  createWorkbenchLearningService,
  MAX_QUERY_CHARS,
  MAX_SEARCH_RESULTS,
  MAX_SNIPPET_CHARS,
  MAX_IMAGE_BYTES,
  validateExportScreenshot,
};
