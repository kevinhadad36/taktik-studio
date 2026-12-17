// Réglages du projet et de l'application
import { h } from './util.js';
import { state, P, on, checkpoint, changed, saveSettings, listProjects } from './store.js';
import { confirmBox, toast } from './ui.js';

let panel;
export function initSettings(el) { panel = el; }
export function render() {
  if (!panel || !P()) return;
  const p = P(), s = state.settings;
  const setS = (k, v) => { s[k] = v; saveSettings(); };
  let used = 0; for (const k in localStorage) if (k.startsWith('taktik.')) used += (localStorage.getItem(k) || '').length;
  panel.innerHTML = '';
  panel.append(
    h('div', { class: 'panel-head' }, h('b', {}, 'Réglages')),
    h('div', { class: 'stats-scroll' },
      h('section', { class: 'stat-sec' }, h('h3', {}, 'Projet'),
        h('div', { class: 'form-grid' },
          h('label', { class: 'field' }, h('span', {}, 'Nom du match'), h('input', { class: 'inp', value: p.name, onchange: (e) => { checkpoint(); p.name = e.target.value.trim() || p.name; changed('project'); } })),
          h('label', { class: 'field' }, h('span', {}, 'Images par seconde'), h('select', { class: 'sel', onchange: (e) => { checkpoint(); p.fps = +e.target.value; changed('project'); } },
            [24, 25, 30, 50, 60].map((f) => h('option', { value: f, selected: p.fps === f }, f)))),
          h('label', { class: 'field' }, h('span', {}, 'Décalage angle 2 (s)'), h('input', { class: 'inp', type: 'number', step: 0.04, value: p.video2Offset, onchange: (e) => { p.video2Offset = +e.target.value || 0; changed('project'); } })))),
      h('section', { class: 'stat-sec' }, h('h3', {}, 'Codage'),
        h('label', { class: 'field' }, h('span', {}, 'Un label sans séquence en cours va sur…'), h('select', { class: 'sel', onchange: (e) => setS('labelTarget', e.target.value) },
          h('option', { value: 'active-or-last', selected: s.labelTarget === 'active-or-last' }, 'la sélection, sinon la dernière séquence créée'),
          h('option', { value: 'active-only', selected: s.labelTarget === 'active-only' }, 'rien (labels seulement sur les séquences en cours)'))),
        h('div', { class: 'form-grid' },
          h('label', { class: 'field' }, h('span', {}, 'Temps avant par défaut (s)'), h('input', { class: 'inp', type: 'number', min: 0, step: 0.5, value: s.defaultLead, onchange: (e) => setS('defaultLead', +e.target.value || 0) })),
          h('label', { class: 'field' }, h('span', {}, 'Temps après par défaut (s)'), h('input', { class: 'inp', type: 'number', min: 0, step: 0.5, value: s.defaultLag, onchange: (e) => setS('defaultLag', +e.target.value || 0) }))),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: s.confirmDelete, onchange: (e) => setS('confirmDelete', e.target.checked) }), 'Demander confirmation avant de supprimer plusieurs séquences')),
      h('section', { class: 'stat-sec' }, h('h3', {}, 'Données'),
        h('p', { class: 'small' }, `Tout est enregistré automatiquement dans ce navigateur (${listProjects().length} projet(s), ${(used / 1024).toFixed(0)} Ko). Les vidéos ne quittent jamais ton ordinateur.`),
        h('p', { class: 'muted small' }, 'Pour changer d’ordinateur ou faire une sauvegarde : menu Projet → Exporter le projet (.json).'),
        h('button', { class: 'btn danger small', onclick: async () => {
          if (!(await confirmBox('Tout effacer', 'Supprimer TOUS les projets enregistrés dans ce navigateur ? Exporte-les d’abord si besoin.', { okLabel: 'Tout effacer' }))) return;
          Object.keys(localStorage).filter((k) => k.startsWith('taktik.')).forEach((k) => localStorage.removeItem(k));
          toast('Données effacées', 'info'); setTimeout(() => location.reload(), 600);
        } }, 'Effacer toutes les données locales')),
      h('section', { class: 'stat-sec' }, h('h3', {}, 'À propos'),
        h('p', { class: 'small' }, 'Taktik Studio — analyse vidéo pour entraîneurs et analystes : codage en direct ou en différé, timeline, matrice, statistiques, montages, dessin, export.'))));
}
on('change', (k) => { if (panel && panel.offsetParent && ['all', 'project'].includes(k)) render(); });
