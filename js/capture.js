// Capture en direct : caméra ou écran (ex. diffusion du match), codage pendant l'enregistrement
import { h, download, slug } from './util.js';
import { P, emit } from './store.js';
import { attachStream, setCaptureClock, isCapturing, loadFile } from './player.js';
import { modal, toast } from './ui.js';
import { stopAll } from './codewindow.js';

let rec = null, stream = null, chunks = [];

export async function captureDialog() {
  if (isCapturing()) { stopCapture(); return; }
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('Capture non disponible dans ce navigateur', 'error'); return; }
  let cams = [];
  try { cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch {}
  const src = h('select', { class: 'sel' },
    h('option', { value: 'screen' }, 'Écran ou onglet (diffusion du match, autre logiciel…)'),
    cams.map((c, k) => h('option', { value: c.deviceId }, c.label || `Caméra ${k + 1}`)),
    cams.length ? null : h('option', { value: 'cam' }, 'Caméra (autorisation demandée)'));
  const audio = h('input', { type: 'checkbox', checked: true });
  modal({
    title: 'Capture en direct',
    body: h('div', {},
      h('p', {}, 'Enregistre une source vidéo et code les actions en même temps, comme en tribune. À l’arrêt, la vidéo enregistrée est chargée dans le projet et tes séquences tombent pile dessus.'),
      h('label', { class: 'field' }, h('span', {}, 'Source'), src),
      h('label', { class: 'chk' }, audio, 'Enregistrer le son'),
      h('p', { class: 'muted small' }, 'La vidéo reste sur ton ordinateur : pense à la télécharger à la fin (proposé automatiquement).')),
    actions: [{ label: 'Annuler' }, { label: 'Démarrer la capture', primary: true, onClick: () => startCapture(src.value, audio.checked) }],
  });
}

async function startCapture(source, withAudio) {
  try {
    if (source === 'screen') stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: withAudio });
    else stream = await navigator.mediaDevices.getUserMedia({ video: source === 'cam' ? true : { deviceId: { exact: source } }, audio: withAudio });
  } catch (e) {
    toast('Capture refusée ou impossible : ' + (e.message || e.name), 'error', 5000); return;
  }
  const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  rec = new MediaRecorder(stream, { mimeType: mime });
  chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = finishCapture;
  stream.getVideoTracks()[0].addEventListener('ended', () => stopCapture());
  attachStream(stream);
  rec.start(1000);
  setCaptureClock(performance.now());
  document.body.classList.add('capturing');
  emit('capture', true);
  toast('Capture démarrée : code les actions en direct', 'ok');
}
export function stopCapture() {
  if (!rec) return;
  stopAll();
  if (rec.state !== 'inactive') rec.stop();
}
function finishCapture() {
  stream.getTracks().forEach((t) => t.stop());
  setCaptureClock(null);
  document.body.classList.remove('capturing');
  const name = `capture-${slug(P().name)}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.webm`;
  const file = new File(chunks, name, { type: 'video/webm' });
  rec = null; stream = null; chunks = [];
  loadFile(file);
  emit('capture', false);
  modal({
    title: 'Capture terminée',
    body: h('p', {}, `La vidéo (${(file.size / 1e6).toFixed(1).replace('.', ',')} Mo) est chargée dans le projet. Télécharge-la pour pouvoir rouvrir ce projet plus tard.`),
    actions: [{ label: 'Plus tard' }, { label: 'Télécharger la vidéo', primary: true, onClick: () => download(name, file) }],
  });
}
export const capturing = () => !!rec;
