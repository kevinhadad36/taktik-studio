// Séquences : liste filtrable (codes, labels, texte, période), lecture enchaînée
import { h, icon, fmtS, fmtDur, labelStr, parseTime, download, slug } from './util.js';
import { state, P, on, emit, rows, codeColor, labelGroups, sortedInstances } from './store.js';
import { playItems, seek } from './player.js';
import { editInstance, addToPlaylistDialog, deleteInstances } from './instances.js';
import { instancesCSV } from './io.js';

let panel;
export const filter = { codes: new Set(), labels: [], text: '', from: '', to: '', sort: 'start', mode: 'all' };

export function initSorter(el) { panel = el; }
export function setFilter(f) { Object.assign(filter, f); }

export function applyFilter(list = P().instances) {
  const from = parseTime(filter.from), to = parseTime(filter.to);
  const txt = filter.text.trim().toLowerCase();
  let out = list.filter((i) => i.end != null)
    .filter((i) => !filter.codes.size || filter.codes.has(i.code))
    .filter((i) => {
      if (!filter.labels.length) return true;
      const has = (fl) => i.labels.some((l) => l.text === fl.text && (!fl.group || l.group === fl.group));
      return filter.mode === 'all' ? filter.labels.every(has) : filter.labels.some(has);
    })
    .filter((i) => !txt || (i.code + ' ' + i.notes + ' ' + i.labels.map((l) => l.text).join(' ')).toLowerCase().includes(txt))
    .filter((i) => (isNaN(from) || i.end >= from) && (isNaN(to) || i.start <= to));
  const sorters = {
    start: (a, b) => a.start - b.start,
    code: (a, b) => a.code.localeCompare(b.code) || a.start - b.start,
    dur: (a, b) => (b.end - b.start) - (a.end - a.start),
  };
  return out.sort(sorters[filter.sort]);
}

export function render() {
  if (!panel || !P()) return;
  panel.innerHTML = '';
  const list = applyFilter();
  const total = list.reduce((s, i) => s + (i.end - i.start), 0);
  // filtres codes
  const codeChips = h('div', { class: 'chips wrap' }, rows().map((c) => h('button', {
    class: `chip toggle ${filter.codes.has(c) ? 'on' : ''}`, style: { '--c': codeColor(c) },
    onclick: () => { filter.codes.has(c) ? filter.codes.delete(c) : filter.codes.add(c); render(); },
  }, h('i', { class: 'sw', style: { background: codeColor(c) } }), c)));
  // filtres labels
  const groups = labelGroups();
  const gSel = h('select', { class: 'sel small', 'aria-label': 'Groupe de label' }, h('option', { value: '' }, 'Groupe…'), [...groups.keys()].map((g) => h('option', { value: g }, g)));
  const vSel = h('select', { class: 'sel small', 'aria-label': 'Valeur du label' }, h('option', { value: '' }, 'Valeur…'));
  gSel.addEventListener('change', () => {
    vSel.innerHTML = ''; vSel.append(h('option', { value: '' }, 'Valeur…'));
    [...(groups.get(gSel.value) || [])].forEach((v) => vSel.append(h('option', { value: v }, v)));
  });
  vSel.addEventListener('change', () => { if (vSel.value) { filter.labels.push({ group: gSel.value, text: vSel.value }); render(); } });
  const labelChips = h('div', { class: 'chips wrap' }, filter.labels.map((l, k) => h('span', { class: 'chip on' }, labelStr(l),
    h('button', { 'aria-label': 'Retirer le filtre', onclick: () => { filter.labels.splice(k, 1); render(); } }, '×'))));
  const search = h('input', { class: 'inp small', type: 'search', placeholder: 'Rechercher (code, label, note)…', value: filter.text });
  search.addEventListener('input', () => { filter.text = search.value; renderTable(); });
  const from = h('input', { class: 'inp small mono', placeholder: 'De 00:00', value: filter.from, onchange: (e) => { filter.from = e.target.value; render(); } });
  const to = h('input', { class: 'inp small mono', placeholder: 'À 90:00', value: filter.to, onchange: (e) => { filter.to = e.target.value; render(); } });
  const sortSel = h('select', { class: 'sel small', 'aria-label': 'Trier', onchange: (e) => { filter.sort = e.target.value; render(); } },
    [['start', 'Chronologique'], ['code', 'Par code'], ['dur', 'Plus longues']].map(([v, t]) => h('option', { value: v, selected: filter.sort === v }, t)));
  const modeSel = h('select', { class: 'sel small', title: 'Combinaison des labels', onchange: (e) => { filter.mode = e.target.value; render(); } },
    h('option', { value: 'all', selected: filter.mode === 'all' }, 'tous les labels'), h('option', { value: 'any', selected: filter.mode === 'any' }, 'au moins un'));

  const tableWrap = h('div', { class: 'table-wrap' });
  const count = h('span', { class: 'small' });
  function renderTable() {
    const l = applyFilter();
    const tot = l.reduce((s, i) => s + (i.end - i.start), 0);
    count.textContent = `${l.length} séquence(s) · ${fmtDur(tot)}`;
    tableWrap.innerHTML = '';
    if (!l.length) { tableWrap.append(h('p', { class: 'muted pad' }, P().instances.length ? 'Aucune séquence ne correspond aux filtres.' : 'Aucune séquence codée pour l’instant.')); return; }
    const tb = h('tbody');
    l.forEach((i, k) => {
      const tr = h('tr', { class: state.selection.has(i.id) ? 'sel' : '' },
        h('td', { class: 'muted mono' }, k + 1),
        h('td', {}, h('span', { class: 'code-tag', style: { '--c': codeColor(i.code) } }, i.code)),
        h('td', { class: 'mono' }, fmtS(i.start)),
        h('td', { class: 'mono' }, fmtDur(i.end - i.start)),
        h('td', { class: 'labels-cell' }, i.labels.map(labelStr).join(' · '), i.notes ? h('div', { class: 'muted small note' }, '« ' + i.notes + ' »') : null),
        h('td', { class: 'row-actions' },
          h('button', { class: 'ibtn tiny', title: 'Lire', 'aria-label': 'Lire', html: icon('play', 12), onclick: (e) => { e.stopPropagation(); playItems([i], { title: i.code }); } }),
          h('button', { class: 'ibtn tiny', title: 'Modifier', 'aria-label': 'Modifier', html: icon('edit', 13), onclick: (e) => { e.stopPropagation(); editInstance(i); } })));
      tr.addEventListener('click', (e) => {
        if (!(e.shiftKey || e.ctrlKey || e.metaKey)) state.selection.clear();
        state.selection.has(i.id) && (e.ctrlKey || e.metaKey) ? state.selection.delete(i.id) : state.selection.add(i.id);
        seek(i.start); emit('change', 'selection');
      });
      tr.addEventListener('dblclick', () => playItems([i], { title: i.code }));
      tb.append(tr);
    });
    tableWrap.append(h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['#', 'Code', 'Début', 'Durée', 'Labels / notes', ''].map((t) => h('th', {}, t)))), tb));
  }
  panel.append(
    h('div', { class: 'panel-head' }, h('b', {}, 'Séquences'), h('div', { class: 'grow' }),
      h('button', { class: 'btn small', onclick: () => { Object.assign(filter, { codes: new Set(), labels: [], text: '', from: '', to: '' }); render(); } }, 'Réinitialiser')),
    h('div', { class: 'filters' },
      h('div', { class: 'f-label muted small' }, 'Codes'), codeChips,
      h('div', { class: 'f-row' }, gSel, vSel, modeSel), labelChips,
      h('div', { class: 'f-row' }, search, from, to, sortSel)),
    h('div', { class: 'list-bar' }, count, h('div', { class: 'grow' }),
      h('button', { class: 'btn small primary', html: icon('play', 12) + ' Lire tout', onclick: () => playItems(applyFilter(), { title: 'Séquences filtrées' }) }),
      h('button', { class: 'btn small', onclick: () => addToPlaylistDialog(applyFilter()) }, '→ Montage'),
      h('button', { class: 'btn small', title: 'Sélectionner sur la timeline', onclick: () => { state.selection = new Set(applyFilter().map((i) => i.id)); emit('change', 'selection'); } }, 'Sélectionner'),
      h('button', { class: 'btn small', title: 'Exporter la liste filtrée en CSV', onclick: () => download(`sequences-${slug(P().name)}.csv`, instancesCSV(applyFilter()), 'text/csv') }, 'CSV')),
    tableWrap);
  renderTable();
}
on('change', (k) => { if (panel && panel.offsetParent && ['all', 'instances', 'selection', 'project', 'rows'].includes(k)) render(); });
