'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// 数学页仅能请求保存其主动选定的快照，校验和写入由受限主进程接口完成。
if (process.isMainFrame !== false) contextBridge.exposeInMainWorld('studyExperiments', {
  saveNote: input => ipcRenderer.invoke('experiment:save-note', input),
  createTask: input => ipcRenderer.invoke('experiment:create-task', input),
});
