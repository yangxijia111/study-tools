'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const invoke = (name, ...args) => ipcRenderer.invoke(`assistant:${name}`, ...args);
contextBridge.exposeInMainWorld('studyAssistant', {
  getSettings: () => invoke('settings'), saveSettings: (value) => invoke('save-settings', value),
  probeConnection: (value) => invoke('probe-connection', value),
  testModel: (value) => invoke('test-model', value),
  saveProvider: (provider) => invoke('save-settings', { provider }),
  saveModel: (modelEntry) => invoke('save-settings', { modelEntry }),
  addModels: (value) => invoke('save-settings', { addModels: value }),
  removeConfiguration: (value) => invoke('save-settings', { remove: value }),
  getContext: (value) => invoke('context', value),
  getHistory: () => invoke('history'), clear: () => invoke('clear'),
  getConversations: () => invoke('conversations'), newConversation: () => invoke('new-conversation'),
  selectConversation: (id) => invoke('select-conversation', id), updateConversation: (value) => invoke('update-conversation', value),
  getDocuments: () => invoke('documents'), saveDocument: (value) => invoke('save-document', value),
  remember: (value) => invoke('remember', value), exportConversation: (id) => invoke('export-conversation', id),
  ask: (value) => invoke('ask', value), cancel: () => invoke('cancel'),
  capture: () => invoke('capture'), pickImages: () => invoke('pick-images'), pasteImage: () => invoke('paste-image'),
  release: (ids) => invoke('release', ids), show: (open) => invoke('show', open), menu: () => invoke('menu'),
  move: (delta) => invoke('move', delta), copy: (text) => invoke('copy', text),
  resizePanel: (value) => invoke('resize-panel', value),
  dismissBubble: () => invoke('dismiss-bubble'), petReaction: (action) => invoke('pet-reaction', action),
  petSelfTalk: () => invoke('pet-self-talk'),
  onEvent: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('assistant:event', listener);
    return () => ipcRenderer.removeListener('assistant:event', listener);
  },
});
