const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlay', {
  hide: () => ipcRenderer.send('overlay:hide'),
  onShown: (cb) => ipcRenderer.on('overlay:shown', () => cb()),
  getOpacity: () => ipcRenderer.invoke('overlay:get-opacity'),
  setOpacity: (v) => ipcRenderer.send('overlay:set-opacity', v),
});

contextBridge.exposeInMainWorld('browserOverlay', {
  getPending: () => ipcRenderer.invoke('browser:get-pending'),
  onNavigate: (cb) => ipcRenderer.on('browser:navigate', (_e, url) => cb(url)),
});
