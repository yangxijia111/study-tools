(() => {
  "use strict";

  const SAVE_KEY = "wordwild_save_v1";
  const REGION_IDS = ["forest", "town", "harbor", "desert", "sky", "castle"];
  const COSMETIC_IDS = ["mushroom", "star", "bear", "cloud", "flower", "dragon"];
  const LEVEL_KEYS = new Set(REGION_IDS.flatMap(id => Array.from({ length: 6 }, (_, index) => levelKey(id, index))));
  const snapshots = new WeakMap();
  const nodeExamEngine = typeof module !== "undefined" && module.exports ? require("./exam-engine.js") : null;

  function examEngine() {
    return nodeExamEngine || globalThis.WORDWILD_EXAM_ENGINE || null;
  }

  function blankExamProgress() {
    const exam = examEngine();
    // 旧入口尚未加载考试脚本时仍可使用；非空考试档须等待完整模块，不能丢弃后写回。
    return exam ? exam.blankProgress() : { version: 1, seed: 20261204, order: [], words: {}, groupClaims: [], stationClaims: [], regionClaims: [], reviewGemDates: [] };
  }

  function blankState() {
    return {
      version: 1,
      xp: 0,
      gems: 30,
      completed: [],
      stars: {},
      perfect: 0,
      streak: 0,
      lastPlayed: "",
      activities: [],
      missionClaims: [],
      dailyClaims: [],
      collection: [],
      learned: [],
      mistakes: [],
      cosmetics: [],
      selectedFox: "fox",
      daily: { date: "", done: false, score: 0, progress: 0 },
      settings: { sound: true, showTranslation: true },
      exam: blankExamProgress(),
    };
  }

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function setStorageIssue(state, kind, message) {
    Object.defineProperty(state, "storageIssue", { value: { kind, message }, enumerable: false, configurable: true, writable: true });
  }

  function storageTarget(storage) {
    return storage === undefined ? (typeof localStorage !== "undefined" ? localStorage : null) : storage;
  }

  function normalizeState(value) {
    const state = blankState();
    let invalid = false;
    const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
    const number = (object, key, fallback, maximum = Number.MAX_SAFE_INTEGER, minimum = 0) => {
      if (!own(object, key)) return fallback;
      const item = object[key];
      if (Number.isSafeInteger(item) && item >= minimum && item <= maximum) return item;
      invalid = true;
      return fallback;
    };
    const boolean = (object, key, fallback) => {
      if (!own(object, key)) return fallback;
      if (typeof object[key] === "boolean") return object[key];
      invalid = true;
      return fallback;
    };
    const object = key => {
      if (!own(value, key)) return {};
      if (isRecord(value[key])) return value[key];
      invalid = true;
      return {};
    };
    const array = (key, accepts) => {
      if (!own(value, key)) return [];
      if (!Array.isArray(value[key])) {
        invalid = true;
        return [];
      }
      return value[key].filter(item => {
        if (accepts(item)) return true;
        invalid = true;
        return false;
      });
    };
    const dates = key => [...new Set(array(key, item => Boolean(dateFromKey(item))))].sort().slice(-90);
    const text = item => typeof item === "string" && item.trim().length > 0;
    const word = item => isRecord(item) && text(item.en) && text(item.zh) && REGION_IDS.includes(item.region);
    const uniqueWords = entries => [...new Map(entries.map(item => [item.en, item])).values()];

    state.xp = number(value, "xp", state.xp);
    state.gems = number(value, "gems", state.gems);
    state.streak = number(value, "streak", 0);
    number(value, "perfect", 0, 36);
    state.completed = [...new Set(array("completed", item => LEVEL_KEYS.has(item)))];
    const storedStars = object("stars");
    for (const [key, stars] of Object.entries(storedStars)) {
      if (!LEVEL_KEYS.has(key) || !Number.isInteger(stars) || stars < 1 || stars > 3) invalid = true;
    }
    // 初稿已通关却漏记星级时补一星；孤立星级不能凭空制造通关。
    for (const key of state.completed) state.stars[key] = [1, 2, 3].includes(storedStars[key]) ? storedStars[key] : 1;
    state.perfect = Object.values(state.stars).filter(stars => stars === 3).length;
    state.collection = [...new Set(array("collection", item => REGION_IDS.includes(item)))];
    state.learned = uniqueWords(array("learned", word)).map(item => ({ en: item.en, zh: item.zh, region: item.region }));
    state.mistakes = uniqueWords(array("mistakes", item => word(item) && Number.isSafeInteger(item.count) && item.count > 0))
      .map(item => ({ en: item.en, zh: item.zh, region: item.region, count: item.count }));
    state.cosmetics = [...new Set(array("cosmetics", item => COSMETIC_IDS.includes(item)))];
    if (own(value, "selectedFox")) {
      if (value.selectedFox === "fox" || state.cosmetics.includes(value.selectedFox)) state.selectedFox = value.selectedFox;
      else invalid = true;
    }
    state.activities = dates("activities");
    state.missionClaims = [...new Set(array("missionClaims", text))];
    state.dailyClaims = dates("dailyClaims");
    if (own(value, "lastPlayed")) {
      if (value.lastPlayed === "" || dateFromKey(value.lastPlayed)) state.lastPlayed = value.lastPlayed;
      else invalid = true;
    }
    if (state.lastPlayed) state.activities = [...new Set([...state.activities, state.lastPlayed])].sort().slice(-90);
    if (state.activities.length) state.lastPlayed = state.activities[state.activities.length - 1];
    else state.streak = 0;

    const daily = object("daily");
    if (own(daily, "date")) {
      if (daily.date === "" || dateFromKey(daily.date)) state.daily.date = daily.date;
      else invalid = true;
    }
    state.daily.done = boolean(daily, "done", false);
    state.daily.progress = number(daily, "progress", 0, 7);
    state.daily.score = number(daily, "score", 0, 7);
    if (state.daily.done && !state.daily.date) {
      invalid = true;
      state.daily.done = false;
    }
    if (state.daily.done) rememberDailyClaim(state, state.daily.date);
    if (state.dailyClaims.includes(state.daily.date)) {
      state.daily.done = true;
      state.daily.progress = 7;
    }
    if (state.daily.score > state.daily.progress) {
      invalid = true;
      state.daily.score = state.daily.progress;
    }
    const settings = object("settings");
    state.settings.sound = boolean(settings, "sound", true);
    state.settings.showTranslation = boolean(settings, "showTranslation", true);
    const exam = examEngine();
    if (exam) {
      const normalized = exam.normalizeProgress(own(value, "exam") ? value.exam : undefined);
      state.exam = normalized.progress;
      if (normalized.invalid) invalid = true;
    } else if (own(value, "exam") && value.exam !== undefined) {
      const saved = value.exam;
      const empty = state.exam;
      const lists = ["order", "groupClaims", "stationClaims", "regionClaims", "reviewGemDates"];
      if (!isRecord(saved) || Object.keys(saved).length !== Object.keys(empty).length ||
          saved.version !== empty.version || saved.seed !== empty.seed ||
          !isRecord(saved.words) || Object.keys(saved.words).length !== 0 ||
          !lists.every(key => Array.isArray(saved[key]) && saved[key].length === 0)) invalid = true;
    }
    return { state, invalid };
  }

  function loadState(storage) {
    let state = blankState();
    let target;
    let raw;
    const fail = (kind, message) => {
      setStorageIssue(state, kind, message);
      snapshots.set(state, { target, raw, blockedIssue: { kind, message } });
      return state;
    };
    try {
      target = storageTarget(storage);
      if (!target) return fail("unavailable", "本地存储不可用，当前进度无法安全保存。");
      raw = target.getItem(SAVE_KEY);
      if (raw !== null && typeof raw !== "string") return fail("read", "读取存档未返回有效文本，已保护原存档。");
    } catch {
      return fail("read", "无法读取本地存档，已停止自动覆盖。");
    }
    if (raw === null) {
      snapshots.set(state, { target, raw });
      return state;
    }
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      return fail("parse", "存档 JSON 已损坏，已保护原存档。");
    }
    if (!isRecord(value)) return fail("data", "存档结构无效，已保护原存档。");
    if (value.version !== 1) return fail("version", "存档版本无法识别，已保护原存档。");
    const normalized = normalizeState(value);
    state = normalized.state;
    if (normalized.invalid) return fail("data", "存档包含无效数据，已整理可用进度并保护原存档。");
    snapshots.set(state, { target, raw });
    return state;
  }

  function saveState(state, storage) {
    if (!isRecord(state)) return false;
    const snapshot = snapshots.get(state);
    if (snapshot && snapshot.blockedIssue) {
      setStorageIssue(state, snapshot.blockedIssue.kind, snapshot.blockedIssue.message);
      return false;
    }
    let target;
    try {
      target = storageTarget(storage);
      if (!target) {
        setStorageIssue(state, "unavailable", "本地存储不可用，进度尚未保存。");
        return false;
      }
      // 只用真实读取过的原始文本比较，不能用规范化后的 JSON 代替快照。
      if (snapshot && (target !== snapshot.target || target.getItem(SAVE_KEY) !== snapshot.raw)) {
        setStorageIssue(state, "conflict", "其他标签页已修改存档，请重新读取后再保存。");
        return false;
      }
    } catch {
      setStorageIssue(state, "read", "保存前无法检查原存档，已停止覆盖。");
      return false;
    }
    let serialized;
    try {
      if (state.version !== 1) {
        setStorageIssue(state, "version", "当前进度版本无效，无法保存。");
        return false;
      }
      const normalized = normalizeState(state);
      if (normalized.invalid) {
        setStorageIssue(state, "data", "当前进度包含无效数据，尚未写入存档。");
        return false;
      }
      serialized = JSON.stringify(normalized.state);
      target.setItem(SAVE_KEY, serialized);
    } catch {
      setStorageIssue(state, "write", "本地存档写入失败，请稍后重试。");
      return false;
    }
    snapshots.set(state, { target, raw: serialized });
    delete state.storageIssue;
    return true;
  }

  function dateKey(date) {
    const d = date === undefined ? new Date() : date;
    if (!(d instanceof Date) || !Number.isFinite(d.getTime()) || d.getFullYear() < 1 || d.getFullYear() > 9999) return "";
    return [String(d.getFullYear()).padStart(4, "0"), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  }

  function dateFromKey(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(0);
    date.setHours(12, 0, 0, 0);
    date.setFullYear(year, month - 1, day);
    return dateKey(date) === value ? date : null;
  }

  function recordActivity(state, date) {
    const today = dateKey(date);
    if (!today) return false;
    const previous = dateFromKey(state.lastPlayed) ? state.lastPlayed : "";
    const oldStreak = Number.isSafeInteger(state.streak) && state.streak > 0 ? state.streak : 0;
    const history = Array.isArray(state.activities) ? state.activities.filter(value => dateFromKey(value)) : [];
    if (previous) history.push(previous);
    history.push(today);
    state.activities = [...new Set(history)].sort().slice(-90);
    state.lastPlayed = state.activities[state.activities.length - 1];

    // 按本地日历逐日回溯，避免夏令时及跨月导致连续天数出错。
    const dates = new Set(state.activities);
    const cursor = dateFromKey(state.lastPlayed);
    let consecutive = 0;
    let inherited = 0;
    while (dates.has(dateKey(cursor))) {
      if (dateKey(cursor) === previous) inherited = Math.min(Number.MAX_SAFE_INTEGER, consecutive + oldStreak);
      consecutive += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    state.streak = Math.max(consecutive, inherited);
    return true;
  }

  function validScore(correct, total) {
    return Number.isSafeInteger(total) && total > 0 && Number.isSafeInteger(correct) && correct >= 0 && correct <= total;
  }

  function scoreStars(accuracy) {
    return accuracy === 1 ? 3 : accuracy >= 0.8 ? 2 : accuracy >= 0.6 ? 1 : 0;
  }

  function canGrant(state, xp, gems) {
    return Number.isSafeInteger(state.xp) && state.xp >= 0 && Number.isSafeInteger(state.gems) && state.gems >= 0 &&
      Number.isSafeInteger(xp) && xp >= 0 && Number.isSafeInteger(gems) && gems >= 0 &&
      Number.isSafeInteger(state.xp + xp) && Number.isSafeInteger(state.gems + gems);
  }

  function rememberDailyClaim(state, day) {
    const claims = Array.isArray(state.dailyClaims) ? state.dailyClaims.filter(value => dateFromKey(value)) : [];
    if (!claims.includes(day)) claims.push(day);
    state.dailyClaims = [...new Set(claims)].sort().slice(-90);
  }

  function ensureDaily(state, date) {
    const today = dateKey(date);
    if (!today) return state.daily;
    if (state.daily && dateFromKey(state.daily.date) && state.daily.done === true) rememberDailyClaim(state, state.daily.date);
    const claimed = Array.isArray(state.dailyClaims) && state.dailyClaims.includes(today);
    if (!state.daily || state.daily.date !== today) {
      state.daily = { date: today, done: claimed, score: 0, progress: claimed ? 7 : 0 };
    } else if (claimed) {
      state.daily.done = true;
      state.daily.progress = 7;
    }
    return state.daily;
  }

  function finishDaily(state, runDate, correct, total = 7, date) {
    const rejected = { earnedXp: 0, earnedGems: 0, claimed: false, accuracy: 0, stars: 0 };
    const today = dateKey(date);
    if (!state || !dateFromKey(runDate) || !today || runDate > today || total !== 7 || !validScore(correct, total)) return rejected;
    const accuracy = correct / total;
    const stars = scoreStars(accuracy);
    const earnedXp = 35 + correct * 3;
    if (!canGrant(state, earnedXp, 30)) return rejected;

    ensureDaily(state, date);
    // 记录已满时，历史下界以前的日期不再发奖，防止被淘汰的旧局反复领取。
    const expired = state.dailyClaims.length >= 90 && runDate < state.dailyClaims[0];
    const claimed = !expired && !state.dailyClaims.includes(runDate);
    if (claimed) {
      state.xp += earnedXp;
      state.gems += 30;
      rememberDailyClaim(state, runDate);
      // 跨日旧局只领取起局日期的奖励，保留今天已经开始的挑战进度。
      if (runDate === today) state.daily = { date: today, done: true, score: correct, progress: 7 };
    }
    recordActivity(state, date);
    return { earnedXp: claimed ? earnedXp : 0, earnedGems: claimed ? 30 : 0, claimed, accuracy, stars };
  }

  function levelKey(regionId, levelIndex) {
    return regionId + "-" + String(levelIndex + 1);
  }

  function getRegionProgress(state, region) {
    if (!region || !REGION_IDS.includes(region.id) || !Array.isArray(region.levels)) return { complete: 0, total: 0, unlocked: false };
    const levels = region.levels.slice(0, 6);
    const complete = levels.reduce((count, _level, i) => count + Number(state.completed.includes(levelKey(region.id, i))), 0);
    return { complete, total: levels.length, unlocked: REGION_IDS.indexOf(region.id) <= getBestRegionIndex(state) };
  }

  function getBestRegionIndex(state) {
    let index = 0;
    for (let i = 1; i < REGION_IDS.length; i++) {
      const previous = REGION_IDS[i - 1];
      const hasBoss = state.completed.includes(levelKey(previous, 5));
      if (hasBoss) index = i;
      else break;
    }
    return index;
  }

  function isLevelUnlocked(state, region, levelIndex) {
    if (!state || !Array.isArray(state.completed) || !region || !REGION_IDS.includes(region.id) || !Array.isArray(region.levels)) return false;
    if (!Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex >= 6 || levelIndex >= region.levels.length) return false;
    if (REGION_IDS.indexOf(region.id) > getBestRegionIndex(state)) return false;
    return levelIndex === 0 || state.completed.includes(levelKey(region.id, levelIndex - 1));
  }

  function finishLevel(state, region, levelIndex, result, date) {
    const rejected = { passed: false, stars: 0, accuracy: 0, firstClear: false, earnedXp: 0, earnedGems: 0, newRelic: false, firstPerfect: false };
    if (!isLevelUnlocked(state, region, levelIndex) || !result || !validScore(result.correct, result.total) || !dateKey(date)) return rejected;
    const accuracy = result.correct / result.total;
    const stars = scoreStars(accuracy);
    const passed = stars > 0;
    const key = levelKey(region.id, levelIndex);
    const firstClear = passed && !state.completed.includes(key);
    const priorStars = firstClear ? 0 : state.stars[key] || 0;
    const firstPerfect = passed && stars === 3 && priorStars < 3;
    let earnedXp;
    let earnedGems;

    if (!passed) {
      earnedXp = result.correct * 3;
      earnedGems = 0;
    } else if (firstClear) {
      earnedXp = 25 + result.correct * 10;
      earnedGems = 8 + result.correct * 2;
    } else if (stars > priorStars) {
      earnedXp = 12;
      earnedGems = 3;
    } else {
      earnedXp = result.correct * 2;
      earnedGems = 2;
    }
    if (firstPerfect) earnedGems += 8;
    if (!canGrant(state, earnedXp, earnedGems)) return rejected;

    state.xp += earnedXp;
    state.gems += earnedGems;
    let newRelic = false;
    if (passed) {
      if (firstClear) state.completed.push(key);
      state.stars[key] = Math.max(priorStars, stars);
      state.perfect = new Set(state.completed.filter(completed => state.stars[completed] === 3)).size;
      if (firstClear && levelIndex === 5 && !state.collection.includes(region.id)) {
        state.collection.push(region.id);
        newRelic = true;
      }
    }
    recordActivity(state, date);
    return { passed, stars, accuracy, firstClear, earnedXp, earnedGems, newRelic, firstPerfect };
  }

  function addLearned(state, item) {
    const found = state.learned.some(word => word.en === item.en);
    if (!found) state.learned.push({ en: item.en, zh: item.zh, region: item.region });
  }

  function addMistake(state, item) {
    if (!item || !item.en) return;
    const old = state.mistakes.find(entry => entry.en === item.en);
    if (old) old.count += 1;
    else state.mistakes.push({ en: item.en, zh: item.zh, region: item.region, count: 1 });
  }

  function reviewCorrect(state, en) {
    const found = state.mistakes.find(item => item.en === en);
    if (!found) return false;
    found.count -= 1;
    if (found.count <= 0) state.mistakes = state.mistakes.filter(item => item.en !== en);
    return true;
  }

  function shuffle(source, random) {
    const values = source.slice();
    const rng = random || Math.random;
    for (let i = values.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [values[i], values[j]] = [values[j], values[i]];
    }
    return values;
  }

  function selectQuestionSet(words, count, seed) {
    const amount = Math.min(Math.max(1, count | 0), words.length);
    let seedValue = seed >>> 0;
    const rng = () => {
      seedValue += 0x6D2B79F5;
      let t = seedValue;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    return shuffle(words, rng).slice(0, amount);
  }

  const api = { SAVE_KEY, REGION_IDS, blankState, loadState, saveState, dateKey, ensureDaily, recordActivity, finishDaily, levelKey, getRegionProgress, getBestRegionIndex, isLevelUnlocked, finishLevel, addLearned, addMistake, reviewCorrect, shuffle, selectQuestionSet };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.WORDWILD_ENGINE = api;
})();
