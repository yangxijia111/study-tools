'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cSyntax', {
  check: (source) => ipcRenderer.invoke('c-syntax:check', source),
});
contextBridge.exposeInMainWorld('cNative', {
  run: (request) => ipcRenderer.invoke('c-native:run', request),
  cancel: (id) => ipcRenderer.invoke('c-native:cancel', id),
});
