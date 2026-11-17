const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orbiz', {
  getActions: () => ipcRenderer.invoke('get-actions'),
  runAction: (id) => ipcRenderer.send('run-action', id),
  setIgnore: (ignore) => ipcRenderer.send('set-ignore', ignore),
  dragStart: () => ipcRenderer.send('drag-start'),
  dragEnd: () => ipcRenderer.send('drag-end'),
  menuOpened: () => ipcRenderer.send('menu-open'),
  menuClosed: () => ipcRenderer.send('menu-close'),
  contextMenu: () => ipcRenderer.send('context-menu'),
  onMotion: (cb) => ipcRenderer.on('motion', (_e, v) => cb(v)),
  onForceClose: (cb) => ipcRenderer.on('force-close', () => cb()),
  // mode discret : l'orbe apparaît (clic sur l'icône de notification) avec les raccourcis ouverts
  onOpenMenu: (cb) => ipcRenderer.on('open-menu', () => cb()),
  onQuitAnimation: (cb) => ipcRenderer.on('quit-animation', () => cb()),
  quitReady: () => ipcRenderer.send('quit-ready'),
});
