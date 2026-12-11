'use strict';
const { validRoute } = require('./paths.cjs');

function experimentPayload(value, bodyRequired) {
  const keys = bodyRequired ? ['title', 'body', 'route'] : ['title', 'route'];
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key)) ||
      typeof value.title !== 'string' || !value.title.trim() || value.title.length > 160 || /[\x00-\x1f\x7f]/.test(value.title) ||
      typeof value.route !== 'string' || !validRoute(value.route) || !/^\/space\?snapshot=[a-zA-Z0-9_-]{1,80}$/.test(value.route) ||
      (bodyRequired && (typeof value.body !== 'string' || !value.body.trim() || value.body.length > 30000 || value.body.includes('\0')))) {
    throw new Error('实验快照关联参数无效。');
  }
  return { title: value.title.trim(), route: value.route, ...(bodyRequired ? { body: value.body } : {}) };
}
function registerExperimentBridge({ ipcMain, isTrusted, notesStore, createPlannerTask }) {
  const handle = (channel, bodyRequired, callback) => ipcMain.handle(channel, async (event, input) => {
    if (!isTrusted(event)) throw new Error('拒绝不可信的数学实验请求。');
    return callback(experimentPayload(input, bodyRequired));
  });
  handle('experiment:save-note', true, async input => {
    const note = await notesStore.saveNote({
      title: input.title, body: input.body, subject: '数学', tags: ['实验快照'],
      link: { moduleId: 'math', route: input.route, label: input.title },
    });
    return { ok: true, id: note.id };
  });
  handle('experiment:create-task', false, async input => {
    // 任务保留受控来源，后续回练直接返回快照，不另建一套任务存储。
    return createPlannerTask({ title: input.title, tags: ['数学', '实验快照'], isQuick: false,
      source: { moduleId: 'math', route: input.route, label: input.title } });
  });
  return { dispose() {
    ipcMain.removeHandler('experiment:save-note');
    ipcMain.removeHandler('experiment:create-task');
  } };
}
module.exports = { registerExperimentBridge, experimentPayload };
