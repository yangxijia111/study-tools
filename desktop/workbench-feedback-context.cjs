'use strict';

// 反馈来源只能来自本次主进程捕获或之前已校验并保存的草稿。
function resolveFeedbackModuleId({ includeContext, capturedModuleId = null, savedModuleId = null, moduleIds = [] }) {
  if (includeContext !== true) return null;
  const moduleId = capturedModuleId || savedModuleId || null;
  if (moduleId !== null && (typeof moduleId !== 'string' || !moduleIds.includes(moduleId))) {
    throw new Error('反馈来源模块已不可用，请取消来源或重新选择当前模块。');
  }
  return moduleId;
}

module.exports = { resolveFeedbackModuleId };
