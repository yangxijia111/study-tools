'use strict';
const { contextBridge, ipcRenderer } = require('electron');
// 随心记页面与主进程的唯一通道；页面本身运行在沙箱中，无 Node 能力。
contextBridge.exposeInMainWorld('studyNotes', {
  list: () => ipcRenderer.invoke('notes:list'),
  onShown: (listener) => {
    const receive = () => listener();
    ipcRenderer.on('notes:shown', receive);
    return () => ipcRenderer.removeListener('notes:shown', receive);
  },
  save: (note) => ipcRenderer.invoke('notes:save', note),
  remove: (id) => ipcRenderer.invoke('notes:delete', id),
  restore: (id) => ipcRenderer.invoke('notes:restore', id),
  purge: (id) => ipcRenderer.invoke('notes:purge', id),
  purgeAll: () => ipcRenderer.invoke('notes:purge-all'),
  attachment: (noteId, attachmentId) => ipcRenderer.invoke('notes:attachment', noteId, attachmentId),
  cleanupStatus: () => ipcRenderer.invoke('notes:cleanup-status'),
  retryCleanup: (noteId) => ipcRenderer.invoke('notes:cleanup-retry', noteId),
  exportFile: () => ipcRenderer.invoke('notes:export'),
  exportMarkdown: (payload) => ipcRenderer.invoke('notes:export-markdown', payload),
  importPick: () => ipcRenderer.invoke('notes:import-pick'),
  importConfirm: (token) => ipcRenderer.invoke('notes:import-confirm', token),
  openModule: (moduleId, route) => ipcRenderer.invoke('notes:open-module', moduleId, route),
  addReviewTask: (draft) => ipcRenderer.invoke('notes:add-review-task', draft),
});
