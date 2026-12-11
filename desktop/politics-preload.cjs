'use strict';
const { contextBridge, ipcRenderer } = require('electron');
// 政治理论页面与主进程的唯一通道；页面本身运行在沙箱中，无 Node 能力。
contextBridge.exposeInMainWorld('studyPolitics', {
  list: () => ipcRenderer.invoke('politics:list'),
  textbook: (id) => ipcRenderer.invoke('politics:textbook', id),
  textbookImage: (id, name) => ipcRenderer.invoke('politics:textbook-image', id, name),
  recordLearn: (input) => ipcRenderer.invoke('politics:record-learn', input),
  schedulePoint: (input) => ipcRenderer.invoke('politics:schedule-point', input),
  recordRecall: (input) => ipcRenderer.invoke('politics:record-recall', input),
  recordQuiz: (input) => ipcRenderer.invoke('politics:record-quiz', input),
  recordShortAnswer: (input) => ipcRenderer.invoke('politics:record-shortanswer', input),
  saveMaterial: (input) => ipcRenderer.invoke('politics:save-material', input),
  recordStructure: (input) => ipcRenderer.invoke('politics:record-structure', input),
  gradeReview: (input) => ipcRenderer.invoke('politics:grade-review', input),
  updateSettings: (patch) => ipcRenderer.invoke('politics:update-settings', patch),
  deferPoint: (input) => ipcRenderer.invoke('politics:defer-point', input),
  exportFile: () => ipcRenderer.invoke('politics:export'),
  importPick: () => ipcRenderer.invoke('politics:import-pick'),
  importConfirm: (token) => ipcRenderer.invoke('politics:import-confirm', token),
  saveNoteToQuickNotes: (draft) => ipcRenderer.invoke('politics:save-note', draft),
  addPlanTask: (draft) => ipcRenderer.invoke('politics:add-plan-task', draft),
  openModule: (moduleId, route) => ipcRenderer.invoke('politics:open-module', moduleId, route),
});
