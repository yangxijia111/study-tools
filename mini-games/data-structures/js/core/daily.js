"use strict";

G.Daily = (() => {
  const dayLength = 86400000;

  function dateKey(date = new Date()) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((value, i) => String(value).padStart(i === 0 ? 4 : 2, "0")).join("-");
  }

  function dayIndex(key) {
    if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return NaN;
    const utc = new Date(`${key}T00:00:00.000Z`);
    if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 10) !== key) return NaN;
    return utc.getTime() / dayLength;
  }

  // 由日期决定轮换关卡，关卡内的变体由固定种子决定。
  function missionFor(levels, date = new Date()) {
    const key = dateKey(date);
    const day = dayIndex(key);
    const level = levels[(day % levels.length + levels.length) % levels.length];
    return { key, level, preset: Math.floor(day / levels.length) % 2 === 0 ? 0 : 1 };
  }

  function seeded(key) {
    let seed = 2166136261;
    for (const character of String(key)) {
      seed = Math.imul(seed ^ character.codePointAt(0), 16777619);
    }
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let n = Math.imul(seed ^ (seed >>> 15), seed | 1);
      n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
  }

  return { dateKey, dayIndex, missionFor, seeded };
})();
