'use strict';

const PLANNER_URL = 'study://planner/index.html';
const CHANNELS = Object.freeze({
  connect: 'planner:task-connect', ready: 'planner:task-ready',
  create: 'planner:add-review-task', result: 'planner:task-result',
});
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const only = (value, keys) => plain(value) && Object.keys(value).every(key => keys.includes(key));
const cleanText = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function taskSource(value) {
  if (!only(value, ['moduleId', 'route', 'label']) || value.moduleId !== 'math' ||
      typeof value.route !== 'string' || !/^\/space\?snapshot=[a-zA-Z0-9_-]{1,80}$/.test(value.route) ||
      !cleanText(value.label, 160) || !value.label.trim()) throw new Error('任务来源参数无效。');
  return { moduleId: 'math', route: value.route, label: value.label.trim() };
}
function taskDraft(value) {
  if (!only(value, ['title', 'priority', 'dueDate', 'tags', 'isQuick', 'source']) ||
      !cleanText(value.title, 200) || !value.title.trim() ||
      (value.priority !== undefined && (!Number.isInteger(value.priority) || value.priority < 0 || value.priority > 3)) ||
      (value.dueDate != null && !validDate(value.dueDate)) ||
      (value.isQuick !== undefined && value.isQuick !== false) ||
      (value.tags !== undefined && (!Array.isArray(value.tags) || value.tags.length > 6 ||
        value.tags.some(tag => !cleanText(tag, 40) || /[\s#]/.test(tag))))) {
    throw new Error('计划任务参数无效。');
  }
  return { title: value.title.trim(), priority: value.priority ?? 0, dueDate: value.dueDate ?? null,
    tags: [...new Set(value.tags ?? [])], isQuick: false,
    ...(value.source === undefined ? {} : { source: taskSource(value.source) }) };
}
function taskResult(value) {
  if (only(value, ['ok', 'id', 'title']) && value.ok === true &&
      cleanText(value.id, 100) && cleanText(value.title, 200)) {
    return { ok: true, id: value.id, title: value.title };
  }
  if (only(value, ['ok', 'error']) && value.ok === false && cleanText(value.error, 500)) {
    return { ok: false, error: value.error };
  }
  throw new Error('学习计划返回了无效的保存确认；请检查计划列表。');
}
function isPlannerUrl(url) { return typeof url === 'string' && url.split('#')[0] === PLANNER_URL; }
module.exports = { CHANNELS, isPlannerUrl, only, taskDraft, taskResult, taskSource };
