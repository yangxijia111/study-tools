(() => {
  "use strict";

  const SEED = 20261204;
  const REGION_IDS = Object.freeze(["forest", "town", "harbor", "desert", "sky", "castle"]);
  const INTERVALS = Object.freeze([1, 3, 7, 14, 30]);
  const PROGRESS_KEYS = ["version", "seed", "order", "words", "groupClaims", "stationClaims", "regionClaims", "reviewGemDates"];
  const WORD_KEYS = ["stage", "successDays", "spelled", "firstSeen", "lastSeen", "lastSuccess", "lastFailure", "lastReview", "reviewDue", "due", "lastXpDate"];
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const text = value => typeof value === "string" && value.trim().length > 0;

  let content;
  if (typeof module !== "undefined" && module.exports) {
    try {
      content = require("./exam-content.js");
    } catch (error) {
      // 词库可由提取任务稍后生成；只容忍这个文件本身尚不存在。
      if (error.code !== "MODULE_NOT_FOUND" || !String(error.message).startsWith("Cannot find module './exam-content.js'")) throw error;
    }
  } else content = globalThis.WORDWILD_EXAM_CONTENT;

  function randomFrom(seed) {
    let value = typeof seed === "number" && Number.isFinite(seed) ? seed >>> 0 : SEED;
    if (typeof seed === "string") {
      value = 2166136261;
      for (const char of seed) value = Math.imul(value ^ char.charCodeAt(0), 16777619) >>> 0;
    }
    return () => {
      value = (value + 0x6D2B79F5) >>> 0;
      let t = Math.imul(value ^ value >>> 15, value | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function shuffle(source, random) {
    const values = source.slice();
    for (let i = values.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [values[i], values[j]] = [values[j], values[i]];
    }
    return values;
  }

  function normalizeAnswer(value) {
    if (typeof value !== "string") return "";
    // 保留词间空格和必要连字符，不把 ice cream、icecream 或 well-known、wellknown 混为一谈。
    return value.normalize("NFKC").trim().toLowerCase().replace(/[‘’]/g, "'")
      .replace(/[‐‑‒–−]/g, "-").replace(/\s+/g, " ").replace(/\s*-\s*/g, "-");
  }

  function loadWords(value) {
    if (!isRecord(value) || !isRecord(value.meta) || !Number.isInteger(value.meta.count) || value.meta.count < 120 ||
        value.meta.count > 3000 || value.meta.count % 120 !== 0 || !Number.isInteger(value.meta.pageCount) ||
        value.meta.pageCount < 1 || !text(value.meta.title) || !text(value.meta.idPrefix) ||
        !Array.isArray(value.words) || value.words.length !== value.meta.count) return [];
    const ids = new Set();
    const numbers = new Set();
    const words = [];
    for (const item of value.words) {
      if (!isRecord(item) || !Number.isInteger(item.number) || item.number < 1 || item.number > value.meta.count ||
          item.id !== value.meta.idPrefix + String(item.number).padStart(4, "0") || ids.has(item.id) || numbers.has(item.number) ||
          !Number.isInteger(item.page) || item.page < 1 || item.page > value.meta.pageCount || !text(item.en) || !text(item.zh) ||
          typeof item.ipa !== "string" || typeof item.pos !== "string" || !Array.isArray(item.answers) ||
          !item.answers.length || !Array.from(item.answers).every(text)) return [];
      ids.add(item.id);
      numbers.add(item.number);
      words.push(Object.freeze({ id: item.id, number: item.number, page: item.page, en: item.en, ipa: item.ipa,
        pos: item.pos, zh: item.zh, answers: Object.freeze([...new Set(item.answers.map(answer => answer.trim()))]) }));
    }
    // 先恢复 PDF 编号序，再按固定种子洗牌，避免源文件对象排列变化重排已保存的站点。
    return words.sort((a, b) => a.number - b.number);
  }

  const words = loadWords(content);
  const ready = words.length > 0;
  const contentError = ready ? "" : content === undefined ? "示例词库尚未载入。" : "示例词库格式或数量不完整。";
  const stationsPerRegion = ready ? words.length / 20 / REGION_IDS.length : 0;
  const wordMap = new Map(words.map(word => [word.id, word]));
  const order = Object.freeze(shuffle(words.map(word => word.id), randomFrom(SEED)));
  const stations = Object.freeze(Array.from({ length: ready ? words.length / 20 : 0 }, (_, index) => {
    const wordIds = Object.freeze(order.slice(index * 20, index * 20 + 20));
    return Object.freeze({ id: "exam-station-" + String(index + 1).padStart(3, "0"), index, number: index + 1,
      regionId: REGION_IDS[Math.floor(index / stationsPerRegion)], regionIndex: Math.floor(index / stationsPerRegion), wordIds,
      groups: Object.freeze(Array.from({ length: 4 }, (_, groupIndex) => Object.freeze(wordIds.slice(groupIndex * 5, groupIndex * 5 + 5)))) });
  }));
  const stationMap = new Map(stations.map(station => [station.id, station]));
  const groupKeys = stations.flatMap(station => station.groups.map((_group, index) => station.id + ":" + index));

  function dateKey(date) {
    const value = date === undefined ? new Date() : date;
    if (!(value instanceof Date) || !Number.isFinite(value.getTime()) || value.getFullYear() < 1 || value.getFullYear() > 9999) return "";
    return [String(value.getFullYear()).padStart(4, "0"), String(value.getMonth() + 1).padStart(2, "0"), String(value.getDate()).padStart(2, "0")].join("-");
  }

  function dayNumber(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    let [year, month, day] = value.split("-").map(Number);
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (year < 1 || month < 1 || month > 12 || day < 1 || day > lengths[month - 1]) return null;
    // 仅把本地年月日换成整数日，不使用本地午夜毫秒差，夏令时不会改变间隔。
    year -= month <= 2 ? 1 : 0;
    const era = Math.floor(year / 400);
    const y = year - era * 400;
    const d = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
    return era * 146097 + y * 365 + Math.floor(y / 4) - Math.floor(y / 100) + d - 719468;
  }

  function addDays(value, amount) {
    const day = dayNumber(value);
    if (day === null || !Number.isInteger(amount)) return "";
    const date = new Date((day + amount) * 86400000);
    const year = date.getUTCFullYear();
    if (!Number.isFinite(date.getTime()) || year < 1 || year > 9999) return "";
    return [String(year).padStart(4, "0"), String(date.getUTCMonth() + 1).padStart(2, "0"), String(date.getUTCDate()).padStart(2, "0")].join("-");
  }

  function todayKey(today) {
    return today === undefined || today instanceof Date ? dateKey(today) : today;
  }

  function blankProgress() {
    return { version: 1, seed: SEED, order: order.slice(), words: {}, groupClaims: [], stationClaims: [], regionClaims: [], reviewGemDates: [] };
  }

  function normalizeProgress(value) {
    const progress = blankProgress();
    if (value === undefined) return { progress, invalid: false };
    if (!isRecord(value)) return { progress, invalid: true };
    let invalid = false;
    const exactKeys = (item, keys) => keys.every(key => own(item, key)) && Object.keys(item).every(key => keys.includes(key));
    if (!exactKeys(value, PROGRESS_KEYS) || value.version !== 1 || value.seed !== SEED) invalid = true;
    const empty = isRecord(value.words) && Object.keys(value.words).length === 0 &&
      ["groupClaims", "stationClaims", "regionClaims", "reviewGemDates"].every(key => Array.isArray(value[key]) && value[key].length === 0);
    const same = (a, b) => Array.isArray(a) && a.length === b.length && b.every((item, index) => own(a, index) && a[index] === item);
    // 词库落地前保存的空考试字段可补齐词序；已有内容的词序异常必须保护原档。
    if (!same(value.order, order) && !(ready && empty && Array.isArray(value.order) && value.order.length === 0)) invalid = true;
    if (!isRecord(value.words)) invalid = true;
    else for (const [id, entry] of Object.entries(value.words)) {
      if (!wordMap.has(id) || !isRecord(entry) || !exactKeys(entry, WORD_KEYS)) { invalid = true; continue; }
      const first = dayNumber(entry.firstSeen);
      const last = dayNumber(entry.lastSeen);
      const due = dayNumber(entry.due);
      const dates = ["lastSuccess", "lastFailure", "lastReview", "lastXpDate"];
      const datesValid = dates.every(key => entry[key] === "" || (dayNumber(entry[key]) !== null && entry[key] >= entry.firstSeen && entry[key] <= entry.lastSeen));
      const valid = Number.isInteger(entry.stage) && entry.stage >= 0 && entry.stage < INTERVALS.length &&
        Number.isSafeInteger(entry.successDays) && entry.successDays >= 0 && typeof entry.spelled === "boolean" &&
        first !== null && last !== null && last >= first && due !== null && due > last && due - last <= 30 && datesValid &&
        entry.successDays <= last - first + 1 && (entry.successDays > 0) === Boolean(entry.lastSuccess) &&
        (entry.successDays === 0 ? entry.stage === 0 : entry.spelled && entry.stage <= entry.successDays - 1) &&
        (entry.lastReview ? dayNumber(entry.reviewDue) !== null && entry.reviewDue <= entry.lastReview : entry.reviewDue === "") &&
        (!entry.lastXpDate || (entry.lastReview && entry.lastXpDate <= entry.lastReview));
      if (!valid) { invalid = true; continue; }
      progress.words[id] = Object.fromEntries(WORD_KEYS.map(key => [key, entry[key]]));
    }
    if (!Array.isArray(value.groupClaims)) invalid = true;
    else {
      for (let index = 0; index < value.groupClaims.length; index++) {
        const key = value.groupClaims[index];
        if (index >= groupKeys.length || typeof key !== "string" || key !== groupKeys[index]) { invalid = true; break; }
        const station = stations[Math.floor(index / 4)];
        const group = station.groups[index % 4];
        if (!group.every(id => own(progress.words, id)) || group.filter(id => progress.words[id].successDays > 0).length < 4) {
          invalid = true;
          break;
        }
        progress.groupClaims.push(key);
      }
    }
    const expectedStations = stations.slice(0, Math.floor(progress.groupClaims.length / 4)).map(station => station.id);
    const expectedRegions = REGION_IDS.slice(0, Math.floor(expectedStations.length / stationsPerRegion));
    if (!same(value.stationClaims, expectedStations)) invalid = true;
    if (!same(value.regionClaims, expectedRegions)) invalid = true;
    progress.stationClaims = expectedStations;
    progress.regionClaims = expectedRegions;
    if (!Array.isArray(value.reviewGemDates)) invalid = true;
    else {
      for (const day of value.reviewGemDates) {
        if (dayNumber(day) === null || progress.reviewGemDates.includes(day)) invalid = true;
        else progress.reviewGemDates.push(day);
      }
      progress.reviewGemDates.sort();
    }
    return { progress, invalid };
  }

  function getWord(id) {
    return wordMap.get(id) || null;
  }

  function getGroup(progress, stationId, groupIndex) {
    const station = stationMap.get(stationId);
    if (!station || !Number.isInteger(groupIndex) || groupIndex < 0 || groupIndex > 3) return null;
    const claims = isRecord(progress) && Array.isArray(progress.groupClaims) ? progress.groupClaims : [];
    const claimed = new Set(claims);
    const index = station.index * 4 + groupIndex;
    const wordIds = station.groups[groupIndex].slice();
    return { key: groupKeys[index], stationId, groupIndex, wordIds, words: wordIds.map(getWord),
      unlocked: index === 0 || groupKeys.slice(0, index).every(key => claimed.has(key)), completed: claimed.has(groupKeys[index]) };
  }

  function nextGroup(progress) {
    const claims = isRecord(progress) && Array.isArray(progress.groupClaims) ? progress.groupClaims : [];
    const index = groupKeys.findIndex(key => !claims.includes(key));
    return index < 0 ? null : getGroup(progress, stations[Math.floor(index / 4)].id, index % 4);
  }

  function wordStatus(progress, id, today) {
    const day = todayKey(today);
    const record = isRecord(progress) && isRecord(progress.words) && own(progress.words, id) ? progress.words[id] : null;
    if (!wordMap.has(id) || dayNumber(day) === null || !isRecord(record) || record.firstSeen > day) return "new";
    if (dayNumber(record.due) !== null && record.due <= day) return "due";
    return record.stage >= 2 && record.successDays >= 3 && record.spelled === true ? "consolidated" : "learning";
  }

  function stats(progress, today) {
    const result = { seen: 0, consolidated: 0, due: 0, completedGroups: 0, completedStations: 0, completedRegions: 0 };
    if (!isRecord(progress)) return result;
    for (const id of Object.keys(isRecord(progress.words) ? progress.words : {})) {
      const status = wordStatus(progress, id, today);
      if (status !== "new") result.seen += 1;
      if (status === "consolidated") result.consolidated += 1;
      if (status === "due") result.due += 1;
    }
    const claimed = new Set(Array.isArray(progress.groupClaims) ? progress.groupClaims : []);
    result.completedGroups = groupKeys.filter(key => claimed.has(key)).length;
    result.completedStations = stations.filter(station => station.groups.every((_group, index) => claimed.has(station.id + ":" + index))).length;
    result.completedRegions = REGION_IDS.filter(regionId => {
      const region = stations.filter(station => station.regionId === regionId);
      return region.length > 0 && region.length === stationsPerRegion && region.every(station => station.groups.every((_group, index) => claimed.has(station.id + ":" + index)));
    }).length;
    return result;
  }

  function dueWords(progress, today, limit = 5) {
    const day = todayKey(today);
    if (!isRecord(progress) || !isRecord(progress.words) || dayNumber(day) === null || !Number.isInteger(limit) || limit < 1) return [];
    return Object.keys(progress.words).filter(id => wordStatus(progress, id, day) === "due")
      .sort((a, b) => progress.words[a].due.localeCompare(progress.words[b].due) || getWord(a).number - getWord(b).number)
      .slice(0, limit).map(getWord);
  }

  function meaningProfile(word) {
    const normalize = value => value.replace(/[（(][^）)]*[）)]/g, "").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
    const parts = word.zh.split(/[，,；;、/／]/).map(normalize).filter(Boolean);
    return { aliases: new Set(word.answers.map(normalizeAnswer)), parts: [...new Set([normalize(word.zh), ...parts].filter(Boolean))] };
  }

  const profiles = new Map(words.map(word => [word.id, meaningProfile(word)]));
  function overlap(left, right) {
    const a = profiles.get(left.id);
    const b = profiles.get(right.id);
    return [...a.aliases].some(alias => b.aliases.has(alias)) ||
      a.parts.some(one => b.parts.some(two => one.includes(two) || two.includes(one)));
  }

  function createQuestions(wordIds, seed) {
    if (!ready || !Array.isArray(wordIds) || wordIds.length < 1 || wordIds.length > 5 ||
        new Set(wordIds).size !== wordIds.length || !Array.from(wordIds).every(id => wordMap.has(id))) return [];
    const random = randomFrom(seed);
    const recognition = [];
    const spelling = [];
    for (const id of wordIds) {
      const word = getWord(id);
      const candidates = [word];
      for (const candidate of shuffle(words, random)) {
        if (candidates.every(selected => selected.id !== candidate.id && !overlap(selected, candidate))) candidates.push(candidate);
        if (candidates.length === 4) break;
      }
      // 不用虚构中文凑选项；若源数据不足以产生唯一答案，整组题目返回空数组。
      if (candidates.length !== 4) return [];
      const options = shuffle(candidates.map(candidate => candidate.zh), random);
      const listening = random() < 0.5;
      const view = { en: word.en, ipa: word.ipa, pos: word.pos, zh: word.zh };
      recognition.push({ kind: listening ? "listen" : "word", examId: id, word: { ...view },
        prompt: listening ? "听一听，选出这个词的中文意思。" : "“" + word.en + "”是什么意思？",
        sub: listening ? "选择最符合录音的中文释义。" : [word.ipa, word.pos].filter(Boolean).join(" · "),
        options, correctIndex: options.indexOf(word.zh), sound: listening ? word.answers[0] : "",
        answer: word.zh, answers: [word.zh], explanation: word.en + " · " + word.zh });
      spelling.push({ kind: "spell", examId: id, word: { ...view }, prompt: "根据中文释义，写出英语单词。",
        sub: "可以填写词库注明的任一合法拼写。", options: [], correctIndex: -1, sound: "",
        answer: word.answers[0], answers: word.answers.slice(), explanation: word.en + " · " + word.zh });
    }
    // 前半认义、后半拼写，各自独立打乱；拼写题面、提示和声音不暴露英文。
    return shuffle(recognition, random).concat(shuffle(spelling, random));
  }

  function checkAnswer(question, raw) {
    if (!isRecord(question) || !wordMap.has(question.examId)) return false;
    if (question.kind === "spell") {
      const answer = normalizeAnswer(raw);
      return Boolean(answer) && getWord(question.examId).answers.some(item => normalizeAnswer(item) === answer);
    }
    if (!["word", "listen"].includes(question.kind) || !Array.isArray(question.options) ||
        !Number.isInteger(question.correctIndex) || question.correctIndex < 0 || question.correctIndex >= question.options.length) return false;
    if (typeof raw === "number") return Number.isInteger(raw) && raw === question.correctIndex;
    return text(raw) && normalizeAnswer(raw) === normalizeAnswer(question.options[question.correctIndex]);
  }

  function rejected(reason) {
    return { valid: false, reason, passed: false, earnedXp: 0, earnedGems: 0, stars: 0, accuracy: 0, firstClear: false,
      newStation: false, newRegion: false, stationId: null, regionId: null, learnedCount: 0, reviewedCount: 0, correct: 0, total: 0 };
  }

  function updateMemory(progress, result, day, review) {
    const fresh = !own(progress.words, result.id);
    const record = fresh ? { stage: 0, successDays: 0, spelled: false, firstSeen: day, lastSeen: day, lastSuccess: "", lastFailure: "",
      lastReview: "", reviewDue: "", due: addDays(day, 1), lastXpDate: "" } : progress.words[result.id];
    const wasDue = record.due <= day;
    if (review && record.lastReview !== day) {
      record.lastReview = day;
      record.reviewDue = record.due;
    }
    if (result.correct) {
      const newSuccess = record.lastSuccess !== day && (fresh || record.successDays === 0 || wasDue || record.lastFailure === day);
      // 同日重交、未到期练习及当日先错后对都不能再次提升记忆间隔。
      if (!fresh && record.successDays > 0 && newSuccess && wasDue && record.lastFailure !== day) {
        record.stage = Math.min(INTERVALS.length - 1, record.stage + 1);
      }
      if (newSuccess) { record.successDays += 1; record.lastSuccess = day; }
      if (fresh || wasDue || record.lastFailure === day) record.due = addDays(day, record.lastFailure === day ? 1 : INTERVALS[record.stage]);
    } else {
      if (record.lastFailure !== day) record.stage = Math.max(0, record.stage - 1);
      record.lastFailure = day;
      record.due = addDays(day, 1);
    }
    record.spelled = record.spelled || result.spelled;
    record.lastSeen = day;
    progress.words[result.id] = record;
    return fresh;
  }

  function finishSession(state, session, today) {
    const current = todayKey(today);
    if (!ready || !isRecord(state) || !isRecord(session) || !["exam", "exam-review"].includes(session.type)) return rejected("session");
    const day = session.date;
    if (dayNumber(current) === null || dayNumber(day) === null || day > current || !addDays(day, 30)) return rejected("date");
    const normalized = normalizeProgress(state.exam);
    if (normalized.invalid) return rejected("progress");
    const progress = normalized.progress;
    const review = session.type === "exam-review";
    const results = session.results;
    if (!Array.isArray(results) || results.length < 1 || results.length > 5 || (!review && results.length !== 5) ||
        !Array.from(results).every(result => isRecord(result) && wordMap.has(result.id) && typeof result.correct === "boolean" &&
          typeof result.spelled === "boolean" && (!result.correct || result.spelled)) || new Set(results.map(result => result.id)).size !== results.length) return rejected("results");
    let group = null;
    let station = null;
    if (!review) {
      group = getGroup(progress, session.stationId, session.groupIndex);
      if (!group || !group.unlocked || !results.every(result => group.wordIds.includes(result.id))) return rejected("group");
      station = stationMap.get(group.stationId);
    }
    for (const result of results) {
      const record = own(progress.words, result.id) ? progress.words[result.id] : null;
      if (record && record.lastSeen > day) return rejected("stale");
      // 已结算的当日复习仍可矫正记忆；原到期日和奖励日期阻止重复发奖。
      if (review && (!record || record.firstSeen > day || !(record.due <= day ||
          (record.lastReview === day && record.reviewDue <= day)))) return rejected("due");
    }
    const correct = results.filter(result => result.correct).length;
    const accuracy = correct / results.length;
    const passed = accuracy >= 0.8;
    const stars = passed ? (correct === results.length ? 3 : 2) : 0;
    const firstClear = !review && passed && !progress.groupClaims.includes(group.key);
    let earnedXp = 0;
    let earnedGems = 0;
    let newStation = false;
    let newRegion = false;
    let learnedCount = 0;
    for (const result of results) {
      if (updateMemory(progress, result, day, review)) learnedCount += 1;
      const record = progress.words[result.id];
      if (review && result.correct && (!record.lastXpDate || record.lastXpDate < day)) {
        record.lastXpDate = day;
        earnedXp += 2;
      }
    }
    if (firstClear) {
      progress.groupClaims.push(group.key);
      earnedXp += 20;
      earnedGems += 4;
      if (station.groups.every((_words, index) => progress.groupClaims.includes(station.id + ":" + index)) && !progress.stationClaims.includes(station.id)) {
        progress.stationClaims.push(station.id);
        newStation = true;
        earnedXp += 12;
        earnedGems += 6;
      }
      const region = stations.filter(item => item.regionId === station.regionId);
      if (region.every(item => progress.stationClaims.includes(item.id)) && !progress.regionClaims.includes(station.regionId)) {
        progress.regionClaims.push(station.regionId);
        newRegion = true;
        earnedXp += 50;
        earnedGems += 20;
      }
    }
    if (review && results.length === 5 && correct === 5 && !progress.reviewGemDates.includes(day)) {
      progress.reviewGemDates.push(day);
      progress.reviewGemDates.sort();
      earnedGems += 2;
    }
    if (!Number.isSafeInteger(state.xp) || state.xp < 0 || !Number.isSafeInteger(state.gems) || state.gems < 0 ||
        !Number.isSafeInteger(state.xp + earnedXp) || !Number.isSafeInteger(state.gems + earnedGems)) return rejected("balance");
    state.exam = progress;
    state.xp += earnedXp;
    state.gems += earnedGems;
    return { valid: true, reason: "", passed, earnedXp, earnedGems, stars, accuracy, firstClear, newStation, newRegion,
      stationId: station ? station.id : null, regionId: station ? station.regionId : null, learnedCount,
      reviewedCount: review ? results.length : 0, correct, total: results.length };
  }

  const api = { SEED, REGION_IDS, INTERVALS, ready, contentError, stations, blankProgress, normalizeProgress,
    getWord, getGroup, nextGroup, stats, wordStatus, dueWords, createQuestions, checkAnswer, finishSession, dateKey, addDays };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.WORDWILD_EXAM_ENGINE = api;
})();
