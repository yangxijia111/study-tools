'use strict';
const { randomUUID } = require('node:crypto');
const { CHANNELS, isPlannerUrl, only, taskDraft, taskResult } = require('./planner-task-contract.cjs');

// One domain command hides document readiness, request correlation and lifecycle
// failures from the host. No page scripts or renderer storage details cross it.
function registerPlannerTasks({ ipcMain, getWebContents, timeoutMs = 10000, maxPending = 32 }) {
  const states = new Map();
  let disposed = false;
  function rejectAll(state, message) {
    state.ready = false;
    state.token = null;
    for (const request of [...state.pending.values()]) request.finish(new Error(message));
  }
  function attach(wc) {
    if (states.has(wc)) return;
    const state = { ready: false, token: null, pending: new Map(), listeners: [] };
    states.set(wc, state);
    const listen = (name, callback) => { wc.on(name, callback); state.listeners.push([name, callback]); };
    listen('did-start-navigation', (details, _url, inPlace, mainFrame) => {
      if ((details.isMainFrame ?? mainFrame) && !(details.isSameDocument ?? inPlace)) {
        rejectAll(state, '学习计划正在重新加载；任务结果未确认，请先检查计划列表。');
      }
    });
    listen('did-fail-load', (_event, code, _description, _url, mainFrame) => {
      if (mainFrame && code !== -3) rejectAll(state, '学习计划加载失败，未取得任务保存确认。');
    });
    listen('render-process-gone', () => rejectAll(state, '学习计划页面进程退出，任务结果未确认。'));
    listen('destroyed', () => {
      rejectAll(state, '学习计划页面已关闭，任务结果未确认。');
      states.delete(wc);
    });
  }
  function trusted(event) {
    const wc = getWebContents();
    if (disposed || !wc || wc.isDestroyed() || event.sender !== wc || event.senderFrame !== wc.mainFrame ||
        !isPlannerUrl(wc.getURL()) || !isPlannerUrl(event.senderFrame?.url)) {
      throw new Error('拒绝不可信的计划任务请求。');
    }
    attach(wc);
    return states.get(wc);
  }
  function dispatch(wc, state, request) {
    if (request.sent || !state.ready) return;
    if (wc !== getWebContents() || wc.isDestroyed() || !isPlannerUrl(wc.getURL()) || !isPlannerUrl(wc.mainFrame?.url)) {
      request.finish(new Error('学习计划页面已变化，未发送任务。'));
      return;
    }
    request.sent = true;
    request.token = state.token;
    try { wc.send(CHANNELS.create, { token: state.token, requestId: request.id, draft: request.draft }); }
    catch { request.finish(new Error('学习计划任务发送失败，未取得保存确认。')); }
  }
  ipcMain.handle(CHANNELS.connect, event => {
    const state = trusted(event);
    if (state.token) rejectAll(state, '学习计划任务连接已更新，任务结果未确认。');
    state.token = randomUUID();
    return state.token;
  });
  ipcMain.handle(CHANNELS.ready, (event, token) => {
    const state = trusted(event);
    if (!state.token || token !== state.token) throw new Error('计划任务连接已失效。');
    state.ready = true;
    for (const request of state.pending.values()) dispatch(event.sender, state, request);
    return true;
  });
  ipcMain.handle(CHANNELS.result, (event, envelope) => {
    const state = trusted(event);
    if (!only(envelope, ['token', 'requestId', 'result']) || envelope.token !== state.token) return false;
    const request = state.pending.get(envelope.requestId);
    if (!request?.sent || request.token !== envelope.token) return false;
    try {
      const result = taskResult(envelope.result);
      if (result.ok && result.title !== request.draft.title) throw new Error('任务保存确认与请求不匹配；请检查计划列表。');
      request.finish(null, result);
    } catch (error) { request.finish(error); }
    return true;
  });
  return {
    attach,
    create(draft) {
      const payload = taskDraft(draft);
      const wc = getWebContents();
      if (disposed || !wc || wc.isDestroyed()) return Promise.reject(new Error('学习计划页面不可用。'));
      attach(wc);
      const state = states.get(wc);
      if (state.pending.size >= maxPending) return Promise.reject(new Error('计划任务请求过多，请稍后重试。'));
      return new Promise((resolve, reject) => {
        const id = randomUUID();
        const request = { id, draft: payload, sent: false, token: null, finish(error, result) {
          clearTimeout(request.timer);
          state.pending.delete(id);
          if (error) reject(error); else resolve(result);
        } };
        request.timer = setTimeout(() => request.finish(new Error(request.sent
          ? '学习计划保存确认超时，结果未确认；请先检查计划列表，勿重复创建。'
          : '学习计划尚未就绪，未发送任务；请稍后重试。')), timeoutMs);
        state.pending.set(id, request);
        dispatch(wc, state, request);
      });
    },
    dispose() {
      disposed = true;
      for (const [wc, state] of states) {
        rejectAll(state, '学习计划任务连接已关闭，任务结果未确认。');
        for (const [name, callback] of state.listeners) wc.removeListener(name, callback);
      }
      states.clear();
      for (const channel of [CHANNELS.connect, CHANNELS.ready, CHANNELS.result]) ipcMain.removeHandler(channel);
    },
  };
}
module.exports = { registerPlannerTasks };
