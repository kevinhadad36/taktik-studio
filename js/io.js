// Imports / exports : projet JSON, séquences CSV, XML d'instances (format d'échange courant)
import { uid, esc, fmtS, labelStr } from './util.js';

const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const num = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');

export function instancesCSV(list) {
  const head = ['N°', 'Code', 'Début (s)', 'Fin (s)', 'Durée (s)', 'Début', 'Labels', 'Notes', 'Titre'];
  const lines = list.map((i, k) => [k + 1, q(i.code), num(i.start), num(i.end), num(i.end - i.start), fmtS(i.start), q((i.labels || []).map(labelStr).join(' | ')), q(i.notes), q(i.title || '')].join(';'));
  return '\ufeff' + [head.join(';'), ...lines].join('\r\n');
}

export function projectXML(p, rowColor) {
  const inst = [...p.instances].filter((i) => i.end != null).sort((a, b) => a.start - b.start);
  const rgb = (hex) => { const m = /^#?(..)(..)(..)/.exec(hex || '#888888'); return m ? m.slice(1).map((x) => Math.round((parseInt(x, 16) / 255) * 65535)) : [0, 0, 0]; };
  const codes = [...new Set(inst.map((i) => i.code))];
  return `<?xml version="1.0" encoding="utf-8"?>
<file>
  <SESSION_INFO><start_time>${new Date(p.created).toISOString()}</start_time><name>${esc(p.name)}</name><video>${esc(p.videoName || '')}</video></SESSION_INFO>
  <ALL_INSTANCES>
${inst.map((i, k) => `    <instance>
      <ID>${k + 1}</ID>
      <start>${i.start.toFixed(2)}</start>
      <end>${i.end.toFixed(2)}</end>
      <code>${esc(i.code)}</code>
${(i.labels || []).map((l) => `      <label>${l.group ? `<group>${esc(l.group)}</group>` : ''}<text>${esc(l.text)}</text></label>`).join('\n')}${i.notes ? `\n      <free_text>${esc(i.notes)}</free_text>` : ''}
    </instance>`).join('\n')}
  </ALL_INSTANCES>
  <ROWS>
${codes.map((c, k) => { const [r, g, b] = rgb(rowColor(c)); return `    <row><sort_order>${k + 1}</sort_order><code>${esc(c)}</code><R>${r}</R><G>${g}</G><B>${b}</B></row>`; }).join('\n')}
  </ROWS>
</file>`;
}

// Lit un XML d'instances (balises <instance> avec start/end/code/label) : renvoie {instances, colors}
export function parseInstancesXML(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML invalide');
  const child = (el, name) => [...el.children].find((c) => c.tagName.toLowerCase() === name.toLowerCase());
  const instances = [];
  for (const el of doc.getElementsByTagName('*')) {
    if (el.tagName.toLowerCase() !== 'instance') continue;
    const s = parseFloat(child(el, 'start')?.textContent), e = parseFloat(child(el, 'end')?.textContent);
    const code = child(el, 'code')?.textContent?.trim();
    if (isNaN(s) || isNaN(e) || !code) continue;
    const labels = [...el.children].filter((c) => c.tagName.toLowerCase() === 'label').map((l) => ({
      group: child(l, 'group')?.textContent?.trim() || '', text: child(l, 'text')?.textContent?.trim() || '',
    })).filter((l) => l.text);
    const notes = (child(el, 'free_text') || child(el, 'notes'))?.textContent?.trim() || '';
    instances.push({ id: uid(), code, start: s, end: Math.max(e, s + 0.1), labels, notes });
  }
  const colors = {};
  for (const r of doc.getElementsByTagName('row')) {
    const code = child(r, 'code')?.textContent?.trim();
    const [R, G, B] = ['R', 'G', 'B'].map((k) => parseInt(child(r, k)?.textContent || 'NaN', 10));
    if (code && [R, G, B].every((x) => !isNaN(x))) {
      const sc = Math.max(R, G, B) > 255 ? 65535 : 255;
      colors[code] = '#' + [R, G, B].map((x) => Math.round((x / sc) * 255).toString(16).padStart(2, '0')).join('');
    }
  }
  return { instances, colors };
}

// CSV exporté par l'appli (ou proche) : Code;Début;Fin;...;Labels;Notes
export function parseCSV(text) {
  text = text.replace(/^\ufeff/, '');
  const sep = (text.split('\n')[0].match(/;/g) || []).length >= (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const rowsArr = []; let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += c; }
    else if (c === '"') inQ = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rowsArr.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rowsArr.push(row); }
  const head = rowsArr.shift().map((x) => x.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.some((n) => h.startsWith(n)));
  const ic = col('code'), is = col('début (s)', 'debut (s)', 'start', 'début', 'debut'), ie = col('fin (s)', 'end', 'fin'), il = col('labels', 'label'), inn = col('notes', 'note');
  if (ic < 0 || is < 0 || ie < 0) throw new Error('Colonnes Code / Début / Fin introuvables');
  const n = (v) => parseFloat(String(v).replace(',', '.'));
  return rowsArr.filter((r) => r[ic]).map((r) => ({
    id: uid(), code: r[ic].trim(), start: n(r[is]), end: n(r[ie]), notes: inn >= 0 ? r[inn] || '' : '',
    labels: il >= 0 && r[il] ? r[il].split('|').map((s) => s.trim()).filter(Boolean).map((s) => { const k = s.indexOf(' : '); return k >= 0 ? { group: s.slice(0, k), text: s.slice(k + 3) } : { group: '', text: s }; }) : [],
  })).filter((i) => !isNaN(i.start) && !isNaN(i.end) && i.end > i.start);
}
