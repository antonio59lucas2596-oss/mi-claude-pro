const { contextBridge, ipcRenderer } = require('electron');
const on = (ch, cb) => ipcRenderer.on(ch, (_e, d) => cb(d));
contextBridge.exposeInMainWorld('api', {
  loadChats: () => ipcRenderer.invoke('chats:load'),
  saveChats: (d) => ipcRenderer.invoke('chats:save', d),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s) => ipcRenderer.invoke('settings:set', s),
  aiStatus: () => ipcRenderer.invoke('ai:status'),
  aiDownload: () => ipcRenderer.invoke('ai:download'),
  chat: (m) => ipcRenderer.invoke('ai:chat', m),
  stop: () => ipcRenderer.invoke('ai:stop'),
  checkUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: (i) => ipcRenderer.invoke('update:install', i),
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
  onToken: (cb) => on('ai:token', cb),
  onProgress: (cb) => on('ai:progress', cb),
  onUpdateAvailable: (cb) => on('update:available', cb),
  onUpdateStatus: (cb) => on('update:status', cb)
});
