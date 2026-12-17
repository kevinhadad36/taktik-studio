// État du projet, historique (annuler/rétablir) et sauvegarde locale
import { uid, colorFor } from './util.js';

const K_INDEX = 'taktik.index', K_P = 'taktik.p.', K_CUR = 'taktik.current', K_SET = 'taktik.settings';

export const state = {
  project: null,
  selection: new Set(),      // ids d'instances sélectionnées
  active: new Map(),         // id bouton -> id instance en cours
  lastInstanceId: null,
  cwIndex: 0,                // fenêtre de codage affichée
  editMode: false,
  settings: Object.assign({ labelTarget: 'active-or-last', follow: true, confirmDelete: true, defaultLead: 2, defaultLag: 2 },
    safeParse(localStorage.getItem(K_SET)) || {}),
};
export const P = () => state.project;

function safeParse(s) { try { return JSON.parse(s); } catch { return null; } }

// --- événements ---
const subs = {};
export function on(evt, fn) { (subs[evt] ||= []).push(fn); }
export function emit(evt, data) { (subs[evt] || []).forEach((f) => f(data)); }

// --- historique ---
let undoStack = [], redoStack = [];
export function checkpoint() {
  undoStack.push(JSON.stringify(state.project));
  if (undoStack.length > 150) undoStack.shift();
  redoStack = [];
  emit('history');
}
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;
export function undo() {
  if (!undoStack.length) return false;
  redoStack.push(JSON.stringify(state.project));
  state.project = JSON.parse(undoStack.pop());
  afterRestore();
  return true;
}
export function redo() {
  if (!redoStack.length) return false;
  undoStack.push(JSON.stringify(state.project));
  state.project = JSON.parse(redoStack.pop());
  afterRestore();
  return true;
}
function afterRestore() {
  const ids = new Set(state.project.instances.map((i) => i.id));
  for (const [b, i] of state.active) if (!ids.has(i)) state.active.delete(b);
  const open = new Set(state.active.values());
  for (const i of state.project.instances) if (i.end == null && !open.has(i.id)) i.end = i.start + 3;
  for (const s of [...state.selection]) if (!ids.has(s)) state.selection.delete(s);
  scheduleSave();
  emit('change', 'all');
  emit('history');
}

// --- modifications ---
export function changed(kind = 'instances') {
  state.project.updated = Date.now();
  scheduleSave();
  emit('change', kind);
}

// --- projets ---
export function blankProject(name = 'Nouveau match') {
  return {
    id: uid(), name, created: Date.now(), updated: Date.now(), fps: 25,
    videoName: '', video2Name: '', video2Offset: 0,
    codeWindows: [], instances: [], rowOrder: [], hiddenRows: [], rowColors: {},
    playlists: [], drawings: [], dashboard: [],
  };
}
export function normalize(p) {
  const b = blankProject(p.name);
  p = Object.assign(b, p);
  for (const w of p.codeWindows) for (const bt of w.buttons) bt.links = Object.assign({ activate: [], deactivate: [], exclusive: [] }, bt.links || {});
  for (const i of p.instances) { i.labels ||= []; i.notes ||= ''; if (i.end == null) i.end = i.start + 3; }
  return p;
}
export function setProject(p) {
  state.project = normalize(p);
  state.selection.clear();
  state.active.clear();
  state.lastInstanceId = null;
  state.cwIndex = 0;
  undoStack = []; redoStack = [];
  localStorage.setItem(K_CUR, p.id);
  saveNow();
  emit('project');
  emit('change', 'all');
  emit('history');
}

let saveTimer = null;
export function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); }
export function saveNow() {
  clearTimeout(saveTimer);
  const p = state.project; if (!p) return true;
  try {
    localStorage.setItem(K_P + p.id, JSON.stringify(p));
    const idx = listProjects().filter((x) => x.id !== p.id);
    idx.unshift({ id: p.id, name: p.name, updated: p.updated, count: p.instances.length, videoName: p.videoName });
    localStorage.setItem(K_INDEX, JSON.stringify(idx));
    emit('saved');
    return true;
  } catch (e) {
    emit('save-error', e);
    return false;
  }
}
export function saveSettings() { localStorage.setItem(K_SET, JSON.stringify(state.settings)); }
export function listProjects() { return safeParse(localStorage.getItem(K_INDEX)) || []; }
export function readProject(id) { return safeParse(localStorage.getItem(K_P + id)); }
export function currentId() { return localStorage.getItem(K_CUR); }
export function deleteProject(id) {
  localStorage.removeItem(K_P + id);
  localStorage.setItem(K_INDEX, JSON.stringify(listProjects().filter((x) => x.id !== id)));
}

// --- aides de lecture ---
export function allButtons() { return state.project.codeWindows.flatMap((w) => w.buttons); }
export function currentWindow() {
  const ws = state.project.codeWindows;
  if (!ws.length) return null;
  state.cwIndex = Math.min(state.cwIndex, ws.length - 1);
  return ws[state.cwIndex];
}
export function findButton(id) { return allButtons().find((b) => b.id === id); }
export function findInstance(id) { return state.project.instances.find((i) => i.id === id); }
export function codeColor(code) {
  const p = state.project;
  if (p.rowColors[code]) return p.rowColors[code];
  const b = allButtons().find((b) => b.type === 'code' && b.name === code);
  return b ? b.color : colorFor(code);
}
// Lignes de la timeline : ordre défini, puis codes des boutons, puis codes rencontrés
export function rows() {
  const p = state.project, seen = new Set(), out = [];
  const add = (c) => { if (c && !seen.has(c)) { seen.add(c); out.push(c); } };
  p.rowOrder.forEach(add);
  p.instances.forEach((i) => add(i.code));
  return out;
}
export function ensureRow(code) {
  const p = state.project;
  if (!p.rowOrder.includes(code)) p.rowOrder.push(code);
}
export function labelGroups() {
  const m = new Map();
  const add = (g, t) => { g = g || 'Label'; if (!m.has(g)) m.set(g, new Set()); if (t) m.get(g).add(t); };
  for (const b of allButtons()) if (b.type === 'label') add(b.group, b.name); else if (b.type === 'text') add(b.group);
  for (const i of state.project.instances) for (const l of i.labels) add(l.group, l.text);
  return m;
}
export function sortedInstances(list = state.project.instances) { return [...list].sort((a, b) => a.start - b.start); }
