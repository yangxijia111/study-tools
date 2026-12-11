"use strict";

G.Progress = (() => {
  const KEY = "ds-adventure-save-v2";
  const LEGACY_KEY = "ds-adventure-save-v1";
  const BADGES = [
    { id: "launch", icon: "bolt", name: "城市通电", goal: "修复任意一个城区" },
    { id: "flawless", icon: "star", name: "完美修复", goal: "任意城区获得三颗星" },
    { id: "combo", icon: "layers", name: "行云流水", goal: "在一次成功任务中连续做对 5 步" },
    { id: "daily", icon: "calendar", name: "每日值班", goal: "完成一次每日挑战" },
    { id: "city", icon: "city", name: "重启数据城", goal: "修复全部城区（已获得的旧版成就保留）" }
  ];
  const DEFAULTS = { volume: 45, muted: false, motion: "system" };
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

  function defaultSave() {
    return { version: 2, records: {}, daily: {}, settings: { ...DEFAULTS }, lastLevel: null, legacyScore: 0, badges: [] };
  }

  function unlockedIndex(records, ids) {
    const firstIncomplete = ids.findIndex((id) => !records[id]);
    return firstIncomplete === -1 ? ids.length - 1 : firstIncomplete;
  }

  function updateBadges(save, ids) {
    const records = ids.map((id) => save.records[id]).filter(Boolean);
    const earned = {
      launch: records.length > 0,
      flawless: records.some((record) => record.stars === 3),
      combo: records.some((record) => record.bestCombo >= 5)
        || Object.values(save.daily).some((record) => record.bestCombo >= 5),
      daily: Object.keys(save.daily).length > 0,
      city: records.length === ids.length
    };
    save.badges = BADGES.filter(({ id }) => earned[id] || save.badges.includes(id)).map(({ id }) => id);
  }

  function normalize(raw, ids) {
    if (!isObject(raw) || raw.version !== 2) return null;
    const save = defaultSave();
    if (isObject(raw.records)) {
      for (const id of ids) {
        const record = raw.records[id];
        if (!isObject(record) || !integer(record.stars, 1, 3)) continue;
        save.records[id] = {
          stars: record.stars,
          bestScore: integer(record.bestScore, 0, 999999) ? record.bestScore : 0,
          bestCombo: integer(record.bestCombo, 0, 999) ? record.bestCombo : 0
        };
      }
    }
    if (isObject(raw.daily)) {
      const dates = Object.keys(raw.daily).filter((key) => Number.isFinite(G.Daily.dayIndex(key))).sort();
      for (const key of dates) {
        const record = raw.daily[key];
        if (!isObject(record) || !ids.includes(record.levelId) || !integer(record.score, 0, 999999)
          || !integer(record.mistakes, 0, 2) || !integer(record.ms, 0, 86400000)) continue;
        save.daily[key] = {
          levelId: record.levelId, score: record.score, mistakes: record.mistakes, ms: record.ms,
          bestCombo: integer(record.bestCombo, 0, 999) ? record.bestCombo : 0
        };
      }
      // 先拒绝无效记录，再应用保留上限，不能让坏记录挤掉有效成绩。
      for (const date of Object.keys(save.daily).slice(0, -45)) delete save.daily[date];
    }
    if (isObject(raw.settings)) {
      if (integer(raw.settings.volume, 0, 100)) save.settings.volume = raw.settings.volume;
      if (typeof raw.settings.muted === "boolean") save.settings.muted = raw.settings.muted;
      if (["system", "reduced", "full"].includes(raw.settings.motion)) save.settings.motion = raw.settings.motion;
    }
    if (ids.includes(raw.lastLevel) && ids.indexOf(raw.lastLevel) <= unlockedIndex(save.records, ids)) {
      save.lastLevel = raw.lastLevel;
    }
    if (integer(raw.legacyScore, 0, Number.MAX_SAFE_INTEGER)) save.legacyScore = raw.legacyScore;
    if (Array.isArray(raw.badges)) save.badges = BADGES.filter(({ id }) => raw.badges.includes(id)).map(({ id }) => id);
    updateBadges(save, ids);
    return save;
  }

  function migrate(raw, muted, ids) {
    const save = defaultSave();
    if (isObject(raw)) {
      if (isObject(raw.cleared)) {
        for (const id of ids) {
          if (integer(raw.cleared[id], 1, 3)) save.records[id] = { stars: raw.cleared[id], bestScore: 0, bestCombo: 0 };
        }
      }
      if (integer(raw.totalScore, 0, Number.MAX_SAFE_INTEGER)) save.legacyScore = raw.totalScore;
    }
    if (muted === "1") save.settings.muted = true;
    updateBadges(save, ids);
    return save;
  }

  function readSnapshot(storage, ids) {
    const read = (key) => {
      try { return storage?.getItem(key) ?? null; }
      catch { return null; }
    };
    const parse = (raw) => {
      try { return raw === null ? null : JSON.parse(raw); }
      catch { return null; }
    };
    // 探索入口只读取旧训练纪录，不能触发 open 的初始化或迁移写入。
    const current = normalize(parse(read(KEY)), ids);
    if (current) return current;
    return migrate(parse(read(LEGACY_KEY)), read("ds-game-muted"), ids);
  }

  function open(storage, ids) {
    let writable = false;
    let readable = Boolean(storage);
    const read = (key) => {
      if (!storage) return null;
      try { return storage.getItem(key); }
      catch { readable = false; return null; }
    };
    const parse = (raw) => {
      try { return raw === null ? null : JSON.parse(raw); }
      catch { return null; }
    };
    const raw = read(KEY);
    let data = normalize(parse(raw), ids);
    const persist = () => {
      if (!storage) return false;
      try { storage.setItem(KEY, JSON.stringify(data)); writable = true; }
      catch { writable = false; }
      return writable;
    };
    if (!data) {
      const legacy = read(LEGACY_KEY);
      const mute = read("ds-game-muted");
      data = migrate(parse(legacy), mute, ids);
      // 迁移后保留旧键，原文件版仍可读取自己的进度。
    }
    // 真实写入本游戏的清洗后存档，才可宣称可保存；读取失败时不覆盖未知旧档。
    if (readable) persist();

    function complete(result) {
      const { levelId, mode } = result;
      if (!result.success || !ids.includes(levelId) || !integer(result.score, 0, 999999)
        || !integer(result.bestCombo, 0, 999)) return { saved: writable, record: false, badges: [] };
      const priorBadges = data.badges.slice();
      let record = false;
      let firstClear = false;
      if (mode === "adventure" && integer(result.stars, 1, 3)) {
        if (ids.indexOf(levelId) > unlockedIndex(data.records, ids)) return { saved: writable, record, badges: [] };
        const previous = data.records[levelId];
        firstClear = !previous;
        record = firstClear || result.stars > previous.stars || result.score > previous.bestScore;
        data.records[levelId] = {
          stars: Math.max(previous?.stars || 0, result.stars),
          bestScore: Math.max(previous?.bestScore || 0, result.score),
          bestCombo: Math.max(previous?.bestCombo || 0, result.bestCombo)
        };
      } else if (mode === "daily" && Number.isFinite(G.Daily.dayIndex(result.day))
        && integer(result.mistakes, 0, 2) && integer(result.ms, 0, 86400000)) {
        const previous = data.daily[result.day];
        const old = previous?.levelId === levelId ? previous : null;
        record = !old || result.score > old.score || (result.score === old.score
          && (result.mistakes < old.mistakes || (result.mistakes === old.mistakes && result.ms < old.ms)));
        const bestCombo = Math.max(old?.bestCombo || 0, result.bestCombo);
        if (record) data.daily[result.day] = { levelId, score: result.score, mistakes: result.mistakes, ms: result.ms, bestCombo };
        else old.bestCombo = bestCombo;
        for (const date of Object.keys(data.daily).sort().slice(0, -45)) delete data.daily[date];
      } else return { saved: writable, record, badges: [] };
      updateBadges(data, ids);
      return { saved: persist(), record, firstClear, badges: data.badges.filter((id) => !priorBadges.includes(id)) };
    }

    return {
      // 只向界面提供快照，外部代码不能绕开校验修改解锁和成绩。
      get data() { return JSON.parse(JSON.stringify(data)); },
      get writable() { return writable; },
      get unlocked() { return unlockedIndex(data.records, ids); },
      get nextLevel() {
        const last = data.lastLevel;
        if (last && !data.records[last]) return last;
        return ids[this.unlocked];
      },
      markOpened(id) {
        const index = ids.indexOf(id);
        if (index < 0 || index > this.unlocked || data.lastLevel === id) return;
        data.lastLevel = id;
        persist();
      },
      settings(patch) {
        data.settings = normalize({ version: 2, settings: { ...data.settings, ...patch } }, ids).settings;
        return persist();
      },
      complete
    };
  }

  return { KEY, LEGACY_KEY, BADGES, normalize, readSnapshot, open };
})();
