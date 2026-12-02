const { app, ipcMain } = require('electron');
const { Store } = require('./store');
const { Sync } = require('./sync');

let store = null;
let sync = null;

// overlays.js charge ce fichier : on le requiert au moment de s'en servir
const notesWindow = () => require('../../overlays')._getWindow('notes');

function send(channel, data) {
  const w = notesWindow();
  if (w && !w.webContents.isLoading()) w.webContents.send(channel, data);
}

// Demande à la fenêtre Notes d'enregistrer la frappe en cours (avant une synchro).
let flushWaiters = [];
function flushWindow() {
  const w = notesWindow();
  if (!w || w.webContents.isLoading()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { flushWaiters = flushWaiters.filter((f) => f !== done); resolve(); };
    flushWaiters.push(done);
    setTimeout(done, 500);
    w.webContents.send('notes:flush');
  });
}

let pushTimer = null;
function pushNotesSoon() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => send('notes:changed', store.list()), 80);
}

function setup() {
  store = new Store();
  sync = new Sync(store);
  sync.flush = flushWindow;

  store.on('change', (origin) => { if (origin === 'sync') pushNotesSoon(); });
  sync.on('status', (st) => send('notes:sync-status', st));
  // l'iPhone demande à s'appairer : on montre le code dans la fenêtre Notes
  sync.on('pairing', () => require('../../overlays').open('notes'));

  ipcMain.handle('notes:load', () => store.list());
  ipcMain.handle('notes:upsert', (_e, note) => {
    if (note && note.id) store.upsert(note, 'local');
    return { ok: true };
  });
  ipcMain.handle('notes:remove', (_e, id) => {
    if (id) store.remove(String(id), 'local');
    return { ok: true };
  });
  ipcMain.on('notes:flushed', () => flushWaiters.slice().forEach((f) => f()));
  ipcMain.handle('notes:sync-status', () => sync.snapshot());
  ipcMain.handle('notes:pair-answer', (_e, accept) => sync.answerPairing(!!accept));
  ipcMain.handle('notes:forget', (_e, dev) => sync.forget(String(dev)));

  sync.start();
  app.on('will-quit', () => sync.stop());
}

module.exports = { setup };
