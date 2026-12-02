// Synchro des notes avec l'app iPhone « Iris Notes » par Bluetooth LE.
//
// Le PC est la borne (périphérique GATT, exe iris-ble des iris-briques) ; l'iPhone s'y
// connecte tout seul dès qu'il est à portée, même en 4G et en arrière-plan. Chacun garde
// sa copie des notes ; à chaque rencontre (puis à chaque modification tant qu'ils restent
// proches), on fusionne note par note.
//
// Trames BLE : 1er octet = 1 si dernier morceau, puis le morceau.
// Message : 1er octet = 0 (JSON en clair) ou 1 (AES-256-GCM : nonce 12 | chiffré | tag 16).
// Appairage : ECDH P-256, code à 6 chiffres affiché des deux côtés, accepté sur le PC.
//
// Synchro (toujours lancée par le téléphone) :
//   tel → manifest {notes:[{id,h}], tomb:[id]}   PC → need {ids}
//   tel → notes {notes:[…]}                       PC → apply {sid, upsert, del}
//   tel → applied {sid, skipped}                  (le PC retient alors l'état commun = « base »)
// Base = dernier état commun d'une note : seul le côté qui s'en écarte a changé ; si les deux
// ont changé, la plus récente garde la note et l'autre devient une copie « (version …) ».
const { app, safeStorage } = require('electron');
const { spawn } = require('child_process');
const EventEmitter = require('events');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { hashNote } = require('./store');

const SERVICE = 'b5a9e3c0-7d1f-4f6e-9a21-3c8e5d0f1a01';
const RX = 'b5a9e3c0-7d1f-4f6e-9a21-3c8e5d0f1a02'; // le téléphone écrit
const TX = 'b5a9e3c0-7d1f-4f6e-9a21-3c8e5d0f1a03'; // le PC notifie
const EXE = path.join(__dirname, '..', '..', '..', 'iris-briques', 'target', 'release', 'iris-ble.exe');
const LOG = () => path.join(app.getPath('userData'), 'notes-sync.log');

function log(...a) {
  try {
    fs.appendFileSync(LOG(), `${new Date().toISOString()} ${a.join(' ')}\n`);
  } catch {}
}

const sha = (...parts) => crypto.createHash('sha256').update(Buffer.concat(parts)).digest();

function seal(key, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final()]);
  return Buffer.concat([Buffer.from([1]), iv, ct, c.getAuthTag()]);
}

function open(key, data) {
  const iv = data.subarray(0, 12);
  const tag = data.subarray(data.length - 16);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  const plain = Buffer.concat([d.update(data.subarray(12, data.length - 16)), d.final()]);
  return JSON.parse(plain.toString('utf8'));
}

class Sync extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.proc = null;
    this.ble = 'off'; // off | ready | error
    this.sessions = new Map(); // client BLE → session
    this.pairing = null; // { client, dev, name, code, key }
    this.flush = async () => {};
    this.pingTimer = null;
    store.on('change', (origin) => {
      if (origin === 'local') {
        clearTimeout(this.pingTimer);
        this.pingTimer = setTimeout(() => this.pingPhones(), 1500);
      }
    });
  }

  // ---------- processus Bluetooth ----------
  start() {
    if (this.proc) return;
    if (!fs.existsSync(EXE)) {
      log('iris-ble.exe introuvable :', EXE);
      this.ble = 'error';
      return this.status();
    }
    const p = spawn(EXE, ['--service', SERVICE, '--rx', RX, '--tx', TX], { windowsHide: true });
    this.proc = p;
    let buf = '';
    p.stdout.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        try { this.onEvent(JSON.parse(line)); } catch (e) { log('ligne illisible', line, e.message); }
      }
    });
    p.stderr.on('data', (d) => log('iris-ble stderr', d.toString().trim()));
    p.on('exit', (code) => {
      if (this.proc !== p) return;
      this.proc = null;
      this.sessions.clear();
      this.ble = 'error';
      this.status();
      log('iris-ble arrêté, code', code);
      if (!this.stopping) setTimeout(() => this.start(), 30000);
    });
  }

  stop() {
    this.stopping = true;
    try { this.proc?.stdin.end(); } catch {}
    try { this.proc?.kill(); } catch {}
    this.proc = null;
  }

  restartSoon(ms = 5000) {
    const p = this.proc;
    if (!p) return;
    this.proc = null;
    try { p.kill(); } catch {}
    this.sessions.clear();
    setTimeout(() => this.start(), ms);
  }

  onEvent(e) {
    switch (e.ev) {
      case 'ready':
        this.ble = 'ready';
        this.status();
        break;
      case 'adv':
        log('publicité', e.status);
        // veille de l'ordi, Bluetooth coupé… : on republie un peu plus tard
        if (/^Stopped|^Aborted/.test(e.status) && this.ble === 'ready') this.restartSoon(10000);
        break;
      case 'subscribed':
        log('connecté', e.client, 'max', e.max);
        this.sessions.set(e.client, { client: e.client, max: e.max || 20, inbox: [], dev: null });
        break;
      case 'unsubscribed':
        log('déconnecté', e.client);
        this.sessions.delete(e.client);
        if (this.pairing?.client === e.client) this.pairing = null;
        this.status();
        break;
      case 'data':
        this.onChunk(e.client, Buffer.from(e.b64, 'base64'));
        break;
      case 'error':
        log('erreur', e.msg);
        break;
      case 'fatal':
        log('fatal', e.msg);
        this.ble = 'error';
        this.status();
        break;
    }
  }

  // ---------- trames ----------
  onChunk(client, chunk) {
    let s = this.sessions.get(client);
    if (!s) { // écriture avant l'abonnement : on crée la session quand même
      s = { client, max: 20, inbox: [], dev: null };
      this.sessions.set(client, s);
    }
    if (!chunk.length) return;
    s.inbox.push(chunk.subarray(1));
    if (chunk[0] & 1) {
      const msg = Buffer.concat(s.inbox);
      s.inbox = [];
      this.onMessage(s, msg).catch((e) => log('message', e.stack || e.message));
    }
  }

  sendRaw(s, data) {
    if (!this.proc) return;
    const size = Math.max(19, (s.max || 20) - 1);
    for (let i = 0; i < data.length || i === 0; i += size) {
      const part = data.subarray(i, i + size);
      const last = i + size >= data.length ? 1 : 0;
      const frame = Buffer.concat([Buffer.from([last]), part]);
      this.proc.stdin.write(JSON.stringify({ cmd: 'send', client: s.client, b64: frame.toString('base64') }) + '\n');
      if (last) break;
    }
  }

  sendClear(s, obj) { this.sendRaw(s, Buffer.concat([Buffer.from([0]), Buffer.from(JSON.stringify(obj), 'utf8')])); }
  sendSecure(s, obj) { this.sendRaw(s, seal(s.key, { ...obj, s: s.nonce })); }

  // ---------- appareils ----------
  deviceKey(dev) {
    const d = this.store.sync.devices[dev];
    if (!d?.key) return null;
    try { return Buffer.from(safeStorage.decryptString(Buffer.from(d.key, 'base64')), 'base64'); } catch { return null; }
  }

  // ---------- messages ----------
  async onMessage(s, msg) {
    if (msg[0] === 0) return this.onClear(s, JSON.parse(msg.subarray(1).toString('utf8')));
    if (msg[0] !== 1 || !s.key) return;
    let m;
    try { m = open(s.key, msg.subarray(1)); } catch {
      log('déchiffrement impossible', s.dev);
      return this.sendClear(s, { t: 'err', m: 'key' });
    }
    if (m.s !== s.nonce) return log('message d\'une autre session ignoré');
    return this.onSecure(s, m);
  }

  onClear(s, m) {
    if (m.t === 'hello') {
      s.dev = String(m.dev || '');
      s.name = String(m.name || 'iPhone').slice(0, 60);
      s.nonce = crypto.randomBytes(12).toString('base64');
      s.key = this.deviceKey(s.dev);
      this.sendClear(s, { t: 'hi', v: 1, name: os.hostname(), paired: !!s.key, nonce: s.nonce });
      if (s.key) {
        const d = this.store.sync.devices[s.dev];
        if (d.name !== s.name) { d.name = s.name; this.store.saveSync(); }
      }
      this.status();
      return;
    }
    if (m.t === 'pair' && s.dev) {
      const phonePub = Buffer.from(String(m.pub || ''), 'base64');
      const ecdh = crypto.createECDH('prime256v1');
      ecdh.generateKeys();
      const pcPub = ecdh.getPublicKey();
      let secret;
      try { secret = ecdh.computeSecret(phonePub); } catch { return this.sendClear(s, { t: 'pair-no' }); }
      const key = sha(Buffer.from('iris-notes/key'), secret, phonePub, pcPub);
      const c = sha(Buffer.from('iris-notes/code'), secret, phonePub, pcPub).readUInt32BE(0) % 1000000;
      const code = String(c).padStart(6, '0');
      this.pairing = { client: s.client, dev: s.dev, name: s.name, code, key };
      this.sendClear(s, { t: 'pair-pub', pub: pcPub.toString('base64') });
      log('demande d\'appairage', s.name);
      this.status();
      this.emit('pairing');
    }
  }

  // réponse de l'utilisateur dans la fenêtre Notes
  answerPairing(accept) {
    const p = this.pairing;
    this.pairing = null;
    if (!p) return this.status();
    const s = this.sessions.get(p.client);
    if (accept) {
      this.store.sync.devices[p.dev] = {
        name: p.name,
        key: safeStorage.encryptString(p.key.toString('base64')).toString('base64'),
        bases: {},
        lastSync: null,
      };
      this.store.saveSync();
      log('appairé', p.name);
      if (s && s.dev === p.dev) {
        s.key = p.key;
        this.sendSecure(s, { t: 'paired' });
      }
    } else if (s) {
      this.sendClear(s, { t: 'pair-no' });
    }
    this.status();
  }

  forget(dev) {
    delete this.store.sync.devices[dev];
    this.store.saveSync();
    for (const s of this.sessions.values()) if (s.dev === dev) s.key = null;
    this.status();
  }

  pingPhones() {
    for (const s of this.sessions.values()) {
      if (!s.key) continue;
      if (s.syncing) s.again = true; // renvoyé à la fin de la synchro en cours
      else this.sendSecure(s, { t: 'changed' });
    }
  }

  async onSecure(s, m) {
    const dev = this.store.sync.devices[s.dev];
    if (!dev) return;
    if (m.t === 'manifest') {
      await this.flush(); // la fenêtre Notes enregistre ce qui est en cours de frappe
      s.plan = this.plan(dev, m);
      s.syncing = true;
      this.status();
      this.sendSecure(s, { t: 'need', ids: s.plan.need });
    } else if (m.t === 'notes' && s.plan) {
      const out = this.merge(s.plan, Array.isArray(m.notes) ? m.notes : []);
      s.pendingBases = { sid: out.sid, bases: out.bases };
      this.sendSecure(s, { t: 'apply', sid: out.sid, upsert: out.upsert, del: out.del });
    } else if (m.t === 'applied' && s.pendingBases && m.sid === s.pendingBases.sid) {
      const skipped = new Set(Array.isArray(m.skipped) ? m.skipped : []);
      for (const [id, h] of Object.entries(s.pendingBases.bases)) {
        if (!skipped.has(id)) dev.bases[id] = h;
      }
      dev.lastSync = new Date().toISOString();
      this.store.saveSync();
      s.pendingBases = null;
      s.plan = null;
      s.syncing = false;
      log('synchro faite avec', s.name, skipped.size ? `(${skipped.size} ignorées)` : '');
      this.status();
      if (s.again) { s.again = false; this.sendSecure(s, { t: 'changed' }); }
    }
  }

  // Compare le manifeste du téléphone, l'état du PC et la base commune.
  plan(dev, m) {
    const P = new Map();
    for (const n of m.notes || []) if (n && n.id) P.set(String(n.id), String(n.h));
    for (const id of m.tomb || []) if (!P.has(id)) P.set(String(id), '-');
    const ids = new Set([...P.keys(), ...this.store.notes.map((n) => n.id), ...Object.keys(this.store.sync.tombstones)]);
    const plan = { P, C: new Map(), need: [], conflicts: [], toPhone: [], delPhone: [], delPc: [], equal: [] };
    for (const id of ids) {
      const p = P.has(id) ? P.get(id) : null;
      const c = this.store.state(id);
      const b = dev.bases[id] ?? null;
      plan.C.set(id, c);
      if (p === c) { plan.equal.push(id); continue; }
      if (p === null) { if (c !== '-') plan.toPhone.push(id); continue; }
      if (c === null) { if (p !== '-') plan.need.push(id); continue; }
      if (p === b) { (c === '-' ? plan.delPhone : plan.toPhone).push(id); continue; } // seul le PC a changé
      if (c === b) { (p === '-' ? plan.delPc : plan.need).push(id); continue; } // seul le téléphone a changé
      // les deux ont changé
      if (p === '-') { plan.toPhone.push(id); continue; } // supprimée là-bas, modifiée ici : on la garde
      if (c === '-') { plan.need.push(id); continue; } // supprimée ici, modifiée là-bas : on la garde
      plan.need.push(id);
      plan.conflicts.push(id);
    }
    return plan;
  }

  merge(plan, phoneNotes) {
    const got = new Map();
    for (const n of phoneNotes) if (n && n.id) got.set(String(n.id), n);
    const bases = {};
    const upsert = new Map();
    const del = [];
    const conflicts = new Set(plan.conflicts);

    for (const id of plan.equal) bases[id] = plan.P.get(id);
    for (const id of plan.delPc) {
      this.store.remove(id, 'sync');
      bases[id] = '-';
    }
    for (const id of plan.need) {
      const pn = got.get(id);
      if (!pn) continue;
      const cn = this.store.get(id);
      // modifiée ici pendant la synchro : on la traite comme un conflit
      const isConflict = cn && (conflicts.has(id) || hashNote(cn) !== plan.C.get(id));
      if (!isConflict) {
        this.store.upsert(pn, 'sync');
        bases[id] = hashNote(pn);
        continue;
      }
      if (hashNote(cn) === hashNote(pn)) { bases[id] = hashNote(pn); continue; }
      const phoneNewer = new Date(pn.updated) > new Date(cn.updated);
      const winner = phoneNewer ? pn : cn;
      const loser = phoneNewer ? cn : pn;
      const copy = {
        ...loser,
        id: `${id}~${hashNote(loser).slice(0, 6)}`,
        title: `${loser.title || 'Sans titre'} (version ${phoneNewer ? 'PC' : 'iPhone'})`,
      };
      this.store.upsert(winner, 'sync');
      this.store.upsert(copy, 'sync');
      upsert.set(id, this.store.get(id));
      upsert.set(copy.id, this.store.get(copy.id));
    }
    for (const id of plan.toPhone) {
      const n = this.store.get(id);
      if (n) upsert.set(id, n);
    }
    for (const id of plan.delPhone) {
      if (this.store.state(id) === '-') { del.push(id); bases[id] = '-'; } else {
        const n = this.store.get(id); // recréée entre-temps
        if (n) upsert.set(id, n);
      }
    }
    for (const [id, n] of upsert) bases[id] = hashNote(n);
    return { sid: crypto.randomBytes(6).toString('hex'), upsert: [...upsert.values()], del, bases };
  }

  // ---------- état pour la fenêtre Notes ----------
  snapshot() {
    const devices = Object.entries(this.store.sync.devices).map(([id, d]) => {
      const s = [...this.sessions.values()].find((x) => x.dev === id && x.key);
      return { id, name: d.name, lastSync: d.lastSync, near: !!s, syncing: !!s?.syncing };
    });
    const p = this.pairing;
    return { ble: this.ble, devices, pairing: p ? { name: p.name, code: p.code } : null };
  }

  status() { this.emit('status', this.snapshot()); }
}

module.exports = { Sync };
