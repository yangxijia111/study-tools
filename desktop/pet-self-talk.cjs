'use strict';
// Interval policy and editable style examples. Model generation is hosted by
// the existing workbench; local mode remains available without network access.
const DEFAULT_TEXTS = [
  '这个用户似乎有点傻，居然还没发现我在偷偷吐槽。',
  '用户不会睡着了吧？我差点都要替你打呼噜了。',
  '先动一小步嘛，知识又不会自己钻进脑袋。',
  '脑袋加载中？要不要先喝口水，重启一下。',
  '再摸鱼下去，我这只桌宠都快拿到毕业证了。',
];
const TALK_LENGTHS = Object.freeze({
  short: Object.freeze({ label: '短', target: '5–12', max: 15 }),
  medium: Object.freeze({ label: '中', target: '13–25', max: 30 }),
  long: Object.freeze({ label: '长', target: '15–55', max: 100 }),
});
function limitTalk(text, length = 'long') {
  const { max } = Object.hasOwn(TALK_LENGTHS, length) ? TALK_LENGTHS[length] : TALK_LENGTHS.long;
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return length === 'long' ? chars.slice(0, max).join('') : chars.slice(0, max - 1).join('').trimEnd() + '…';
}
function normalizeSelfTalk(value = {}, strict = false) {
  const fail = () => { throw new Error('碎碎念设置无效：间隔需为 5–3600 秒，显示 3–30 秒，台词 1–40 句且每句最多 120 字。'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) { if (strict) fail(); value = {}; }
  const number = (key, fallback, min, max) => {
    const result = value[key] ?? fallback;
    if (typeof result !== 'number' || !Number.isFinite(result) || result < min || result > max) { if (strict) fail(); return fallback; }
    return result;
  };
  if (strict && value.enabled !== undefined && typeof value.enabled !== 'boolean') fail();
  if (strict && value.mode !== undefined && !['model', 'local'].includes(value.mode)) fail();
  if (strict && value.screenshot !== undefined && typeof value.screenshot !== 'boolean') fail();
  const validLength = typeof value.length === 'string' && Object.hasOwn(TALK_LENGTHS, value.length);
  if (strict && value.length !== undefined && !validLength) throw new Error('碎碎念文字长度请选择短、中或长。');
  let minSeconds = number('minSeconds', 45, 5, 3600), maxSeconds = number('maxSeconds', 90, 5, 3600);
  if (maxSeconds < minSeconds) { if (strict) fail(); minSeconds = 45; maxSeconds = 90; }
  let texts = value.texts ?? DEFAULT_TEXTS;
  if (!Array.isArray(texts) || !texts.length || texts.length > 40 || texts.some(text => typeof text !== 'string' || !text.trim() || text.trim().length > 120)) {
    if (strict) fail(); texts = DEFAULT_TEXTS;
  }
  // 旧设置没有 mode 字段：默认保持本地台词，避免升级后被静默切到未配置的模型模式。
  return { enabled: value.enabled !== false, mode: value.mode === 'model' ? 'model' : 'local', screenshot: value.screenshot !== false,
    length: validLength ? value.length : 'medium', minSeconds, maxSeconds,
    durationSeconds: number('durationSeconds', 7, 3, 30), texts: texts.map(text => text.trim()) };
}
function createSelfTalk({ now = Date.now, random = Math.random } = {}) {
  let next = null, last = null, signature = '', previousText = '';
  const fraction = () => Math.max(0, Math.min(.999999, random()));
  const schedule = (time, options) => { next = time + (options.minSeconds + fraction() * (options.maxSeconds - options.minSeconds)) * 1000; };
  function speak(value) {
    const options = normalizeSelfTalk(value);
    let index = Math.floor(fraction() * options.texts.length);
    if (options.texts.length > 1 && options.texts[index] === previousText) index = (index + 1) % options.texts.length;
    previousText = options.texts[index];
    schedule(now(), options);
    return { kind: 'self-talk', text: options.length === 'long' ? previousText : limitTalk(previousText, options.length), durationMs: options.durationSeconds * 1000 };
  }
  function suppress() { next = null; last = null; }
  // 模型冷却等外部原因导致本次触发未能展示时，把下一次触发推迟到冷却结束，
  // 保证这句台词不被静默吞掉。
  function defer(ms) { if (Number.isFinite(ms) && ms > 0 && next !== null) next = Math.max(next, now() + ms); }
  function sample({ allowed, blocked = false, options: value } = {}) {
    const options = normalizeSelfTalk(value), time = now(), key = JSON.stringify(options);
    const gap = last === null ? 0 : time - last;
    last = time;
    if (!allowed || blocked || !options.enabled) { next = null; return null; }
    if (signature !== key || next === null || gap < 0 || gap > 10000) {
      signature = key; schedule(time, options); return null;
    }
    return time >= next ? speak(options) : null;
  }
  return { sample, speak, suppress, defer };
}
module.exports = { DEFAULT_TEXTS, TALK_LENGTHS, limitTalk, normalizeSelfTalk, createSelfTalk };
