'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studyTools', {
  getState: () => ipcRenderer.invoke('study:get-state'),
  showUtility: (kind, expected, anchor) => ipcRenderer.invoke('study:utility-open', kind, expected, anchor),
  showSettings: (open) => ipcRenderer.invoke('study:settings-open', open),
  saveSettings: (patch) => ipcRenderer.invoke('study:settings-save', patch),
  previewOpacity: (opacity) => ipcRenderer.invoke('study:settings-preview', opacity),
  open: (id, route) => ipcRenderer.invoke('study:open', id, route),
  home: () => ipcRenderer.invoke('study:open', null),
  learningState: () => ipcRenderer.invoke('study:learning-state'),
  saveLearningProfile: profile => ipcRenderer.invoke('study:learning-profile-save', profile),
  searchLearning: query => ipcRenderer.invoke('study:learning-search', query),
  feedbackContext: () => ipcRenderer.invoke('study:feedback-context'),
  saveFeedback: draft => ipcRenderer.invoke('study:feedback-save', draft),
  captureFeedback: () => ipcRenderer.invoke('study:feedback-image'),
  exportFeedback: draft => ipcRenderer.invoke('study:feedback-export', draft),
  navigate: (action) => ipcRenderer.invoke('study:navigate', action),
  revealData: () => ipcRenderer.invoke('study:reveal-data'),
  assistant: () => ipcRenderer.invoke('study:assistant'),
  bootSettings: () => ipcRenderer.invoke('study:boot-settings'),
  saveBootSettings: (patch) => ipcRenderer.invoke('study:boot-save-settings', patch),
  replayBoot: () => ipcRenderer.invoke('study:boot-replay'),
  onState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('study:state', handler);
    return () => ipcRenderer.removeListener('study:state', handler);
  },
});
