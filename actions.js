// Boutons affichés quand l'orbe s'ouvre. La liste est dans %APPDATA%\orbiz\actions.json (créée au premier lancement
// avec les boutons par défaut ci-dessous) : on y ajoute ses propres raccourcis, ils ne sont jamais dans le code.
//
// Types (`kind`) :
//   overlay   { overlay: "chat" | "notes" | "browser" }        fenêtre d'Orbiz
//   iris      { app: "<id iris-link>", exe: "Dossier/chemin.exe" } ou { app, electron: "Dossier" }  app du dossier Iris
//   irisbrowser                                                  IrisBrowser
//   exe       { path, args? }                                    programme
//   open      { path }  (chemin absolu ou relatif au menu Démarrer commun)   raccourci / fichier
//   folder    { items: [ …boutons… ] }                           dossier : un clic ouvre un autre anneau avec ses boutons
//                                                                (dossiers dans des dossiers possibles ; icône par défaut : folder)
// icon = clé d'une icône de src/icons.js. Les id doivent être uniques dans tout l'arbre.
const { app, shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const overlays = require('./overlays');
const irisApps = require('../iris-link/assistant');
const irisRegistry = require('../iris-link/registry');

const IRIS_ROOT = path.join(__dirname, '..');
const IRIS_EXE = path.join(IRIS_ROOT, 'IrisBrowser', 'dist', 'IrisBrowser', 'IrisBrowser.exe');
const START_MENU = 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs';

const DEFAULTS = [
  { id: 'iris', label: 'Iris Browser', icon: 'globe', kind: 'irisbrowser' },
  { id: 'chatgpt', label: 'ChatGPT', icon: 'chat', kind: 'overlay', overlay: 'chat' },
  { id: 'notes', label: 'Notes', icon: 'notes', kind: 'overlay', overlay: 'notes' },
  { id: 'browser', label: 'Mini Browser', icon: 'browser', kind: 'overlay', overlay: 'browser' },
  { id: 'musique', label: 'Musique', icon: 'music', kind: 'folder', items: [
    { id: 'irisdj', label: 'IrisDJ', icon: 'disc', kind: 'iris', app: 'irisdj', exe: 'IrisDJ/target/release/irisdj.exe' },
    { id: 'irisstudio', label: 'IrisStudio', icon: 'steps', kind: 'iris', app: 'irisstudio', exe: 'IrisStudio/target/release/irisstudio.exe' },
    { id: 'irisprog', label: 'IrisProg', icon: 'whale', kind: 'iris', app: 'irisprog', exe: 'IrisProg/target/release/irisprog.exe' },
  ] },
  { id: 'etudes', label: 'Études', icon: 'grades', kind: 'folder', items: [
    { id: 'revision', label: 'Révision', icon: 'book', kind: 'iris', app: 'revision', electron: 'revision' },
    { id: 'irislab', label: 'IrisLab', icon: 'atom', kind: 'iris', app: 'irislab', exe: 'IrisLab/target/release/irislab.exe' },
  ] },
  { id: 'calc', label: 'Calculatrice', icon: 'calc', kind: 'exe', path: 'calc.exe' },
];

const file = () => path.join(app.getPath('userData'), 'actions.json');

function list() {
  try {
    const v = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (Array.isArray(v)) return v;
  } catch {}
  try { fs.writeFileSync(file(), JSON.stringify(DEFAULTS, null, 2)); } catch {}
  return DEFAULTS;
}

// Pour la page : id, label, icon (+ items pour un dossier).
function pub(arr) {
  return (Array.isArray(arr) ? arr : []).map((a) =>
    a.kind === 'folder'
      ? { id: a.id, label: a.label, icon: a.icon || 'folder', folder: true, items: pub(a.items) }
      : { id: a.id, label: a.label, icon: a.icon });
}
const publicList = () => pub(list());

// Cherche un bouton dans tout l'arbre (dossiers compris).
function find(arr, id) {
  for (const a of Array.isArray(arr) ? arr : []) {
    if (a.id === id) return a;
    if (a.kind === 'folder') {
      const f = find(a.items, id);
      if (f) return f;
    }
  }
  return null;
}

// Journal des boutons cliqués (%APPDATA%\orbiz\actions.log, gardé court) : pour comprendre un raccourci qui « n'ouvre rien ».
function log(msg) {
  const f = path.join(app.getPath('userData'), 'actions.log');
  try {
    if (fs.existsSync(f) && fs.statSync(f).size > 200000) fs.unlinkSync(f);
    const d = new Date();
    const p = (n, w = 2) => String(n).padStart(w, '0');
    const t = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
    fs.appendFileSync(f, `${t} ${msg}\n`);
  } catch {}
}

function launch(what, command, args = [], opts = {}) {
  try {
    const c = spawn(command, args, { detached: true, stdio: 'ignore', ...opts });
    c.on('error', (e) => log(`  ÉCHEC ${what} : ${e.message}`));
    c.unref();
    if (c.pid) log(`  lancé ${what} (pid ${c.pid})`);
  } catch (e) {
    log(`  ÉCHEC ${what} : ${e.message}`);
  }
}

async function run(id) {
  log(`clic « ${id} »`);
  const a = find(list(), id);
  if (!a) return log('  bouton introuvable dans actions.json');
  switch (a.kind) {
    case 'folder':
      return log('  dossier (ouvert dans l’anneau)');
    case 'overlay':
      return overlays.open(a.overlay);
    case 'irisbrowser':
      return launch(IRIS_EXE, IRIS_EXE);
    case 'exe':
      return launch(a.path, a.path, Array.isArray(a.args) ? a.args : []);
    case 'open': {
      const rel = String(a.path || '').replace(/\//g, '\\');
      const p = path.isAbsolute(rel) ? rel : path.join(START_MENU, rel);
      log(`  ouverture de ${p} (existe : ${fs.existsSync(p)})`);
      const err = await shell.openPath(p);
      if (err) log(`  ÉCHEC : ${err}`);
      return;
    }
    case 'iris': {
      let l;
      if (a.exe) {
        const rel = a.exe.replace(/\//g, '\\');
        l = { command: path.join(IRIS_ROOT, rel), args: [], cwd: path.join(IRIS_ROOT, rel.split('\\')[0]) };
      } else {
        const dir = path.join(IRIS_ROOT, a.electron);
        l = { command: path.join(dir, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [dir], cwd: dir };
      }
      // remet la fenêtre devant si elle est ouverte, sinon la lance
      if (await irisApps.isRunning(a.app)) {
        await irisApps.open(a.app);
        return log(`  ${a.app} déjà ouvert, remis devant`);
      }
      if (!fs.existsSync(l.command)) return log(`  ÉCHEC : introuvable ${l.command}`);
      irisRegistry.launch(l);
      return log(`  lancement de ${l.command}`);
    }
    default:
      return log(`  type inconnu : ${a.kind}`);
  }
}

module.exports = { list, publicList, run, log };
