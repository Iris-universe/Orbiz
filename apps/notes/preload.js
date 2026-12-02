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
  upsert: (note) => ipcRenderer.invoke('notes:upsert', note),
  remove: (id) => ipcRenderer.invoke('notes:remove', id),
  // changements venus de l'iPhone
  onChanged: (cb) => ipcRenderer.on('notes:changed', (_e, list) => cb(list)),
  // le processus principal demande d'enregistrer la frappe en cours
  onFlush: (cb) => ipcRenderer.on('notes:flush', () => { cb(); ipcRenderer.send('notes:flushed'); }),
});

contextBridge.exposeInMainWorld('notesSync', {
  status: () => ipcRenderer.invoke('notes:sync-status'),
  onStatus: (cb) => ipcRenderer.on('notes:sync-status', (_e, st) => cb(st)),
  answer: (accept) => ipcRenderer.invoke('notes:pair-answer', accept),
  forget: (dev) => ipcRenderer.invoke('notes:forget', dev),
});
