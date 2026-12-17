// Montages : listes de clips ordonnées, lecture enchaînée, export vidéo WebM
import { $, h, icon, uid, fmtS, fmtDur, labelStr, download, slug } from './util.js';
import { P, on, checkpoint, changed } from './store.js';
import { video, playItems, stopQueue, getQueue, hasMedia, seek } from './player.js';
import { modal, ask, confirmBox, toast, menuFrom } from './ui.js';
import { renderShapes, annotationAt } from './draw.js';
import { instancesCSV } from './io.js';

let panel, currentId = null, exporting = null;
export function initPlaylists(el) { panel = el; }
const cur = () => P().playlists.find((x) => x.id === currentId) || P().playlists[0];

export function render() {
  if (!panel || !P()) return;
  panel.innerHTML = '';
  const p = P(), pl = cur();
  if (pl) currentId = pl.id;
  const head = h('div', { class: 'panel-head' }, h('b', {}, 'Montages'), h('div', { class: 'grow' }),
    p.playlists.length ? h('select', { class: 'sel small', 'aria-label': 'Montage', onchange: (e) => { currentId = e.target.value; render(); } },
      p.playlists.map((x) => h('option', { value: x.id, selected: x.id === currentId }, `${x.name} (${x.items.length})`))) : null,
    h('button', { class: 'btn small', onclick: newPlaylist }, '+ Montage'),
    pl ? h('button', { class: 'ibtn', title: 'Options', 'aria-label': 'Options du montage', html: icon('dots'), onclick: (e) => plMenu(e.currentTarget, pl) }) : null);
  panel.append(head);
  if (!pl) {
    panel.append(h('div', { class: 'empty-panel' }, h('p', {}, 'Un montage rassemble des clips choisis (ex. « Nos 10 meilleures récupérations ») pour les revoir à la suite ou les exporter en vidéo.'),
      h('p', { class: 'muted small' }, 'Ajoute des séquences depuis la timeline (clic droit), la liste des séquences ou la matrice.'),
      h('button', { class: 'btn primary', onclick: newPlaylist }, 'Créer un montage')));
    return;
  }
  const total = pl.items.reduce((s, i) => s + i.end - i.start, 0);
  const q = getQueue();
  const playingThis = q && q.title === pl.name;
  panel.append(h('div', { class: 'list-bar' },
    h('span', { class: 'small' }, `${pl.items.length} clip(s) · ${fmtDur(total)}`), h('div', { class: 'grow' }),
    h('button', { class: 'btn small primary', disabled: !pl.items.length, html: icon('play', 12) + ' Lire', onclick: () => playPl(pl, false) }),
    h('button', { class: 'btn small', disabled: !pl.items.length, html: icon('loop', 13) + ' En boucle', onclick: () => playPl(pl, true) }),
    h('button', { class: 'btn small', disabled: !pl.items.length, html: icon('film', 13) + ' Exporter la vidéo', onclick: () => exportVideo(pl) })));
  const list = h('ol', { class: 'clips' });
  pl.items.forEach((c, k) => {
    const li = h('li', { class: `clip ${playingThis && q.idx === k ? 'now' : ''}`, draggable: 'true', 'data-k': k },
      h('span', { class: 'grip', 'aria-hidden': 'true' }, '⋮⋮'),
      h('span', { class: 'clip-n mono muted' }, k + 1),
      h('div', { class: 'clip-main' },
        h('input', { class: 'clip-title', value: c.title || c.code, 'aria-label': 'Titre du clip', onchange: (e) => { checkpoint(); c.title = e.target.value; changed('playlists'); } }),
        h('div', { class: 'muted small' }, `${c.code} · ${fmtS(c.start)} · ${fmtDur(c.end - c.start)}${c.labels.length ? ' · ' + c.labels.map((l) => l.text).join(', ') : ''}`),
        h('input', { class: 'clip-note', value: c.notes, placeholder: 'Note pour ce clip…', 'aria-label': 'Note du clip', onchange: (e) => { checkpoint(); c.notes = e.target.value; changed('playlists'); } })),
      h('div', { class: 'clip-actions' },
        h('button', { class: 'ibtn tiny', title: 'Lire à partir d’ici', 'aria-label': 'Lire', html: icon('play', 12), onclick: () => playPl(pl, false, k) }),
        h('button', { class: 'ibtn tiny', title: 'Allonger / raccourcir', 'aria-label': 'Bornes', html: icon('edit', 13), onclick: () => editBounds(c) }),
        h('button', { class: 'ibtn tiny', title: 'Retirer du montage', 'aria-label': 'Retirer', html: icon('close', 13), onclick: () => { checkpoint(); pl.items.splice(k, 1); changed('playlists'); } })));
    li.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', String(k)); li.classList.add('dragging'); });
    li.addEventListener('dragend', () => li.classList.remove('dragging'));
    li.addEventListener('dragover', (e) => { e.preventDefault(); li.classList.add('over'); });
    li.addEventListener('dragleave', () => li.classList.remove('over'));
    li.addEventListener('drop', (e) => {
      e.preventDefault(); li.classList.remove('over');
      const from = +e.dataTransfer.getData('text/plain'); if (isNaN(from) || from === k) return;
      checkpoint(); const [it] = pl.items.splice(from, 1); pl.items.splice(k, 0, it); changed('playlists');
    });
    list.append(li);
  });
  panel.append(pl.items.length ? h('div', { class: 'clips-wrap' }, list) : h('p', { class: 'muted pad' }, 'Montage vide : ajoute des séquences depuis la timeline (clic droit → Ajouter à un montage).'));
}
function playPl(pl, loop, from = 0) {
  playItems(pl.items.slice(from), { loop, title: pl.name });
}
async function newPlaylist() {
  const n = await ask('Nouveau montage', 'Nom du montage', `Montage ${P().playlists.length + 1}`);
  if (!n) return;
  checkpoint(); const pl = { id: uid(), name: n, items: [] }; P().playlists.push(pl); currentId = pl.id; changed('playlists');
}
function plMenu(btn, pl) {
  menuFrom(btn, [
    { label: 'Renommer…', action: async () => { const n = await ask('Renommer', 'Nom du montage', pl.name); if (n) { checkpoint(); pl.name = n; changed('playlists'); } } },
    { label: 'Dupliquer', action: () => { checkpoint(); const c = JSON.parse(JSON.stringify(pl)); c.id = uid(); c.name += ' (copie)'; c.items.forEach((i) => { i.id = uid(); }); P().playlists.push(c); currentId = c.id; changed('playlists'); } },
    { label: 'Trier par ordre chronologique', action: () => { checkpoint(); pl.items.sort((a, b) => a.start - b.start); changed('playlists'); } },
    { label: 'Exporter la liste (CSV)', action: () => download(`montage-${slug(pl.name)}.csv`, instancesCSV(pl.items), 'text/csv') },
    { label: 'Exporter le montage (.json)', action: () => download(`montage-${slug(pl.name)}.json`, JSON.stringify({ taktikPlaylist: 1, ...pl }, null, 2), 'application/json') },
    { sep: true },
    { label: 'Supprimer le montage', danger: true, action: async () => {
      if (!(await confirmBox('Supprimer le montage', `Supprimer « ${pl.name} » ? Les séquences de la timeline ne sont pas touchées.`, { okLabel: 'Supprimer' }))) return;
      checkpoint(); P().playlists = P().playlists.filter((x) => x !== pl); currentId = null; changed('playlists');
    } },
  ]);
}
function editBounds(c) {
  const s = h('input', { class: 'inp', type: 'number', step: 0.5, value: 0 });
  const e = h('input', { class: 'inp', type: 'number', step: 0.5, value: 0 });
  modal({ title: 'Ajuster le clip', body: h('div', {}, h('p', { class: 'muted small' }, `Actuellement ${fmtS(c.start)} → ${fmtS(c.end)}. Valeurs positives = plus long.`),
    h('div', { class: 'form-grid' }, h('label', { class: 'field' }, h('span', {}, 'Secondes en plus avant'), s), h('label', { class: 'field' }, h('span', {}, 'Secondes en plus après'), e))),
    actions: [{ label: 'Annuler' }, { label: 'Appliquer', primary: true, onClick: () => {
      checkpoint(); c.start = Math.max(0, c.start - (+s.value || 0)); c.end = Math.max(c.start + 0.2, c.end + (+e.value || 0)); changed('playlists');
    } }] });
}

// --- export vidéo : on rejoue le montage dans un canvas enregistré ---
async function exportVideo(pl) {
  if (!hasMedia()) { toast('Charge d’abord la vidéo du match', 'warn'); return; }
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { toast('Ton navigateur ne permet pas l’export vidéo (utilise Chrome ou Edge)', 'error'); return; }
  const W = video.videoWidth || 1280, H = video.videoHeight || 720;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  let stream;
  try { stream = cv.captureStream(30); } catch { toast('Export impossible pour cette vidéo', 'error'); return; }
  try { const vs = video.captureStream ? video.captureStream() : null; vs && vs.getAudioTracks().forEach((t) => stream.addTrack(t)); } catch {}
  const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6e6 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  let idx = 0, itemT0 = performance.now(), cancelled = false;
  const prog = h('div', { class: 'progress' }, h('i'));
  const lbl = h('p', { class: 'small' }, 'Préparation…');
  const m = modal({ title: `Export de « ${pl.name} »`, body: h('div', {}, lbl, prog, h('p', { class: 'muted small' }, 'Le montage est rejoué en temps réel : garde cet onglet ouvert et visible jusqu’à la fin.')),
    actions: [{ label: 'Annuler l’export', danger: true, onClick: () => { cancelled = true; stopQueue(); finish(); } }], onClose: () => { if (exporting) { cancelled = true; stopQueue(); finish(); } } });
  const totalDur = pl.items.reduce((s, i) => s + i.end - i.start, 0);
  let doneDur = 0;
  exporting = true;
  function draw() {
    if (!exporting) return;
    ctx.drawImage(video, 0, 0, W, H);
    const a = annotationAt(video.currentTime);
    if (a) renderShapes(ctx, a.shapes, { x: 0, y: 0, w: W, h: H });
    const it = pl.items[idx];
    if (it && performance.now() - itemT0 < 2500) {
      const title = it.title || it.code, fs = Math.round(H / 22);
      ctx.font = `700 ${fs}px Inter, system-ui, sans-serif`;
      const tw = ctx.measureText(title).width;
      ctx.fillStyle = 'rgba(10,14,16,.78)'; ctx.fillRect(fs, H - fs * 3.2, tw + fs * 1.4, fs * 2);
      ctx.fillStyle = '#4be3b0'; ctx.fillRect(fs, H - fs * 3.2, fs * 0.25, fs * 2);
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(title, fs * 1.7, H - fs * 2.2);
    }
    const t = it ? Math.max(0, video.currentTime - it.start) : 0;
    prog.firstChild.style.width = `${Math.min(100, (100 * (doneDur + t)) / totalDur)}%`;
    lbl.textContent = `Clip ${Math.min(idx + 1, pl.items.length)} / ${pl.items.length}`;
    requestAnimationFrame(draw);
  }
  function finish() {
    if (!exporting) return;
    exporting = null;
    if (rec.state !== 'inactive') rec.stop();
  }
  rec.onstop = () => {
    m.close();
    if (cancelled) { toast('Export annulé', 'info'); return; }
    download(`${slug(pl.name)}.webm`, new Blob(chunks, { type: 'video/webm' }));
    toast('Vidéo du montage téléchargée (.webm)', 'ok', 4000);
  };
  seek(pl.items[0].start);
  await new Promise((r) => setTimeout(r, 400));
  rec.start(500);
  draw();
  playItems(pl.items, {
    title: pl.name,
    onItem: (k) => { if (k > 0) doneDur += pl.items[k - 1].end - pl.items[k - 1].start; idx = k; itemT0 = performance.now(); },
    onEnd: () => setTimeout(finish, 300),
  });
}
on('change', (k) => { if (panel && panel.offsetParent && ['all', 'playlists', 'project'].includes(k)) render(); });
on('queue', () => { if (panel && panel.offsetParent) render(); });
export { $ };
