// Statistiques : indicateurs personnalisés, tableau par code, répartition des labels, chronologie
import { h, icon, uid, fmtDur, labelStr, esc } from './util.js';
import { P, on, checkpoint, changed, rows, codeColor, labelGroups } from './store.js';
import { duration, playItems } from './player.js';
import { modal } from './ui.js';

let panel;
const cfg = { code: '', bucket: 300 };
export function initStats(el) { panel = el; }

const done = () => P().instances.filter((i) => i.end != null);
const dur = (l) => l.reduce((s, i) => s + i.end - i.start, 0);
function select(sel) {
  return done().filter((i) => (!sel.code || i.code === sel.code) && (!sel.label || i.labels.some((l) => `${l.group}:${l.text}` === sel.label)));
}
export function indicatorValue(ind) {
  const A = select(ind.a);
  if (ind.kind === 'count') return { v: A.length, txt: String(A.length) };
  if (ind.kind === 'duration') { const d = dur(A); return { v: d, txt: fmtDur(d) }; }
  const B = select(ind.b);
  const num = ind.kind === 'pct_count' ? A.length : dur(A);
  const den = ind.kind === 'pct_count' ? B.length : dur(B);
  const v = den ? (100 * num) / den : 0;
  return { v, txt: den ? `${v.toFixed(0)} %` : '—' };
}

function bars(items, { max = Math.max(1, ...items.map((x) => x.v)), fmtV = (v) => v } = {}) {
  return h('div', { class: 'bars' }, items.map((x) => h('div', { class: 'bar-row', title: `${x.label} : ${fmtV(x.v)}` },
    h('span', { class: 'bar-label' }, x.label),
    h('span', { class: 'bar-track' }, h('i', { style: { width: `${(100 * x.v) / max}%`, background: x.color || 'var(--accent)' } })),
    h('span', { class: 'bar-val mono' }, fmtV(x.v)))));
}

export function render() {
  if (!panel || !P()) return;
  panel.innerHTML = '';
  const p = P(), all = done();
  const matchDur = duration();
  // indicateurs
  const cards = h('div', { class: 'kpis' },
    p.dashboard.map((ind) => {
      const { txt } = indicatorValue(ind);
      return h('div', { class: 'kpi' },
        h('div', { class: 'kpi-top' }, h('span', { class: 'kpi-name' }, ind.name),
          h('button', { class: 'ibtn tiny', title: 'Modifier', 'aria-label': 'Modifier l’indicateur', html: icon('edit', 12), onclick: () => editIndicator(ind) })),
        h('div', { class: 'kpi-val' }, txt));
    }),
    h('button', { class: 'kpi add', onclick: () => editIndicator(null) }, '+ Indicateur'));
  // tableau par code
  const R = rows().filter((r) => all.some((i) => i.code === r));
  const tbl = h('table', { class: 'tbl' },
    h('thead', {}, h('tr', {}, ['Code', 'Nb', 'Durée', 'Moy.', '% vidéo'].map((t) => h('th', {}, t)))),
    h('tbody', {}, R.map((r) => {
      const l = all.filter((i) => i.code === r), d = dur(l);
      return h('tr', { onclick: () => playItems(l.sort((a, b) => a.start - b.start), { title: r }), title: 'Clic : lire' },
        h('td', {}, h('span', { class: 'code-tag', style: { '--c': codeColor(r) } }, r)),
        h('td', { class: 'mono' }, l.length), h('td', { class: 'mono' }, fmtDur(d)),
        h('td', { class: 'mono' }, fmtDur(d / l.length)), h('td', { class: 'mono' }, `${((100 * d) / matchDur).toFixed(1).replace('.', ',')} %`));
    })));
  // répartition des labels
  const codeSel = h('select', { class: 'sel small', 'aria-label': 'Code analysé', onchange: (e) => { cfg.code = e.target.value; render(); } },
    h('option', { value: '' }, 'Tous les codes'), R.map((r) => h('option', { value: r, selected: cfg.code === r }, r)));
  const subset = all.filter((i) => !cfg.code || i.code === cfg.code);
  const groupBlocks = [...labelGroups()].map(([g]) => {
    const counts = new Map();
    subset.forEach((i) => i.labels.filter((l) => (l.group || 'Label') === g).forEach((l) => counts.set(l.text, (counts.get(l.text) || 0) + 1)));
    if (!counts.size) return null;
    const items = [...counts].sort((a, b) => b[1] - a[1]).map(([t, v]) => ({ label: t, v, color: cfg.code ? codeColor(cfg.code) : undefined }));
    const tot = items.reduce((s, x) => s + x.v, 0);
    return h('div', { class: 'stat-block' }, h('div', { class: 'stat-sub' }, g), bars(items, { fmtV: (v) => `${v} (${Math.round((100 * v) / tot)} %)` }));
  }).filter(Boolean);
  // chronologie
  const nb = Math.max(1, Math.ceil(matchDur / cfg.bucket));
  const hist = Array.from({ length: nb }, (_, k) => subset.filter((i) => i.start >= k * cfg.bucket && i.start < (k + 1) * cfg.bucket).length);
  const hmax = Math.max(1, ...hist);
  const bucketSel = h('select', { class: 'sel small', 'aria-label': 'Tranche', onchange: (e) => { cfg.bucket = +e.target.value; render(); } },
    [[60, '1 min'], [300, '5 min'], [600, '10 min'], [900, '15 min']].map(([v, t]) => h('option', { value: v, selected: cfg.bucket === v }, t)));
  const col = cfg.code ? codeColor(cfg.code) : 'var(--accent)';
  const histo = h('div', { class: 'histo' }, hist.map((v, k) => h('div', {
    class: 'hcol', title: `${k * cfg.bucket / 60}–${(k + 1) * cfg.bucket / 60} min : ${v}`,
    onclick: () => { const l = subset.filter((i) => i.start >= k * cfg.bucket && i.start < (k + 1) * cfg.bucket); playItems(l.sort((a, b) => a.start - b.start)); },
  }, h('span', { class: 'hv' }, v || ''), h('i', { style: { height: `${(100 * v) / hmax}%`, background: col } }))));
  const axis = h('div', { class: 'haxis muted small' }, h('span', {}, '0'), h('span', {}, `${Math.round(matchDur / 60)} min`));

  panel.append(
    h('div', { class: 'panel-head' }, h('b', {}, 'Statistiques'), h('div', { class: 'grow' }), h('span', { class: 'muted small' }, `${all.length} séquences · ${fmtDur(dur(all))} codées`)),
    h('div', { class: 'stats-scroll' },
      h('section', { class: 'stat-sec' }, h('h3', {}, 'Tableau de bord'), cards),
      h('section', { class: 'stat-sec' }, h('h3', {}, 'Par code'), R.length ? h('div', { class: 'table-wrap' }, tbl) : h('p', { class: 'muted' }, 'Pas encore de séquence.')),
      h('section', { class: 'stat-sec' }, h('div', { class: 'sec-head' }, h('h3', {}, 'Labels'), codeSel), groupBlocks.length ? groupBlocks : h('p', { class: 'muted' }, 'Aucun label sur ces séquences.')),
      h('section', { class: 'stat-sec' }, h('div', { class: 'sec-head' }, h('h3', {}, 'Chronologie'), bucketSel), histo, axis)));
}

function editIndicator(ind) {
  const p = P();
  const isNew = !ind;
  ind = ind ? JSON.parse(JSON.stringify(ind)) : { id: uid(), name: '', kind: 'count', a: { code: '', label: '' }, b: { code: '', label: '' } };
  const labels = []; for (const [g, vals] of labelGroups()) for (const v of vals) labels.push(`${g}:${v}`);
  const selPair = (side) => h('div', { class: 'form-grid' },
    h('label', { class: 'field' }, h('span', {}, 'Code'), h('select', { class: 'sel', onchange: (e) => { ind[side].code = e.target.value; } },
      h('option', { value: '' }, 'Tous'), rows().map((r) => h('option', { value: r, selected: ind[side].code === r }, r)))),
    h('label', { class: 'field' }, h('span', {}, 'Avec le label'), h('select', { class: 'sel', onchange: (e) => { ind[side].label = e.target.value; } },
      h('option', { value: '' }, 'Peu importe'), labels.map((l) => h('option', { value: l, selected: ind[side].label === l }, l.replace(':', ' : '))))));
  const bBox = h('div', { class: 'ind-b' }, h('p', { class: 'muted small' }, 'Divisé par (B) :'), selPair('b'));
  const name = h('input', { class: 'inp', value: ind.name, placeholder: 'ex. Possession (%)' });
  const kind = h('select', { class: 'sel', onchange: (e) => { ind.kind = e.target.value; bBox.hidden = !ind.kind.startsWith('pct'); } },
    [['count', 'Nombre de séquences'], ['duration', 'Durée totale'], ['pct_count', 'Pourcentage (nombre A / B)'], ['pct_duration', 'Pourcentage (durée A / B)']]
      .map(([v, t]) => h('option', { value: v, selected: ind.kind === v }, t)));
  bBox.hidden = !ind.kind.startsWith('pct');
  modal({
    title: isNew ? 'Nouvel indicateur' : 'Modifier l’indicateur', wide: true,
    body: h('div', {}, h('div', { class: 'form-grid' }, h('label', { class: 'field' }, h('span', {}, 'Nom'), name), h('label', { class: 'field' }, h('span', {}, 'Calcul'), kind)),
      h('p', { class: 'muted small' }, 'Séquences comptées (A) :'), selPair('a'), bBox,
      h('p', { class: 'muted small' }, 'Exemple : Possession = durée de « Possession Domicile » ÷ durée de toutes les possessions.')),
    actions: [
      ...(isNew ? [] : [{ label: 'Supprimer', danger: true, onClick: () => { checkpoint(); p.dashboard = p.dashboard.filter((x) => x.id !== ind.id); changed('dashboard'); } }]),
      { label: 'Annuler' },
      { label: 'Enregistrer', primary: true, onClick: () => {
        ind.name = name.value.trim() || 'Indicateur';
        checkpoint();
        const k = p.dashboard.findIndex((x) => x.id === ind.id);
        if (k >= 0) p.dashboard[k] = ind; else p.dashboard.push(ind);
        changed('dashboard');
      } }],
  });
}
on('change', (k) => { if (panel && panel.offsetParent && ['all', 'instances', 'project', 'dashboard', 'rows'].includes(k)) render(); });
export { esc, labelStr };
