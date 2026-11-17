const { app, BrowserWindow, ipcMain, screen, Menu, Tray, nativeImage, globalShortcut } = require('electron');

app.commandLine.appendSwitch('disable-features', 'WebAuthentication');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const ACTIONS = require('./actions');
const overlays = require('./overlays');

const CHAT_SHORTCUT = 'Control+Shift+Space';
const NOTES_SHORTCUT = 'Control+Shift+N';
const BROWSER_SHORTCUT = 'Control+Shift+B';

// La fenêtre est un carré transparent ; l'orbe est dessiné en son centre.
const WIN = 340;
const ORB_R = 32;      // rayon de l'orbe fermé
const OPEN_R = 140;    // rayon de l'orbe ouvert (pour rester entièrement visible)
const FPS = 60;

// Réglages du "feeling"
const FOLLOW = 0.42;       // réactivité du suivi pendant le drag (0..1)
const FRICTION = 0.93;     // glisse après un lancer
const WALL_K = 0.16;       // raideur des bords de l'écran
const WALL_DAMP = 0.78;
const SPRING_K = 0.14;     // ressort pour les déplacements automatiques
const SPRING_DAMP = 0.74;
const MAX_THROW = 70;

let win = null;
let tray = null;
let timer = null;
let menuOpen = false;
let drag = null;          // { ox, oy, samples: [{t,x,y}] }
let anchor = null;        // cible du ressort {x,y}
let beforeMenu = null;    // position à retrouver quand le menu se ferme
const body = { x: 0, y: 0, vx: 0, vy: 0 }; // coin haut-gauche de la fenêtre
// Mode discret (par défaut) : orbe caché ; un clic sur l'icône de notification le fait apparaître
// au-dessus de la zone de notification, anneau ouvert, le temps d'un choix.
let discret = true;
let home = { x: 0, y: 0 };  // position de l'orbe visible (gardée pendant le mode discret)
let lastHide = 0;

// ---------- état persistant ----------

const stateFile = () => path.join(app.getPath('userData'), 'state.json');

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {
    return {};
  }
}

function saveState() {
  try {
    const p = discret ? home : body;
    fs.writeFileSync(stateFile(), JSON.stringify({ x: Math.round(p.x), y: Math.round(p.y), discret }));
  } catch {}
}

// ---------- géométrie ----------

function center() {
  return { x: Math.round(body.x + WIN / 2), y: Math.round(body.y + WIN / 2) };
}

// Bornes du coin haut-gauche pour que l'orbe (rayon r) reste dans la zone de travail.
function limitsFor(point, r) {
  const wa = screen.getDisplayNearestPoint(point).workArea;
  return {
    minX: wa.x - WIN / 2 + r,
    maxX: wa.x + wa.width - WIN / 2 - r,
    minY: wa.y - WIN / 2 + r,
    maxY: wa.y + wa.height - WIN / 2 - r,
  };
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Effet élastique quand on tire l'orbe au-delà du bord.
function rubber(v, min, max) {
  if (v < min) return min - (min - v) * 0.3;
  if (v > max) return max + (v - max) * 0.3;
  return v;
}

function defaultPosition() {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - WIN / 2 - 80, y: wa.y + wa.height - WIN / 2 - 140 };
}

function recenter() {
  if (discret) return summon();
  const p = defaultPosition();
  anchor = { x: p.x, y: p.y };
  startLoop();
}

// Mode discret : fait apparaître l'orbe au-dessus de la zone de notification avec l'anneau ouvert
// (ou le referme s'il est déjà là).
function summon() {
  if (!win || win.isDestroyed()) return;
  if (win.isVisible()) {
    win.webContents.send('force-close');
    return;
  }
  // le clic sur l'icône a d'abord fait perdre le focus à l'orbe (qui s'est caché) : ce clic voulait le fermer
  if (Date.now() - lastHide < 400) return;
  const wa = screen.getPrimaryDisplay().workArea;
  clearInterval(timer);
  timer = null;
  drag = null;
  anchor = null;
  beforeMenu = null;
  body.vx = body.vy = 0;
  body.x = wa.x + wa.width - WIN / 2 - OPEN_R - 12;
  body.y = wa.y + wa.height - WIN / 2 - OPEN_R - 12;
  lastApplied = { x: NaN, y: NaN };
  apply();
  win.show();
  win.focus();
  win.webContents.send('open-menu');
}

function hideLater() {
  setTimeout(() => {
    if (discret && !menuOpen && win && !win.isDestroyed() && win.isVisible()) {
      win.hide();
      lastHide = Date.now();
    }
  }, 220);
}

// Passe du mode discret à l'orbe toujours visible (et inversement), mémorisé.
function setDiscret(on) {
  if (on === discret || !win) return;
  if (on) {
    home = { x: body.x, y: body.y };
  } else {
    clearInterval(timer);
    timer = null;
    drag = null;
    anchor = null;
    beforeMenu = null;
    body.vx = body.vy = 0;
    body.x = home.x;
    body.y = home.y;
    lastApplied = { x: NaN, y: NaN };
    apply();
  }
  discret = on;
  saveState();
  if (on) {
    win.webContents.send('force-close');
    win.hide();
  } else {
    win.showInactive();
  }
}

// ---------- boucle physique ----------

function startLoop() {
  if (!timer) timer = setInterval(tick, 1000 / FPS);
}

function stopLoop() {
  clearInterval(timer);
  timer = null;
  body.vx = body.vy = 0;
  sendMotion();
  saveState();
}

function tick() {
  if (!win || win.isDestroyed()) return;

  if (drag) {
    const c = screen.getCursorScreenPoint();
    const now = Date.now();
    drag.samples.push({ t: now, x: c.x, y: c.y });
    while (drag.samples.length > 2 && now - drag.samples[0].t > 90) drag.samples.shift();

    const lim = limitsFor(c, ORB_R);
    const tx = rubber(c.x - drag.ox, lim.minX, lim.maxX);
    const ty = rubber(c.y - drag.oy, lim.minY, lim.maxY);
    const nx = body.x + (tx - body.x) * FOLLOW;
    const ny = body.y + (ty - body.y) * FOLLOW;
    body.vx = nx - body.x;
    body.vy = ny - body.y;
    body.x = nx;
    body.y = ny;
  } else if (anchor) {
    body.vx = (body.vx + (anchor.x - body.x) * SPRING_K) * SPRING_DAMP;
    body.vy = (body.vy + (anchor.y - body.y) * SPRING_K) * SPRING_DAMP;
    body.x += body.vx;
    body.y += body.vy;
    if (Math.hypot(anchor.x - body.x, anchor.y - body.y) < 0.5 && Math.hypot(body.vx, body.vy) < 0.3) {
      body.x = anchor.x;
      body.y = anchor.y;
      anchor = null;
      apply();
      return stopLoop();
    }
  } else {
    // Glisse libre avec rebonds élastiques sur les bords.
    const lim = limitsFor(center(), menuOpen ? OPEN_R : ORB_R);
    body.vx *= FRICTION;
    body.vy *= FRICTION;
    let outside = false;
    if (body.x < lim.minX || body.x > lim.maxX) {
      body.vx = (body.vx + (clamp(body.x, lim.minX, lim.maxX) - body.x) * WALL_K) * WALL_DAMP;
      outside = true;
    }
    if (body.y < lim.minY || body.y > lim.maxY) {
      body.vy = (body.vy + (clamp(body.y, lim.minY, lim.maxY) - body.y) * WALL_K) * WALL_DAMP;
      outside = true;
    }
    body.x += body.vx;
    body.y += body.vy;
    if (Math.hypot(body.vx, body.vy) < 0.08 && !outside) {
      apply();
      return stopLoop();
    }
  }

  apply();
  sendMotion();
}

let lastApplied = { x: NaN, y: NaN };
function apply() {
  const x = Math.round(body.x);
  const y = Math.round(body.y);
  if (x === lastApplied.x && y === lastApplied.y) return;
  lastApplied = { x, y };
  // setBounds (et pas setPosition) pour éviter que la taille dérive avec le DPI.
  win.setBounds({ x, y, width: WIN, height: WIN });
}

function sendMotion() {
  if (win && !win.isDestroyed()) win.webContents.send('motion', { vx: body.vx, vy: body.vy });
}

// ---------- fenêtre ----------

function createWindow() {
  const saved = loadState();
  let start = Number.isFinite(saved.x) && Number.isFinite(saved.y) ? saved : defaultPosition();
  // Si l'écran sauvegardé n'existe plus, on recolle l'orbe sur un écran valide.
  const lim = limitsFor({ x: start.x + WIN / 2, y: start.y + WIN / 2 }, ORB_R);
  start = { x: clamp(start.x, lim.minX, lim.maxX), y: clamp(start.y, lim.minY, lim.maxY) };
  body.x = start.x;
  body.y = start.y;
  home = { x: start.x, y: start.y };
  discret = saved.discret !== false;

  if (process.platform === 'win32') app.setAppUserModelId('iris.orbiz');
  win = new BrowserWindow({
    icon: path.join(__dirname, 'icon.ico'),
    x: Math.round(start.x),
    y: Math.round(start.y),
    width: WIN,
    height: WIN,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => { if (!discret) win.showInactive(); });

  win.on('blur', () => {
    if (menuOpen) win.webContents.send('force-close');
    win.setAlwaysOnTop(true, 'screen-saver');
  });
}

// ---------- démarrage auto ----------

// Clé Run de l'utilisateur, valeur « Orbiz » : lance Orbiz.vbs (pas de console).
const RUN_KEY = 'HKCU\Software\Microsoft\Windows\CurrentVersion\Run';
let autoStart = false;

function readAutoStart() {
  execFile('reg', ['query', RUN_KEY, '/v', 'Orbiz'], { windowsHide: true }, (err) => { autoStart = !err; });
}

function setAutoStart(on) {
  autoStart = on;
  const vbs = path.join(__dirname, 'Orbiz.vbs');
  const args = on
    ? ['add', RUN_KEY, '/v', 'Orbiz', '/t', 'REG_SZ', '/d', `wscript.exe "${vbs}"`, '/f']
    : ['delete', RUN_KEY, '/v', 'Orbiz', '/f'];
  execFile('reg', args, { windowsHide: true }, () => readAutoStart());
}

function buildMenu() {
  return Menu.buildFromTemplate([
    { label: 'Orbiz', enabled: false },
    { type: 'separator' },
    { label: discret ? 'Raccourcis' : "Recentrer l'orbe", click: recenter },
    { label: 'Orbe toujours visible', type: 'checkbox', checked: !discret, click: (item) => setDiscret(!item.checked) },
    { label: 'ChatGPT', accelerator: CHAT_SHORTCUT, click: () => overlays.open('chat') },
    { label: 'Notes', accelerator: NOTES_SHORTCUT, click: () => overlays.open('notes') },
    { label: 'Mini Browser', accelerator: BROWSER_SHORTCUT, click: () => overlays.open('browser') },
    {
      label: 'Lancer au démarrage de Windows',
      type: 'checkbox',
      checked: autoStart,
      click: (item) => setAutoStart(item.checked),
    },
    { type: 'separator' },
    { label: 'Quitter', click: () => animateQuit() },
  ]);
}

// Petite icône ronde générée en mémoire pour la zone de notification.
function trayIcon() {
  const s = 32;
  const buf = Buffer.alloc(s * s * 4);
  const c = (s - 1) / 2;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const d = Math.hypot(x - c, y - c);
      const a = clamp(14.5 - d, 0, 1);
      const t = clamp(Math.hypot(x - c + 5, y - c + 5) / 20, 0, 1);
      const r = 200 - 110 * t, g = 215 - 145 * t, b = 255 - 25 * t;
      const i = (y * s + x) * 4;
      buf[i] = b * a;
      buf[i + 1] = g * a;
      buf[i + 2] = r * a;
      buf[i + 3] = 255 * a;
    }
  }
  return nativeImage.createFromBitmap(buf, { width: s, height: s });
}

// ---------- IPC ----------

ipcMain.handle('get-actions', () => ACTIONS.publicList());

ipcMain.on('run-action', (_e, id) => {
  ACTIONS.run(id).catch((e) => ACTIONS.log(`  erreur : ${e.message}`));
});

ipcMain.on('set-ignore', (_e, ignore) => {
  if (win) win.setIgnoreMouseEvents(ignore, { forward: true });
});

ipcMain.on('drag-start', () => {
  const c = screen.getCursorScreenPoint();
  anchor = null;
  beforeMenu = null;
  drag = { ox: c.x - body.x, oy: c.y - body.y, samples: [{ t: Date.now(), x: c.x, y: c.y }] };
  startLoop();
});

ipcMain.on('drag-end', () => {
  if (!drag) return;
  const s = drag.samples;
  const first = s[0];
  const last = s[s.length - 1];
  const dt = last.t - first.t;
  if (dt > 0 && Date.now() - last.t < 60) {
    const k = 1000 / FPS / dt;
    body.vx = clamp((last.x - first.x) * k, -MAX_THROW, MAX_THROW);
    body.vy = clamp((last.y - first.y) * k, -MAX_THROW, MAX_THROW);
  }
  drag = null;
  startLoop();
});

ipcMain.on('menu-open', () => {
  menuOpen = true;
  win.focus();
  // Si l'orbe ouvert dépasserait de l'écran, on le décale doucement.
  const lim = limitsFor(center(), OPEN_R);
  const target = { x: clamp(body.x, lim.minX, lim.maxX), y: clamp(body.y, lim.minY, lim.maxY) };
  if (Math.abs(target.x - body.x) > 1 || Math.abs(target.y - body.y) > 1) {
    beforeMenu = { x: body.x, y: body.y };
    anchor = target;
    startLoop();
  }
});

ipcMain.on('menu-close', () => {
  menuOpen = false;
  if (beforeMenu) {
    anchor = beforeMenu;
    beforeMenu = null;
    startLoop();
  }
  if (discret) hideLater();
});

ipcMain.on('context-menu', () => {
  buildMenu().popup({ window: win });
});

// ---------- animation de fermeture ----------

let isQuitting = false;

function animateQuit() {
  if (isQuitting) return;
  isQuitting = true;
  // orbe caché (mode discret) : pas d'animation à montrer
  if (win && !win.isDestroyed() && win.isVisible()) {
    // close the menu if open
    if (menuOpen) win.webContents.send('force-close');
    win.webContents.send('quit-animation');
    // safety timeout — quit even if renderer doesn't respond
    setTimeout(() => app.quit(), 2500);
  } else {
    app.quit();
  }
}

ipcMain.on('quit-ready', () => {
  app.quit();
});

// ---------- app ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', recenter);

  app.whenReady().then(() => {
    overlays.init();
    createWindow();
    globalShortcut.register(CHAT_SHORTCUT, () => overlays.toggle('chat'));
    globalShortcut.register(NOTES_SHORTCUT, () => overlays.toggle('notes'));
    globalShortcut.register(BROWSER_SHORTCUT, () => overlays.toggle('browser'));
    tray = new Tray(trayIcon());
    tray.setToolTip('Orbiz');
    tray.on('click', recenter); // mode discret : ouvre / ferme les raccourcis
    readAutoStart();
    tray.on('right-click', () => tray.popUpContextMenu(buildMenu()));
  });

  app.on('before-quit', saveState);
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
}
