const sidebar = document.getElementById('sidebar');
const titleInput = document.getElementById('note-title');
const bodyInput = document.getElementById('note-body');
const emptyState = document.getElementById('empty-state');
const saveStatus = document.getElementById('save-status');

let allNotes = [];
let activeId = null;
let saveTimer = null;

function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function formatDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  } catch { return ''; }
}

function showEditor(show) {
  titleInput.style.display = show ? '' : 'none';
  bodyInput.style.display = show ? '' : 'none';
  emptyState.style.display = show ? 'none' : '';
}

function renderSidebar() {
  sidebar.innerHTML = '';
  const sorted = [...allNotes].sort((a, b) =>
    new Date(b.updated) - new Date(a.updated));

  for (const note of sorted) {
    const item = document.createElement('button');
    item.className = 'note-item' + (note.id === activeId ? ' active' : '');

    const title = document.createElement('span');
    title.className = 'note-title';
    title.textContent = note.title || 'Sans titre';
    item.appendChild(title);

    const date = document.createElement('span');
    date.className = 'note-date';
    date.textContent = formatDate(note.updated);
    item.appendChild(date);

    const del = document.createElement('button');
    del.className = 'note-del';
    del.textContent = '×';
    del.title = 'Supprimer';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteNote(note.id);
    });
    item.appendChild(del);

    item.addEventListener('click', () => selectNote(note.id));
    sidebar.appendChild(item);
  }
}

function selectNote(id) {
  flushSave();
  activeId = id;
  const note = allNotes.find((n) => n.id === id);
  if (note) {
    titleInput.value = note.title || '';
    bodyInput.value = note.body || '';
    showEditor(true);
  } else {
    showEditor(false);
  }
  renderSidebar();
}

function createNote() {
  flushSave();
  const note = {
    id: genId(),
    title: '',
    body: '',
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  };
  allNotes.unshift(note);
  activeId = note.id;
  showEditor(true);
  titleInput.value = '';
  bodyInput.value = '';
  titleInput.focus();
  renderSidebar();
  notes.upsert(note);
}

function deleteNote(id) {
  flushSave();
  allNotes = allNotes.filter((n) => n.id !== id);
  notes.remove(id);
  if (activeId === id) {
    activeId = allNotes.length ? allNotes[0].id : null;
    if (activeId) selectNote(activeId);
    else showEditor(false);
  }
  renderSidebar();
}

function markDirty() {
  saveStatus.textContent = 'Non enregistre';
  saveStatus.className = 'saving';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 800);
}

function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    syncActive();
    const note = allNotes.find((n) => n.id === activeId);
    if (note) notes.upsert(note);
  }
}

function syncActive() {
  if (!activeId) return;
  const note = allNotes.find((n) => n.id === activeId);
  if (!note) return;
  // la date de modification ne change que si le contenu a changé
  if (note.title === titleInput.value && note.body === bodyInput.value) return;
  note.title = titleInput.value;
  note.body = bodyInput.value;
  note.updated = new Date().toISOString();
}

// enregistre la note ouverte (une seule note à la fois : la synchro iPhone peut
// modifier les autres en même temps sans qu'on les écrase)
async function persistNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  syncActive();
  const note = allNotes.find((n) => n.id === activeId);
  if (note) await notes.upsert(note);
  // titres et dates à jour dans la liste (sans perdre le focus de l'éditeur)
  renderSidebar();
  saveStatus.textContent = 'Enregistre';
  saveStatus.className = 'saved';
  setTimeout(() => {
    if (saveStatus.className === 'saved') {
      saveStatus.textContent = '';
      saveStatus.className = '';
    }
  }, 2000);
}

titleInput.addEventListener('input', () => {
  markDirty();
  syncActive(); // le titre de la liste suit la saisie
  renderSidebar();
});
bodyInput.addEventListener('input', markDirty);

document.getElementById('btn-new').addEventListener('click', createNote);
document.getElementById('btn-close').addEventListener('click', () => {
  flushSave();
  overlay.hide();
});

document.getElementById('btn-bold').addEventListener('click', () => {
  wrapSelection('**', '**');
});
document.getElementById('btn-italic').addEventListener('click', () => {
  wrapSelection('_', '_');
});
document.getElementById('btn-list').addEventListener('click', () => {
  const start = bodyInput.selectionStart;
  const lineStart = bodyInput.value.lastIndexOf('\n', start - 1) + 1;
  bodyInput.setRangeText('- ', lineStart, lineStart);
  bodyInput.focus();
  markDirty();
});

function wrapSelection(before, after) {
  const start = bodyInput.selectionStart;
  const end = bodyInput.selectionEnd;
  const text = bodyInput.value.substring(start, end);
  bodyInput.setRangeText(before + text + after, start, end);
  bodyInput.selectionStart = start + before.length;
  bodyInput.selectionEnd = start + before.length + text.length;
  bodyInput.focus();
  markDirty();
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    flushSave();
    overlay.hide();
  }
  if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    createNote();
  }
});

overlay.onShown(() => titleInput.focus());

notes.load().then((loaded) => {
  allNotes = Array.isArray(loaded) ? loaded : [];
  if (allNotes.length) {
    const sorted = [...allNotes].sort((a, b) =>
      new Date(b.updated) - new Date(a.updated));
    selectNote(sorted[0].id);
  } else {
    showEditor(false);
  }
  renderSidebar();
});

// ---------- changements venus de l'iPhone ----------
notes.onFlush(() => flushSave());

notes.onChanged((list) => {
  if (!Array.isArray(list)) return;
  const dirty = !!saveTimer;
  if (dirty) syncActive();
  const mine = dirty ? allNotes.find((n) => n.id === activeId) : null;
  allNotes = list.map((n) => (mine && n.id === mine.id ? mine : n));
  if (activeId && !allNotes.some((n) => n.id === activeId)) {
    // la note ouverte a été supprimée sur l'iPhone
    if (dirty && mine) { allNotes.unshift(mine); }
    else {
      const sorted = [...allNotes].sort((a, b) => new Date(b.updated) - new Date(a.updated));
      activeId = null;
      if (sorted.length) selectNote(sorted[0].id); else showEditor(false);
    }
  }
  const note = allNotes.find((n) => n.id === activeId);
  if (note && !dirty) {
    if (titleInput.value !== note.title) titleInput.value = note.title;
    if (bodyInput.value !== note.body) {
      const a = bodyInput.selectionStart;
      const b = bodyInput.selectionEnd;
      bodyInput.value = note.body;
      bodyInput.setSelectionRange(Math.min(a, note.body.length), Math.min(b, note.body.length));
    }
  }
  if (!activeId && allNotes.length) {
    const sorted = [...allNotes].sort((a, b) => new Date(b.updated) - new Date(a.updated));
    selectNote(sorted[0].id);
  }
  renderSidebar();
});

// ---------- synchro iPhone : indicateur et association ----------
(() => {
  const pill = document.getElementById('sync-pill');
  const pop = document.getElementById('sync-pop');
  const pair = document.getElementById('pair');
  let last = null;

  const ago = (iso) => {
    if (!iso) return 'jamais';
    const d = new Date(iso);
    const today = new Date().toDateString() === d.toDateString();
    return today
      ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  };

  function render(st) {
    last = st;
    if (!st) return;
    // association en attente
    if (st.pairing) {
      document.getElementById('pair-name').textContent = st.pairing.name;
      document.getElementById('pair-code').textContent =
        st.pairing.code.slice(0, 3) + ' ' + st.pairing.code.slice(3);
      pair.hidden = false;
    } else {
      pair.hidden = true;
    }
    const devs = st.devices || [];
    if (!devs.length) { pill.hidden = true; pop.hidden = true; return; }
    const d = devs.find((x) => x.near) || devs[0];
    pill.hidden = false;
    pill.className = 'sync-pill' + (st.ble !== 'ready' ? ' off' : d.syncing ? ' syncing' : d.near ? ' near' : '');
    pill.querySelector('span').textContent = d.name;
    pill.title = st.ble !== 'ready' ? 'Bluetooth indisponible'
      : (d.near ? 'À portée' : 'Hors de portée') + ' · synchro ' + ago(d.lastSync);
    if (!pop.hidden) renderPop();
  }

  function renderPop() {
    pop.innerHTML = '';
    for (const d of (last?.devices || [])) {
      const row = document.createElement('div');
      row.className = 'row';
      const t = document.createElement('span');
      t.textContent = d.name + ' · ' + (d.near ? 'à portée' : 'hors de portée') + ' · synchro ' + ago(d.lastSync);
      const b = document.createElement('button');
      b.textContent = 'Oublier';
      b.addEventListener('click', () => { notesSync.forget(d.id); pop.hidden = true; });
      row.append(t, b);
      pop.appendChild(row);
    }
  }

  pill.addEventListener('click', () => { pop.hidden = !pop.hidden; if (!pop.hidden) renderPop(); });
  document.getElementById('pair-yes').addEventListener('click', () => notesSync.answer(true));
  document.getElementById('pair-no').addEventListener('click', () => notesSync.answer(false));
  notesSync.onStatus(render);
  notesSync.status().then(render);
  setInterval(() => render(last), 60000); // « synchro 14:32 » reste juste
})();

// ---------- transparence du fond (mémorisée) ----------
(() => {
  const op = document.getElementById('op-slider');
  const apply = (v) => { document.documentElement.style.setProperty('--a', v); op.value = v; };
  overlay.getOpacity().then((v) => apply(v ?? 0.92));
  let t = null;
  op.addEventListener('input', () => {
    apply(op.value);
    clearTimeout(t);
    t = setTimeout(() => overlay.saveOpacity(Number(op.value)), 300);
  });
})();
