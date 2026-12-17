// Dessin sur l'image (flèches, cercles, zones, texte, projecteur) avec pause programmée
import { $, h, icon, uid, fmtS } from './util.js';
import { P, on, emit, checkpoint, changed } from './store.js';
import { video, now, pause, getHolding, fps, hasMedia, seek } from './player.js';
import { ask, toast } from './ui.js';

const canvas = $('#drawCanvas');
const ctx = canvas.getContext('2d');
const COLORS = ['#ffe14d', '#ff4d6d', '#4be3b0', '#5aa9ff', '#ffffff', '#111417'];
const TOOLS = [['arrow', 'Flèche'], ['line', 'Ligne'], ['free', 'Main levée'], ['circle', 'Cercle'], ['rect', 'Zone'], ['spot', 'Projecteur'], ['text', 'Texte']];
const ds = { on: false, tool: 'arrow', color: COLORS[0], width: 4, shapes: [], editId: null, hold: 3, drag: null };

// Rectangle réellement occupé par l'image dans le cadre (letterbox)
function contentRect(w, hgt) {
  const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
  const ar = vw / vh;
  if (w / hgt > ar) { const cw = hgt * ar; return { x: (w - cw) / 2, y: 0, w: cw, h: hgt }; }
  const ch = w / ar; return { x: 0, y: (hgt - ch) / 2, w, h: ch };
}

export function renderShapes(c, shapes, rect) {
  const S = (p) => [rect.x + p[0] * rect.w, rect.y + p[1] * rect.h];
  const scale = rect.w / 1000;
  for (const s of shapes) {
    c.save();
    c.strokeStyle = s.c; c.fillStyle = s.c; c.lineWidth = Math.max(1.5, s.w * scale * 1.6);
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 4 * scale;
    const [a, b] = [S(s.p[0]), S(s.p[s.p.length - 1])];
    if (s.t === 'line' || s.t === 'arrow') {
      c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke();
      if (s.t === 'arrow') {
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L = Math.max(12, c.lineWidth * 4);
        c.beginPath(); c.moveTo(...b);
        c.lineTo(b[0] - L * Math.cos(ang - 0.45), b[1] - L * Math.sin(ang - 0.45));
        c.lineTo(b[0] - L * Math.cos(ang + 0.45), b[1] - L * Math.sin(ang + 0.45));
        c.closePath(); c.fill();
      }
    } else if (s.t === 'free') {
      c.beginPath(); s.p.forEach((p, i) => (i ? c.lineTo(...S(p)) : c.moveTo(...S(p)))); c.stroke();
    } else if (s.t === 'circle') {
      c.beginPath(); c.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, Math.PI * 2); c.stroke();
    } else if (s.t === 'rect') {
      c.globalAlpha = 0.22; c.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
      c.globalAlpha = 1; c.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    } else if (s.t === 'spot') {
      c.shadowBlur = 0;
      c.beginPath(); c.rect(rect.x, rect.y, rect.w, rect.h);
      c.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.max(4, Math.abs(b[0] - a[0]) / 2), Math.max(4, Math.abs(b[1] - a[1]) / 2), 0, 0, Math.PI * 2);
      c.fillStyle = 'rgba(0,0,0,.55)'; c.fill('evenodd');
      c.beginPath(); c.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.max(4, Math.abs(b[0] - a[0]) / 2), Math.max(4, Math.abs(b[1] - a[1]) / 2), 0, 0, Math.PI * 2);
      c.strokeStyle = s.c; c.lineWidth = Math.max(1.5, 2 * scale); c.stroke();
    } else if (s.t === 'text') {
      const size = Math.max(12, (14 + s.w * 4) * scale * 1.4);
      c.font = `700 ${size}px Inter, system-ui, sans-serif`; c.textBaseline = 'top';
      const m = c.measureText(s.text); c.shadowBlur = 0;
      c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(a[0] - 6, a[1] - 4, m.width + 12, size + 8);
      c.fillStyle = s.c; c.fillText(s.text, a[0], a[1]);
    }
    c.restore();
  }
}
// Dessin visible à l'instant t (hors mode édition)
export function annotationAt(t) {
  const hd = getHolding(); if (hd) return hd.a;
  const f = 1 / fps();
  return (P()?.drawings || []).find((d) => t >= d.time - f / 2 && t <= d.time + (d.hold > 0 ? f : 2));
}

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  const dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) {
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
  }
  return { w: r.width, h: r.height, dpr };
}
function redraw() {
  const { w, h: hh, dpr } = resize();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, hh);
  const rect = contentRect(w, hh);
  if (ds.on) { renderShapes(ctx, ds.drag ? [...ds.shapes, ds.drag] : ds.shapes, rect); return; }
  const a = annotationAt(now());
  if (a) renderShapes(ctx, a.shapes, rect);
}
let lastSig = '';
on('tick', () => {
  const a = ds.on ? null : annotationAt(now());
  const sig = ds.on ? 'edit' + ds.shapes.length + (ds.drag ? ds.drag.p.length : 0) : a ? a.id : '';
  if (sig !== lastSig || ds.on) { lastSig = sig; redraw(); }
});
window.addEventListener('resize', () => { lastSig = '?'; });

function toNorm(e) {
  const r = canvas.getBoundingClientRect();
  const rect = contentRect(r.width, r.height);
  return [(e.clientX - r.left - rect.x) / rect.w, (e.clientY - r.top - rect.y) / rect.h];
}
canvas.addEventListener('pointerdown', async (e) => {
  if (!ds.on) return;
  const p = toNorm(e);
  if (ds.tool === 'text') {
    const txt = await ask('Texte sur l’image', 'Texte', '', { placeholder: 'ex. Bloc bas, 2 contre 1…' });
    if (txt) { ds.shapes.push({ t: 'text', c: ds.color, w: ds.width, p: [p], text: txt }); redraw(); }
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  ds.drag = { t: ds.tool, c: ds.color, w: ds.width, p: [p, p] };
});
canvas.addEventListener('pointermove', (e) => {
  if (!ds.drag) return;
  const p = toNorm(e);
  if (ds.drag.t === 'free') ds.drag.p.push(p); else ds.drag.p[1] = p;
  redraw();
});
canvas.addEventListener('pointerup', () => {
  if (!ds.drag) return;
  const s = ds.drag; ds.drag = null;
  const [a, b] = [s.p[0], s.p[s.p.length - 1]];
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.004 || s.p.length > 3) ds.shapes.push(s);
  redraw();
});

// --- barre d'outils ---
const bar = $('#drawBar');
function buildBar() {
  bar.innerHTML = '';
  const tools = h('div', { class: 'db-group' }, TOOLS.map(([k, label]) =>
    h('button', { class: `ibtn ${ds.tool === k ? 'on' : ''}`, title: label, 'aria-label': label, 'aria-pressed': ds.tool === k, html: icon(k), onclick: () => { ds.tool = k; buildBar(); } })));
  const colors = h('div', { class: 'db-group' }, COLORS.map((c) =>
    h('button', { class: `swatch ${ds.color === c ? 'on' : ''}`, style: { background: c }, title: 'Couleur', 'aria-label': `Couleur ${c}`, onclick: () => { ds.color = c; buildBar(); } })));
  const widths = h('div', { class: 'db-group' }, [2, 4, 7].map((w) =>
    h('button', { class: `wbtn ${ds.width === w ? 'on' : ''}`, title: `Épaisseur ${w}`, 'aria-label': `Épaisseur ${w}`, onclick: () => { ds.width = w; buildBar(); } }, h('i', { style: { height: w + 'px' } }))));
  const hold = h('label', { class: 'db-hold', title: 'Durée de la pause pendant la lecture (0 = pas de pause, le dessin reste 2 s)' }, 'Pause',
    h('input', { type: 'number', class: 'inp tiny', min: 0, max: 60, step: 0.5, value: ds.hold, oninput: (e) => { ds.hold = Math.max(0, +e.target.value || 0); } }), 's');
  bar.append(tools, colors, widths,
    h('div', { class: 'db-group' },
      h('button', { class: 'btn small', onclick: () => { ds.shapes.pop(); redraw(); } }, 'Annuler le trait'),
      h('button', { class: 'btn small', onclick: () => { ds.shapes = []; redraw(); } }, 'Tout effacer')),
    h('div', { class: 'db-group right' }, hold,
      h('button', { class: 'btn small primary', onclick: saveDrawing }, ds.editId ? 'Mettre à jour' : `Enregistrer à ${fmtS(now())}`),
      h('button', { class: 'ibtn', title: 'Fermer le dessin (Échap)', 'aria-label': 'Fermer le dessin', html: icon('close'), onclick: () => setDrawMode(false) })));
}
function saveDrawing() {
  if (!ds.shapes.length) { toast('Dessine d’abord quelque chose', 'warn'); return; }
  checkpoint();
  const p = P();
  if (ds.editId) {
    const d = p.drawings.find((x) => x.id === ds.editId);
    if (d) { d.shapes = ds.shapes; d.hold = ds.hold; }
  } else {
    p.drawings.push({ id: uid(), time: now(), hold: ds.hold, shapes: ds.shapes });
  }
  p.drawings.sort((a, b) => a.time - b.time);
  changed('drawings');
  toast(ds.editId ? 'Dessin mis à jour' : 'Dessin enregistré sur la timeline', 'ok');
  setDrawMode(false);
}
export function setDrawMode(v, drawing = null) {
  if (v && !hasMedia()) { toast('Charge d’abord la vidéo du match', 'warn'); return; }
  ds.on = v;
  if (v) {
    pause();
    if (drawing) { seek(drawing.time); ds.editId = drawing.id; ds.shapes = JSON.parse(JSON.stringify(drawing.shapes)); ds.hold = drawing.hold; }
    else { ds.editId = null; ds.shapes = []; }
    buildBar();
  }
  bar.hidden = !v;
  canvas.classList.toggle('drawing', v);
  lastSig = '?'; redraw();
  emit('draw-mode', v);
}
export const isDrawing = () => ds.on;
on('draw-toggle', () => setDrawMode(!ds.on));
on('seek', () => { if (ds.on && !ds.editId) buildBar(); });
