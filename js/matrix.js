// Matrice : tableau croisé codes × labels ou codes × codes, chaque case se lit
import { h, fmtDur, hexA } from './util.js';
import { state, P, on, emit, rows, codeColor, labelGroups, sortedInstances } from './store.js';
import { playItems } from './player.js';
import { addToPlaylistDialog } from './instances.js';
import { setFilter } from './sorter.js';

let panel;
const cfg = { mode: 'labels', group: '', value: 'count' };
export function initMatrix(el) { panel = el; }

const overlap = (a, b) => Math.min(a.end, b.end) - Math.max(a.start, b.start) > 0;

export function render() {
  if (!panel || !P()) return;
  panel.innerHTML = '';
  const p = P();
  const groups = labelGroups();
  const done = p.instances.filter((i) => i.end != null);
  const R = rows().filter((r) => done.some((i) => i.code === r));
  // colonnes
  let cols = [];
  if (cfg.mode === 'labels') {
    const gs = cfg.group ? [cfg.group] : [...groups.keys()];
    for (const g of gs) {
      const vals = new Set(groups.get(g) || []);
      done.forEach((i) => i.labels.forEach((l) => { if ((l.group || 'Label') === g) vals.add(l.text); }));
      for (const v of vals) cols.push({ key: g + ':' + v, title: v, group: g, test: (i) => i.labels.some((l) => (l.group || 'Label') === g && l.text === v) });
    }
  } else {
    cols = R.map((c) => ({ key: c, title: c, group: 'Code', test: (i, all) => all.some((o) => o.code === c && o.id !== i.id && overlap(i, o)) }));
  }
  const groupSel = h('select', { class: 'sel small', 'aria-label': 'Groupe', disabled: cfg.mode !== 'labels', onchange: (e) => { cfg.group = e.target.value; render(); } },
    h('option', { value: '' }, 'Tous les groupes'), [...groups.keys()].map((g) => h('option', { value: g, selected: cfg.group === g }, g)));
  panel.append(h('div', { class: 'panel-head' }, h('b', {}, 'Matrice'), h('div', { class: 'grow' }),
    h('select', { class: 'sel small', 'aria-label': 'Colonnes', onchange: (e) => { cfg.mode = e.target.value; render(); } },
      h('option', { value: 'labels', selected: cfg.mode === 'labels' }, 'Codes × Labels'),
      h('option', { value: 'codes', selected: cfg.mode === 'codes' }, 'Codes × Codes (en même temps)')),
    groupSel,
    h('select', { class: 'sel small', 'aria-label': 'Valeur', onchange: (e) => { cfg.value = e.target.value; render(); } },
      h('option', { value: 'count', selected: cfg.value === 'count' }, 'Nombre'),
      h('option', { value: 'dur', selected: cfg.value === 'dur' }, 'Durée'))));
  if (!R.length) { panel.append(h('p', { class: 'muted pad' }, 'La matrice se remplit dès que des séquences sont codées.')); return; }
  if (!cols.length) { panel.append(h('p', { class: 'muted pad' }, 'Aucun label pour l’instant : ajoute des labels pendant le codage pour croiser les données.')); return; }
  // calcul
  const cells = new Map(); let max = 0;
  for (const r of R) {
    const ri = done.filter((i) => i.code === r);
    for (const c of cols) {
      const hit = ri.filter((i) => c.test(i, done));
      const v = cfg.value === 'count' ? hit.length : hit.reduce((s, i) => s + i.end - i.start, 0);
      cells.set(r + '|' + c.key, { hit, v }); max = Math.max(max, v);
    }
  }
  const show = (v) => (cfg.value === 'count' ? v || '' : v ? fmtDur(v) : '');
  // en-têtes groupés
  const thead = h('thead');
  if (cfg.mode === 'labels') {
    const tr = h('tr', {}, h('th', { class: 'corner' }));
    let prev = null, span = 0, cell = null;
    for (const c of cols) {
      if (c.group !== prev) { cell = h('th', { class: 'grp', colspan: 1 }, c.group); tr.append(cell); prev = c.group; span = 1; } else { span++; cell.setAttribute('colspan', span); }
    }
    tr.append(h('th'));
    thead.append(tr);
  }
  thead.append(h('tr', {}, h('th', { class: 'corner' }, 'Code'), cols.map((c) => h('th', { class: 'colh' }, h('span', {}, c.title))), h('th', { class: 'colh' }, 'Total')));
  const tbody = h('tbody');
  for (const r of R) {
    const ri = done.filter((i) => i.code === r);
    const tot = cfg.value === 'count' ? ri.length : ri.reduce((s, i) => s + i.end - i.start, 0);
    const col = codeColor(r);
    tbody.append(h('tr', {},
      h('th', { class: 'rowh' }, h('button', { class: 'linkish', onclick: () => playItems(sortedInstances(ri), { title: r }) }, h('i', { class: 'sw', style: { background: col } }), r)),
      cols.map((c) => {
        const { hit, v } = cells.get(r + '|' + c.key);
        return h('td', {
          class: `cell ${v ? 'has' : ''}`, style: v ? { background: hexA(col, 0.12 + 0.6 * (v / max)) } : {},
          title: v ? `${r} × ${c.title} : ${hit.length} séquence(s) — clic : lire · Maj+clic : sélectionner · clic droit : montage` : '',
          onclick: (e) => {
            if (!hit.length) return;
            if (e.shiftKey) { state.selection = new Set(hit.map((i) => i.id)); emit('change', 'selection'); return; }
            playItems(sortedInstances(hit), { title: `${r} × ${c.title}` });
          },
          oncontextmenu: (e) => { e.preventDefault(); if (hit.length) addToPlaylistDialog(sortedInstances(hit)); },
        }, show(v));
      }),
      h('td', { class: 'cell total' }, show(tot))));
  }
  panel.append(h('div', { class: 'table-wrap matrix-wrap' }, h('table', { class: 'tbl matrix' }, thead, tbody)),
    h('p', { class: 'muted small pad' }, 'Clic sur une case : lire ces séquences · Maj+clic : les sélectionner · Clic droit : les ajouter à un montage.'));
}
on('change', (k) => { if (panel && panel.offsetParent && ['all', 'instances', 'project', 'rows'].includes(k)) render(); });
export { setFilter };
