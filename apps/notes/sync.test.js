// Test de la synchro iPhone sans Bluetooth : un faux iPhone contre sync.js (electron simulé).
// Lancer : node apps/notes/sync.test.js
const Module = require('module');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-'));
const fakeElectron = {
  app: { getPath: () => dir },
  safeStorage: { encryptString: (s) => Buffer.from('E' + s), decryptString: (b) => b.toString().slice(1) },
};
const orig = Module._load;
Module._load = function (req, ...a) { return req === 'electron' ? fakeElectron : orig.call(this, req, ...a); };
const NOTES = __dirname;
const { Store, hashNote } = require(NOTES + '/store');
const { Sync } = require(NOTES + '/sync');

const store = new Store();
const sync = new Sync(store);
const sent = [];
sync.proc = { stdin: { write: (l) => sent.push(JSON.parse(l)) } };
sync.onEvent({ ev: 'subscribed', client: 'C1', max: 50 });

// ---- téléphone ----
const phone = { notes: new Map(), tomb: new Set(), key: null, nonce: null };
function phoneSend(buf) {
  const size = 40;
  for (let i = 0; i < buf.length; i += size) {
    const last = i + size >= buf.length ? 1 : 0;
    sync.onEvent({ ev: 'data', client: 'C1', b64: Buffer.concat([Buffer.from([last]), buf.subarray(i, i + size)]).toString('base64') });
  }
}
const clear = (o) => phoneSend(Buffer.concat([Buffer.from([0]), Buffer.from(JSON.stringify(o))]));
function secure(o) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', phone.key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify({ ...o, s: phone.nonce })), c.final()]);
  phoneSend(Buffer.concat([Buffer.from([1]), iv, ct, c.getAuthTag()]));
}
function recv() {
  const out = [];
  let parts = [];
  for (const m of sent.splice(0)) {
    const f = Buffer.from(m.b64, 'base64');
    if (f.length > 50) throw new Error('trame trop longue ' + f.length);
    parts.push(f.subarray(1));
    if (f[0] & 1) {
      const msg = Buffer.concat(parts); parts = [];
      if (msg[0] === 0) out.push(JSON.parse(msg.subarray(1)));
      else {
        const d = msg.subarray(1);
        const dc = crypto.createDecipheriv('aes-256-gcm', phone.key, d.subarray(0, 12));
        dc.setAuthTag(d.subarray(d.length - 16));
        out.push(JSON.parse(Buffer.concat([dc.update(d.subarray(12, d.length - 16)), dc.final()])));
      }
    }
  }
  return out;
}
const tick = () => new Promise((r) => setTimeout(r, 30));
const ph = (n) => hashNote(n);

async function doSync() {
  const man = { t: 'manifest', notes: [...phone.notes.values()].map((n) => ({ id: n.id, h: ph(n) })), tomb: [...phone.tomb] };
  secure(man); await tick();
  const [need] = recv(); if (need.t !== 'need') throw new Error('attendu need ' + JSON.stringify(need));
  secure({ t: 'notes', notes: need.ids.map((id) => phone.notes.get(id)) }); await tick();
  const [ap] = recv(); if (ap.t !== 'apply') throw new Error('attendu apply');
  for (const n of ap.upsert) { phone.notes.set(n.id, n); phone.tomb.delete(n.id); }
  for (const id of ap.del) { phone.notes.delete(id); phone.tomb.add(id); }
  secure({ t: 'applied', sid: ap.sid, skipped: [] }); await tick();
  return ap;
}
const note = (id, title, body, t) => ({ id, title, body, created: t, updated: t });
const titles = () => ({ pc: store.list().map((n) => n.title).sort(), phone: [...phone.notes.values()].map((n) => n.title).sort() });
const assert = (c, m) => { if (!c) { console.log('ECHEC', m, JSON.stringify(titles())); process.exit(1); } else console.log('ok', m); };

(async () => {
  store.upsert(note('a', 'PC1', 'texte pc', '2026-11-25T10:00:00Z'));
  phone.notes.set('p', note('p', 'TEL1', 'texte tel é '.repeat(30), '2026-11-25T10:01:00Z'));

  // appairage
  clear({ t: 'hello', dev: 'D1', name: 'iPhone test' }); await tick();
  const [hi] = recv(); phone.nonce = hi.nonce;
  assert(hi.t === 'hi' && hi.paired === false, 'hi non appairé');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  clear({ t: 'pair', pub: ecdh.getPublicKey().toString('base64') }); await tick();
  const [pp] = recv();
  const pcPub = Buffer.from(pp.pub, 'base64');
  const secret = ecdh.computeSecret(pcPub);
  const sha = (...p) => crypto.createHash('sha256').update(Buffer.concat(p)).digest();
  phone.key = sha(Buffer.from('iris-notes/key'), secret, ecdh.getPublicKey(), pcPub);
  const code = String(sha(Buffer.from('iris-notes/code'), secret, ecdh.getPublicKey(), pcPub).readUInt32BE(0) % 1000000).padStart(6, '0');
  assert(sync.snapshot().pairing.code === code, 'même code des deux côtés ' + code);
  sync.answerPairing(true); await tick();
  const [paired] = recv();
  assert(paired.t === 'paired', 'appairé');

  await doSync();
  assert(JSON.stringify(titles().pc) === '["PC1","TEL1"]' && JSON.stringify(titles().phone) === '["PC1","TEL1"]', 'échange initial');

  phone.notes.set('p', { ...phone.notes.get('p'), body: 'modifié sur tel', updated: '2026-11-25T11:00:00Z' });
  await doSync();
  assert(store.get('p').body === 'modifié sur tel', 'modif tel vers PC');

  store.upsert({ ...store.get('a'), body: 'modifié sur PC', updated: '2026-11-25T11:05:00Z' });
  await doSync();
  assert(phone.notes.get('a').body === 'modifié sur PC', 'modif PC vers tel');
  store.remove('a');
  await doSync();
  assert(!phone.notes.has('a') && phone.tomb.has('a'), 'suppression PC vers tel');

  phone.notes.delete('p'); phone.tomb.add('p');
  await doSync();
  assert(!store.get('p'), 'suppression tel vers PC');

  store.upsert(note('c', 'Conflit', 'v0', '2026-11-25T12:00:00Z'));
  await doSync();
  store.upsert({ ...store.get('c'), body: 'version PC', updated: '2026-11-25T12:10:00Z' });
  phone.notes.set('c', { ...phone.notes.get('c'), body: 'version tel', updated: '2026-11-25T12:20:00Z' });
  await doSync();
  const t = titles();
  assert(store.get('c').body === 'version tel' && t.pc.includes('Conflit (version PC)') && t.phone.includes('Conflit (version PC)'), 'conflit : les deux versions gardées');
  const ap = await doSync();
  assert(ap.upsert.length === 0 && ap.del.length === 0 && store.list().length === 2, 'synchro stable, pas de doublon');

  phone.notes.delete('c'); phone.tomb.add('c');
  store.upsert({ ...store.get('c'), body: 'encore PC', updated: '2026-11-25T13:00:00Z' });
  await doSync();
  assert(phone.notes.get('c')?.body === 'encore PC', 'modif PC gagne sur suppression tel');

  const good = phone.key; phone.key = crypto.randomBytes(32);
  secure({ t: 'manifest', notes: [], tomb: [] }); await tick();
  phone.key = good;
  const raw = sent.splice(0); const f = Buffer.from(raw[0].b64, 'base64');
  assert(JSON.parse(f.subarray(2)).t === 'err', 'clé fausse refusée');

  store.upsert({ ...store.get('c'), body: 'ping', updated: '2026-11-25T14:00:00Z' }, 'local');
  await new Promise((r) => setTimeout(r, 1700));
  assert(recv()[0]?.t === 'changed', 'ping changed envoyé au tel');
  console.log('fichiers :', fs.readdirSync(dir));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
