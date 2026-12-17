// Timeline : lignes de codes, séquences déplaçables, règle, tête de lecture, dessins
import { $, h, icon, uid, fmt, fmtS, hexA, textOn, labelStr, clamp } from './util.js';
import { state, P, on, emit, checkpoint, changed, rows, codeColor, findInstance, sortedInstances } from './store.js';
import { now, seek, duration, playItems, playing, fps } from './player.js';
import { menu, ask, confirmBox, toast, modal } from './ui.js';
import { setDrawMode } from './draw.js';
import { editInstance, addToPlaylistDialog, deleteInstances } from './instances.js';

const HEAD_W = 168, ROW_H = 28, RULER_H = 26;
let root, scroller, content, playhead, selInfo, zoomLbl;
let zoom = 6; // pixels par seconde
let openEls = [];

export function initTimeline(el) {
  root = el;
  const tb = h('div', { class: 'tl-toolbar' },
    h('div', { class: 'tr-group' },
      ib('zoomOut', 'Dézoomer (−)', () => setZoom(zoom / 1.5)),
      zoomLbl = h('span', { class: 'muted small mono zoom-lbl' }),
      ib('zoomIn', 'Zoomer (+)', () => setZoom(zoom * 1.5)),
      ib('fit', 'Toute la vidéo', fit),
      h('label', { class: 'chk small', title: 'La timeline suit la tête de lecture' },
        h('input', { type: 'checkbox', checked: state.settings.follow, onchange: (e) => { state.settings.follow = e.target.checked; } }), 'Suivre')),
    h('div', { class: 'tr-group' },
      h('button', { class: 'btn small', onclick: addRow }, '+ Ligne'),
      h('button', { class: 'btn small', title: 'Créer une ligne à partir de deux autres (ET / OU / SAUF)', onclick: combineDialog }, 'Combiner')),
    selInfo = h('div', { class: 'tr-group sel-info' }));
  scroller = h('div', { class: 'tl-scroll' });
  root.append(tb, scroller);
  scroller.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const r = scroller.getBoundingClientRect();
    const x = e.clientX - r.left - HEAD_W + scroller.scrollLeft;
    const t = x / zoom;
    setZoom(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), false);
    scroller.scrollLeft = t * zoom - (e.clientX - r.left - HEAD_W);
  }, { passive: false });
  on('change', (k) => { if (['all', 'instances', 'selection', 'project', 'codewindow', 'drawings', 'rows'].includes(k)) render(); });
  on('media', () => { fit(); });
  on('tick', tickUpdate);
  render();
}
const ib = (ic, title, fn) => h('button', { class: 'ibtn', title, 'aria-label': title, html: icon(ic), onclick: fn });

export function setZoom(z, keepCenter = true) {
  const old = zoom;
  zoom = clamp(z, 0.05, 400);
  if (keepCenter && scroller) {
    const mid = (scroller.scrollLeft + (scroller.clientWidth - HEAD_W) / 2) / old;
    render();
    scroller.scrollLeft = mid * zoom - (scroller.clientWidth - HEAD_W) / 2;
  } else render();
}
export function zoomBy(f) { setZoom(zoom * f); }
function fit() { if (!scroller) return; zoom = clamp((scroller.clientWidth - HEAD_W - 30) / duration(), 0.05, 400); render(); scroller.scrollLeft = 0; }

function tickStep() {
  const steps = [0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  return steps.find((s) => s * zoom >= 80) || 3600;
}

export function render() {
  if (!scroller || !P()) return;
  const p = P(), d = duration(), W = Math.ceil(d * zoom) + 60;
  const sl = scroller.scrollLeft, st = scroller.scrollTop;
  zoomLbl.textContent = zoom >= 1 ? `${Math.round(zoom)} px/s` : `${(60 * zoom).toFixed(0)} px/min`;
  content = h('div', { class: 'tl-content', style: { width: HEAD_W + W + 'px' } });
  // règle
  const ruler = h('div', { class: 'tl-lane ruler', style: { width: W + 'px' } });
  const stp = tickStep();
  for (let t = 0; t <= d; t += stp) {
    ruler.append(h('div', { class: 'tick', style: { left: t * zoom + 'px' } }, h('span', {}, fmtTick(t, stp))));
    for (let k = 1; k < 5; k++) { const x = (t + (stp * k) / 5) * zoom; if (t + (stp * k) / 5 <= d) ruler.append(h('div', { class: 'tick minor', style: { left: x + 'px' } })); }
  }
  ruler.addEventListener('pointerdown', (e) => scrub(e, ruler));
  content.append(h('div', { class: 'tl-row ruler-row' }, h('div', { class: 'tl-head corner' }, h('span', { class: 'muted small' }, `${p.instances.length} séquences`)), ruler));
  // dessins
  if (p.drawings.length) {
    const lane = h('div', { class: 'tl-lane', style: { width: W + 'px' } });
    for (const dr of p.drawings) {
      const m = h('button', { class: 'draw-mark', style: { left: dr.time * zoom + 'px' }, title: `Dessin à ${fmtS(dr.time)}${dr.hold ? ` (pause ${dr.hold} s)` : ''}`, html: icon('pen', 12) });
      m.addEventListener('click', () => seek(dr.time));
      m.addEventListener('dblclick', () => setDrawMode(true, dr));
      m.addEventListener('contextmenu', (e) => { e.preventDefault(); menu(e.clientX, e.clientY, [
        { label: 'Aller au dessin', action: () => seek(dr.time) },
        { label: 'Modifier le dessin', action: () => setDrawMode(true, dr) },
        { label: 'Durée de pause…', action: async () => { const v = await ask('Pause sur le dessin', 'Secondes (0 = aucune pause)', String(dr.hold)); if (v != null && !isNaN(+v.replace(',', '.'))) { checkpoint(); dr.hold = Math.max(0, +v.replace(',', '.')); changed('drawings'); } } },
        { sep: true },
        { label: 'Supprimer le dessin', danger: true, action: () => { checkpoint(); p.drawings = p.drawings.filter((x) => x !== dr); changed('drawings'); } },
      ]); });
      lane.append(m);
    }
    content.append(h('div', { class: 'tl-row draw-row' }, h('div', { class: 'tl-head' }, h('span', { class: 'row-sw', style: { background: '#ffe14d' } }), h('span', { class: 'row-name' }, 'Dessins'), h('span', { class: 'row-count' }, p.drawings.length)), lane));
  }
  // lignes
  openEls = [];
  const byCode = new Map();
  for (const i of p.instances) { if (!byCode.has(i.code)) byCode.set(i.code, []); byCode.get(i.code).push(i); }
  for (const code of rows()) {
    const hidden = p.hiddenRows.includes(code);
    const list = byCode.get(code) || [];
    const col = codeColor(code);
    const head = h('div', { class: `tl-head ${hidden ? 'hidden-row' : ''}`, title: code },
      h('span', { class: 'row-sw', style: { background: col } }),
      h('span', { class: 'row-name' }, code),
      h('span', { class: 'row-count' }, list.length),
      h('span', { class: 'row-tools' },
      h('button', { class: 'ibtn tiny', title: hidden ? 'Afficher la ligne' : 'Masquer la ligne', 'aria-label': hidden ? 'Afficher' : 'Masquer', html: icon(hidden ? 'eyeOff' : 'eye', 14), onclick: (e) => { e.stopPropagation(); toggleHidden(code); } }),
      h('button', { class: 'ibtn tiny', title: 'Lire toute la ligne', 'aria-label': 'Lire la ligne', html: icon('play', 12), onclick: (e) => { e.stopPropagation(); playItems(sortedInstances(list), { title: code }); } }),
      h('button', { class: 'ibtn tiny', title: 'Options de la ligne', 'aria-label': 'Options de la ligne', html: icon('dots', 14), onclick: (e) => { e.stopPropagation(); rowMenu(code, list, e.clientX, e.clientY); } })));
    head.addEventListener('click', (e) => {
      if (!(e.shiftKey || e.ctrlKey || e.metaKey)) state.selection.clear();
      list.forEach((i) => state.selection.add(i.id)); emit('change', 'selection');
    });
    head.addEventListener('dblclick', () => renameRow(code));
    head.addEventListener('contextmenu', (e) => { e.preventDefault(); rowMenu(code, list, e.clientX, e.clientY); });
    const lane = h('div', { class: `tl-lane ${hidden ? 'hidden-row' : ''}`, style: { width: W + 'px' }, 'data-code': code });
    if (!hidden) for (const i of list) lane.append(instEl(i, col));
    lane.addEventListener('pointerdown', (e) => { if (e.target === lane) laneDown(e, lane, code); });
    content.append(h('div', { class: 'tl-row' }, head, lane));
  }
  if (!rows().length) content.append(h('div', { class: 'tl-empty muted' }, 'Les lignes apparaissent ici dès que tu codes une action (fenêtre de codage à droite).'));
  playhead = h('div', { class: 'tl-playhead' }, h('i'));
  content.append(playhead);
  scroller.innerHTML = '';
  scroller.append(content);
  scroller.scrollLeft = sl; scroller.scrollTop = st;
  renderSelInfo();
  tickUpdate(now());
}
function fmtTick(t, stp) {
  if (stp < 1) return fmtS(t).replace(/0$/, '');
  const m = Math.floor(t / 60), s = Math.round(t % 60);
  const hh = Math.floor(m / 60);
  return hh ? `${hh}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
function instEl(i, col) {
  const open = i.end == null;
  const end = open ? now() : i.end;
  const sel = state.selection.has(i.id);
  const el = h('div', {
    class: `inst ${sel ? 'sel' : ''} ${open ? 'open' : ''}`, 'data-id': i.id,
    style: { left: i.start * zoom + 'px', width: Math.max(3, (end - i.start) * zoom) + 'px', background: sel ? col : hexA(col, 0.72), color: textOn(col), '--c': col },
    title: `${i.code}  ${fmtS(i.start)} → ${fmtS(end)}${i.labels.length ? '\n' + i.labels.map(labelStr).join(' · ') : ''}${i.notes ? '\n« ' + i.notes + ' »' : ''}`,
  }, (end - i.start) * zoom > 40 ? h('span', {}, i.labels.length ? i.labels.map((l) => l.text).join(' · ') : '') : null,
  i.labels.length ? h('b', { class: 'lab-dot' }) : null);
  if (open) openEls.push([el, i]);
  el.addEventListener('pointerdown', (e) => instDown(e, el, i));
  el.addEventListener('dblclick', (e) => { e.stopPropagation(); playItems([i], { title: i.code }); });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!state.selection.has(i.id)) { state.selection.clear(); state.selection.add(i.id); emit('change', 'selection'); } instMenu(e.clientX, e.clientY, i); });
  return el;
}

function instDown(e, el, i) {
  if (e.button !== 0) return;
  e.stopPropagation();
  if (i.end == null) return; // séquence en cours d'enregistrement
  const r = el.getBoundingClientRect();
  const edge = e.clientX - r.left < 7 ? 'start' : r.right - e.clientX < 7 ? 'end' : 'move';
  const sx = e.clientX, os = i.start, oe = i.end;
  let moved = false;
  el.setPointerCapture(e.pointerId);
  const mv = (ev) => {
    const dt = (ev.clientX - sx) / zoom;
    if (!moved && Math.abs(ev.clientX - sx) < 3) return;
    if (!moved) { checkpoint(); moved = true; }
    const d = duration(), minLen = 1 / fps();
    if (edge === 'start') i.start = clamp(os + dt, 0, i.end - minLen);
    else if (edge === 'end') i.end = clamp(oe + dt, i.start + minLen, d);
    else { const len = oe - os; i.start = clamp(os + dt, 0, d - len); i.end = i.start + len; }
    el.style.left = i.start * zoom + 'px'; el.style.width = Math.max(3, (i.end - i.start) * zoom) + 'px';
    if (edge !== 'end') seek(i.start); else seek(i.end);
  };
  const up = (ev) => {
    el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up);
    if (moved) { changed('instances'); return; }
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) { state.selection.has(i.id) ? state.selection.delete(i.id) : state.selection.add(i.id); }
    else { state.selection.clear(); state.selection.add(i.id); seek(i.start); }
    emit('change', 'selection');
  };
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
}
// Glisser dans une ligne vide : crée une séquence ; simple clic : déplace la tête de lecture
function laneDown(e, lane, code) {
  if (e.button !== 0) return;
  const r = lane.getBoundingClientRect();
  const t0 = (e.clientX - r.left) / zoom;
  let ghost = null;
  lane.setPointerCapture(e.pointerId);
  const mv = (ev) => {
    const t1 = (ev.clientX - r.left) / zoom;
    if (Math.abs(ev.clientX - e.clientX) < 4) return;
    if (!ghost) { ghost = h('div', { class: 'inst ghost' }); lane.append(ghost); }
    ghost.style.left = Math.min(t0, t1) * zoom + 'px'; ghost.style.width = Math.abs(t1 - t0) * zoom + 'px';
  };
  const up = (ev) => {
    lane.removeEventListener('pointermove', mv); lane.removeEventListener('pointerup', up);
    const t1 = (ev.clientX - r.left) / zoom;
    if (!ghost) { if (!(ev.shiftKey || ev.ctrlKey)) { state.selection.clear(); emit('change', 'selection'); } seek(t0); return; }
    ghost.remove();
    checkpoint();
    const inst = { id: uid(), code, start: Math.max(0, Math.min(t0, t1)), end: Math.min(duration(), Math.max(t0, t1)), labels: [], notes: '' };
    P().instances.push(inst); state.selection.clear(); state.selection.add(inst.id); state.lastInstanceId = inst.id;
    changed('instances');
  };
  lane.addEventListener('pointermove', mv); lane.addEventListener('pointerup', up);
}
function scrub(e, ruler) {
  const r = ruler.getBoundingClientRect();
  const go = (ev) => seek(Math.max(0, (ev.clientX - r.left) / zoom));
  go(e); ruler.setPointerCapture(e.pointerId);
  const up = () => { ruler.removeEventListener('pointermove', go); ruler.removeEventListener('pointerup', up); };
  ruler.addEventListener('pointermove', go); ruler.addEventListener('pointerup', up);
}

function tickUpdate(t) {
  if (!playhead) return;
  playhead.style.transform = `translateX(${HEAD_W + t * zoom}px)`;
  for (const [el, i] of openEls) if (i.end == null) el.style.width = Math.max(3, (now() - i.start) * zoom) + 'px';
  if (state.settings.follow && (playing() || state.active.size) && scroller) {
    const x = t * zoom, vw = scroller.clientWidth - HEAD_W;
    if (x < scroller.scrollLeft || x > scroller.scrollLeft + vw - 40) scroller.scrollLeft = Math.max(0, x - vw * 0.15);
  }
}

// --- sélection ---
function renderSelInfo() {
  if (!selInfo) return;
  selInfo.innerHTML = '';
  const n = state.selection.size;
  if (!n) { selInfo.append(h('span', { class: 'muted small' }, 'Double-clic : lire · Glisser dans une ligne : créer · Ctrl+molette : zoom')); return; }
  const sel = sortedInstances([...state.selection].map(findInstance).filter(Boolean));
  selInfo.append(
    h('span', { class: 'small' }, `${n} sélectionnée${n > 1 ? 's' : ''}`),
    ib('play', 'Lire la sélection', () => playItems(sel, { title: 'Sélection' })),
    n === 1 ? h('button', { class: 'btn tiny', onclick: () => editInstance(sel[0]) }, 'Modifier') : null,
    h('button', { class: 'btn tiny', onclick: () => addToPlaylistDialog(sel) }, '→ Montage'),
    h('button', { class: 'btn tiny danger', onclick: () => deleteInstances(sel) }, 'Supprimer'));
}

function instMenu(x, y, i) {
  const sel = sortedInstances([...state.selection].map(findInstance).filter(Boolean));
  menu(x, y, [
    { label: 'Lire', hint: 'Double-clic', action: () => playItems(sel, { title: i.code }) },
    { label: 'Lire en boucle', action: () => playItems(sel, { loop: true, title: i.code }) },
    { label: 'Modifier…', hint: 'Entrée', action: () => editInstance(i) },
    { label: 'Ajouter à un montage…', action: () => addToPlaylistDialog(sel) },
    { label: 'Dupliquer', action: () => { checkpoint(); for (const s of sel) P().instances.push({ ...JSON.parse(JSON.stringify(s)), id: uid() }); changed('instances'); } },
    { label: 'Déplacer vers la ligne…', action: () => moveToRow(sel) },
    { label: 'Fusionner', disabled: sel.length < 2, action: () => mergeInstances(sel) },
    { sep: true },
    { label: 'Supprimer', danger: true, hint: 'Suppr', action: () => deleteInstances(sel) },
  ]);
}
async function moveToRow(sel) {
  const code = await ask('Déplacer vers une ligne', 'Nom de la ligne (existante ou nouvelle)', sel[0].code);
  if (!code) return;
  checkpoint(); for (const s of sel) s.code = code; if (!P().rowOrder.includes(code)) P().rowOrder.push(code); changed('instances');
}
function mergeInstances(sel) {
  checkpoint();
  const first = sel[0];
  first.start = Math.min(...sel.map((s) => s.start)); first.end = Math.max(...sel.map((s) => s.end));
  for (const s of sel.slice(1)) {
    for (const l of s.labels) if (!first.labels.some((x) => x.group === l.group && x.text === l.text)) first.labels.push(l);
    if (s.notes) first.notes = [first.notes, s.notes].filter(Boolean).join(' / ');
  }
  const drop = new Set(sel.slice(1).map((s) => s.id));
  P().instances = P().instances.filter((x) => !drop.has(x.id));
  state.selection = new Set([first.id]);
  changed('instances');
}

// --- lignes ---
function toggleHidden(code) {
  const p = P(); checkpoint();
  p.hiddenRows = p.hiddenRows.includes(code) ? p.hiddenRows.filter((c) => c !== code) : [...p.hiddenRows, code];
  changed('rows');
}
async function addRow() {
  const code = await ask('Nouvelle ligne', 'Nom de la ligne', '');
  if (!code) return;
  if (rows().includes(code)) { toast('Cette ligne existe déjà', 'warn'); return; }
  checkpoint(); P().rowOrder.push(code); changed('rows');
}
async function renameRow(code) {
  const n = await ask('Renommer la ligne', 'Nouveau nom (les boutons du même nom sont renommés aussi)', code);
  if (!n || n === code) return;
  const p = P(); checkpoint();
  for (const i of p.instances) if (i.code === code) i.code = n;
  for (const w of p.codeWindows) for (const b of w.buttons) if (b.type === 'code' && b.name === code) b.name = n;
  const k = p.rowOrder.indexOf(code); if (k >= 0) p.rowOrder[k] = n; else p.rowOrder.push(n);
  if (p.rowColors[code]) { p.rowColors[n] = p.rowColors[code]; delete p.rowColors[code]; }
  changed('all');
}
function moveRow(code, dir) {
  const p = P(); const all = rows(); checkpoint();
  const k = all.indexOf(code), j = k + dir;
  if (j < 0 || j >= all.length) return;
  [all[k], all[j]] = [all[j], all[k]]; p.rowOrder = all; changed('rows');
}
function rowMenu(code, list, x, y) {
  const p = P();
  menu(x, y, [
    { label: 'Lire la ligne', action: () => playItems(sortedInstances(list), { title: code }) },
    { label: 'Sélectionner toute la ligne', action: () => { state.selection = new Set(list.map((i) => i.id)); emit('change', 'selection'); } },
    { label: 'Ajouter la ligne à un montage…', disabled: !list.length, action: () => addToPlaylistDialog(sortedInstances(list)) },
    { sep: true },
    { label: 'Renommer…', action: () => renameRow(code) },
    { label: 'Couleur…', action: () => pickColor(code) },
    { label: 'Monter', action: () => moveRow(code, -1) },
    { label: 'Descendre', action: () => moveRow(code, 1) },
    { label: p.hiddenRows.includes(code) ? 'Afficher' : 'Masquer', action: () => toggleHidden(code) },
    { sep: true },
    { label: 'Supprimer la ligne et ses séquences', danger: true, action: async () => {
      if (list.length && state.settings.confirmDelete && !(await confirmBox('Supprimer la ligne', `Supprimer « ${code} » et ses ${list.length} séquence(s) ?`, { okLabel: 'Supprimer' }))) return;
      checkpoint(); p.instances = p.instances.filter((i) => i.code !== code); p.rowOrder = p.rowOrder.filter((c) => c !== code);
      p.hiddenRows = p.hiddenRows.filter((c) => c !== code); changed('instances');
    } },
  ]);
}
function pickColor(code) {
  const inp = h('input', { type: 'color', value: codeColor(code), class: 'color-inp big' });
  modal({ title: `Couleur de « ${code} »`, body: h('div', { class: 'field' }, h('span', {}, 'Couleur de la ligne'), inp),
    actions: [{ label: 'Annuler' }, { label: 'Appliquer', primary: true, onClick: () => { checkpoint(); P().rowColors[code] = inp.value; changed('rows'); } }] });
}

// --- combinaison de lignes (ET / OU / SAUF) ---
function intervals(code) { return sortedInstances(P().instances.filter((i) => i.code === code && i.end != null)); }
export function combine(a, b, op) {
  const A = intervals(a), B = intervals(b), out = [];
  const mergeLabels = (...xs) => { const m = new Map(); xs.flat().forEach((l) => m.set(l.group + ':' + l.text, l)); return [...m.values()]; };
  if (op === 'and') {
    for (const x of A) for (const y of B) {
      const s = Math.max(x.start, y.start), e = Math.min(x.end, y.end);
      if (e > s) out.push({ start: s, end: e, labels: mergeLabels(x.labels, y.labels) });
    }
  } else if (op === 'or') {
    const all = [...A, ...B].sort((p, q) => p.start - q.start);
    for (const x of all) {
      const last = out[out.length - 1];
      if (last && x.start <= last.end) { last.end = Math.max(last.end, x.end); last.labels = mergeLabels(last.labels, x.labels); }
      else out.push({ start: x.start, end: x.end, labels: [...x.labels] });
    }
  } else {
    for (const x of A) {
      let parts = [[x.start, x.end]];
      for (const y of B) parts = parts.flatMap(([s, e]) => (y.end <= s || y.start >= e) ? [[s, e]] : [[s, y.start], [y.end, e]].filter(([u, v]) => v - u > 0.05));
      for (const [s, e] of parts) out.push({ start: s, end: e, labels: [...x.labels] });
    }
  }
  return out;
}
function combineDialog() {
  const rs = rows();
  if (rs.length < 2) { toast('Il faut au moins deux lignes', 'warn'); return; }
  const selA = h('select', { class: 'sel' }, rs.map((r) => h('option', { value: r }, r)));
  const selB = h('select', { class: 'sel' }, rs.map((r, k) => h('option', { value: r, selected: k === 1 }, r)));
  const op = h('select', { class: 'sel' }, h('option', { value: 'and' }, 'ET (pendant les deux)'), h('option', { value: 'or' }, 'OU (l’un ou l’autre)'), h('option', { value: 'minus' }, 'SAUF (A sans B)'));
  const name = h('input', { class: 'inp', placeholder: 'ex. Tirs en contre-attaque' });
  const preview = h('p', { class: 'muted small' });
  const upd = () => { const n = combine(selA.value, selB.value, op.value).length; preview.textContent = `${n} séquence(s) seront créées.`; };
  [selA, selB, op].forEach((s) => s.addEventListener('change', upd)); upd();
  modal({
    title: 'Combiner deux lignes',
    body: h('div', { class: 'form-grid' },
      h('label', { class: 'field' }, h('span', {}, 'Ligne A'), selA),
      h('label', { class: 'field' }, h('span', {}, 'Opération'), op),
      h('label', { class: 'field' }, h('span', {}, 'Ligne B'), selB),
      h('label', { class: 'field' }, h('span', {}, 'Nom de la nouvelle ligne'), name), preview),
    actions: [{ label: 'Annuler' }, { label: 'Créer la ligne', primary: true, onClick: () => {
      const res = combine(selA.value, selB.value, op.value);
      const opTxt = { and: 'ET', or: 'OU', minus: 'SAUF' }[op.value];
      const code = name.value.trim() || `${selA.value} ${opTxt} ${selB.value}`;
      if (!res.length) { toast('Aucune séquence ne correspond', 'warn'); return false; }
      checkpoint();
      for (const r of res) P().instances.push({ id: uid(), code, start: r.start, end: r.end, labels: r.labels, notes: '' });
      if (!P().rowOrder.includes(code)) P().rowOrder.push(code);
      changed('instances'); toast(`Ligne « ${code} » créée (${res.length})`, 'ok');
    } }],
  });
}
