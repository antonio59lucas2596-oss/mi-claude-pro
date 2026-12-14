const { contextBridge, ipcRenderer } = require('electron');

// Cada escucha devuelve una función para desactivarla
const on = (ch, cb) => {
  const handler = (_e, d) => cb(d);
  ipcRenderer.on(ch, handler);
  return () => ipcRenderer.removeListener(ch, handler);
};

contextBridge.exposeInMainWorld('api', {
  getLocale: () => ipcRenderer.invoke('app:locale'),
  getVersion: () => ipcRenderer.invoke('app:version'),
  copyText: (t) => ipcRenderer.invoke('clip:copy', t),
  openLink: (u) => ipcRenderer.invoke('link:open', u),
  loadChats: () => ipcRenderer.invoke('chats:load'),
  saveChats: (d) => ipcRenderer.invoke('chats:save', d),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s) => ipcRenderer.invoke('settings:set', s),
  aiStatus: () => ipcRenderer.invoke('ai:status'),
  aiDownload: () => ipcRenderer.invoke('ai:download'),
  chat: (m, o) => ipcRenderer.invoke('ai:chat', m, o),
  stop: () => ipcRenderer.invoke('ai:stop'),
  checkUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  voiceStatus: () => ipcRenderer.invoke('voice:status'),
  voiceDownload: () => ipcRenderer.invoke('voice:download'),
  transcribe: (b) => ipcRenderer.invoke('voice:transcribe', b),
  onVoiceProgress: (cb) => on('voice:progress', cb),
  complete: (m, n) => ipcRenderer.invoke('ai:complete', m, n),
  webSearch: (q) => ipcRenderer.invoke('web:search', q),
  modelsCheck: () => ipcRenderer.invoke('models:check'),
  modelsDownload: (id) => ipcRenderer.invoke('models:download', id),
  modelsUse: (f) => ipcRenderer.invoke('models:use', f),
  onModelProgress: (cb) => on('models:progress', cb),
  docOpen: (lang) => ipcRenderer.invoke('doc:open', lang),
  docContext: (id, q, full) => ipcRenderer.invoke('doc:context', id, q, full),
  docPlan: (id) => ipcRenderer.invoke('doc:plan', id),
  docSummarize: (id, mode, lang) => ipcRenderer.invoke('doc:summarize', id, mode, lang),
  docStop: () => ipcRenderer.invoke('doc:stop'),
  docRemove: (id) => ipcRenderer.invoke('doc:remove', id),
  onDocProgress: (cb) => on('doc:progress', cb),
  onToken: (cb) => on('ai:token', cb),
  onProgress: (cb) => on('ai:progress', cb),
  onUpdateAvailable: (cb) => on('update:available', cb),
  onUpdateStatus: (cb) => on('update:status', cb)
});