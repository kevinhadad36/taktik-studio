// Lecteur vidéo, file de lecture, angle 2, horloge de capture
import { $, h, icon, fmt, clamp } from './util.js';
import { state, P, emit, on, changed } from './store.js';
import { toast } from './ui.js';

export const video = $('#video');
export const video2 = $('#video2');
let mediaReady = false;
let capture = null;          // { t0 } pendant une capture en direct
let queue = null;            // { items, idx, loop, title, onEnd, onItem }
let holding = null;          // { a, until } pause sur un dessin
let lastT = 0;
let objectUrl = null, objectUrl2 = null;

export const isCapturing = () => !!capture;
export function setCaptureClock(t0) { capture = t0 == null ? null : { t0 }; }
export const fps = () => P()?.fps || 25;
export function now() { return capture ? (performance.now() - capture.t0) / 1000 : video.currentTime || 0; }
export function hasMedia() { return mediaReady || !!capture; }
export function duration() {
  const d = video.duration;
  if (capture) return Math.max(now() + 30, 60);
  if (isFinite(d) && d > 0) return d;
  const p = P(); const m = p ? Math.max(0, ...p.instances.map((i) => i.end ?? i.start)) : 0;
  return Math.max(m + 30, 300);
}
export const playing = () => !video.paused && !video.ended;
export const getHolding = () => holding;
export const getQueue = () => queue;

export function seek(t, { keepQueue = false } = {}) {
  if (capture) return;
  if (!keepQueue) stopQueue();
  holding = null;
  const d = isFinite(video.duration) ? video.duration : Infinity;
  video.currentTime = clamp(t, 0, d);
  lastT = video.currentTime;
  emit('seek', video.currentTime);
}
export function play() { if (!mediaReady) return; holding = null; video.play().catch(() => {}); }
export function pause() { video.pause(); }
export function togglePlay() { if (!mediaReady) return; if (holding) { holding = null; play(); return; } playing() ? pause() : play(); }
export function step(frames) { pause(); seek(now() + frames / fps(), { keepQueue: true }); }
export function jump(sec) { seek(now() + sec, { keepQueue: true }); }
export function setRate(r) { video.playbackRate = r; video2.playbackRate = r; }

// --- chargement ---
export function loadFile(file) {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(file);
  loadSrc(objectUrl, file.name);
}
export function loadSrc(src, name) {
  mediaReady = false;
  video.removeAttribute('crossorigin');
  if (/^https?:/.test(src)) video.crossOrigin = 'anonymous';
  video.srcObject = null;
  video.src = src;
  video.load();
  const p = P();
  if (p && name && p.videoName !== name) { p.videoName = name; changed('project'); }
  emit('media-loading', name);
}
export function attachStream(stream) {
  video.src = ''; video.removeAttribute('src');
  video.srcObject = stream; video.muted = true;
  video.play().catch(() => {});
  emit('media');
}
video.addEventListener('loadedmetadata', () => {
  // Les WebM enregistrés par le navigateur n'ont pas de durée : on la force
  if (video.duration === Infinity) {
    const fix = () => { video.removeEventListener('timeupdate', fix); video.currentTime = 0; mediaReady = true; emit('media'); };
    video.addEventListener('timeupdate', fix);
    video.currentTime = 1e9;
    return;
  }
  if (!video.srcObject) { mediaReady = true; emit('media'); }
});
video.addEventListener('error', () => {
  if (video.srcObject || !video.getAttribute('src')) return;
  mediaReady = false; emit('media');
  toast('Impossible de lire cette vidéo (format non pris en charge par le navigateur ?)', 'error', 5000);
});
['play', 'pause', 'ratechange', 'volumechange'].forEach((e) => video.addEventListener(e, () => { syncAngle2(true); emit('playstate'); }));

export function loadAngle2(file) {
  if (objectUrl2) URL.revokeObjectURL(objectUrl2);
  objectUrl2 = URL.createObjectURL(file);
  video2.src = objectUrl2;
  const p = P(); p.video2Name = file.name; changed('project');
  $('#angle2Wrap').hidden = false;
  $('#stage').classList.add('split');
  emit('angle2');
}
export function closeAngle2() {
  video2.removeAttribute('src'); video2.load();
  $('#angle2Wrap').hidden = true; $('#stage').classList.remove('split');
  emit('angle2');
}
export const hasAngle2 = () => !!video2.getAttribute('src');
function syncAngle2(force) {
  if (!hasAngle2() || video2.readyState < 1) return;
  const target = video.currentTime + (P()?.video2Offset || 0);
  if (force || Math.abs(video2.currentTime - target) > 0.2) { try { video2.currentTime = Math.max(0, target); } catch {} }
  if (playing() && video2.paused) video2.play().catch(() => {});
  if (!playing() && !video2.paused) video2.pause();
  video2.playbackRate = video.playbackRate;
}

// --- file de lecture (séquences, lignes, montages) ---
export function playItems(items, opts = {}) {
  items = items.filter((i) => i && i.end > i.start);
  if (!items.length || !mediaReady) { if (!mediaReady) toast('Charge d’abord la vidéo du match', 'warn'); return; }
  queue = { items, idx: 0, loop: !!opts.loop, title: opts.title || '', onEnd: opts.onEnd, onItem: opts.onItem };
  startItem();
}
function startItem() {
  const it = queue.items[queue.idx];
  seek(it.start, { keepQueue: true });
  queue.onItem && queue.onItem(queue.idx, it);
  play();
  emit('queue');
}
export function queueNext(dir = 1) {
  if (!queue) return;
  const n = queue.idx + dir;
  if (n >= queue.items.length) {
    if (queue.loop) { queue.idx = 0; startItem(); return; }
    const end = queue.onEnd; stopQueue(); pause(); end && end(); return;
  }
  queue.idx = Math.max(0, n); startItem();
}
export function stopQueue() { if (queue) { queue = null; emit('queue'); } }
export function setQueueLoop(v) { if (queue) { queue.loop = v; emit('queue'); } }

// --- boucle principale ---
function tick() {
  const t = now();
  if (mediaReady && !capture) {
    // pauses sur dessins
    if (holding) {
      if (performance.now() >= holding.until) { holding = null; play(); }
    } else if (playing()) {
      const a = (P()?.drawings || []).find((d) => d.hold > 0 && lastT < d.time && t >= d.time && t - lastT < 1);
      if (a) {
        pause(); video.currentTime = a.time;
        holding = { a, until: performance.now() + a.hold * 1000 };
        emit('holding', a);
      }
    }
    // file de lecture
    if (queue && !holding) {
      const it = queue.items[queue.idx];
      if (it && (t >= it.end - 0.03 || video.ended)) queueNext(1);
    }
    syncAngle2(false);
  }
  lastT = t;
  emit('tick', t);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// --- barre de transport ---
export function initTransport() {
  const bar = $('#transport');
  const tc = h('div', { class: 'tc mono', title: 'Position (images)' }, '00:00.00');
  const dur = h('div', { class: 'tc-dur mono' }, '/ 00:00.00');
  const playBtn = h('button', { class: 'ibtn big', title: 'Lecture / pause (Espace)', 'aria-label': 'Lecture / pause', html: icon('play', 20), onclick: togglePlay });
  const scrub = h('input', { type: 'range', class: 'scrub', min: 0, max: 1000, step: 1, value: 0, 'aria-label': 'Position dans la vidéo' });
  let scrubbing = false;
  scrub.addEventListener('input', () => { scrubbing = true; seek((scrub.value / 1000) * duration()); });
  scrub.addEventListener('change', () => { scrubbing = false; });
  const rate = h('select', { class: 'sel small', title: 'Vitesse de lecture', 'aria-label': 'Vitesse', onchange: (e) => setRate(+e.target.value) },
    [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4].map((r) => h('option', { value: r, selected: r === 1 }, `×${String(r).replace('.', ',')}`)));
  const volBtn = h('button', { class: 'ibtn', title: 'Son', 'aria-label': 'Couper le son', html: icon('vol'), onclick: () => { video.muted = !video.muted; } });
  const vol = h('input', { type: 'range', class: 'vol', min: 0, max: 1, step: 0.05, value: 1, 'aria-label': 'Volume', oninput: (e) => { video.volume = +e.target.value; video.muted = false; } });
  const B = (ic, title, fn) => h('button', { class: 'ibtn', title, 'aria-label': title, html: icon(ic), onclick: fn });
  bar.append(
    h('div', { class: 'tr-row' }, scrub),
    h('div', { class: 'tr-row' },
      h('div', { class: 'tr-group' },
        B('prev', 'Séquence précédente (Maj+←)', () => navInstance(-1)),
        B('back', 'Reculer de 5 s (Maj+←)', () => jump(-5)),
        B('frameBack', 'Image précédente ( , )', () => step(-1)),
        playBtn,
        B('frameFwd', 'Image suivante ( . )', () => step(1)),
        B('fwd', 'Avancer de 5 s (Maj+→)', () => jump(5)),
        B('next', 'Séquence suivante', () => navInstance(1))),
      h('div', { class: 'tr-group' }, tc, dur),
      h('div', { class: 'tr-group' }, rate, volBtn, vol,
        B('pen', 'Dessiner sur l’image (D)', () => emit('draw-toggle')),
        B('full', 'Plein écran (F)', toggleFullscreen))));
  on('tick', (t) => {
    tc.textContent = fmt(t, fps());
    const d = duration();
    dur.textContent = '/ ' + fmt(capture ? t : d, fps());
    if (!scrubbing) scrub.value = d ? Math.round((t / d) * 1000) : 0;
  });
  on('playstate', () => {
    playBtn.innerHTML = icon(playing() ? 'pause' : 'play', 20);
    volBtn.innerHTML = icon(video.muted ? 'mute' : 'vol');
  });
}
export function toggleFullscreen() {
  const el = $('#player');
  if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen?.();
}
// Aller à la séquence suivante / précédente (toutes lignes)
export function navInstance(dir) {
  const t = now();
  const list = [...P().instances].filter((i) => !P().hiddenRows.includes(i.code)).sort((a, b) => a.start - b.start);
  const target = dir > 0 ? list.find((i) => i.start > t + 0.05) : [...list].reverse().find((i) => i.start < t - 0.3);
  if (target) { seek(target.start); state.selection.clear(); state.selection.add(target.id); emit('change', 'selection'); }
}
