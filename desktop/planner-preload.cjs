'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// A sandbox preload cannot load local CommonJS modules. Keep the transport
// surface here finite; all command/response validation lives at the main seam.
let registered = false;
async function registerTaskHandler(handler) {
  if (process.isMainFrame === false || registered || typeof handler !== 'function') throw new Error('计划任务处理器不可用。');
  registered = true;
  let token;
  const requests = new Map();
  const listener = (_event, request) => {
    if (!token || request?.token !== token || typeof request.requestId !== 'string' || request.requestId.length > 100) return;
    let result = requests.get(request.requestId);
    if (!result) {
      // The host bounds pending requests, and never automatically retries writes.
      if (requests.size >= 256) requests.delete(requests.keys().next().value);
      result = Promise.resolve().then(() => handler(request.draft)).catch(error => ({
        ok: false, error: String(error?.message || error || '计划任务创建失败').replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 500),
      }));
      requests.set(request.requestId, result);
    }
    void result.then(value => ipcRenderer.invoke('planner:task-result', {
      token, requestId: request.requestId, result: value,
    })).catch(() => {});
  };
  ipcRenderer.on('planner:add-review-task', listener);
  try {
    token = await ipcRenderer.invoke('planner:task-connect');
    await ipcRenderer.invoke('planner:task-ready', token);
  } catch (error) {
    registered = false;
    ipcRenderer.removeListener('planner:add-review-task', listener);
    throw error;
  }
}
if (process.isMainFrame !== false) contextBridge.exposeInMainWorld('studyPlanner', {
  backup: request => ipcRenderer.invoke('planner:backup', request),
  registerTaskHandler,
  openSource: source => ipcRenderer.invoke('planner:open-source', source),
});
