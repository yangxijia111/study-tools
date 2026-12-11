'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('bootAnimation', {
  getSettings: () => ipcRenderer.invoke('boot:settings'),
  readyToPlay: () => ipcRenderer.invoke('boot:ready'),
  setMuted: (muted) => ipcRenderer.invoke('boot:muted', muted),
  leaving: () => ipcRenderer.invoke('boot:leaving'),
  finish: (reason) => ipcRenderer.invoke('boot:finish', reason),
});
