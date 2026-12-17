// Édition d'une séquence, suppression, ajout à un montage
import { h, uid, fmtS, parseTime, labelStr } from './util.js';
import { state, P, emit, checkpoint, changed, rows, labelGroups } from './store.js';
import { playItems } from './player.js';
import { modal, toast, confirmBox } from './ui.js';

export function editInstance(i) {
  const draft = JSON.parse(JSON.stringify(i));
  const codeInp = h('input', { class: 'inp', value: draft.code, list: 'dlCodes' });
  const startInp = h('input', { class: 'inp mono', value: fmtS(draft.start) });
  const endInp = h('input', { class: 'inp mono', value: fmtS(draft.end) });
  const notes = h('textarea', { class: 'inp', rows: 3, placeholder: 'Observation, consigne pour le joueur…' }, draft.notes);
  const chips = h('div', { class: 'chips' });
  const groups = labelGroups();
  const gInp = h('input', { class: 'inp', placeholder: 'Groupe (ex. Zone)', list: 'dlGroups' });
  const tInp = h('input', { class: 'inp', placeholder: 'Valeur (ex. Droite)', list: 'dlLabelVals' });
  const drawChips = () => {
    chips.innerHTML = '';
    if (!draft.labels.length) chips.append(h('span', { class: 'muted small' }, 'Aucun label'));
    draft.labels.forEach((l, k) => chips.append(h('span', { class: 'chip' }, labelStr(l),
      h('button', { 'aria-label': 'Retirer', onclick: () => { draft.labels.splice(k, 1); drawChips(); } }, '×'))));
  };
  drawChips();
  const addLabel = () => {
    const text = tInp.value.trim(); if (!text) return;
    draft.labels.push({ group: gInp.value.trim(), text }); tInp.value = ''; drawChips(); tInp.focus();
  };
  tInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addLabel(); } });
  const quick = h('div', { class: 'quick-labels' }, [...groups].map(([g, vals]) => vals.size ? h('div', { class: 'ql-row' }, h('span', { class: 'muted small' }, g),
    [...vals].map((v) => h('button', { class: 'chip add', onclick: () => { if (!draft.labels.some((l) => l.group === g && l.text === v)) { draft.labels.push({ group: g, text: v }); drawChips(); } } }, '+ ' + v))) : null));
  modal({
    title: 'Modifier la séquence', wide: true,
    body: h('div', {},
      h('div', { class: 'form-grid three' },
        h('label', { class: 'field' }, h('span', {}, 'Ligne (code)'), codeInp),
        h('label', { class: 'field' }, h('span', {}, 'Début'), startInp),
        h('label', { class: 'field' }, h('span', {}, 'Fin'), endInp)),
      h('div', { class: 'field' }, h('span', {}, 'Labels'), chips),
      h('div', { class: 'form-grid three' }, gInp, tInp, h('button', { class: 'btn', onclick: addLabel }, 'Ajouter le label')),
      quick,
      h('label', { class: 'field' }, h('span', {}, 'Notes'), notes)),
    actions: [
      { label: 'Supprimer', danger: true, onClick: () => deleteInstances([i]) },
      { label: 'Lire', onClick: () => { playItems([i], { title: i.code }); return false; } },
      { label: 'Annuler' },
      { label: 'Enregistrer', primary: true, onClick: () => {
        const s = parseTime(startInp.value), e = parseTime(endInp.value);
        if (isNaN(s) || isNaN(e) || e <= s) { toast('Début et fin invalides (format 01:23.45)', 'error'); return false; }
        checkpoint();
        Object.assign(i, { code: codeInp.value.trim() || i.code, start: s, end: e, labels: draft.labels, notes: notes.value.trim() });
        if (!P().rowOrder.includes(i.code)) P().rowOrder.push(i.code);
        changed('instances');
      } },
    ],
  });
}

export async function deleteInstances(list) {
  if (!list.length) return;
  if (list.length > 1 && state.settings.confirmDelete && !(await confirmBox('Supprimer', `Supprimer ${list.length} séquences ?`, { okLabel: 'Supprimer' }))) return;
  checkpoint();
  const ids = new Set(list.map((i) => i.id));
  P().instances = P().instances.filter((i) => !ids.has(i.id));
  for (const [b, iid] of state.active) if (ids.has(iid)) state.active.delete(b);
  for (const id of ids) state.selection.delete(id);
  changed('instances');
  toast(`${ids.size} séquence(s) supprimée(s) — Ctrl+Z pour annuler`, 'info');
}

export function toClip(i) {
  return { id: uid(), src: i.id, code: i.code, start: i.start, end: i.end, labels: JSON.parse(JSON.stringify(i.labels || [])), notes: i.notes || '', title: i.code };
}
export function addToPlaylistDialog(list) {
  list = list.filter((i) => i.end != null);
  if (!list.length) { toast('Aucune séquence à ajouter', 'warn'); return; }
  const p = P();
  const name = h('input', { class: 'inp', placeholder: 'ex. Vidéo pour les attaquants' });
  const pick = (pl, cp = true) => {
    if (cp) checkpoint();
    pl.items.push(...list.map(toClip));
    changed('playlists');
    toast(`${list.length} clip(s) ajouté(s) à « ${pl.name} »`, 'ok');
  };
  const m = modal({
    title: `Ajouter ${list.length} séquence(s) à un montage`,
    body: h('div', {},
      p.playlists.length ? h('div', { class: 'pick-list' }, p.playlists.map((pl) => h('button', { class: 'pick', onclick: () => { pick(pl); m.close(); } },
        h('b', {}, pl.name), h('span', { class: 'muted small' }, `${pl.items.length} clip(s)`)))) : h('p', { class: 'muted' }, 'Aucun montage pour l’instant.'),
      h('label', { class: 'field' }, h('span', {}, 'Ou nouveau montage'), name)),
    actions: [{ label: 'Annuler' }, { label: 'Créer et ajouter', primary: true, onClick: () => {
      const pl = { id: uid(), name: name.value.trim() || `Montage ${p.playlists.length + 1}`, items: [] };
      checkpoint(); p.playlists.push(pl); pick(pl, false);
    } }],
  });
}
export function selectAndShow(ids) { state.selection = new Set(ids); emit('change', 'selection'); }
export { rows };
