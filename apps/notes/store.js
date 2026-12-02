// Notes d'Orbiz côté processus principal : la seule copie qui fait foi.
// La fenêtre Notes et la synchro iPhone passent toutes les deux par ici,
// note par note, pour ne jamais s'écraser l'une l'autre.
//   notes.json       tableau des notes vivantes { id, title, body, created, updated }
//   notes-sync.json  { tombstones: { id: date }, devices: { <id téléphone>: { name, key, bases, lastSync } } }
const { app } = require('electron');
const EventEmitter = require('events');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const notesFile = () => path.join(app.getPath('userData'), 'notes.json');
const syncFile = () => path.join(app.getPath('userData'), 'notes-sync.json');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

// écriture atomique (un fichier à moitié écrit ne doit jamais remplacer le bon)
function writeJson(file, data, pretty) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, pretty ? 2 : 0));
  fs.renameSync(tmp, file);
}

// Empreinte du contenu, identique à celle de l'app iPhone (SHA-256 de titre \0 texte).
function hashNote(n) {
  return crypto.createHash('sha256')
    .update(`${n.title || ''}\u0000${n.body || ''}`, 'utf8')
    .digest('hex').slice(0, 16);
}

function clean(n) {
  const now = new Date().toISOString();
  return {
    id: String(n.id),
    title: String(n.title ?? ''),
    body: String(n.body ?? ''),
    created: n.created || now,
    updated: n.updated || now,
  };
}

class Store extends EventEmitter {
  constructor() {
    super();
    const loaded = readJson(notesFile(), []);
    this.notes = Array.isArray(loaded) ? loaded.filter((n) => n && n.id).map(clean) : [];
    const s = readJson(syncFile(), {});
    this.sync = { tombstones: s.tombstones || {}, devices: s.devices || {} };
  }

  list() { return this.notes.map((n) => ({ ...n })); }
  get(id) { return this.notes.find((n) => n.id === id) || null; }

  // état d'une note pour la synchro : empreinte, '-' si supprimée, null si inconnue
  state(id) {
    const n = this.get(id);
    if (n) return hashNote(n);
    return this.sync.tombstones[id] ? '-' : null;
  }

  saveNotes() { writeJson(notesFile(), this.notes, true); }
  saveSync() { writeJson(syncFile(), this.sync, false); }

  // origin : 'local' (fenêtre Notes) ou 'sync' (téléphone)
  upsert(note, origin = 'local') {
    const n = clean(note);
    const i = this.notes.findIndex((x) => x.id === n.id);
    if (i >= 0) {
      if (hashNote(this.notes[i]) === hashNote(n) && this.notes[i].updated === n.updated) return;
      this.notes[i] = n;
    } else {
      this.notes.unshift(n);
    }
    if (this.sync.tombstones[n.id]) { delete this.sync.tombstones[n.id]; this.saveSync(); }
    this.saveNotes();
    this.emit('change', origin);
  }

  remove(id, origin = 'local') {
    const had = this.notes.some((n) => n.id === id);
    this.notes = this.notes.filter((n) => n.id !== id);
    this.sync.tombstones[id] = new Date().toISOString();
    this.saveSync();
    if (had) this.saveNotes();
    this.emit('change', origin);
  }
}

module.exports = { Store, hashNote };
