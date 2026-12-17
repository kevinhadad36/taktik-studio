// Point d'entrée : projets, menus, onglets, raccourcis, glisser-déposer
import { $, $$, h, icon, fmtS, download, slug, isTyping, uid } from './util.js';
import { state, P, on, emit, checkpoint, changed, undo, redo, canUndo, canRedo, blankProject, setProject, saveNow,
  listProjects, readProject, currentId, deleteProject, rows, codeColor, labelGroups, findInstance, sortedInstances } from './store.js';
import { modal, ask, confirmBox, toast, menuFrom, modalOpen, hideMenu } from './ui.js';
import * as player from './player.js';
import { buildTemplate } from './templates.js';
import { initCodeWindow, triggerButton, buttonForKey, importWindowFile, stopAll } from './codewindow.js';
import { initTimeline, zoomBy, combine } from './timeline.js';
import { initSorter, render as renderSorter } from './sorter.js';
import { initMatrix, render as renderMatrix } from './matrix.js';
import { initStats, render as renderStats } from './stats.js';
import { initPlaylists, render as renderPlaylists } from './playlists.js';
import { initSettings, render as renderSettings } from './settings.js';
import { setDrawMode, isDrawing } from './draw.js';
import { projectXML, parseInstancesXML, parseCSV, instancesCSV } from './io.js';
import { captureDialog, capturing } from './capture.js';
import { editInstance, deleteInstances, addToPlaylistDialog } from './instances.js';
import { putHandle, getHandle } from './idb.js';

// ---------- onglets ----------
const TABS = [['code', 'Codage'], ['sorter', 'Séquences'], ['matrix', 'Matrice'], ['stats', 'Stats'], ['playlists', 'Montages'], ['settings', 'Réglages']];
const renderers = { sorter: renderSorter, matrix: renderMatrix, stats: renderStats, playlists: renderPlaylists, settings: renderSettings };
let activeTab = 'code';
function buildTabs() {
  const bar = $('#tabs');
  bar.innerHTML = '';
  TABS.forEach(([k, label], n) => bar.append(h('button', {
    class: `tab ${k === activeTab ? 'on' : ''}`, role: 'tab', 'aria-selected': k === activeTab, title: `${label} (Alt+${n + 1})`,
    onclick: () => showTab(k),
  }, label)));
}
function showTab(k) {
  activeTab = k;
  $$('.tab-panel').forEach((p) => { p.hidden = p.dataset.panel !== k; });
  buildTabs();
  renderers[k] && renderers[k]();
}

// ---------- projets ----------
function newProjectWith(name, tpl = 'football') {
  const p = blankProject(name);
  if (tpl) { const w = buildTemplate(tpl); p.codeWindows.push(w); w.buttons.filter((b) => b.type === 'code').forEach((b) => p.rowOrder.push(b.name)); }
  return p;
}
function openProject(p) {
  saveNow();
  stopAll();
  setProject(p);
  updateEmpty();
}
async function newProjectDialog() {
  const name = h('input', { class: 'inp', value: `Match du ${new Date().toLocaleDateString('fr-FR')}` });
  const tpl = h('select', { class: 'sel' }, [['football', 'Football'], ['basket', 'Basket'], ['rugby', 'Rugby'], ['handball', 'Handball'], ['vierge', 'Fenêtre vierge']].map(([v, t]) => h('option', { value: v }, t)));
  const reuse = h('input', { type: 'checkbox' });
  modal({ title: 'Nouveau projet', body: h('div', {},
    h('label', { class: 'field' }, h('span', {}, 'Nom du match'), name),
    h('label', { class: 'field' }, h('span', {}, 'Fenêtre de codage'), tpl),
    P()?.codeWindows.length ? h('label', { class: 'chk' }, reuse, 'Reprendre plutôt les fenêtres de codage du projet actuel') : null),
  actions: [{ label: 'Annuler' }, { label: 'Créer', primary: true, onClick: () => {
    const p = newProjectWith(name.value.trim() || 'Nouveau match', reuse.checked ? null : tpl.value);
    if (reuse.checked) { p.codeWindows = JSON.parse(JSON.stringify(P().codeWindows)); p.codeWindows.forEach((w) => w.buttons.filter((b) => b.type === 'code').forEach((b) => p.rowOrder.push(b.name))); }
    player.closeAngle2();
    openProject(p);
    toast('Projet créé — ouvre la vidéo du match', 'ok');
  } }] });
}
function openDialog() {
  const list = listProjects();
  const body = h('div', { class: 'pick-list' });
  const draw = () => {
    body.innerHTML = '';
    const l = listProjects();
    if (!l.length) body.append(h('p', { class: 'muted' }, 'Aucun projet enregistré.'));
    l.forEach((x) => body.append(h('div', { class: `pick ${x.id === P().id ? 'cur' : ''}` },
      h('button', { class: 'pick-main', onclick: () => { const p = readProject(x.id); if (p) { player.closeAngle2(); openProject(p); m.close(); } } },
        h('b', {}, x.name), h('span', { class: 'muted small' }, `${x.count} séquence(s) · ${x.videoName || 'sans vidéo'} · modifié le ${new Date(x.updated).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`)),
      x.id !== P().id ? h('button', { class: 'ibtn', title: 'Supprimer', 'aria-label': `Supprimer ${x.name}`, html: icon('trash'), onclick: async () => {
        if (await confirmBox('Supprimer le projet', `Supprimer définitivement « ${x.name} » ?`, { okLabel: 'Supprimer' })) { deleteProject(x.id); draw(); }
      } }) : h('span', { class: 'muted small' }, 'ouvert'))));
  };
  const m = modal({ title: 'Ouvrir un projet', body, wide: true, actions: [{ label: 'Fermer' }] });
  draw();
  void list;
}
function exportMenu(btn) {
  const p = P(), s = slug(p.name);
  menuFrom(btn, [
    { label: 'Projet complet (.json)', action: () => download(`${s}.taktik.json`, JSON.stringify({ taktik: 1, ...p }, null, 2), 'application/json') },
    { label: 'Séquences (.xml, format d’échange)', action: () => download(`${s}.xml`, projectXML(p, codeColor), 'application/xml') },
    { label: 'Séquences (.csv, tableur)', action: () => download(`${s}.csv`, instancesCSV(sortedInstances(p.instances.filter((i) => i.end != null))), 'text/csv') },
  ]);
}
async function importFile(file) {
  const text = await file.text();
  const name = file.name.toLowerCase();
  try {
    if (name.endsWith('.json')) {
      const data = JSON.parse(text);
      if (data.taktikCodeWindow || (Array.isArray(data.buttons) && !data.instances)) return importWindowFile(file);
      if (!Array.isArray(data.instances)) throw new Error('Ce fichier n’est pas un projet');
      data.id = listProjects().some((x) => x.id === data.id) ? uid() : data.id || uid();
      delete data.taktik;
      openProject(data);
      toast(`Projet « ${data.name} » importé`, 'ok');
      return;
    }
    let res;
    if (name.endsWith('.xml')) res = parseInstancesXML(text);
    else if (name.endsWith('.csv') || name.endsWith('.txt')) res = { instances: parseCSV(text), colors: {} };
    else throw new Error('Format non reconnu (.json, .xml ou .csv)');
    if (!res.instances.length) throw new Error('Aucune séquence trouvée dans le fichier');
    checkpoint();
    const p = P();
    p.instances.push(...res.instances);
    Object.assign(p.rowColors, res.colors);
    res.instances.forEach((i) => { if (!p.rowOrder.includes(i.code)) p.rowOrder.push(i.code); });
    changed('all');
    toast(`${res.instances.length} séquence(s) importée(s)`, 'ok');
  } catch (e) { toast('Import impossible : ' + e.message, 'error', 5000); }
}

// ---------- vidéo ----------
async function openVideo() {
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({ types: [{ description: 'Vidéo', accept: { 'video/*': ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.ogv'] } }] });
      const file = await handle.getFile();
      putHandle(P().id, handle).catch(() => {});
      player.loadFile(file);
      return;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  $('#fileVideo').click();
}
async function relinkVideo() {
  try {
    const handle = await getHandle(P().id);
    if (handle) {
      let perm = await handle.queryPermission?.({ mode: 'read' });
      if (perm !== 'granted') perm = await handle.requestPermission?.({ mode: 'read' });
      if (perm === 'granted') { player.loadFile(await handle.getFile()); return; }
    }
  } catch {}
  openVideo();
}
async function openURL() {
  const url = await ask('Vidéo en ligne', 'Adresse directe du fichier vidéo (.mp4, .webm…)', '', { placeholder: 'https://…/match.mp4' });
  if (!url) return;
  player.loadSrc(url, url.split('/').pop().split('?')[0] || 'video-en-ligne');
}
function updateEmpty() {
  const box = $('#emptyState');
  const p = P();
  const show = !player.hasMedia();
  box.hidden = !show;
  if (!show) return;
  box.innerHTML = '';
  box.append(h('div', { class: 'empty-inner' },
    h('div', { class: 'empty-icon', html: icon('film', 40) }),
    p?.videoName ? h('p', {}, 'Ce projet utilise la vidéo ', h('b', {}, p.videoName), '.') : h('p', {}, 'Glisse la vidéo du match ici'),
    h('div', { class: 'empty-actions' },
      h('button', { class: 'btn primary', onclick: p?.videoName ? relinkVideo : openVideo }, p?.videoName ? 'Recharger la vidéo' : 'Ouvrir une vidéo'),
      h('button', { class: 'btn', onclick: captureDialog }, 'Capture en direct'),
      h('button', { class: 'btn ghost', onclick: openURL }, 'Lien vidéo')),
    h('p', { class: 'muted small' }, 'MP4, WebM, MOV… La vidéo reste sur ton ordinateur.')));
}

// ---------- barre du haut ----------
function buildTopbar() {
  const nameBtn = $('#projectName');
  nameBtn.onclick = async () => { const n = await ask('Renommer le projet', 'Nom du match', P().name); if (n) { checkpoint(); P().name = n; changed('project'); } };
  $('#menuProject').onclick = (e) => menuFrom(e.currentTarget, [
    { label: 'Nouveau projet…', action: newProjectDialog },
    { label: 'Ouvrir un projet…', action: openDialog },
    { label: 'Dupliquer ce projet', action: () => { const c = JSON.parse(JSON.stringify(P())); c.id = uid(); c.name += ' (copie)'; openProject(c); toast('Copie créée', 'ok'); } },
    { sep: true },
    { label: 'Ouvrir une vidéo…', hint: 'Ctrl+O', action: openVideo },
    { label: 'Ouvrir un lien vidéo…', action: openURL },
    { label: player.hasAngle2() ? 'Fermer l’angle 2' : 'Ajouter un 2e angle…', action: () => (player.hasAngle2() ? player.closeAngle2() : $('#fileVideo2').click()) },
    { label: capturing() ? 'Arrêter la capture' : 'Capture en direct…', action: captureDialog },
    { sep: true },
    { label: 'Importer (.json, .xml, .csv)…', action: () => $('#fileImport').click() },
    { label: 'Enregistrer maintenant', hint: 'Ctrl+S', action: () => { saveNow(); toast('Projet enregistré', 'ok'); } },
    { sep: true },
    { label: 'Supprimer ce projet', danger: true, action: async () => {
      if (!(await confirmBox('Supprimer le projet', `Supprimer définitivement « ${P().name} » ?`, { okLabel: 'Supprimer' }))) return;
      const id = P().id; deleteProject(id);
      const next = listProjects()[0];
      openProject(next ? readProject(next.id) : newProjectWith('Nouveau match'));
    } },
  ]);
  $('#menuExport').onclick = (e) => exportMenu(e.currentTarget);
  $('#btnUndo').onclick = () => { if (undo()) toast('Annulé', 'info', 900); };
  $('#btnRedo').onclick = () => { if (redo()) toast('Rétabli', 'info', 900); };
  $('#btnCapture').onclick = captureDialog;
  $('#btnHelp').onclick = helpDialog;
  ['btnUndo', 'btnRedo', 'btnCapture', 'btnHelp'].forEach((id) => { const b = $('#' + id); b.innerHTML = icon({ btnUndo: 'undo', btnRedo: 'redo', btnCapture: 'cam', btnHelp: 'help' }[id]); });
}
function refreshTop() {
  if (!P()) return;
  $('#projectName').textContent = P().name;
  document.title = `${P().name} — Taktik Studio`;
  $('#btnUndo').disabled = !canUndo(); $('#btnRedo').disabled = !canRedo();
}
on('saved', () => { const s = $('#saveState'); s.textContent = 'Enregistré'; s.classList.remove('err'); });
on('save-error', () => { const s = $('#saveState'); s.textContent = 'Stockage plein !'; s.classList.add('err'); toast('Impossible d’enregistrer : stockage du navigateur plein. Exporte le projet.', 'error', 6000); });
on('capture', (v) => { $('#btnCapture').classList.toggle('rec', v); $('#btnCapture').title = v ? 'Arrêter la capture' : 'Capture en direct'; updateEmpty(); });

function helpDialog() {
  const K = (k, t) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, t));
  modal({ title: 'Raccourcis et prise en main', wide: true, body: h('div', { class: 'help' },
    h('div', { class: 'help-cols' },
      h('table', { class: 'keys' }, h('tbody', {},
        K('Espace', 'Lecture / pause'), K('← / →', 'Reculer / avancer d’1 s'), K('Maj + ← / →', 'Reculer / avancer de 5 s'),
        K(', / .', 'Image précédente / suivante'), K('Alt + ← / →', 'Séquence précédente / suivante'),
        K('Lettres', 'Boutons de la fenêtre de codage'), K('Entrée', 'Modifier la séquence sélectionnée'), K('Suppr', 'Supprimer la sélection'))),
      h('table', { class: 'keys' }, h('tbody', {},
        K('Ctrl + Z / Y', 'Annuler / rétablir'), K('Ctrl + S', 'Enregistrer'), K('Ctrl + O', 'Ouvrir une vidéo'),
        K('D', 'Dessiner sur l’image'), K('F', 'Plein écran'), K('Échap', 'Arrêter la lecture enchaînée / fermer'),
        K('Alt + 1…6', 'Changer d’onglet'), K('Ctrl + molette', 'Zoom de la timeline'), K('+ / −', 'Zoom de la timeline')))),
    h('h3', {}, 'En 4 étapes'),
    h('ol', {},
      h('li', {}, 'Ouvre la vidéo du match (ou lance une capture en direct).'),
      h('li', {}, 'Code : clique les boutons (ou leurs touches). « Début/fin » : 1er clic démarre, 2e clic arrête. « Durée fixe » : un clic crée la séquence avec ses secondes avant/après.'),
      h('li', {}, 'Qualifie : les boutons de label s’ajoutent aux séquences en cours (sinon à la sélection ou à la dernière créée).'),
      h('li', {}, 'Analyse : timeline, Séquences (filtres), Matrice (tableau croisé cliquable), Stats, puis prépare tes Montages et exporte-les en vidéo.'))),
  actions: [{ label: 'Compris', primary: true }] });
}

// ---------- puce de lecture enchaînée ----------
function buildQueueChip() {
  const chip = $('#queueChip');
  const draw = () => {
    const q = player.getQueue();
    chip.hidden = !q;
    if (!q) return;
    const it = q.items[q.idx];
    chip.innerHTML = '';
    chip.append(
      h('button', { class: 'ibtn tiny', 'aria-label': 'Clip précédent', html: icon('prev', 14), onclick: () => player.queueNext(-1) }),
      h('span', { class: 'small' }, h('b', {}, `${q.idx + 1}/${q.items.length}`), ` ${it.title || it.code}${q.title && q.title !== (it.title || it.code) ? ' — ' + q.title : ''}`),
      h('button', { class: 'ibtn tiny', 'aria-label': 'Clip suivant', html: icon('next', 14), onclick: () => player.queueNext(1) }),
      h('button', { class: `ibtn tiny ${q.loop ? 'on' : ''}`, title: 'Boucle', 'aria-label': 'Boucle', html: icon('loop', 14), onclick: () => player.setQueueLoop(!q.loop) }),
      h('button', { class: 'ibtn tiny', title: 'Arrêter (Échap)', 'aria-label': 'Arrêter la lecture enchaînée', html: icon('close', 14), onclick: () => player.stopQueue() }));
  };
  on('queue', draw);
}

// ---------- clavier ----------
function onKey(e) {
  if (modalOpen() || isTyping(document.activeElement)) return;
  if (!$('#ctxMenu').hidden) { if (e.key === 'Escape') hideMenu(); return; }
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl) {
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
    else if (k === 's') { e.preventDefault(); saveNow(); toast('Projet enregistré', 'ok', 1200); }
    else if (k === 'o') { e.preventDefault(); openVideo(); }
    else if (k === 'a' && activeTab !== 'code') { e.preventDefault(); state.selection = new Set(P().instances.map((i) => i.id)); emit('change', 'selection'); }
    return;
  }
  if (e.altKey && /^[1-6]$/.test(e.key)) { e.preventDefault(); showTab(TABS[+e.key - 1][0]); return; }
  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); player.navInstance(e.key === 'ArrowRight' ? 1 : -1); return; }
  if (isDrawing()) { if (e.key === 'Escape') setDrawMode(false); return; }
  switch (e.key) {
    case ' ': e.preventDefault(); player.togglePlay(); return;
    case 'ArrowLeft': e.preventDefault(); player.jump(e.shiftKey ? -5 : -1); return;
    case 'ArrowRight': e.preventDefault(); player.jump(e.shiftKey ? 5 : 1); return;
    case 'Escape': player.stopQueue(); state.selection.clear(); emit('change', 'selection'); return;
    case 'Delete': case 'Backspace': {
      const sel = [...state.selection].map(findInstance).filter(Boolean);
      if (sel.length) { e.preventDefault(); deleteInstances(sel); }
      return;
    }
    case 'Enter': { const sel = [...state.selection].map(findInstance).filter(Boolean); if (sel.length === 1) { e.preventDefault(); editInstance(sel[0]); } return; }
  }
  if (e.repeat) return;
  const b = buttonForKey(e.key);
  if (b && !state.editMode) { e.preventDefault(); triggerButton(b); return; }
  if (e.key === ',') { player.step(-1); return; }
  if (e.key === '.') { player.step(1); return; }
  if (e.key === '+' || e.key === '=') { zoomBy(1.5); return; }
  if (e.key === '-' || e.key === '_') { zoomBy(1 / 1.5); return; }
  if (e.key.toLowerCase() === 'd') { emit('draw-toggle'); return; }
  if (e.key.toLowerCase() === 'f') { player.toggleFullscreen(); }
}

// ---------- divers ----------
function datalists() {
  const dl = (id, vals) => { const d = $('#' + id); d.innerHTML = ''; vals.forEach((v) => d.append(h('option', { value: v }))); };
  if (!P()) return;
  const g = labelGroups();
  dl('dlGroups', [...g.keys()]);
  dl('dlCodes', rows());
  dl('dlLabelVals', [...new Set([...g.values()].flatMap((s) => [...s]))]);
}
function timelineResizer() {
  const grip = $('#tlGrip');
  grip.addEventListener('pointerdown', (e) => {
    grip.setPointerCapture(e.pointerId);
    const sy = e.clientY, sh = $('#timelineArea').getBoundingClientRect().height;
    const mv = (ev) => { const v = Math.min(innerHeight * 0.7, Math.max(120, sh - (ev.clientY - sy))); document.documentElement.style.setProperty('--tl-h', v + 'px'); };
    const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); localStorage.setItem('taktik.tlh', getComputedStyle(document.documentElement).getPropertyValue('--tl-h')); };
    grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up);
  });
  const saved = localStorage.getItem('taktik.tlh'); if (saved) document.documentElement.style.setProperty('--tl-h', saved);
}
function dragDrop() {
  const stage = $('#player');
  let n = 0;
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { n++; document.body.classList.add('dropping'); } });
  window.addEventListener('dragleave', () => { n = Math.max(0, n - 1); if (!n) document.body.classList.remove('dropping'); });
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault(); n = 0; document.body.classList.remove('dropping');
    const f = e.dataTransfer.files[0];
    if (f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|ogv)$/i.test(f.name)) player.loadFile(f);
    else importFile(f);
  });
  void stage;
}

// ---------- démarrage ----------
function init() {
  buildTopbar();
  buildTabs();
  initCodeWindow($('[data-panel="code"]'));
  initSorter($('[data-panel="sorter"]'));
  initMatrix($('[data-panel="matrix"]'));
  initStats($('[data-panel="stats"]'));
  initPlaylists($('[data-panel="playlists"]'));
  initSettings($('[data-panel="settings"]'));
  player.initTransport();
  initTimeline($('#timeline'));
  buildQueueChip();
  timelineResizer();
  dragDrop();
  $('#fileVideo').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) player.loadFile(f); e.target.value = ''; });
  $('#fileVideo2').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) player.loadAngle2(f); e.target.value = ''; });
  $('#fileImport').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importFile(f); e.target.value = ''; });
  $('#fileCodeWindow').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importWindowFile(f); e.target.value = ''; });
  $('#btnAngleClose').addEventListener('click', () => player.closeAngle2());
  document.addEventListener('keydown', onKey);
  on('change', () => { refreshTop(); datalists(); });
  on('history', refreshTop);
  on('project', () => { refreshTop(); showTab(activeTab); });
  on('media', updateEmpty);
  on('media-loading', () => { $('#emptyState').hidden = true; });
  window.addEventListener('beforeunload', () => saveNow());

  const id = currentId();
  const p = (id && readProject(id)) || (listProjects()[0] && readProject(listProjects()[0].id)) || newProjectWith('Mon premier match');
  setProject(p);
  updateEmpty();
  showTab('code');
  if (!localStorage.getItem('taktik.seenHelp')) { localStorage.setItem('taktik.seenHelp', '1'); setTimeout(helpDialog, 400); }
  // Accès pour les tests
  window.taktik = { state, player, combine };
}
init();
