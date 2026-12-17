// Fenêtres modales, menus contextuels, notifications
import { h, $, icon } from './util.js';

let openModals = 0;
export const modalOpen = () => openModals > 0;

export function modal({ title, body, actions = [], wide = false, onClose }) {
  const root = $('#modalRoot');
  const prevFocus = document.activeElement;
  const close = () => {
    if (!wrap.isConnected) return;
    wrap.remove(); openModals--; onClose && onClose();
    prevFocus && prevFocus.focus && prevFocus.focus();
  };
  const foot = h('div', { class: 'modal-foot' },
    actions.map((a) => h('button', {
      class: `btn ${a.primary ? 'primary' : ''} ${a.danger ? 'danger' : ''}`,
      onclick: async () => { const r = a.onClick ? await a.onClick() : undefined; if (r !== false) close(); },
    }, a.label)));
  const box = h('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'modal-head' }, h('h2', {}, title), h('button', { class: 'ibtn', 'aria-label': 'Fermer', html: icon('close'), onclick: close })),
    h('div', { class: 'modal-body' }, body),
    actions.length ? foot : null);
  const wrap = h('div', { class: 'modal-wrap', onmousedown: (e) => { if (e.target === wrap) close(); } }, box);
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') {
      const prim = foot.querySelector('.primary'); if (prim) { e.preventDefault(); prim.click(); }
    }
    e.stopPropagation();
  });
  root.append(wrap); openModals++;
  setTimeout(() => { const f = box.querySelector('input,textarea,select,.modal-body button') || box.querySelector('.modal-foot .primary'); f && f.focus(); }, 30);
  return { close, box };
}

export function ask(title, label, value = '', { placeholder = '', okLabel = 'Valider' } = {}) {
  return new Promise((res) => {
    let done = false;
    const input = h('input', { class: 'inp', value, placeholder });
    modal({
      title, body: h('label', { class: 'field' }, h('span', {}, label), input),
      actions: [{ label: 'Annuler' }, { label: okLabel, primary: true, onClick: () => { done = true; res(input.value.trim()); } }],
      onClose: () => { if (!done) res(null); },
    });
    setTimeout(() => input.select(), 40);
  });
}

export function confirmBox(title, text, { okLabel = 'Confirmer', danger = true } = {}) {
  return new Promise((res) => {
    let done = false;
    modal({
      title, body: h('p', {}, text),
      actions: [{ label: 'Annuler' }, { label: okLabel, primary: !danger, danger, onClick: () => { done = true; res(true); } }],
      onClose: () => { if (!done) res(false); },
    });
  });
}

export function toast(msg, type = 'info', ms = 2600) {
  const t = h('div', { class: `toast ${type}`, role: 'status' }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

// Menu contextuel : items = [{label, action, danger, disabled, sep, hint}]
export function menu(x, y, items) {
  const m = $('#ctxMenu');
  m.innerHTML = '';
  for (const it of items) {
    if (it.sep) { m.append(h('div', { class: 'ctx-sep' })); continue; }
    m.append(h('button', {
      class: `ctx-item ${it.danger ? 'danger' : ''}`, disabled: !!it.disabled,
      onclick: () => { hideMenu(); it.action && it.action(); },
    }, h('span', {}, it.label), it.hint ? h('kbd', {}, it.hint) : null));
  }
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  setTimeout(() => m.querySelector('button:not([disabled])')?.focus(), 0);
}
export function hideMenu() { const m = $('#ctxMenu'); if (m) m.hidden = true; }
export function menuFrom(btn, items) {
  const r = btn.getBoundingClientRect();
  menu(r.left, r.bottom + 4, items);
}
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#ctxMenu')) hideMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideMenu(); });
window.addEventListener('blur', hideMenu);
