const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlay', {
  hide: () => ipcRenderer.send('overlay:hide'),
  onShown: (cb) => ipcRenderer.on('overlay:shown', () => cb()),
  // transparence du fond gérée par la page : seulement mémorisée
  saveOpacity: (v) => ipcRenderer.send('overlay:save-opacity', v),
  getOpacity: () => ipcRenderer.invoke('overlay:get-opacity'),
});

contextBridge.exposeInMainWorld('chat', {
  getSettings: () => ipcRenderer.invoke('chat:get-settings'),
  saveSettings: (s) => ipcRenderer.invoke('chat:save-settings', s),
  listModels: () => ipcRenderer.invoke('chat:list-models'),
  getUsage: () => ipcRenderer.invoke('chat:get-usage'),
  resetUsage: () => ipcRenderer.invoke('chat:reset-usage'),
  send: (id, text, from) => ipcRenderer.send('chat:send', { id, text, from }),
  stop: (id) => ipcRenderer.send('chat:stop', id),
  newChat: () => ipcRenderer.send('chat:new'),
  onDelta: (cb) => ipcRenderer.on('chat:delta', (_e, d) => cb(d)),
  onDone: (cb) => ipcRenderer.on('chat:done', (_e, d) => cb(d)),
  onError: (cb) => ipcRenderer.on('chat:error', (_e, d) => cb(d)),
  onStatus: (cb) => ipcRenderer.on('chat:status', (_e, d) => cb(d)),
  onExternal: (cb) => ipcRenderer.on('chat:external', (_e, d) => cb(d)),
});
