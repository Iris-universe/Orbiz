// Gestion des "apps d'overlay" d'Orbiz : chaque app vit dans apps/<id>/ et s'ouvre
// dans sa propre fenêtre transparente, flottante et redimensionnable.
const { app, BrowserWindow, ipcMain, screen, shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const IRIS_EXE = path.join(__dirname, '..', 'IrisBrowser', 'dist', 'IrisBrowser', 'IrisBrowser.exe');

// Pour ajouter une app : crée apps/<id>/ (index.html + preload.js, et service.js si
// elle a besoin du processus principal), puis déclare-la ici.
const APPS = {
  chat: {
    width: 440,
    height: 620,
    minWidth: 320,
    minHeight: 360,
    service: require('./apps/chat/service'),
  },
  notes: {
    width: 380,
    height: 520,
    minWidth: 300,
    minHeight: 320,
    service: require('./apps/notes/service'),
  },
  browser: {
    width: 520,
    height: 640,
    minWidth: 380,
    minHeight: 360,
    service: require('./apps/browser/service'),
    webviewTag: true,
  },
};

const windows = {};
let quitting = false;
const stateFile = () => path.join(app.getPath('userData'), 'overlays.json');

function loadBounds() {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {
    return {};
  }
}

// Transparence réglée pour une fenêtre (overlays.json → opacity[id]).
function getOpacity(id) {
  const v = loadBounds().opacity?.[id];
  return typeof v === 'number' ? v : null;
}

function saveOpacity(id, value) {
  const all = loadBounds();
  all.opacity = { ...(all.opacity || {}), [id]: value };
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(all));
  } catch {}
}

function saveBounds(id, bounds) {
  const all = loadBounds();
  all[id] = bounds;
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(all));
  } catch {}
}

// Garde la fenêtre sur un écran existant (au cas où un écran a été débranché).
function initialBounds(id, def) {
  const saved = loadBounds()[id];
  if (saved) {
    const wa = screen.getDisplayMatching(saved).workArea;
    const width = Math.min(saved.width, wa.width);
    const height = Math.min(saved.height, wa.height);
    return {
      width,
      height,
      x: Math.min(Math.max(saved.x, wa.x), wa.x + wa.width - width),
      y: Math.min(Math.max(saved.y, wa.y), wa.y + wa.height - height),
    };
  }
  const wa = screen.getPrimaryDisplay().workArea;
  return {
    width: def.width,
    height: def.height,
    x: Math.round(wa.x + wa.width - def.width - 120),
    y: Math.round(wa.y + (wa.height - def.height) / 2),
  };
}

function create(id) {
  const def = APPS[id];
  const win = new BrowserWindow({
    ...initialBounds(id, def),
    minWidth: def.minWidth,
    minHeight: def.minHeight,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    maximizable: false,
    fullscreenable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'apps', id, 'preload.js'),
      backgroundThrottling: false,
      webviewTag: !!def.webviewTag,
    },
  });

  win.setAlwaysOnTop(true, 'floating');
  // mini navigateur : transparence de toute la fenêtre, mémorisée
  if (id === 'browser' && getOpacity(id) != null) win.setOpacity(Math.max(0.15, Math.min(1, getOpacity(id))));
  win.loadFile(path.join(__dirname, 'apps', id, 'index.html'));
  win.once('ready-to-show', () => reveal(win));

  // Les liens s'ouvrent dans Iris Browser, jamais dans l'overlay.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) {
      spawn(IRIS_EXE, [url], { detached: true, stdio: 'ignore' }).unref();
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  // Fermer = cacher : la conversation est conservée jusqu'à ce qu'Orbiz quitte.
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });

  let saveTimer = null;
  const persist = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveBounds(id, win.getBounds()), 400);
  };
  win.on('moved', persist);
  win.on('resized', persist);

  windows[id] = win;
  return win;
}

function reveal(win) {
  win.show();
  win.focus();
  win.webContents.send('overlay:shown');
}

function open(id) {
  const win = windows[id] && !windows[id].isDestroyed() ? windows[id] : create(id);
  if (win.webContents.isLoading()) return; // ready-to-show s'en charge
  reveal(win);
}

function toggle(id) {
  const win = windows[id];
  if (win && !win.isDestroyed() && win.isVisible() && win.isFocused()) win.hide();
  else open(id);
}

function init() {
  for (const def of Object.values(APPS)) def.service?.setup();

  ipcMain.on('overlay:hide', (e) => BrowserWindow.fromWebContents(e.sender)?.hide());
  ipcMain.on('overlay:set-opacity', (e, value) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return;
    win.setOpacity(Math.max(0.15, Math.min(1, value)));
    saveOpacityLater(idOf(win), value);
  });
  ipcMain.on('overlay:save-opacity', (e, value) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) saveOpacityLater(idOf(win), value);
  });
  ipcMain.handle('overlay:get-opacity', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    return win ? getOpacity(idOf(win)) : null;
  });
  app.on('before-quit', () => (quitting = true));
}

const idOf = (win) => Object.keys(windows).find((k) => windows[k] === win);
let opTimer = null;
function saveOpacityLater(id, value) {
  if (!id || !Number.isFinite(Number(value))) return;
  clearTimeout(opTimer);
  opTimer = setTimeout(() => saveOpacity(id, Number(value)), 300);
}

function _getWindow(id) {
  return windows[id] && !windows[id].isDestroyed() ? windows[id] : null;
}

module.exports = { init, open, toggle, _getWindow };
