// src/ui/wheel.js -- OWNER D9. The action wheel: E opens it on the focused cat, 1-9 (or a click) picks.
// Options come from society.availableActions(target): enabled ones first, then disabled ones with their reason.
import { esc } from './style.js';

const LABEL = {
  sniff: 'Sniff', slowBlink: 'Slow blink', headBump: 'Head bump', groom: 'Groom', playPounce: 'Play pounce',
  meow: 'Meow', sit: 'Sit', hiss: 'Hiss', backOff: 'Back off', lead: 'Lead', stopLead: 'Stop leading',
  sharePrey: 'Share prey', introduce: 'Introduce',
};
export const actionLabel = a => (a.label && a.label !== a.id ? a.label : LABEL[a.id] || a.id);

export function createWheel(ctx, root, onPick) {
  const w = document.createElement('div'); w.id = 'wv-wheel'; w.className = 'wv-fade'; root.appendChild(w);
  let target = null, options = [], refresh = 0, hoverWhy = '';

  function order(list) {
    const en = list.filter(a => a.enabled), dis = list.filter(a => !a.enabled);
    return [...en, ...dis].slice(0, 9);
  }

  function render() {
    const cat = target ? ctx.cats.get(target) : null;
    const n = options.length, R = 135;
    const trust = cat ? Math.round(ctx.society.graph?.trust?.(cat.id) ?? 0) : 0;
    const coat = cat?.coat?.label || '';
    let html = `<div class="hub"><div class="n wv-serif">${esc(cat?.name || target || '')}</div>` +
      `<div class="c">${esc(coat)}</div><div class="c">trust ${trust}</div></div>`;
    options.forEach((a, i) => {
      const ang = -Math.PI / 2 + i * 2 * Math.PI / Math.max(n, 1);
      const x = Math.cos(ang) * R * 1.45, y = Math.sin(ang) * R - 10;
      html += `<div class="opt wv-glass${a.enabled ? '' : ' off'}" data-action="${esc(a.id)}" data-i="${i}" ` +
        `style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px" title="${esc(a.enabled ? '' : a.reason || '')}">` +
        `<span class="wv-key">${i + 1}</span>${esc(actionLabel(a))}</div>`;
    });
    html += `<div class="why">${esc(hoverWhy)}</div>`;
    w.innerHTML = html;
  }

  w.addEventListener('click', e => {
    const o = e.target.closest('.opt'); if (!o) return;
    pick(Number(o.dataset.i));
  });
  w.addEventListener('mouseover', e => {
    const o = e.target.closest('.opt'); const a = o && options[Number(o.dataset.i)];
    const why = a && !a.enabled ? a.reason || '' : '';
    if (why !== hoverWhy) { hoverWhy = why; const d = w.querySelector('.why'); if (d) d.textContent = why; }
  });

  function load() {
    try { options = order(ctx.society.availableActions(target) || []); } catch (e) { console.error('[ui] actions', e); options = []; }
  }

  function pick(i) {
    const a = options[i];
    if (!a) return false;
    if (!a.enabled) { hoverWhy = a.reason || 'Not now.'; const d = w.querySelector('.why'); if (d) d.textContent = hoverWhy; return false; }
    const t = target;
    api.close();
    onPick(a.id, t);
    return true;
  }

  const api = {
    get isOpen() { return w.classList.contains('on'); },
    get target() { return target; },
    get options() { return options; },
    open(t) {
      target = t; hoverWhy = ''; load(); render(); w.classList.add('on'); refresh = 0.25;
    },
    close() { w.classList.remove('on'); target = null; },
    pick,
    update() {
      if (!api.isOpen) return;
      if (!ctx.cats.get(target)) { api.close(); return; }
      refresh -= 1 / 60;
      if (refresh <= 0) {
        refresh = 0.3;
        const before = options.map(a => a.id + a.enabled).join();
        load();
        if (options.map(a => a.id + a.enabled).join() !== before) render();
        else { const c = w.querySelector('.hub .c:last-child'); if (c) c.textContent = `trust ${Math.round(ctx.society.graph?.trust?.(target) ?? 0)}`; }
      }
    },
  };
  return api;
}
