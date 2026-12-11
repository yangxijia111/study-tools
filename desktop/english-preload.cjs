'use strict';
const { contextBridge, ipcRenderer } = require('electron');
// 英语阅读页面与主进程的唯一通道；页面本身运行在沙箱中，无 Node 能力。
// 学习任务（aiRun / aiStatus / aiCancel）由主进程白名单校验任务类型与文本，
// 页面拿不到模型凭证、接口地址，也不能提交任意系统指令。
contextBridge.exposeInMainWorld('flashEnglish', {
  list: () => ipcRenderer.invoke('english:list'),
  saveArticle: (article) => ipcRenderer.invoke('english:save-article', article),
  saveProgress: (patch) => ipcRenderer.invoke('english:save-progress', patch),
  deleteArticle: (id, options) => ipcRenderer.invoke('english:delete-article', id, options),
  restore: (kind, id) => ipcRenderer.invoke('english:restore', kind, id),
  purge: (kind, id) => ipcRenderer.invoke('english:purge', kind, id),
  saveItem: (item) => ipcRenderer.invoke('english:save-item', item),
  deleteItem: (id) => ipcRenderer.invoke('english:delete-item', id),
  grade: (input) => ipcRenderer.invoke('english:grade', input),
  exportFile: () => ipcRenderer.invoke('english:export'),
  importPick: () => ipcRenderer.invoke('english:import-pick'),
  importLibraryPreview: (id) => ipcRenderer.invoke('english:import-library-preview', id),
  importConfirm: (token) => ipcRenderer.invoke('english:import-confirm', token),
  pickTextFile: () => ipcRenderer.invoke('english:pick-text-file'),
  saveNoteToQuickNotes: (draft) => ipcRenderer.invoke('english:save-note', draft),
  addReviewTask: (draft) => ipcRenderer.invoke('english:add-review-task', draft),
  openModule: (moduleId, route) => ipcRenderer.invoke('english:open-module', moduleId, route),
  copyText: (text) => ipcRenderer.invoke('english:copy-text', text),
  // —— 译文 / 检查建议 / 词义缓存 ——
  getTranslation: (docId, targetLang) => ipcRenderer.invoke('english:get-translation', docId, targetLang),
  saveTranslation: (input) => ipcRenderer.invoke('english:save-translation', input),
  getSuggests: (docId) => ipcRenderer.invoke('english:get-suggests', docId),
  saveSuggests: (input) => ipcRenderer.invoke('english:save-suggests', input),
  setSuggestStatuses: (docId, statuses) => ipcRenderer.invoke('english:set-suggest-statuses', docId, statuses),
  setSuggestPreApply: (docId, preApplyText, acceptedIds) => ipcRenderer.invoke('english:set-suggest-preapply', docId, preApplyText, acceptedIds),
  cacheLookupWord: (word) => ipcRenderer.invoke('english:cache-lookup-word', word),
  cacheSaveWord: (word, entry) => ipcRenderer.invoke('english:cache-save-word', word, entry),
  cacheLookupSense: (word, sentence) => ipcRenderer.invoke('english:cache-lookup-sense', word, sentence),
  cacheSaveSense: (word, sentence, entry) => ipcRenderer.invoke('english:cache-save-sense', word, sentence, entry),
  // —— 受控学习任务 ——
  aiStatus: () => ipcRenderer.invoke('english:ai-status'),
  aiRun: (input) => ipcRenderer.invoke('english:ai-run', input),
  aiCancel: (taskId) => ipcRenderer.invoke('english:ai-cancel', taskId),
});
