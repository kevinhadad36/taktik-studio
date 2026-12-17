// Modèles de fenêtres de codage (originaux, modifiables)
import { uid } from './util.js';

export function makeButton(type, name, o = {}) {
  return Object.assign({
    id: uid(), type, name,
    color: o.color || (type === 'code' ? '#4be3b0' : type === 'label' ? '#3a434a' : '#2c3338'),
    key: '', mode: 'toggle', lead: 2, lag: 2, group: type === 'code' ? '' : 'Label',
    x: 12, y: 12, w: 132, h: type === 'code' ? 52 : 38,
    links: { activate: [], deactivate: [], exclusive: [] },
  }, o);
}
// Place une liste de boutons en grille à partir de y0, renvoie le y suivant
function grid(btns, y0, cols = 3, { h = null, gap = 8, x0 = 12, width = 412 } = {}) {
  const w = Math.floor((width - gap * (cols - 1)) / cols);
  btns.forEach((b, i) => {
    b.x = x0 + (i % cols) * (w + gap);
    b.y = y0 + Math.floor(i / cols) * ((h || b.h) + gap);
    b.w = w; if (h) b.h = h;
  });
  const rowsN = Math.ceil(btns.length / cols);
  return y0 + rowsN * ((h || btns[0]?.h || 40) + gap) + 10;
}
function exclusive(btns) {
  for (const b of btns) b.links.exclusive = btns.filter((o) => o !== b).map((o) => o.id);
}
const C = (n, color, key, o = {}) => makeButton('code', n, { color, key, ...o });
const L = (n, group, key, o = {}) => makeButton('label', n, { group, key, ...o });
const T = (n, group, key) => makeButton('text', n, { group, key, color: '#2c3338' });

function football() {
  const poss = [C('Possession Domicile', '#4be3b0', 'a'), C('Possession Extérieur', '#5aa9ff', 'z')];
  exclusive(poss);
  const phases = [C('Attaque placée', '#3fd0e0', 'e'), C('Contre-attaque', '#ff8f5a', 'r'), C('Repli défensif', '#b48cff', 't')];
  exclusive(phases);
  const ev = [
    C('Tir', '#ff6b8a', 'y', { mode: 'fixed', lead: 6, lag: 3 }),
    C('But', '#ffc24b', 'u', { mode: 'fixed', lead: 12, lag: 6 }),
    C('Corner', '#9ad35a', 'i', { mode: 'fixed', lead: 2, lag: 10 }),
    C('Coup franc', '#e8e05a', 'o', { mode: 'fixed', lead: 2, lag: 10 }),
    C('Perte de balle', '#f27ad8', 'p', { mode: 'fixed', lead: 5, lag: 3 }),
    C('Récupération', '#7d8cff', 's', { mode: 'fixed', lead: 4, lag: 4 }),
  ];
  const eq = [L('Domicile', 'Équipe', 'f'), L('Extérieur', 'Équipe', 'g')];
  const res = [L('Cadré', 'Résultat', 'h'), L('Non cadré', 'Résultat', 'j'), L('Contré', 'Résultat', 'k')];
  const zone = [L('Gauche', 'Zone', 'w'), L('Axe', 'Zone', 'x'), L('Droite', 'Zone', 'c')];
  const mt = [L('1re mi-temps', 'Période', 'v'), L('2e mi-temps', 'Période', 'b'), T('Joueur…', 'Joueur', 'n')];
  let y = grid(poss, 12, 2, { h: 58 });
  y = grid(phases, y, 3, { h: 48 });
  y = grid(ev, y, 3, { h: 48 });
  y = grid(eq, y, 2, { h: 36 });
  y = grid(res, y, 3, { h: 36 });
  y = grid(zone, y, 3, { h: 36 });
  grid(mt, y, 3, { h: 36 });
  // But déclenche aussi le label « Cadré »
  ev[1].links.activate = [res[0].id];
  return { name: 'Football', buttons: [...poss, ...phases, ...ev, ...eq, ...res, ...zone, ...mt] };
}
function basket() {
  const poss = [C('Attaque', '#ff8f5a', 'a'), C('Défense', '#5aa9ff', 'z')]; exclusive(poss);
  const ev = [
    C('Tir à 2 pts', '#4be3b0', 'e', { mode: 'fixed', lead: 5, lag: 2 }),
    C('Tir à 3 pts', '#3fd0e0', 'r', { mode: 'fixed', lead: 5, lag: 2 }),
    C('Lancer franc', '#9ad35a', 't', { mode: 'fixed', lead: 2, lag: 2 }),
    C('Rebond', '#b48cff', 'y', { mode: 'fixed', lead: 3, lag: 2 }),
    C('Perte de balle', '#f27ad8', 'u', { mode: 'fixed', lead: 5, lag: 2 }),
    C('Interception', '#7d8cff', 'i', { mode: 'fixed', lead: 4, lag: 3 }),
    C('Faute', '#ffc24b', 'o', { mode: 'fixed', lead: 4, lag: 2 }),
    C('Temps mort', '#c0c8cf', 'p', { mode: 'fixed', lead: 1, lag: 5 }),
    C('Pick and roll', '#ff6b8a', 's', { mode: 'fixed', lead: 4, lag: 4 }),
  ];
  const res = [L('Réussi', 'Résultat', 'f'), L('Raté', 'Résultat', 'g'), L('Contré', 'Résultat', 'h')];
  const qt = [L('Q1', 'Quart-temps', '1'), L('Q2', 'Quart-temps', '2'), L('Q3', 'Quart-temps', '3'), L('Q4', 'Quart-temps', '4')];
  const j = [T('Joueur…', 'Joueur', 'j')];
  let y = grid(poss, 12, 2, { h: 58 });
  y = grid(ev, y, 3, { h: 48 });
  y = grid(res, y, 3, { h: 36 });
  y = grid(qt, y, 4, { h: 36 });
  grid(j, y, 3, { h: 36 });
  return { name: 'Basket', buttons: [...poss, ...ev, ...res, ...qt, ...j] };
}
function rugby() {
  const poss = [C('Possession Nous', '#4be3b0', 'a'), C('Possession Eux', '#5aa9ff', 'z')]; exclusive(poss);
  const ev = [
    C('Mêlée', '#ff8f5a', 'e', { mode: 'fixed', lead: 3, lag: 8 }),
    C('Touche', '#3fd0e0', 'r', { mode: 'fixed', lead: 3, lag: 8 }),
    C('Ruck', '#b48cff', 't', { mode: 'fixed', lead: 3, lag: 3 }),
    C('Plaquage', '#7d8cff', 'y', { mode: 'fixed', lead: 3, lag: 2 }),
    C('Essai', '#ffc24b', 'u', { mode: 'fixed', lead: 15, lag: 5 }),
    C('Pénalité', '#ff6b8a', 'i', { mode: 'fixed', lead: 5, lag: 3 }),
    C('Jeu au pied', '#9ad35a', 'o', { mode: 'fixed', lead: 3, lag: 4 }),
    C('En-avant', '#f27ad8', 'p', { mode: 'fixed', lead: 4, lag: 2 }),
    C('Franchissement', '#e8e05a', 's', { mode: 'fixed', lead: 4, lag: 4 }),
  ];
  const res = [L('Gagné', 'Issue', 'f'), L('Perdu', 'Issue', 'g')];
  const zone = [L('22 m adverse', 'Zone', 'w'), L('Milieu', 'Zone', 'x'), L('Nos 22 m', 'Zone', 'c')];
  let y = grid(poss, 12, 2, { h: 58 });
  y = grid(ev, y, 3, { h: 48 });
  y = grid(res, y, 2, { h: 36 });
  y = grid(zone, y, 3, { h: 36 });
  grid([T('Joueur…', 'Joueur', 'j')], y, 3, { h: 36 });
  return { name: 'Rugby', buttons: [...poss, ...ev, ...res, ...zone] };
}
function handball() {
  const poss = [C('Attaque', '#ff8f5a', 'a'), C('Défense', '#5aa9ff', 'z')]; exclusive(poss);
  const ev = [
    C('Tir', '#ff6b8a', 'e', { mode: 'fixed', lead: 5, lag: 2 }),
    C('But', '#ffc24b', 'r', { mode: 'fixed', lead: 8, lag: 3 }),
    C('Arrêt gardien', '#4be3b0', 't', { mode: 'fixed', lead: 4, lag: 2 }),
    C('Perte de balle', '#f27ad8', 'y', { mode: 'fixed', lead: 4, lag: 2 }),
    C('Contre-attaque', '#3fd0e0', 'u', { lead: 1, lag: 1 }),
    C('Exclusion 2 min', '#e8e05a', 'i', { mode: 'fixed', lead: 5, lag: 2 }),
  ];
  const pos = [L('Ailier G', 'Poste', '1'), L('Arrière G', 'Poste', '2'), L('Demi-centre', 'Poste', '3'), L('Arrière D', 'Poste', '4'), L('Ailier D', 'Poste', '5'), L('Pivot', 'Poste', '6')];
  let y = grid(poss, 12, 2, { h: 58 });
  y = grid(ev, y, 3, { h: 48 });
  y = grid(pos, y, 3, { h: 36 });
  grid([L('Réussi', 'Résultat', 'f'), L('Raté', 'Résultat', 'g'), T('Joueur…', 'Joueur', 'j')], y, 3, { h: 36 });
  return { name: 'Handball', buttons: [...poss, ...ev, ...pos] };
}
export const TEMPLATES = { football, basket, rugby, handball, vierge: () => ({ name: 'Fenêtre vierge', buttons: [] }) };
export function buildTemplate(key) { const t = TEMPLATES[key](); return { id: uid(), name: t.name, buttons: t.buttons }; }
