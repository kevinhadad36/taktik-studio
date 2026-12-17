// Fenêtre de codage : boutons de code / labels / texte, liens, éditeur visuel
import { $, h, icon, uid, fmtS, PALETTE, textOn, labelStr, download, slug } from './util.js';
import { state, P, on, emit, checkpoint, changed, currentWindow, findButton, findInstance, ensureRow, allButtons } from './store.js';
import { now, hasMedia, duration } from './player.js';
import { modal, ask, confirmBox, toast, menuFrom } from './ui.js';
import { makeButton, buildTemplate, TEMPLATES } from './templates.js';

let panel, selectedBtn = null;

// ================= moteur de codage =================
export function triggerButton(btn, visited = new Set()) {
  if (!btn || visited.has(btn.id)) return;
  if (!hasMedia()) { toast('Charge d’abord la vidéo du match (ou lance une capture)', 'warn'); return; }
  visited.add(btn.id);
  const t = now();
  let activated = false;
  if (btn.type === 'code') {
    if (btn.mode === 'fixed') { createInstance(btn, t - btn.lead, t + btn.lag); activated = true; }
    else if (state.active.has(btn.id)) stopCode(btn, t);
    else {
      for (const id of [...btn.links.exclusive, ...btn.links.deactivate]) { const o = findButton(id); if (o && state.active.has(o.id)) stopCode(o, t); }
      startCode(btn, t); activated = true;
    }
  } else if (btn.type === 'label') { applyLabel({ group: btn.group, text: btn.name }); activated = true; }
  else if (btn.type === 'text') {
    ask(btn.name.replace(/…$/, ''), `Texte du label « ${btn.group} »`, '').then((txt) => {
      if (txt) applyLabel({ group: btn.group, text: txt });
    });
    activated = true;
  }
  if (activated) {
    for (const id of btn.links.activate) {
      const o = findButton(id);
      if (!o || (o.type === 'code' && o.mode !== 'fixed' && state.active.has(o.id))) continue;
      triggerButton(o, visited);
    }
    if (btn.type !== 'code') for (const id of btn.links.deactivate) { const o = findButton(id); if (o && state.active.has(o.id)) stopCode(o, t); }
  }
  flash(btn.id);
}
function createInstance(btn, start, end) {
  checkpoint();
  const inst = { id: uid(), code: btn.name, start: Math.max(0, start), end: Math.min(end, duration()), labels: [], notes: '' };
  P().instances.push(inst);
  ensureRow(btn.name);
  state.lastInstanceId = inst.id;
  lastCreatedAt = performance.now();
  changed('instances');
  return inst;
}
function startCode(btn, t) {
  checkpoint();
  const inst = { id: uid(), code: btn.name, start: Math.max(0, t - btn.lead), end: null, labels: [], notes: '' };
  P().instances.push(inst);
  ensureRow(btn.name);
  state.active.set(btn.id, inst.id);
  state.lastInstanceId = inst.id;
  changed('instances');
}
export function stopCode(btn, t = now()) {
  const inst = findInstance(state.active.get(btn.id));
  state.active.delete(btn.id);
  if (inst) {
    checkpoint();
    inst.end = Math.max(inst.start + 0.2, Math.min(t + btn.lag, duration()));
    changed('instances');
  } else emit('change', 'active');
}
export function stopAll() { for (const id of [...state.active.keys()]) { const b = findButton(id); if (b) stopCode(b); else state.active.delete(id); } }
let lastCreatedAt = 0;
function labelTargets() {
  const act = [...state.active.values()].map(findInstance).filter(Boolean);
  // une séquence à durée fixe créée il y a moins de 6 s reçoit aussi les labels
  const recent = findInstance(state.lastInstanceId);
  if (recent && performance.now() - lastCreatedAt < 6000 && !act.includes(recent)) act.push(recent);
  if (act.length) return act;
  if (state.settings.labelTarget === 'active-or-last') {
    const sel = [...state.selection].map(findInstance).filter(Boolean);
    if (sel.length) return sel;
    const last = findInstance(state.lastInstanceId);
    if (last) return [last];
  }
  return [];
}
function applyLabel(label) {
  const targets = labelTargets();
  if (!targets.length) { toast('Aucune séquence en cours : code d’abord une action', 'warn'); return; }
  checkpoint();
  for (const inst of targets) if (!inst.labels.some((l) => l.group === label.group && l.text === label.text)) inst.labels.push({ ...label });
  changed('instances');
  toast(`${labelStr(label)} → ${targets.map((i) => i.code).join(', ')}`, 'ok', 1400);
}
function flash(id) {
  const el = panel?.querySelector(`[data-bid="${id}"]`);
  if (!el) return;
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

// ================= affichage =================
export function initCodeWindow(el) {
  panel = el;
  on('change', (k) => { if (['all', 'codewindow', 'instances', 'active', 'project'].includes(k)) render(); });
  on('tick', updateTimers);
}
function updateTimers() {
  if (!panel) return;
  for (const [bid, iid] of state.active) {
    const el = panel.querySelector(`[data-bid="${bid}"] .cw-timer`);
    const inst = findInstance(iid);
    if (el && inst) el.textContent = fmtS(Math.max(0, now() - inst.start)).replace(/^00:/, '');
  }
  const tgt = panel.querySelector('.cw-target');
  if (tgt) {
    const t = labelTargets();
    tgt.textContent = t.length ? `Labels → ${t.map((i) => i.code).join(', ')}` : 'Labels → aucune séquence';
  }
}

export function render() {
  if (!panel || !P()) return;
  panel.innerHTML = '';
  const p = P(), win = currentWindow();
  // en-tête
  const sel = h('select', { class: 'sel', 'aria-label': 'Fenêtre de codage', onchange: (e) => { state.cwIndex = +e.target.value; selectedBtn = null; render(); } },
    p.codeWindows.map((w, i) => h('option', { value: i, selected: i === state.cwIndex }, w.name)));
  const head = h('div', { class: 'panel-head' },
    p.codeWindows.length ? sel : h('span', { class: 'muted' }, 'Aucune fenêtre'),
    h('div', { class: 'grow' }),
    h('button', { class: `btn small ${state.editMode ? 'primary' : ''}`, title: 'Modifier la disposition et les réglages des boutons', onclick: () => { state.editMode = !state.editMode; selectedBtn = null; render(); } },
      state.editMode ? 'Terminer' : 'Éditer'),
    h('button', { class: 'ibtn', title: 'Plus d’options', 'aria-label': 'Options de la fenêtre', html: icon('dots'), onclick: (e) => windowMenu(e.currentTarget) }));
  panel.append(head);
  if (!win) {
    panel.append(h('div', { class: 'empty-panel' },
      h('p', {}, 'Crée une fenêtre de codage à partir d’un modèle :'),
      h('div', { class: 'tpl-grid' }, Object.keys(TEMPLATES).map((k) => h('button', { class: 'btn', onclick: () => addWindow(k) }, buildTemplate(k).name)))));
    return;
  }
  if (state.editMode) {
    panel.append(h('div', { class: 'cw-tools' },
      h('button', { class: 'btn small', onclick: () => addButton('code') }, '+ Code'),
      h('button', { class: 'btn small', onclick: () => addButton('label') }, '+ Label'),
      h('button', { class: 'btn small', onclick: () => addButton('text') }, '+ Texte libre'),
      h('span', { class: 'muted small' }, 'Glisse pour déplacer, coin pour redimensionner')));
  } else {
    const nAct = state.active.size;
    panel.append(h('div', { class: 'cw-status' },
      h('span', { class: `dot ${nAct ? 'rec' : ''}` }), h('span', {}, nAct ? `${nAct} en cours` : 'Prêt'),
      h('span', { class: 'cw-target muted' }),
      nAct ? h('button', { class: 'btn tiny', onclick: stopAll }, 'Tout arrêter') : null));
  }
  const canvasH = Math.max(160, ...win.buttons.map((b) => b.y + b.h + 12));
  const cv = h('div', { class: `cw-canvas ${state.editMode ? 'edit' : ''}`, style: { height: canvasH + 'px' } });
  if (state.editMode) cv.addEventListener('pointerdown', (e) => { if (e.target === cv) { selectedBtn = null; render(); } });
  for (const b of win.buttons) cv.append(buttonEl(b));
  panel.append(h('div', { class: 'cw-scroll' }, cv));
  if (state.editMode && selectedBtn) { const b = win.buttons.find((x) => x.id === selectedBtn); if (b) panel.append(inspector(b)); }
  else if (state.editMode) panel.append(h('p', { class: 'muted small pad' }, 'Clique sur un bouton pour régler son nom, sa touche, ses temps avant/après et ses liens.'));
  updateTimers();
}

function buttonEl(b) {
  const activeInst = state.active.has(b.id);
  const isLabel = b.type !== 'code';
  const el = h('div', {
    class: `cw-btn ${b.type} ${activeInst ? 'on' : ''} ${selectedBtn === b.id ? 'sel' : ''}`,
    'data-bid': b.id, role: 'button', tabindex: state.editMode ? -1 : 0,
    title: state.editMode ? b.name : `${b.name}${b.key ? ` (touche ${b.key.toUpperCase()})` : ''}`,
    style: { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px', '--c': b.color, color: isLabel && b.color === '#3a434a' ? '' : textOn(b.color) },
  },
    h('span', { class: 'cw-name' }, b.name),
    b.type === 'code' && b.mode === 'fixed' ? h('span', { class: 'cw-meta' }, `−${b.lead}s / +${b.lag}s`) : null,
    b.type === 'code' && b.mode !== 'fixed' ? h('span', { class: 'cw-timer mono' }, activeInst ? '' : '') : null,
    isLabel && b.group ? h('span', { class: 'cw-meta' }, b.group) : null,
    b.key ? h('kbd', { class: 'cw-key' }, b.key.toUpperCase()) : null,
    state.editMode ? h('span', { class: 'cw-resize', 'data-resize': '1' }) : null);
  if (!state.editMode) {
    el.addEventListener('pointerdown', (e) => { if (e.button === 0) { e.preventDefault(); triggerButton(b); } });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') triggerButton(b); });
  } else {
    el.addEventListener('pointerdown', (e) => startDrag(e, b, el));
  }
  return el;
}

function startDrag(e, b, el) {
  e.preventDefault();
  const resize = !!e.target.dataset.resize;
  const sx = e.clientX, sy = e.clientY, ox = b.x, oy = b.y, ow = b.w, oh = b.h;
  let moved = false;
  el.setPointerCapture(e.pointerId);
  const snap = (v) => Math.round(v / 4) * 4;
  const move = (ev) => {
    const dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (!moved && Math.hypot(dx, dy) < 3) return;
    if (!moved) { checkpoint(); moved = true; }
    if (resize) { b.w = Math.max(48, snap(ow + dx)); b.h = Math.max(26, snap(oh + dy)); el.style.width = b.w + 'px'; el.style.height = b.h + 'px'; }
    else { b.x = Math.max(0, snap(ox + dx)); b.y = Math.max(0, snap(oy + dy)); el.style.left = b.x + 'px'; el.style.top = b.y + 'px'; }
  };
  const up = () => {
    el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up);
    selectedBtn = b.id;
    if (moved) changed('codewindow'); else render();
  };
  el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
}

function inspector(b) {
  const win = currentWindow();
  const commit = (fn) => (e) => { checkpoint(); fn(e); changed('codewindow'); };
  const others = allButtons().filter((o) => o.id !== b.id);
  const linkList = (kind, filter, label, help) => {
    const opts = others.filter(filter);
    return h('details', { class: 'links', open: b.links[kind].length > 0 },
      h('summary', {}, `${label} (${b.links[kind].length})`),
      h('p', { class: 'muted small' }, help),
      opts.length ? h('div', { class: 'link-grid' }, opts.map((o) => h('label', { class: 'chk' },
        h('input', { type: 'checkbox', checked: b.links[kind].includes(o.id), onchange: commit((e) => setLink(b, o, kind, e.target.checked)) }),
        h('i', { class: 'sw', style: { background: o.color } }), o.type === 'code' ? o.name : labelStr({ group: o.group, text: o.name })))) : h('p', { class: 'muted small' }, 'Aucun bouton disponible.'));
  };
  const keyInput = h('input', { class: 'inp key', value: b.key.toUpperCase(), maxlength: 1, readonly: true, placeholder: '—', title: 'Clique puis appuie sur une touche' });
  keyInput.addEventListener('keydown', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Backspace' || e.key === 'Delete') { checkpoint(); b.key = ''; changed('codewindow'); return; }
    if (e.key.length !== 1 || e.key === ' ') return;
    const k = e.key.toLowerCase();
    const clash = (win?.buttons || []).find((o) => o.id !== b.id && o.key === k);
    checkpoint(); b.key = k; if (clash) clash.key = '';
    changed('codewindow');
    if (clash) toast(`Touche retirée de « ${clash.name} »`, 'info');
  });
  return h('div', { class: 'inspector' },
    h('div', { class: 'insp-head' }, h('b', {}, 'Bouton'), h('div', { class: 'grow' }),
      h('button', { class: 'btn tiny', onclick: () => duplicateButton(b) }, 'Dupliquer'),
      h('button', { class: 'btn tiny danger', onclick: () => deleteButton(b) }, 'Supprimer')),
    h('div', { class: 'form-grid' },
      h('label', { class: 'field' }, h('span', {}, 'Nom'), h('input', { class: 'inp', value: b.name, onchange: commit((e) => renameButton(b, e.target.value.trim() || b.name)) })),
      h('label', { class: 'field' }, h('span', {}, 'Type'), h('select', { class: 'sel', onchange: commit((e) => { b.type = e.target.value; if (b.type !== 'code' && !b.group) b.group = 'Label'; }) },
        [['code', 'Code (crée une séquence)'], ['label', 'Label (qualifie)'], ['text', 'Texte libre (label saisi)']].map(([v, t]) => h('option', { value: v, selected: b.type === v }, t)))),
      b.type !== 'code' ? h('label', { class: 'field' }, h('span', {}, 'Groupe de label'), h('input', { class: 'inp', value: b.group, list: 'dlGroups', onchange: commit((e) => { b.group = e.target.value.trim(); }) })) : null,
      h('label', { class: 'field' }, h('span', {}, 'Touche clavier'), keyInput),
      b.type === 'code' ? h('label', { class: 'field' }, h('span', {}, 'Fonctionnement'), h('select', { class: 'sel', onchange: commit((e) => { b.mode = e.target.value; }) },
        h('option', { value: 'toggle', selected: b.mode !== 'fixed' }, 'Début / fin (2 clics)'),
        h('option', { value: 'fixed', selected: b.mode === 'fixed' }, 'Durée fixe (1 clic)'))) : null,
      b.type === 'code' ? h('label', { class: 'field' }, h('span', {}, 'Avant (s)'), h('input', { class: 'inp', type: 'number', min: 0, step: 0.5, value: b.lead, onchange: commit((e) => { b.lead = Math.max(0, +e.target.value || 0); }) })) : null,
      b.type === 'code' ? h('label', { class: 'field' }, h('span', {}, 'Après (s)'), h('input', { class: 'inp', type: 'number', min: 0, step: 0.5, value: b.lag, onchange: commit((e) => { b.lag = Math.max(0, +e.target.value || 0); }) })) : null),
    h('div', { class: 'field' }, h('span', {}, 'Couleur'),
      h('div', { class: 'swatches' }, [...PALETTE, '#3a434a', '#2c3338'].map((c) =>
        h('button', { class: `swatch ${b.color === c ? 'on' : ''}`, style: { background: c }, 'aria-label': `Couleur ${c}`, onclick: commit(() => { b.color = c; }) })),
        h('input', { type: 'color', class: 'color-inp', value: b.color, title: 'Autre couleur', onchange: commit((e) => { b.color = e.target.value; }) }))),
    linkList('activate', () => true, 'Active aussi', 'Quand ce bouton est déclenché, ceux-ci le sont aussi (ex. « But » ajoute le label « Cadré »).'),
    b.type === 'code' ? linkList('exclusive', (o) => o.type === 'code', 'Exclusif avec', 'Un seul de ces codes peut être en cours : démarrer l’un arrête l’autre (ex. possessions).') : null,
    linkList('deactivate', (o) => o.type === 'code', 'Arrête', 'Quand ce bouton est déclenché, ces codes en cours sont arrêtés.'));
}
function setLink(b, o, kind, v) {
  const set = (x, id, val) => { x.links[kind] = x.links[kind].filter((i) => i !== id); if (val) x.links[kind].push(id); };
  set(b, o.id, v);
  if (kind === 'exclusive') set(o, b.id, v); // l'exclusivité est réciproque
}
function renameButton(b, name) {
  if (b.type === 'code' && b.name !== name) {
    const old = b.name;
    for (const i of P().instances) if (i.code === old) i.code = name;
    const ro = P().rowOrder; const k = ro.indexOf(old); if (k >= 0) ro[k] = name;
  }
  if (b.type === 'label' && b.name !== name) {
    for (const i of P().instances) for (const l of i.labels) if (l.group === b.group && l.text === b.name) l.text = name;
  }
  b.name = name;
}
function addButton(type) {
  const win = currentWindow();
  checkpoint();
  const maxY = Math.max(0, ...win.buttons.map((b) => b.y + b.h));
  const n = win.buttons.filter((b) => b.type === type).length + 1;
  const b = makeButton(type, type === 'code' ? `Code ${n}` : type === 'label' ? `Label ${n}` : 'Saisie…', {
    x: 12, y: maxY + 10, color: type === 'code' ? PALETTE[n % PALETTE.length] : undefined,
    lead: state.settings.defaultLead, lag: state.settings.defaultLag,
  });
  win.buttons.push(b); selectedBtn = b.id;
  changed('codewindow');
}
function duplicateButton(b) {
  checkpoint();
  const c = JSON.parse(JSON.stringify(b)); c.id = uid(); c.key = ''; c.name += ' (copie)'; c.y += b.h + 8;
  c.links = { activate: [...b.links.activate], deactivate: [...b.links.deactivate], exclusive: [] };
  currentWindow().buttons.push(c); selectedBtn = c.id;
  changed('codewindow');
}
function deleteButton(b) {
  checkpoint();
  const win = currentWindow();
  win.buttons = win.buttons.filter((x) => x.id !== b.id);
  for (const o of allButtons()) for (const k of ['activate', 'deactivate', 'exclusive']) o.links[k] = o.links[k].filter((i) => i !== b.id);
  state.active.delete(b.id);
  selectedBtn = null;
  changed('codewindow');
}

// --- gestion des fenêtres ---
function addWindow(key) {
  checkpoint();
  const w = buildTemplate(key);
  P().codeWindows.push(w);
  state.cwIndex = P().codeWindows.length - 1;
  for (const b of w.buttons) if (b.type === 'code') ensureRow(b.name);
  changed('codewindow');
}
function windowMenu(btn) {
  const w = currentWindow();
  menuFrom(btn, [
    ...Object.keys(TEMPLATES).map((k) => ({ label: `Nouvelle fenêtre : ${buildTemplate(k).name}`, action: () => addWindow(k) })),
    { sep: true },
    { label: 'Renommer la fenêtre', disabled: !w, action: async () => { const n = await ask('Renommer', 'Nom de la fenêtre', w.name); if (n) { checkpoint(); w.name = n; changed('codewindow'); } } },
    { label: 'Dupliquer la fenêtre', disabled: !w, action: () => duplicateWindow(w) },
    { label: 'Exporter la fenêtre (.json)', disabled: !w, action: () => download(`fenetre-${slug(w.name)}.json`, JSON.stringify({ taktikCodeWindow: 1, ...w }, null, 2), 'application/json') },
    { label: 'Importer une fenêtre (.json)…', action: () => $('#fileCodeWindow').click() },
    { sep: true },
    { label: 'Ajouter les lignes de cette fenêtre à la timeline', disabled: !w, action: () => { checkpoint(); w.buttons.filter((b) => b.type === 'code').forEach((b) => ensureRow(b.name)); changed('instances'); } },
    { label: 'Supprimer la fenêtre', danger: true, disabled: !w, action: async () => {
      if (await confirmBox('Supprimer la fenêtre', `Supprimer « ${w.name} » ? Les séquences déjà codées sont conservées.`, { okLabel: 'Supprimer' })) {
        checkpoint(); P().codeWindows.splice(state.cwIndex, 1); state.cwIndex = 0; changed('codewindow');
      } } },
  ]);
}
function remapIds(w) {
  const map = new Map();
  for (const b of w.buttons) { const n = uid(); map.set(b.id, n); b.id = n; }
  for (const b of w.buttons) for (const k of ['activate', 'deactivate', 'exclusive']) b.links[k] = (b.links[k] || []).map((i) => map.get(i)).filter(Boolean);
  w.id = uid();
  return w;
}
function duplicateWindow(w) {
  checkpoint();
  const c = remapIds(JSON.parse(JSON.stringify(w))); c.name += ' (copie)';
  for (const b of c.buttons) b.key = '';
  P().codeWindows.push(c); state.cwIndex = P().codeWindows.length - 1;
  changed('codewindow');
}
export async function importWindowFile(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.buttons)) throw new Error('format');
    const w = remapIds({ name: data.name || file.name, buttons: data.buttons.map((b) => makeButton(b.type || 'code', b.name || 'Bouton', b)) });
    checkpoint(); P().codeWindows.push(w); state.cwIndex = P().codeWindows.length - 1;
    w.buttons.filter((b) => b.type === 'code').forEach((b) => ensureRow(b.name));
    changed('codewindow'); toast('Fenêtre importée', 'ok');
  } catch { toast('Fichier de fenêtre invalide', 'error'); }
}
// Raccourcis clavier : bouton de la fenêtre affichée (puis des autres)
export function buttonForKey(k) {
  k = k.toLowerCase();
  const w = currentWindow();
  return (w?.buttons || []).find((b) => b.key === k) || allButtons().find((b) => b.key === k);
}
