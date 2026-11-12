const { app, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const file = () => path.join(app.getPath('userData'), 'notes.json');

function loadNotes() {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')); }
  catch { return []; }
}

function saveNotes(notes) {
  fs.writeFileSync(file(), JSON.stringify(notes, null, 2));
}

function setup() {
  ipcMain.handle('notes:load', () => loadNotes());

  ipcMain.handle('notes:save', (_e, notes) => {
    saveNotes(notes);
    return { ok: true };
  });
}

module.exports = { setup };
