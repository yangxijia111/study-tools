'use strict';
// 英语阅读与词句复习（FlashEnglish）主进程存储与桥接。
// 数据保存在 <dataDir>/english/english.json（schema v2）：
//   articles[]     文章与摘录（kind: article|excerpt；正文、原始录入、内容版本、出处、进度、软删除）
//   items[]        收藏的词句（释义、原句语境、复习调度状态；context 含来源版本与失效标记）
//   translations[] 全文 / 整段翻译记录（按文档 + 目标语言，段落级结果与失败段）
//   suggests[]     语言检查建议（按文档 + 正文版本绑定，逐条采用 / 忽略状态）
//   reviewedLog    每日复习张数（保留最近 90 天）
// 词义 / 本句义缓存在同目录 english-cache.json（可重建，不进入默认导出）。
// 全部写入使用串行队列 + 临时文件改名，与随心记同一套原子写策略。
// v1 数据在读取时自动迁移到 v2，迁移前在数据目录留 english.pre-v2-<时间>.json 备份。
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, createHash } = require('node:crypto');
const { createImportConfirmation } = require('./import-confirmation.cjs');

const SCHEMA_VERSION = 2;
const CACHE_FORMAT = 'study-tools/english-cache';
const CACHE_VERSION = 1;
const STORE_FORMAT = 'study-tools/english';
const EXPORT_FORMAT = 'study-tools/english-export';
const MAX_ARTICLES = 2000;
const MAX_ITEMS = 20000;
const MAX_TITLE_CHARS = 200;
const MAX_TEXT_CHARS = 400000;
const MAX_ITEM_TEXT = 500;
const MAX_MEANING_CHARS = 2000;
const MAX_SENTENCE_CHARS = 1000;
const MAX_TAG_COUNT = 12;
const MAX_TAG_CHARS = 40;
const MAX_IMPORT_BYTES = 100 * 1024 * 1024;
const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;
const LOG_KEEP_DAYS = 90;
const MAX_AUTHOR_CHARS = 120;
const MAX_SOURCE_CHARS = 200;
const MAX_LINK_CHARS = 500;
const MAX_TRANSLATION_PARAS = 2000;
// 单段译文上限：与 english-ai 的 MAX_TRANSLATE_OUTPUT_CHARS 一致（文档级 40 万字符正文的译文可完整保存，
// 超出由任务层在落盘前明确报错，存储层不再做静默截断兜底）。
const MAX_TRANSLATION_PARA_CHARS = 800000;
const MAX_SUGGEST_ITEMS = 60;
const MAX_SUGGEST_ORIGINAL = 500;
const MAX_SUGGEST_SUGGESTION = 2000;
const MAX_SUGGEST_REASON = 1000;
const SUGGEST_CATEGORIES = ['spelling', 'grammar', 'expression', 'transcription', 'fact-check'];
const MAX_CACHE_ENTRIES = 5000;
const CACHE_FAIL_TTL_MS = 5 * 60 * 1000;
const TARGET_LANGS = ['zh-CN', 'en', 'ja', 'ko', 'fr', 'de', 'es', 'ru'];
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{3,63}$/;
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// —— 复习调度（Leitner 盒子，规则完全可解释）——
// box 0..7，间隔天数固定 [1,2,4,7,15,30,60,120]。
// 记得：box+1（封顶 7），到期 = 今天 + 间隔[box]；模糊：box 不变，到期 = 今天 + 间隔[box]；
// 忘记：box 归 0，到期 = 明天。新建词句 box=0、到期 = 今天，当日即可复习。
const BOX_INTERVALS = [1, 2, 4, 7, 15, 30, 60, 120];
const GRADES = ['forgot', 'fuzzy', 'remember'];
// 同一条词句两次反馈的最小间隔（毫秒）：防止双击/误触把间隔连推两次。
const GRADE_DEBOUNCE_MS = 2000;

const nowIso = () => new Date().toISOString();
const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${randomBytes(5).toString('hex')}`;
const contentHashOf = (text) => `sha256:${createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex')}`;

function pad2(value) { return String(value).padStart(2, '0'); }

// 本地时区的今天（YYYY-MM-DD）。复习的“今日到期/逾期”都以本地日期为准。
function localToday(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

// 本地日期加减天数；输入输出都是 YYYY-MM-DD，跨月跨年由 Date 自身进位。
function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const shifted = new Date(y, m - 1, d + days);
  return `${shifted.getFullYear()}-${pad2(shifted.getMonth() + 1)}-${pad2(shifted.getDate())}`;
}

function scheduleReview(review, grade, today, at = nowIso()) {
  if (!GRADES.includes(grade)) throw new Error('未知的复习反馈');
  const currentBox = Number.isInteger(review?.box) ? Math.min(Math.max(review.box, 0), BOX_INTERVALS.length - 1) : 0;
  const box = grade === 'remember' ? Math.min(currentBox + 1, BOX_INTERVALS.length - 1)
    : grade === 'forgot' ? 0 : currentBox;
  return {
    box,
    due: addDays(today, grade === 'forgot' ? 1 : BOX_INTERVALS[box]),
    lastResult: grade,
    lastReviewedAt: at,
    lastReviewedOn: today,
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
  for (const raw of value.slice(0, MAX_TAG_COUNT)) {
    if (typeof raw !== 'string') continue;
    const tag = raw.replace(/^#/, '').replace(/[\x00\s#]/g, '').slice(0, MAX_TAG_CHARS).toLowerCase();
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return tags.slice(0, MAX_TAG_COUNT);
}

function normalizeForDuplicate(text) {
  return String(text).trim().toLowerCase().replace(/\s+/g, ' ');
}

// 导入预览的正文重复比对键：忽略大小写、空白与常见排版标点差异（NFKC 归一全角/半角，
// 弯直引号、各类破折号、省略号映射到规范字符）；数字、词序与正文实质差异全部保留，
// 句点等未列出的字符不动，因此 3.14 与 314、词序不同的正文不会被判为重复。只用于比较。
function normalizeArticleText(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/(?<=\p{L})\s*-\s*(?=\p{L})/gu, '-')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u3001]/g, ',')
    .replace(/[\u3002]/g, '.')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// 摘录的来源关联（从文章划选保存时记录），原文删除或修改后用于明确提示。
function sanitizeSourceRef(value) {
  if (!value || typeof value !== 'object') return null;
  const articleId = ID_PATTERN.test(String(value.articleId)) ? String(value.articleId) : null;
  if (!articleId) return null;
  const start = Math.max(0, Number(value.start) || 0);
  const end = Math.max(start, Number(value.end) || start);
  return {
    articleId,
    start,
    end,
    docHash: typeof value.docHash === 'string' && value.docHash.length <= 100 ? value.docHash : null,
    sentence: safeText(value.sentence, MAX_SENTENCE_CHARS, ''),
  };
}

function sanitizeStoredArticle(article) {
  return {
    id: article.id,
    kind: article.kind === 'excerpt' ? 'excerpt' : 'article',
    title: article.title,
    tags: [...article.tags],
    text: article.text,
    // 原始录入只在与当前正文不同时存在；内容版本 hash 供译文 / 建议 / 收藏定位绑定。
    origText: typeof article.origText === 'string' && article.origText !== article.text ? article.origText : null,
    contentHash: typeof article.contentHash === 'string' && article.contentHash ? article.contentHash : contentHashOf(article.text),
    author: article.author ?? '',
    source: article.source ?? '',
    link: article.link ?? '',
    sourceRef: article.sourceRef ?? null,
    charCount: article.charCount,
    progress: { ...article.progress },
    createdAt: article.createdAt, updatedAt: article.updatedAt, deletedAt: article.deletedAt ?? null,
  };
}

function sanitizeStoredItem(item) {
  return {
    id: item.id, text: item.text, meaning: item.meaning, translation: item.translation,
    note: item.note, tags: [...item.tags],
    context: {
      ...item.context,
      // articleHash：收藏时来源文档的内容版本；stale：正文改动后无法唯一重定位。
      articleHash: item.context.articleHash ?? null,
      stale: item.context.stale === true ? true : undefined,
    },
    review: { ...item.review },
    createdAt: item.createdAt, updatedAt: item.updatedAt, deletedAt: item.deletedAt ?? null,
  };
}

function sanitizeTranslationPara(value) {
  if (!value || typeof value !== 'object') return null;
  const text = safeText(value.text, MAX_TRANSLATION_PARA_CHARS, '');
  if (!text.trim()) return null;
  const model = safeText(value.model, 200, '').trim();
  const providerLabel = safeText(value.providerLabel, 120, '').trim();
  const connectionId = safeText(value.connectionId, 200, '').trim();
  return {
    text, source: value.source === 'user' ? 'user' : 'model', updatedAt: value.updatedAt ?? nowIso(),
    ...(model ? { model } : {}),
    ...(providerLabel ? { providerLabel } : {}),
    ...(connectionId ? { connectionId } : {}),
  };
}

function sanitizeTranslation(record) {
  if (!record || typeof record !== 'object' || !ID_PATTERN.test(String(record.docId))) return null;
  const targetLang = TARGET_LANGS.includes(record.targetLang) ? record.targetLang : 'zh-CN';
  const sourceLang = typeof record.sourceLang === 'string' && record.sourceLang.length <= 10 ? record.sourceLang : 'auto';
  const paras = {};
  let count = 0;
  for (const [paraId, value] of Object.entries(record.paras ?? {})) {
    if (count >= MAX_TRANSLATION_PARAS) break;
    if (!/^sha256:[0-9a-f]{1,64}$/.test(paraId)) continue;
    const para = sanitizeTranslationPara(value);
    if (para) { paras[paraId] = para; count++; }
  }
  return {
    docId: String(record.docId), targetLang, sourceLang,
    docHash: typeof record.docHash === 'string' && record.docHash.length <= 100 ? record.docHash : null,
    model: safeText(record.model, 200, ''),
    providerLabel: safeText(record.providerLabel, 120, ''),
    promptVersion: Number.isInteger(record.promptVersion) ? record.promptVersion : 1,
    status: ['partial', 'complete'].includes(record.status) ? record.status : 'partial',
    paras,
    failed: [...new Set((Array.isArray(record.failed) ? record.failed : [])
      .filter((id) => typeof id === 'string' && id.length <= 80))].slice(0, MAX_TRANSLATION_PARAS),
    createdAt: record.createdAt ?? nowIso(), updatedAt: record.updatedAt ?? nowIso(),
  };
}

function sanitizeSuggestItem(value, index) {
  if (!value || typeof value !== 'object') return null;
  const category = SUGGEST_CATEGORIES.includes(value.category) ? value.category : null;
  const original = safeText(value.original, MAX_SUGGEST_ORIGINAL, '');
  const suggestion = safeText(value.suggestion, MAX_SUGGEST_SUGGESTION, '');
  const reason = safeText(value.reason, MAX_SUGGEST_REASON, '');
  if (!category || !original.trim() || !suggestion.trim() || original === suggestion) return null;
  return {
    id: value.id && typeof value.id === 'string' && value.id.length <= 40 ? value.id : `si_${index}`,
    category, original, suggestion, reason,
    status: ['pending', 'accepted', 'ignored'].includes(value.status) ? value.status : 'pending',
    ambiguous: value.ambiguous === true ? true : undefined,
  };
}

function sanitizeSuggests(record) {
  if (!record || typeof record !== 'object' || !ID_PATTERN.test(String(record.docId))) return null;
  const items = [];
  const seen = new Set();
  for (const [index, value] of (Array.isArray(record.items) ? record.items : []).slice(0, MAX_SUGGEST_ITEMS).entries()) {
    const item = sanitizeSuggestItem(value, index);
    if (!item) continue;
    const key = `${item.category}|${item.original}|${item.suggestion}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }
  return {
    docId: String(record.docId),
    docHash: typeof record.docHash === 'string' && record.docHash.length <= 100 ? record.docHash : null,
    model: safeText(record.model, 200, ''),
    createdAt: record.createdAt ?? nowIso(),
    // preApplyText：批量采用前的正文快照，仅供撤销，不属于正文本身。
    preApplyText: typeof record.preApplyText === 'string' ? record.preApplyText.slice(0, MAX_TEXT_CHARS) : null,
    items,
  };
}

// TXT/Markdown 文件导入：按 BOM 识别 UTF-8/16，其余先按 UTF-8 严格解码，
// 失败再回退 GB18030（中文 Windows 记事本常见编码）。
function decodeTextFile(buffer) {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { encoding: 'utf-16le', text: new TextDecoder('utf-16le').decode(buffer.subarray(2)) };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return { encoding: 'utf-16be', text: new TextDecoder('utf-16be').decode(buffer.subarray(2)) };
  }
  const withBom = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf;
  const body = withBom ? buffer.subarray(3) : buffer;
  try {
    return { encoding: 'utf-8', text: new TextDecoder('utf-8', { fatal: true }).decode(body) };
  } catch {
    return { encoding: 'gb18030', text: new TextDecoder('gb18030').decode(body) };
  }
}

function countOccurrences(haystack, needle) {
  if (typeof needle !== 'string' || !needle) return 0;
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count++;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}

// 正文变更后的收藏重定位：优先“词句原文在新正文唯一出现”，其次“原句唯一且词句在句中唯一”；
// 都不唯一时保留卡片与原句并标记 stale，由界面提示“原文已修改，需重新定位”。
function relocateItems(items, newText) {
  let relocated = 0;
  for (const item of items) {
    delete item.context.stale;
    if (countOccurrences(newText, item.text) === 1) {
      const start = newText.indexOf(item.text);
      item.context.start = start;
      item.context.end = start + item.text.length;
      relocated++;
      continue;
    }
    const sentence = item.context.sentence;
    if (sentence && countOccurrences(newText, sentence) === 1) {
      const sentenceStart = newText.indexOf(sentence);
      const relative = sentence.indexOf(item.text);
      if (relative !== -1 && countOccurrences(sentence, item.text) === 1) {
        item.context.start = sentenceStart + relative;
        item.context.end = sentenceStart + relative + item.text.length;
        relocated++;
        continue;
      }
    }
    item.context.stale = true;
  }
  return relocated;
}

function createEnglishStore({ dataDir, moduleIds = [], now = () => new Date(), seedArticles = [] }) {
  const directory = path.resolve(dataDir);
  const storeFile = path.join(directory, 'english.json');
  const cacheFile = path.join(directory, 'english-cache.json');
  const nowIso = () => now().toISOString();
  const today = () => localToday(now());
  // 串行化所有写操作，避免并发快照互相覆盖。
  let queue = Promise.resolve();
  const enqueue = (operation) => {
    const run = () => operation();
    queue = queue.then(run, run);
    return queue;
  };

  // v1 → v2 迁移：补 kind / 原始录入 / 内容版本 / 空的译文与建议容器。
  // 迁移前把当前文件原样备份到数据目录；写 v2 失败时原文件仍完整。
  function migrateV1Store(raw) {
    const articles = raw.articles.map((entry) => ({
      ...entry,
      kind: entry.kind === 'excerpt' ? 'excerpt' : 'article',
      origText: typeof entry.origText === 'string' && entry.origText !== entry.text ? entry.origText : null,
      contentHash: contentHashOf(entry.text),
      author: safeText(entry.author, MAX_AUTHOR_CHARS, ''),
      source: safeText(entry.source, MAX_SOURCE_CHARS, ''),
      link: safeText(entry.link, MAX_LINK_CHARS, ''),
      sourceRef: sanitizeSourceRef(entry.sourceRef),
    }));
    const items = raw.items.map((entry) => ({
      ...entry,
      context: { ...entry.context, articleHash: entry.context?.articleHash ?? null },
    }));
    for (const item of items) delete item.context.stale;
    const backup = path.join(directory, `english.pre-v2-${nowIso().replace(/[:.]/g, '-')}.json`);
    fs.copyFileSync(storeFile, backup);
    return {
      format: STORE_FORMAT, version: SCHEMA_VERSION, savedAt: nowIso(),
      articles, items, reviewedLog: raw.reviewedLog ?? {}, translations: [], suggests: [],
    };
  }

  function readStore() {
    fs.mkdirSync(directory, { recursive: true });
    if (!fs.existsSync(storeFile)) {
      // 全新数据目录：播种内置示例文章（固定 ID；用户彻底删除后文件已存在，不会复活）。
      const articles = seedArticles.map((seed) => ({
        id: ID_PATTERN.test(String(seed.id)) ? String(seed.id) : newId('a'),
        kind: 'article',
        title: safeText(seed.title, MAX_TITLE_CHARS, '') || '示例文章',
        text: safeText(seed.text, MAX_TEXT_CHARS),
        origText: null,
        contentHash: null,
        author: '', source: '', link: '', sourceRef: null,
        tags: sanitizeTags(seed.tags),
        charCount: 0,
        progress: { offset: 0, updatedAt: null },
        createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
      }));
      for (const article of articles) {
        article.contentHash = contentHashOf(article.text);
        article.charCount = article.text.length;
      }
      const store = { format: STORE_FORMAT, version: SCHEMA_VERSION, savedAt: nowIso(),
        articles, items: [], reviewedLog: {}, translations: [], suggests: [] };
      writeStore(store);
      return store;
    }
    if (fs.lstatSync(storeFile).isSymbolicLink()) throw new Error('英语模块数据文件不能是链接');
    const raw = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
    if (raw.format !== STORE_FORMAT || !Array.isArray(raw.articles) || !Array.isArray(raw.items)) {
      throw new Error('英语模块数据文件格式无效');
    }
    if (!Number.isInteger(raw.version) || raw.version > SCHEMA_VERSION) {
      throw new Error(`英语模块数据版本（v${raw.version ?? '?'}）高于当前程序支持，请升级工作台`);
    }
    if (raw.version < SCHEMA_VERSION) {
      const migrated = migrateV1Store(raw);
      writeStore(migrated);
      return migrated;
    }
    return raw;
  }

  function writeStore(store) {
    fs.mkdirSync(directory, { recursive: true });
    const payload = { ...store, format: STORE_FORMAT, version: SCHEMA_VERSION, savedAt: nowIso() };
    const temp = `${storeFile}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(payload, null, 1)}\n`, 'utf8');
    fs.renameSync(temp, storeFile);
  }

  // —— 词义 / 本句义缓存（独立文件；损坏时允许重建，不影响主库）——
  function readCache() {
    try {
      if (!fs.existsSync(cacheFile)) return { format: CACHE_FORMAT, version: CACHE_VERSION, words: {}, senses: {} };
      if (fs.lstatSync(cacheFile).isSymbolicLink()) throw new Error('链接');
      const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (raw.format !== CACHE_FORMAT || typeof raw.words !== 'object' || typeof raw.senses !== 'object') throw new Error('格式');
      return raw;
    } catch {
      return { format: CACHE_FORMAT, version: CACHE_VERSION, words: {}, senses: {} };
    }
  }

  function writeCache(cache) {
    const trimmed = { format: CACHE_FORMAT, version: CACHE_VERSION, words: trimCacheMap(cache.words), senses: trimCacheMap(cache.senses) };
    const temp = `${cacheFile}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(trimmed), 'utf8');
    fs.renameSync(temp, cacheFile);
  }

  // 缓存条目按 updatedAt 淘汰最旧的，保持上限。
  function trimCacheMap(map) {
    const entries = Object.entries(map ?? {});
    if (entries.length <= MAX_CACHE_ENTRIES) return Object.fromEntries(entries);
    entries.sort((a, b) => String(a[1].updatedAt ?? '').localeCompare(String(b[1].updatedAt ?? '')));
    return Object.fromEntries(entries.slice(entries.length - MAX_CACHE_ENTRIES));
  }

  function sanitizeWordEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    if (entry.status === 'failed') {
      return { status: 'failed', failedAt: Number.isFinite(entry.failedAt) ? entry.failedAt : Date.now() };
    }
    const senses = (Array.isArray(entry.senses) ? entry.senses : []).slice(0, 4)
      .map((row) => Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'string'
        ? [row[0].slice(0, 20), row[1].slice(0, 500)] : null).filter(Boolean);
    if (!senses.length && entry.notFound !== true) return null;
    return {
      status: 'ok',
      ...(entry.notFound === true ? { notFound: true } : { senses }),
      base: safeText(entry.base, 100, ''),
      source: entry.source === 'model' ? 'model' : 'dict',
      model: safeText(entry.model, 200, ''),
      updatedAt: entry.updatedAt ?? nowIso(),
    };
  }

  function lookupWordEntry(word) {
    const key = String(word ?? '').trim().toLowerCase();
    if (!key || key.length > 100) return null;
    return readCache().words[key] ?? null;
  }

  function saveWordEntry(word, entry) {
    return enqueue(() => {
      const key = String(word ?? '').trim().toLowerCase();
      if (!key || key.length > 100) throw new Error('词目无效');
      const clean = sanitizeWordEntry(entry);
      if (!clean) throw new Error('词义缓存内容无效');
      const cache = readCache();
      cache.words[key] = clean;
      writeCache(cache);
      return clean;
    });
  }

  function senseKey(word, sentence) {
    return `${String(word ?? '').trim().toLowerCase()}|${contentHashOf(sentence)}`;
  }

  function lookupSense(word, sentence) {
    if (typeof sentence !== 'string' || !sentence.trim() || sentence.length > 1500) return null;
    return readCache().senses[senseKey(word, sentence)] ?? null;
  }

  function saveSense(word, sentence, entry) {
    return enqueue(() => {
      if (typeof sentence !== 'string' || !sentence.trim() || sentence.length > 1500) throw new Error('句子上下文无效');
      const meaning = safeText(entry?.meaning, MAX_MEANING_CHARS, '');
      if (!meaning.trim()) throw new Error('本句义内容无效');
      const cache = readCache();
      cache.senses[senseKey(word, sentence)] = { meaning, model: safeText(entry.model, 200, ''), updatedAt: nowIso() };
      writeCache(cache);
      return cache.senses[senseKey(word, sentence)];
    });
  }

  function publicStore(store) {
    const log = { ...store.reviewedLog };
    // 只保留最近 LOG_KEEP_DAYS 天的每日计数，防止无限增长。
    const keys = Object.keys(log).filter((key) => DATE_PATTERN.test(key)).sort().slice(-LOG_KEEP_DAYS);
    return {
      version: store.version, savedAt: store.savedAt,
      articles: store.articles.map(sanitizeStoredArticle),
      items: store.items.map(sanitizeStoredItem),
      translations: (store.translations ?? []).map(sanitizeTranslation).filter(Boolean),
      suggests: (store.suggests ?? []).map(sanitizeSuggests).filter(Boolean),
      reviewedLog: Object.fromEntries(keys.map((key) => [key, log[key]])),
      today: today(),
    };
  }

  function findArticle(store, id) {
    const article = store.articles.find((item) => item.id === id);
    if (!article) throw new Error('文章不存在');
    return article;
  }

  function saveArticle(input) {
    return enqueue(() => {
      if (!input || typeof input !== 'object') throw new Error('文章内容无效');
      const store = readStore();
      if (!store.articles.some((item) => item.id === input.id) && store.articles.length >= MAX_ARTICLES) {
        throw new Error('文章数量已达上限（2000 篇）');
      }
      const existing = input.id ? store.articles.find((item) => item.id === input.id) : null;
      if (input.id !== undefined && !ID_PATTERN.test(String(input.id))) throw new Error('文章编号无效');
      const kind = input.kind === 'excerpt' ? 'excerpt' : 'article';
      const text = safeText(input.text, MAX_TEXT_CHARS);
      if (!text.trim()) throw new Error(kind === 'excerpt' ? '摘录正文不能为空' : '文章正文不能为空');
      const title = safeText(input.title, MAX_TITLE_CHARS, '') ||
        (kind === 'excerpt' ? text.replace(/\n/g, ' ').slice(0, 60) : text.split(/\n/)[0].slice(0, 60)) || '未命名内容';
      const origText = typeof input.origText === 'string' && input.origText !== text
        ? safeText(input.origText, MAX_TEXT_CHARS) : null;
      const article = existing ?? {
        id: input.id ? String(input.id) : newId('a'),
        createdAt: nowIso(),
        progress: { offset: 0, updatedAt: null },
      };
      const textChanged = existing ? existing.text !== text : false;
      Object.assign(article, {
        kind, title, text, origText,
        contentHash: contentHashOf(text),
        author: safeText(input.author, MAX_AUTHOR_CHARS, ''),
        source: safeText(input.source, MAX_SOURCE_CHARS, ''),
        link: safeText(input.link, MAX_LINK_CHARS, ''),
        sourceRef: kind === 'excerpt' ? sanitizeSourceRef(input.sourceRef) : null,
        charCount: text.length, tags: sanitizeTags(input.tags), updatedAt: nowIso(),
      });
      if (!existing) store.articles.push(article);
      // 正文变更：为本文收藏的词句谨慎重定位，无法唯一定位的标记失效，不丢卡片。
      let relocated = 0;
      let staled = 0;
      if (textChanged) {
        const related = store.items.filter((item) => item.context.articleId === article.id && !item.deletedAt);
        relocated = relocateItems(related, text);
        staled = related.filter((item) => item.context.stale).length;
        for (const item of related) item.context.articleHash = article.contentHash;
      }
      writeStore(store);
      return { ...sanitizeStoredArticle(article), relocated, staled };
    });
  }

  function saveProgress(input) {
    return enqueue(() => {
      if (!input || !ID_PATTERN.test(String(input.id))) throw new Error('文章编号无效');
      const offset = Number(input.offset);
      if (!Number.isFinite(offset) || offset < 0 || offset > 1) throw new Error('阅读进度无效');
      const store = readStore();
      const article = findArticle(store, input.id);
      article.progress = { offset: Math.round(offset * 10000) / 10000, updatedAt: nowIso() };
      writeStore(store);
      return { id: article.id, progress: { ...article.progress } };
    });
  }

  // 软删除。withItems 时把本文全部未删除词句一并移入回收站，由界面明确征询。
  function deleteArticle(id, options = {}) {
    return enqueue(() => {
      const store = readStore();
      const article = findArticle(store, id);
      const at = nowIso();
      article.deletedAt = at;
      let items = 0;
      if (options.withItems) {
        for (const item of store.items) {
          if (item.context.articleId === id && !item.deletedAt) {
            item.deletedAt = at;
            item.deletedWithArticleAt = at;
            items++;
          }
        }
      }
      writeStore(store);
      return { article: sanitizeStoredArticle(article), items };
    });
  }

  function restoreEntry(kind, id) {
    return enqueue(() => {
      const store = readStore();
      const list = kind === 'article' ? store.articles : kind === 'item' ? store.items : null;
      if (!list) throw new Error('未知的回收站类型');
      const entry = list.find((item) => item.id === id);
      if (!entry) throw new Error('条目不存在');
      // 只有可靠记录为本次级联删除的词卡才自动恢复；旧无标记卡片可单独恢复。
      const removedAt = entry.deletedAt;
      entry.deletedAt = null;
      delete entry.deletedWithArticleAt;
      let items = 0;
      if (kind === 'article' && removedAt) {
        for (const item of store.items) {
          if (item.context.articleId === id && item.deletedAt === removedAt && item.deletedWithArticleAt === removedAt) {
            item.deletedAt = null;
            delete item.deletedWithArticleAt;
            items++;
          }
        }
      }
      writeStore(store);
      return kind === 'article'
        ? { ...sanitizeStoredArticle(entry), items }
        : sanitizeStoredItem(entry);
    });
  }

  // 彻底删除：文章连同其词句、译文与建议一起从磁盘移除（词句不再有可靠出处，保留反而误导）。
  function purgeEntry(kind, id) {
    return enqueue(() => {
      const store = readStore();
      if (kind === 'article') {
        const article = findArticle(store, id);
        if (!article.deletedAt) throw new Error('请先把文章移入回收站');
        store.articles = store.articles.filter((item) => item !== article);
        const before = store.items.length;
        store.items = store.items.filter((item) => item.context.articleId !== id);
        store.translations = (store.translations ?? []).filter((record) => record.docId !== id);
        store.suggests = (store.suggests ?? []).filter((record) => record.docId !== id);
        // 其他摘录对本文的来源引用保留（摘录自身仍可读），只提示原文已删除。
        writeStore(store);
        return { purged: 1, items: before - store.items.length };
      }
      if (kind === 'item') {
        const item = store.items.find((entry) => entry.id === id);
        if (!item) throw new Error('词句不存在');
        if (!item.deletedAt) throw new Error('请先把词句移入回收站');
        store.items = store.items.filter((entry) => entry !== item);
        writeStore(store);
        return { purged: 1, items: 1 };
      }
      if (kind === 'all') {
        const articles = store.articles.filter((item) => item.deletedAt);
        const items = store.items.filter((item) => item.deletedAt);
        const removedIds = new Set(articles.map((item) => item.id));
        store.articles = store.articles.filter((item) => !removedIds.has(item.id));
        store.items = store.items.filter((item) =>
          !items.includes(item) && !(item.context.articleId && removedIds.has(item.context.articleId)));
        store.translations = (store.translations ?? []).filter((record) => !removedIds.has(record.docId));
        store.suggests = (store.suggests ?? []).filter((record) => !removedIds.has(record.docId));
        writeStore(store);
        return { purged: articles.length, items: items.length };
      }
      throw new Error('未知的回收站类型');
    });
  }

  function saveItem(input) {
    return enqueue(() => {
      if (!input || typeof input !== 'object') throw new Error('词句内容无效');
      const store = readStore();
      const text = safeText(input.text, MAX_ITEM_TEXT);
      if (!text.trim()) throw new Error('收藏的词句不能为空');
      const existing = input.id ? store.items.find((item) => item.id === input.id) : null;
      if (input.id !== undefined && !existing && !ID_PATTERN.test(String(input.id))) throw new Error('词句编号无效');
      const articleId = input.context?.articleId ? String(input.context.articleId)
        : existing ? existing.context.articleId : null;
      if (!articleId || !ID_PATTERN.test(articleId)) throw new Error('词句必须关联一篇来源文章');
      const article = findArticle(store, articleId);
      if (article.deletedAt) throw new Error('来源文章已在回收站，请先恢复再收藏');
      // 去重：同一文章里同样文字（忽略大小写与空白差异）默认拒绝，force 表示用户确认仍要收藏。
      // 编辑时文本没有变化就跳过去重提示，避免“只改释义”被另一条同文词句挡住。
      const normalized = normalizeForDuplicate(text);
      const textUnchanged = existing && normalizeForDuplicate(existing.text) === normalized;
      const duplicate = !textUnchanged && store.items.find((item) =>
        !item.deletedAt && item.id !== existing?.id && item.context.articleId === articleId &&
        normalizeForDuplicate(item.text) === normalized);
      if (duplicate && !input.force) {
        return { duplicate: true, existing: sanitizeStoredItem(duplicate) };
      }
      const start = Math.max(0, Math.min(Number(input.context?.start) || 0, article.charCount));
      const end = Math.max(start, Math.min(Number(input.context?.end) || start, article.charCount));
      const sentence = safeText(input.context?.sentence, MAX_SENTENCE_CHARS, '') ||
        article.text.slice(start, end).slice(0, MAX_SENTENCE_CHARS);
      if (store.items.length >= MAX_ITEMS && !existing) throw new Error('词句数量已达上限（20000 条）');
      const item = existing ?? {
        id: input.id ? String(input.id) : newId('w'),
        createdAt: nowIso(),
        review: { box: 0, due: today(), lastResult: null, lastReviewedAt: null, lastReviewedOn: null },
      };
      const locationEdited = existing && (existing.text !== text || existing.context.articleId !== articleId ||
        input.context?.start !== undefined || input.context?.end !== undefined);
      if (existing) {
        // 编辑允许修正语境，但来源文章保持不变（跨文章移动没有场景，删除重建更清晰）。
        item.context = {
          ...item.context,
          articleId,
          start: input.context?.start !== undefined ? start : item.context.start,
          end: input.context?.end !== undefined ? end : item.context.end,
          sentence: input.context?.sentence !== undefined ? sentence : item.context.sentence,
        };
      } else {
        item.context = { articleId, start, end, sentence };
      }
      // 普通释义编辑保留定位有效性；只有实际校验过的新位置才能清除失效标记。
      if (!existing || locationEdited) {
        item.context.articleHash = article.contentHash ?? null;
        if (locationEdited && article.text.slice(item.context.start, item.context.end) !== text) {
          item.context.stale = true;
        } else {
          delete item.context.stale;
        }
      }
      Object.assign(item, {
        text, meaning: safeText(input.meaning, MAX_MEANING_CHARS),
        translation: safeText(input.translation, MAX_MEANING_CHARS),
        note: safeText(input.note, MAX_MEANING_CHARS),
        tags: sanitizeTags(input.tags), updatedAt: nowIso(),
      });
      if (!existing) store.items.push(item);
      writeStore(store);
      return sanitizeStoredItem(item);
    });
  }

  function deleteItem(id) {
    return enqueue(() => {
      const store = readStore();
      const item = store.items.find((entry) => entry.id === id);
      if (!item) throw new Error('词句不存在');
      item.deletedAt = nowIso();
      // 独立删除是新的用户决定，不再归属于之前的文章级联删除。
      delete item.deletedWithArticleAt;
      writeStore(store);
      return sanitizeStoredItem(item);
    });
  }

  // 复习反馈：2 秒内的重复反馈按幂等处理（返回当前状态，不推进调度）。
  function grade(input) {
    return enqueue(() => {
      const store = readStore();
      const item = store.items.find((entry) => entry.id === input?.id);
      if (!item || item.deletedAt) throw new Error('词句不存在或已删除');
      const at = nowIso();
      const lastMs = item.review.lastReviewedAt ? Date.parse(item.review.lastReviewedAt) : NaN;
      const repeated = Number.isFinite(lastMs) &&
        (lastMs > Date.parse(at) || Date.parse(at) - lastMs < GRADE_DEBOUNCE_MS);
      if (repeated) return { repeated: true, review: { ...item.review } };
      item.review = scheduleReview(item.review, input.grade, today(), at);
      const day = today();
      store.reviewedLog = store.reviewedLog ?? {};
      store.reviewedLog[day] = (store.reviewedLog[day] ?? 0) + 1;
      const keys = Object.keys(store.reviewedLog).sort();
      while (keys.length > LOG_KEEP_DAYS) delete store.reviewedLog[keys.shift()];
      writeStore(store);
      return { repeated: false, review: { ...item.review } };
    });
  }

  // —— 译文与检查建议 ——
  function getTranslation(docId, targetLang) {
    const store = readStore();
    const record = (store.translations ?? []).find((entry) => entry.docId === docId && entry.targetLang === targetLang);
    return record ? sanitizeTranslation(record) : null;
  }

  function saveTranslation(input) {
    return enqueue(() => {
      const record = sanitizeTranslation(input);
      if (!record) throw new Error('译文记录无效');
      const store = readStore();
      findArticle(store, record.docId);
      const list = store.translations ?? (store.translations = []);
      const index = list.findIndex((entry) => entry.docId === record.docId && entry.targetLang === record.targetLang);
      if (index >= 0) list[index] = record; else list.push(record);
      writeStore(store);
      return sanitizeTranslation(record);
    });
  }

  function getSuggests(docId) {
    const store = readStore();
    const record = (store.suggests ?? []).find((entry) => entry.docId === docId);
    return record ? sanitizeSuggests(record) : null;
  }

  function saveSuggests(input) {
    return enqueue(() => {
      const store = readStore();
      const article = findArticle(store, input?.docId);
      const record = sanitizeSuggests({ ...input, docHash: input?.docHash ?? article.contentHash });
      if (!record) throw new Error('检查建议内容无效');
      const list = store.suggests ?? (store.suggests = []);
      const index = list.findIndex((entry) => entry.docId === record.docId);
      if (index >= 0) list[index] = record; else list.push(record);
      writeStore(store);
      return sanitizeSuggests(record);
    });
  }

  function setSuggestStatuses(docId, statuses) {
    return enqueue(() => {
      const store = readStore();
      const record = (store.suggests ?? []).find((entry) => entry.docId === docId);
      if (!record) throw new Error('本文暂无检查建议');
      if (!statuses || typeof statuses !== 'object') throw new Error('建议状态无效');
      for (const item of record.items) {
        const next = statuses[item.id];
        if (['pending', 'accepted', 'ignored'].includes(next)) item.status = next;
      }
      writeStore(store);
      return sanitizeSuggests(record);
    });
  }

  function setSuggestPreApply(docId, preApplyText, acceptedIds) {
    return enqueue(() => {
      const store = readStore();
      const record = (store.suggests ?? []).find((entry) => entry.docId === docId);
      if (!record) throw new Error('本文暂无检查建议');
      record.preApplyText = typeof preApplyText === 'string' ? preApplyText.slice(0, MAX_TEXT_CHARS) : null;
      const accepted = new Set(Array.isArray(acceptedIds) ? acceptedIds : []);
      for (const item of record.items) if (accepted.has(item.id)) item.status = 'accepted';
      writeStore(store);
      return sanitizeSuggests(record);
    });
  }

  function buildExport({ includeCache = false } = {}) {
    const store = readStore();
    const bundle = {
      format: EXPORT_FORMAT, version: SCHEMA_VERSION, exportedAt: nowIso(),
      articles: store.articles.map(sanitizeStoredArticle),
      items: store.items.map(sanitizeStoredItem),
      translations: (store.translations ?? []).map(sanitizeTranslation).filter(Boolean),
      suggests: (store.suggests ?? []).map(sanitizeSuggests).filter(Boolean),
    };
    if (includeCache) {
      const cache = readCache();
      bundle.wordCache = cache.words;
      bundle.senseCache = cache.senses;
    }
    return bundle;
  }

  // 导入只做校验和整理，真正落盘必须再走 applyImport（用户确认之后）。
  function parseImport(raw) {
    if (!raw || typeof raw !== 'object' || raw.format !== EXPORT_FORMAT ||
      !Array.isArray(raw.articles) || !Array.isArray(raw.items)) {
      throw new Error('不是有效的英语模块导出文件');
    }
    if (raw.version > SCHEMA_VERSION) throw new Error(`导出文件版本（v${raw.version}）高于当前程序支持`);
    const store = readStore();
    const existingArticleIds = new Set(store.articles.map((article) => article.id));
    const existingItemIds = new Set(store.items.map((item) => item.id));
    const articleIdMap = new Map();
    let articleConflicts = 0;
    let itemConflicts = 0;
    const articles = raw.articles.slice(0, MAX_ARTICLES).map((entry) => {
      if (!entry || typeof entry !== 'object' || typeof entry.text !== 'string' || !entry.text.trim()) {
        throw new Error('导出文件包含无效文章');
      }
      const id = ID_PATTERN.test(String(entry.id)) ? String(entry.id) : newId('a');
      const finalId = existingArticleIds.has(id) ? (articleConflicts++, newId('a')) : id;
      articleIdMap.set(id, finalId);
      const createdAt = ISO_PATTERN.test(entry.createdAt) ? entry.createdAt : nowIso();
      const text = safeText(entry.text, MAX_TEXT_CHARS);
      // v1 导出（无 kind）按文章导入；v2 导出保留摘录类型与出处。
      return {
        id: finalId,
        kind: entry.kind === 'excerpt' ? 'excerpt' : 'article',
        title: safeText(entry.title, MAX_TITLE_CHARS, '') || '未命名文章',
        text,
        origText: typeof entry.origText === 'string' && entry.origText !== text ? safeText(entry.origText, MAX_TEXT_CHARS) : null,
        contentHash: contentHashOf(text),
        author: safeText(entry.author, MAX_AUTHOR_CHARS, ''),
        source: safeText(entry.source, MAX_SOURCE_CHARS, ''),
        link: safeText(entry.link, MAX_LINK_CHARS, ''),
        sourceRef: sanitizeSourceRef(entry.sourceRef),
        tags: sanitizeTags(entry.tags),
        charCount: 0,
        progress: {
          offset: Math.max(0, Math.min(Number(entry.progress?.offset) || 0, 1)),
          updatedAt: null,
        },
        createdAt, updatedAt: ISO_PATTERN.test(entry.updatedAt) ? entry.updatedAt : createdAt,
        deletedAt: null,
      };
    });
    // 摘录可能先于来源文章出现，等完整编号映射建立后再重定向出处。
    for (const article of articles) {
      if (article.sourceRef) {
        article.sourceRef.articleId = articleIdMap.get(article.sourceRef.articleId) ?? article.sourceRef.articleId;
      }
    }
    const items = raw.items.slice(0, MAX_ITEMS).map((entry) => {
      if (!entry || typeof entry !== 'object' || typeof entry.text !== 'string' || !entry.text.trim()) {
        throw new Error('导出文件包含无效词句');
      }
      const id = ID_PATTERN.test(String(entry.id)) ? String(entry.id) : newId('w');
      const finalId = existingItemIds.has(id) ? (itemConflicts++, newId('w')) : id;
      const context = entry.context && typeof entry.context === 'object' ? entry.context : {};
      const review = entry.review && typeof entry.review === 'object' ? entry.review : {};
      const createdAt = ISO_PATTERN.test(entry.createdAt) ? entry.createdAt : nowIso();
      return {
        id: finalId,
        text: safeText(entry.text, MAX_ITEM_TEXT),
        meaning: safeText(entry.meaning, MAX_MEANING_CHARS),
        translation: safeText(entry.translation, MAX_MEANING_CHARS),
        note: safeText(entry.note, MAX_MEANING_CHARS),
        tags: sanitizeTags(entry.tags),
        // 来源文章重映射到导入后的实际编号；不在本次导出里的引用原样保留，界面会提示“原文不存在”。
        context: {
          articleId: articleIdMap.get(context.articleId) ?? (ID_PATTERN.test(String(context.articleId)) ? String(context.articleId) : null),
          start: Math.max(0, Number(context.start) || 0),
          end: Math.max(0, Number(context.end) || 0),
          sentence: safeText(context.sentence, MAX_SENTENCE_CHARS),
          articleHash: typeof context.articleHash === 'string' && context.articleHash.length <= 100 ? context.articleHash : null,
          stale: context.stale === true ? true : undefined,
        },
        review: {
          box: Math.min(Math.max(Number(review.box) || 0, 0), BOX_INTERVALS.length - 1),
          due: DATE_PATTERN.test(String(review.due)) ? String(review.due) : today(),
          lastResult: GRADES.includes(review.lastResult) ? review.lastResult : null,
          lastReviewedAt: ISO_PATTERN.test(review.lastReviewedAt) ? review.lastReviewedAt : null,
          lastReviewedOn: DATE_PATTERN.test(String(review.lastReviewedOn)) ? String(review.lastReviewedOn) : null,
        },
        createdAt, updatedAt: ISO_PATTERN.test(entry.updatedAt) ? entry.updatedAt : createdAt,
        deletedAt: null,
      };
    });
    // 译文与建议：文档编号跟着文章冲突映射走；指向不存在文档的记录丢弃。
    const localArticleIds = new Set([...existingArticleIds, ...articleIdMap.values()]);
    const translations = (Array.isArray(raw.translations) ? raw.translations : [])
      .map(sanitizeTranslation).filter(Boolean)
      .map((record) => ({ ...record, docId: articleIdMap.get(record.docId) ?? record.docId }))
      .filter((record) => localArticleIds.has(record.docId));
    const suggests = (Array.isArray(raw.suggests) ? raw.suggests : [])
      .map(sanitizeSuggests).filter(Boolean)
      .map((record) => ({ ...record, docId: articleIdMap.get(record.docId) ?? record.docId }))
      .filter((record) => localArticleIds.has(record.docId));
    // 正文重复提醒：与库中未删除的同类型记录按归一化正文比对，只提示不拦截，
    // 确认导入仍按原规则全部新增；同标题不同正文不算重复。
    const liveTextKeys = new Set();
    for (const article of store.articles) {
      if (article.deletedAt) continue;
      liveTextKeys.add((article.kind === 'excerpt' ? 'excerpt' : 'article') + '|' +
        contentHashOf(normalizeArticleText(article.text)));
    }
    const duplicateTitles = [];
    let duplicates = 0;
    for (const article of articles) {
      if (!liveTextKeys.has(article.kind + '|' + contentHashOf(normalizeArticleText(article.text)))) continue;
      duplicates += 1;
      if (duplicateTitles.length < 50 && !duplicateTitles.includes(article.title)) duplicateTitles.push(article.title);
    }
    return {
      bundle: {
        format: EXPORT_FORMAT, version: SCHEMA_VERSION,
        exportedAt: safeText(raw.exportedAt, 40, nowIso()),
        articles, items, translations, suggests,
      },
      preview: {
        articles: articles.length,
        items: items.length,
        translations: translations.length,
        articleConflicts,
        itemConflicts,
        duplicates,
        duplicateTitles,
        orphanItems: items.filter((entry) => !entry.context.articleId ||
          !articles.some((article) => article.id === entry.context.articleId)).length,
        titles: articles.map((article) => article.title).slice(0, 50),
      },
    };
  }

  function applyImport(bundle) {
    return enqueue(() => {
      if (!bundle || bundle.format !== EXPORT_FORMAT || !Array.isArray(bundle.articles) ||
        !Array.isArray(bundle.items)) throw new Error('导入内容无效或已过期');
      const store = readStore();
      if (store.articles.length + bundle.articles.length > MAX_ARTICLES) throw new Error('导入后超过文章上限');
      if (store.items.length + bundle.items.length > MAX_ITEMS) throw new Error('导入后超过词句上限');
      const existingIds = new Set(store.articles.map((article) => article.id));
      const existingItemIds = new Set(store.items.map((item) => item.id));
      const articleIdMap = new Map();
      const reserveId = (used, candidate, prefix) => {
        let id = candidate;
        while (used.has(id)) id = newId(prefix);
        used.add(id);
        return id;
      };
      // 预览之后仍可能有新写入，确认时必须基于最新库重新分配冲突编号。
      const articles = bundle.articles.map((article) => {
        if (articleIdMap.has(article.id)) throw new Error('导入包含重复文章编号，请检查导出文件');
        const id = reserveId(existingIds, article.id, 'a');
        articleIdMap.set(article.id, id);
        return { ...article, id, charCount: article.text.length, tags: [...article.tags],
          sourceRef: article.sourceRef ? { ...article.sourceRef } : null };
      });
      for (const article of articles) {
        if (article.sourceRef) {
          article.sourceRef.articleId = articleIdMap.get(article.sourceRef.articleId) ?? article.sourceRef.articleId;
        }
        store.articles.push(article);
      }
      for (const item of bundle.items) {
        // 只修改落盘副本，保留预览包供写入失败后的明确重试。
        const context = { ...item.context };
        context.articleId = articleIdMap.get(context.articleId) ?? context.articleId;
        if (context.articleId && !existingIds.has(context.articleId)) context.articleId = null;
        store.items.push({ ...item, id: reserveId(existingItemIds, item.id, 'w'),
          tags: [...item.tags], context, review: { ...item.review } });
      }
      store.translations = store.translations ?? [];
      for (const sourceRecord of bundle.translations ?? []) {
        const record = { ...sourceRecord, docId: articleIdMap.get(sourceRecord.docId) ?? sourceRecord.docId };
        if (existingIds.has(record.docId) &&
          !store.translations.some((entry) => entry.docId === record.docId && entry.targetLang === record.targetLang)) {
          store.translations.push(record);
        }
      }
      store.suggests = store.suggests ?? [];
      for (const sourceRecord of bundle.suggests ?? []) {
        const record = { ...sourceRecord, docId: articleIdMap.get(sourceRecord.docId) ?? sourceRecord.docId };
        if (existingIds.has(record.docId) && !store.suggests.some((entry) => entry.docId === record.docId)) {
          store.suggests.push(record);
        }
      }
      writeStore(store);
      return { articles: bundle.articles.length, items: bundle.items.length, translations: (bundle.translations ?? []).length };
    });
  }

  function learningProjection(query = '', limit = 20) {
    // 工作台只读索引：绕开 list()/readStore()，避免缺库播种或旧版迁移写盘。
    const maxFileBytes = 64 * 1024 * 1024;
    if (typeof query !== 'string' || query.length > 100 || !Number.isInteger(limit) || limit < 0 || limit > 20) throw new Error('英语搜索边界参数无效');
    let stat;
    try { stat = fs.lstatSync(storeFile); }
    catch (error) { if (error.code === 'ENOENT') return { articles: [], dueCount: 0, recentArticle: null }; throw error; }
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('英语模块数据文件不能是链接或非普通文件');
    if (stat.size > maxFileBytes) throw new Error('英语只读索引超过 64 MiB 字节上限');
    let raw;
    let descriptor;
    try {
      descriptor = fs.openSync(storeFile, 'r');
      stat = fs.fstatSync(descriptor);
      if (!stat.isFile() || stat.size > maxFileBytes) throw new Error('英语只读索引超过 64 MiB 字节上限或不是普通文件');
      // 最多读取检查时文件大小再加一个字节，读取期间增长的文件拒绝解析。
      const bytes = Buffer.alloc(stat.size + 1);
      let size = 0;
      while (size < bytes.length) {
        const count = fs.readSync(descriptor, bytes, size, bytes.length - size, null);
        if (!count) break;
        size += count;
      }
      if (size > stat.size) throw new Error('英语索引文件读取期间发生变化，请重试');
      raw = JSON.parse(bytes.subarray(0, size).toString('utf8'));
    } catch (error) { throw new Error(`英语模块只读索引读取失败：${error.message}`); }
    finally { if (descriptor !== undefined) fs.closeSync(descriptor); }
    if (raw.format !== STORE_FORMAT || !Array.isArray(raw.articles) || !Array.isArray(raw.items)) {
      throw new Error('英语模块数据文件格式无效');
    }
    if (raw.articles.length > MAX_ARTICLES || raw.items.length > MAX_ITEMS) {
      throw new Error(`英语只读索引数量超过扫描上限（文章 ${MAX_ARTICLES} 篇、词句 ${MAX_ITEMS} 条）`);
    }
    const needle = query.trim().toLocaleLowerCase();
    const articles = [];
    if (needle) for (const article of raw.articles) {
      if (articles.length >= limit) break;
      if (!article || typeof article !== 'object' || !ID_PATTERN.test(String(article.id)) || article.deletedAt) continue;
      const title = safeText(article.title, MAX_TITLE_CHARS);
      if (typeof article.text === 'string' && article.text.length > MAX_TEXT_CHARS) throw new Error('英语索引正文超过字符上限');
      const body = typeof article.text === 'string'
        ? article.text.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`~]/g, ' ').replace(/\s+/g, ' ').trim()
        : '';
      const source = safeText(article.source, MAX_SOURCE_CHARS) || safeText(article.author, MAX_AUTHOR_CHARS);
      const matchesTitle = title.toLocaleLowerCase().includes(needle);
      const matchesBody = body.toLocaleLowerCase().includes(needle);
      if (!matchesTitle && !matchesBody && !source.toLocaleLowerCase().includes(needle)) continue;
      let summary = body.slice(0, 180);
      if (matchesBody && !matchesTitle) {
        const matchAt = body.toLocaleLowerCase().indexOf(needle);
        const start = Math.max(0, Math.min(matchAt - 60, body.length - 180));
        summary = body.slice(start, start + 180);
      }
      articles.push({
        id: String(article.id), title, summary: safeText(summary, 180), source,
        updatedAt: typeof article.updatedAt === 'string' ? article.updatedAt : '',
        progress: Number.isFinite(article.progress?.offset) ? article.progress.offset : 0,
      });
    }
    // 概览仅扫描有数量上限的元数据；空查询（state）不会读取或处理任何正文。
    const todayDate = today();
    let dueCount = 0;
    for (const item of raw.items) {
      if (item && typeof item === 'object' && !item.deletedAt && typeof item.review?.due === 'string' &&
          DATE_PATTERN.test(item.review.due) && item.review.due <= todayDate) dueCount++;
    }
    let recentArticle = null;
    for (const article of raw.articles) {
      if (!article || typeof article !== 'object' || !ID_PATTERN.test(String(article.id)) || article.deletedAt) continue;
      if (!recentArticle || String(article.updatedAt ?? '') > String(recentArticle.updatedAt ?? '')) recentArticle = article;
    }
    const recentProjection = recentArticle ? {
      id: String(recentArticle.id), title: safeText(recentArticle.title, MAX_TITLE_CHARS),
      source: safeText(recentArticle.source, MAX_SOURCE_CHARS) || safeText(recentArticle.author, MAX_AUTHOR_CHARS),
      updatedAt: typeof recentArticle.updatedAt === 'string' ? recentArticle.updatedAt : '',
      progress: Number.isFinite(recentArticle.progress?.offset) ? recentArticle.progress.offset : 0,
    } : null;
    return { articles, dueCount, recentArticle: recentProjection };
  }

  return {
    dataDirectory: directory,
    learningProjection,
    list: () => publicStore(readStore()),
    saveArticle, saveProgress,
    deleteArticle, restoreEntry, purgeEntry,
    saveItem, deleteItem, grade,
    getTranslation, saveTranslation,
    getSuggests, saveSuggests, setSuggestStatuses, setSuggestPreApply,
    lookupWordEntry, saveWordEntry, lookupSense, saveSense,
    buildExport, parseImport, applyImport,
    drain: () => queue,
  };
}

// —— 桌面桥接：只信任英语模块页面的主框架请求 ——
function registerEnglishBridge({
  ipcMain, store, dialog, clipboard, isTrusted, manifest, notesStore, createPlannerTask, openModule, getWindow, ai,
}) {
  const imports = createImportConfirmation({
    applyImport: bundle => store.applyImport(bundle), createToken: () => newId('t'),
    invalidMessage: '导入会话已失效，请重新选择文件',
  });
  const moduleIds = manifest.map((item) => item.id);
  const handle = (channel, callback) => ipcMain.handle(channel, (event, ...args) => {
    if (!isTrusted(event)) throw new Error('拒绝不可信的英语模块请求。');
    return callback(...args);
  });

  handle('english:list', () => store.list());
  handle('english:save-article', (article) => store.saveArticle(article));
  handle('english:save-progress', (patch) => store.saveProgress(patch));
  handle('english:delete-article', (id, options) => store.deleteArticle(id, options));
  handle('english:restore', (kind, id) => store.restoreEntry(kind, id));
  handle('english:purge', (kind, id) => store.purgeEntry(kind, id));
  handle('english:save-item', (item) => store.saveItem(item));
  handle('english:delete-item', (id) => store.deleteItem(id));
  handle('english:grade', (input) => store.grade(input));

  // —— 译文 / 建议 / 词义缓存 ——
  handle('english:get-translation', (docId, targetLang) => store.getTranslation(docId, targetLang));
  handle('english:save-translation', (input) => store.saveTranslation(input));
  handle('english:get-suggests', (docId) => store.getSuggests(docId));
  handle('english:save-suggests', (input) => store.saveSuggests(input));
  handle('english:set-suggest-statuses', (docId, statuses) => store.setSuggestStatuses(docId, statuses));
  handle('english:set-suggest-preapply', (docId, preApplyText, acceptedIds) => store.setSuggestPreApply(docId, preApplyText, acceptedIds));
  handle('english:cache-lookup-word', (word) => store.lookupWordEntry(word));
  handle('english:cache-save-word', (word, entry) => store.saveWordEntry(word, entry));
  handle('english:cache-lookup-sense', (word, sentence) => store.lookupSense(word, sentence));
  handle('english:cache-save-sense', (word, sentence, entry) => store.saveSense(word, sentence, entry));

  // —— 受控学习任务（复用助手当前模型连接；凭证与连接解析留在助手服务内）——
  handle('english:ai-status', () => {
    if (!ai) throw new Error('英语智能辅助不可用');
    return ai.status();
  });
  handle('english:ai-run', (input) => {
    if (!ai) throw new Error('英语智能辅助不可用');
    return ai.run(input);
  });
  handle('english:ai-cancel', (taskId) => {
    if (!ai) throw new Error('英语智能辅助不可用');
    return ai.cancel(taskId);
  });

  handle('english:export', async () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const choice = await dialog.showSaveDialog(getWindow(), {
      title: '导出英语阅读数据',
      defaultPath: `英语阅读-${stamp}.flashenglish.json`,
      filters: [{ name: '英语阅读导出文件', extensions: ['json'] }],
    });
    if (choice.canceled || !choice.filePath) return { canceled: true };
    const bundle = store.buildExport();
    fs.writeFileSync(choice.filePath, JSON.stringify(bundle), 'utf8');
    return { canceled: false, filePath: choice.filePath, articles: bundle.articles.length, items: bundle.items.length };
  });

  handle('english:import-pick', async () => {
    const choice = await dialog.showOpenDialog(getWindow(), {
      title: '导入英语阅读数据',
      properties: ['openFile'],
      filters: [{ name: '英语阅读导出文件', extensions: ['json'] }],
    });
    if (choice.canceled || !choice.filePaths?.length) return { canceled: true };
    const file = choice.filePaths[0];
    const stat = fs.statSync(file);
    if (stat.size > MAX_IMPORT_BYTES) throw new Error('导出文件超过 100 MB，无法导入');
    const parsed = store.parseImport(JSON.parse(fs.readFileSync(file, 'utf8')));
    const token = imports.preview(parsed.bundle);
    return { canceled: false, file, size: stat.size, ...parsed.preview, token };
  });

  handle('english:import-library-preview', (id) => {
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id)) {
      throw new Error('内置阅读编号无效');
    }
    // 只从随程序发布的固定目录清单取包，不接受客户端路径或内容。
    const library = require('../2026_10-24_FlashEnglish/content/reading-library.js');
    const entry = Array.isArray(library) ? library.find((item) => item?.id === id) : null;
    if (!entry?.pack) throw new Error('未找到指定的内置阅读');
    const serialized = JSON.stringify(entry.pack);
    const size = Buffer.byteLength(serialized, 'utf8');
    if (size > MAX_IMPORT_BYTES) throw new Error('内置阅读超过 100 MB，无法导入');
    const parsed = store.parseImport(JSON.parse(serialized));
    const token = imports.preview(parsed.bundle);
    return { canceled: false, file: `内置精选阅读/${entry.id}.flashenglish.json`, size, ...parsed.preview, token };
  });

  handle('english:import-confirm', (token) => imports.confirm(token));

  // 导入本地 TXT / Markdown：读取内容返回给页面预览，不直接落盘。
  handle('english:pick-text-file', async () => {
    const choice = await dialog.showOpenDialog(getWindow(), {
      title: '导入文章文件',
      properties: ['openFile'],
      filters: [
        { name: '文本文档（TXT / Markdown）', extensions: ['txt', 'md', 'markdown'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (choice.canceled || !choice.filePaths?.length) return { canceled: true };
    const file = choice.filePaths[0];
    const stat = fs.statSync(file);
    if (stat.size > MAX_TEXT_FILE_BYTES) throw new Error('文章文件超过 2 MB，请拆分后导入');
    const buffer = fs.readFileSync(file);
    const decoded = decodeTextFile(buffer);
    const text = safeText(decoded.text.replace(/\r\n?/g, '\n'), MAX_TEXT_CHARS);
    if (!text.trim()) throw new Error('文件内容为空，无法导入');
    const name = path.basename(file).replace(/\.(txt|md|markdown)$/i, '');
    return { canceled: false, file, name, encoding: decoded.encoding, text, chars: text.length };
  });

  // 随心记联动：在主进程直接调用笔记存储（不经过随心记页面的 IPC 信任检查）。
  handle('english:save-note', async (draft) => {
    if (!notesStore) throw new Error('随心记模块不可用');
    const title = safeText(draft?.title, 200, '').trim();
    if (!title) throw new Error('请先填写笔记标题');
    const saved = await notesStore.saveNote({
      title,
      body: safeText(draft?.body, 200000),
      tags: sanitizeTags(draft?.tags),
      subject: '英语',
      link: draft?.link ?? null,
    });
    return { ok: true, id: saved.id, title: saved.title };
  });

  handle('english:add-review-task', async (draft) => {
    const title = safeText(draft?.title, 200, '').trim();
    if (!title) throw new Error('请先填写复习任务标题');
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

  // 复制摘录 / 词句到系统剪贴板（沙箱页面自身无法访问剪贴板权限）。
  handle('english:copy-text', async (text) => {
    if (typeof text !== 'string' || !text.trim() || text.length > 500000) throw new Error('要复制的内容无效或过长');
    if (!clipboard) throw new Error('剪贴板不可用');
    await clipboard.writeText(text);
    return { ok: true };
  });

  handle('english:open-module', (moduleId, route) => {
    if (!moduleIds.includes(moduleId)) throw new Error('未知的学习模块');
    return openModule(moduleId, route);
  });

  return { drain: () => store.drain() };
}

module.exports = {
  createEnglishStore, registerEnglishBridge,
  STORE_FORMAT, EXPORT_FORMAT, SCHEMA_VERSION,
  BOX_INTERVALS, GRADES, GRADE_DEBOUNCE_MS,
  localToday, addDays, scheduleReview, decodeTextFile,
  countOccurrences, relocateItems, contentHashOf,
  CACHE_FAIL_TTL_MS, TARGET_LANGS, SUGGEST_CATEGORIES,
};
