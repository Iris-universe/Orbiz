const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlay', {
  hide: () => ipcRenderer.send('overlay:hide'),
  onShown: (cb) => ipcRenderer.on('overlay:shown', () => cb()),
  // transparence du fond gérée par la page : seulement mémorisée
  saveOpacity: (v) => ipcRenderer.send('overlay:save-opacity', v),
  getOpacity: () => ipcRenderer.invoke('overlay:get-opacity'),
});

contextBridge.exposeInMainWorld('notes', {
  load: () => ipcRenderer.invoke('notes:load'),
  save: (data) => ipcRenderer.invoke('notes:save', data),
});
