// Liste des options affichées quand l'orbe s'ouvre.
// Pour ajouter un raccourci : ajoute un objet ici (icon = clé d'une icône dans src/icons.js).
const { shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const overlays = require('./overlays');
const irisApps = require('../iris-link/assistant');
const irisRegistry = require('../iris-link/registry');

const IRIS_EXE = path.join(__dirname, '..', 'IrisBrowser', 'dist', 'IrisBrowser', 'IrisBrowser.exe');
const openUrl = (url) => () =>
  spawn(IRIS_EXE, [url], { detached: true, stdio: 'ignore' }).unref();
const runExe = (exe, args = []) => () =>
  spawn(exe, args, { detached: true, stdio: 'ignore' }).unref();
// Ouvre un raccourci du menu Démarrer (marche aussi pour les raccourcis d'installeur MSI).
const START_MENU = 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs';
const openShortcut = (rel) => () => shell.openPath(`${START_MENU}\\${rel}`);

module.exports = [
  {
    id: 'iris',
    label: 'Iris Browser',
    icon: 'globe',
    run: () => spawn(IRIS_EXE, [], { detached: true, stdio: 'ignore' }).unref(),
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    icon: 'chat',
    run: () => overlays.open('chat'),
  },
  {
    id: 'notes',
    label: 'Notes',
    icon: 'notes',
    run: () => overlays.open('notes'),
  },
  {
    id: 'browser',
    label: 'Mini Browser',
    icon: 'browser',
    run: () => overlays.open('browser'),
  },
  {
    id: 'revision',
    label: 'Révision',
    icon: 'book',
    // Remet la fenêtre devant si elle est ouverte, sinon la lance.
    run: async () => {
      if (await irisApps.isRunning('revision')) return irisApps.open('revision');
      const dir = path.join(__dirname, '..', 'revision');
      irisRegistry.launch({ command: path.join(dir, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [dir], cwd: dir });
    },
  },
  {
    id: 'irisdj',
    label: 'IrisDJ',
    icon: 'disc',
    run: async () => {
      if (await irisApps.isRunning('irisdj')) return irisApps.open('irisdj');
      // version Rust (Tauri) : un seul exécutable
      const dir = path.join(__dirname, '..', 'IrisDJ');
      irisRegistry.launch({ command: path.join(dir, 'target', 'release', 'irisdj.exe'), args: [], cwd: dir });
    },
  },
  {
    id: 'irisstudio',
    label: 'IrisStudio',
    icon: 'steps',
    run: async () => {
      if (await irisApps.isRunning('irisstudio')) return irisApps.open('irisstudio');
      // version Rust (Tauri) : un seul exécutable
      const dir = path.join(__dirname, '..', 'IrisStudio');
      irisRegistry.launch({ command: path.join(dir, 'target', 'release', 'irisstudio.exe'), args: [], cwd: dir });
    },
  },
  {
    id: 'irisprog',
    label: 'IrisProg',
    icon: 'whale',
    run: async () => {
      if (await irisApps.isRunning('irisprog')) return irisApps.open('irisprog');
      // version Rust (Tauri) de l'ancien « Baleinev Prog »
      const dir = path.join(__dirname, '..', 'IrisProg');
      irisRegistry.launch({ command: path.join(dir, 'target', 'release', 'irisprog.exe'), args: [], cwd: dir });
    },
  },
  {
    id: 'calc',
    label: 'Calculatrice',
    icon: 'calc',
    run: runExe('calc.exe'),
  },
  {
    id: 'solidworks',
    label: 'SolidWorks',
    icon: 'cube',
    run: openShortcut('SOLIDWORKS 2024\\SOLIDWORKS 2024.lnk'),
  },
  {
    id: 'granta',
    label: 'Granta EduPack',
    icon: 'atom',
    run: openShortcut('Granta EduPack\\Granta EduPack 2025 R1.lnk'),
  },
];
