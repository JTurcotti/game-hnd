// src/ui/hud.js -- OWNER D9. The quiet in-play HUD: time/weather glyph (top left), the player's needs (bottom
// left), context prompts (bottom centre), the trust ring over the focused cat, arc markers and toasts.
import { INK, ACCENT, COOL, esc } from './style.js';

const NEEDS = [['hunger', 'Hunger'], ['energy', 'Energy'], ['social', 'Company'], ['comfort', 'Comfort']];
const NEED_ICON = {   // tiny 12px line glyphs
  hunger: 'M2 8 Q6 3 10 8 Q6 11 2 8 Z M10 8 L12 6 L12 10 Z',               // a fish
  energy: 'M8 2 A5 5 0 1 0 11 9 A4 4 0 1 1 8 2 Z',                          // a crescent moon
  social: 'M4 7 m-2.5 0 a2.5 2.5 0 1 0 5 0 a2.5 2.5 0 1 0 -5 0 M9 7 m-2.5 0 a2.5 2.5 0 1 0 5 0 a2.5 2.5 0 1 0 -5 0',
  comfort: 'M2 11 L2 6 L7 2 L12 6 L12 11 Z',                                // a little house
};
const NEED_W = 4;                                                           // needs dials: a bold fill arc on a dark track
const PHASE_NAME = { night: 'night', dawn: 'dawn', noon: 'day', golden: 'golden hour', dusk: 'dusk' };

const ring = (size, frac, color, mark, sw = 2.5) => {
  const r = size / 2 - sw, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, frac));
  let m = '';
  if (mark != null) {
    const a = -Math.PI / 2 + mark * 2 * Math.PI, x1 = size / 2 + Math.cos(a) * (r - 4), y1 = size / 2 + Math.sin(a) * (r - 4);
    const x2 = size / 2 + Math.cos(a) * (r + 3.5), y2 = size / 2 + Math.sin(a) * (r + 3.5);
    m = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${ACCENT}" stroke-width="1.5"/>`;
  }
  return `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(20,16,12,.45)" stroke-width="${sw + 1}"/>` +
    `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(244,234,216,.16)" stroke-width="${sw}"/>` +
    `<circle data-arc cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="${sw > 3 ? 'butt' : 'round'}"` +
    ` stroke-dasharray="${c * f} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/>` + m;
};

export function createHUD(ctx, root) {
  const el = (id, cls = '', html = '') => {
    const d = document.createElement('div'); d.id = id; d.className = cls; d.innerHTML = html; root.appendChild(d); return d;
  };
  const clock = el('wv-clock', 'wv-glass wv-fade');
  const needs = el('wv-needs', 'wv-glass wv-fade');
  const prompt = el('wv-prompt', 'wv-glass wv-fade');
  const hint = el('wv-hint', 'wv-fade', 'E interact &middot; J journal &middot; Tab next cat &middot; Esc menu');
  const trust = el('wv-trust', 'wv-fade');
  const markers = el('wv-markers', '');
  const toasts = el('wv-toasts', '');
  needs.innerHTML = NEEDS.map(([k, label]) =>
    `<div class="need" data-need="${k}" title="${label}"><svg width="30" height="30">${ring(30, 1, INK, null, NEED_W)}` +
    `<g transform="translate(9 9)" fill="none" stroke="${INK}" stroke-width="1.1" opacity=".85"><path d="${NEED_ICON[k]}"/></g></svg>${label}</div>`).join('');
  trust.innerHTML = `<svg width="46" height="46" data-ring></svg><div class="name"></div><div class="sub"></div>`;

  const V = new ctx.THREE.Vector3();
  let lastClock = '', lastPrompt = '', lastTrustKey = '', lastNeeds = '', hintTimer = 25;
  const markerEls = new Map();
  const toastList = [];
  const recentToasts = new Map();   // text -> time shown (dedupe D6/D7/D9 bursts)

  /** Projects a world point to CSS pixels; null when behind the camera. */
  function project(x, y, z) {
    V.set(x, y, z).project(ctx.camera);
    if (V.z > 1 || V.z < -1) return null;
    return { x: (V.x + 1) / 2 * innerWidth, y: (1 - V.y) / 2 * innerHeight, on: Math.abs(V.x) <= 1 && Math.abs(V.y) <= 1 };
  }

  function clockGlyph(hour, phase, kind) {
    // a 34px dial: the horizon, the sun's (or moon's) place on its arc, and the weather over it
    const a = Math.PI * (1 - ((hour - 6 + 24) % 24) / 12);
    const day = hour >= 6 && hour < 18;
    const ang = day ? a : a + Math.PI;
    const x = 17 + Math.cos(ang) * 12, y = 22 - Math.sin(ang) * 12;
    const body = day ? `<circle cx="${x}" cy="${y}" r="3.6" fill="${phase === 'golden' || phase === 'dawn' ? ACCENT : INK}"/>`
      : `<path d="M${x + 2} ${y - 3.6} a3.6 3.6 0 1 0 2 6 a2.8 2.8 0 1 1 -2 -6 z" fill="${COOL}"/>`;
    let w = '';
    if (kind !== 'clear') w = `<path d="M9 18 a4 4 0 0 1 4 -4 a5 5 0 0 1 9 1 a3.5 3.5 0 0 1 3 6 h-14 a3 3 0 0 1 -2 -3 z" fill="rgba(200,200,205,.85)"/>`;
    if (kind === 'storm') w += `<path d="M12 24 l-1.5 4 M16 24 l-1.5 4 M20 24 l-1.5 4" stroke="${COOL}" stroke-width="1.2"/><path d="M18 21 l-2 3.5 h2.5 l-2 3.5" stroke="${ACCENT}" fill="none" stroke-width="1"/>`;
    return `<svg width="34" height="30"><path d="M5 22 A12 12 0 0 1 29 22" fill="none" stroke="rgba(244,234,216,.18)" stroke-dasharray="1.5 2.5"/><path d="M3 22 H31" stroke="rgba(244,234,216,.35)"/>${body}${w}</svg>`;
  }

  function updateClock() {
    const t = ctx.time, hour = t.hour ?? 12, phase = t.phase || 'noon', kind = ctx.weather?.state?.kind || 'clear';
    const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60 / 10) * 10;
    const key = `${t.day}|${hh}|${mm}|${phase}|${kind}`;
    if (key === lastClock) return;
    lastClock = key;
    const wx = kind === 'clear' ? '' : kind === 'storm' ? ', storm' : ', overcast';
    clock.innerHTML = clockGlyph(hour, phase, kind) +
      `<div><div class="t wv-serif">Day ${(t.day ?? 0) + 1} &middot; ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}</div>` +
      `<div class="s">${PHASE_NAME[phase] || phase}${wx}</div></div>`;
  }

  function updateNeeds() {
    const n = ctx.cats.player?.needs || {};
    const key = NEEDS.map(([k]) => Math.round((n[k] ?? 1) * 40)).join(',');
    if (key === lastNeeds) return;
    lastNeeds = key;
    for (const [k] of NEEDS) {
      const v = Math.max(0, Math.min(1, n[k] ?? 1));
      const d = needs.querySelector(`[data-need="${k}"]`), arc = d.querySelector('[data-arc]');
      const r = 30 / 2 - NEED_W, c = 2 * Math.PI * r;
      arc.setAttribute('stroke-dasharray', `${c * v} ${c}`);
      arc.setAttribute('stroke', v < 0.25 ? '#e0866a' : v < 0.5 ? '#e6c48a' : INK);
      d.classList.toggle('low', v < 0.2);
      d.dataset.value = v.toFixed(2);
    }
  }

  function setPrompt(items) {
    const key = items.map(i => i.join(':')).join('|');
    if (key === lastPrompt) return;
    lastPrompt = key;
    prompt.innerHTML = items.map(([k, t]) => `<span><span class="wv-key">${esc(k)}</span>${esc(t)}</span>`).join('');
    prompt.classList.toggle('on', items.length > 0);
  }

  function setTrust(cat, t, wheelOpen) {
    if (!cat || wheelOpen) { trust.classList.remove('on'); lastTrustKey = ''; return; }
    const p = cat.pos, sc = project(p.x, p.y + 0.62, p.z);
    if (!sc || !sc.on) { trust.classList.remove('on'); return; }
    trust.classList.add('on');
    trust.style.transform = `translate(${Math.round(sc.x - 23)}px, ${Math.round(sc.y - 70)}px)`;
    const fr = ctx.society.graph?.befriended?.(cat.id) ?? t >= 60;
    const key = `${cat.id}|${Math.round(t)}|${fr}`;
    if (key === lastTrustKey) return;
    lastTrustKey = key;
    trust.querySelector('[data-ring]').innerHTML = ring(46, t / 100, fr ? ACCENT : INK, 0.6) +
      `<text x="23" y="27" text-anchor="middle" fill="${INK}" font-size="12">${Math.round(t)}</text>`;
    trust.querySelector('.name').textContent = cat.name || cat.id;
    trust.querySelector('.sub').textContent = fr ? 'friend' : t >= 40 ? 'warming to you' : t >= 15 ? 'wary' : 'afraid';
    trust.dataset.catId = cat.id; trust.dataset.trust = String(Math.round(t));
  }

  function updateMarkers() {
    let list = [];
    try { list = ctx.story.markers?.() || []; } catch (e) { list = []; }
    const seen = new Set();
    for (const m of list) {
      if (!m?.pos) continue;
      const id = String(m.arcId ?? m.label); seen.add(id);
      let d = markerEls.get(id);
      if (!d) {
        d = document.createElement('div'); d.className = 'wv-marker'; d.dataset.arcId = id;
        d.innerHTML = `<div class="dot"></div><div class="l"></div><div class="m"></div>`; markers.appendChild(d); markerEls.set(id, d);
      }
      const sc = project(m.pos.x, (m.pos.y ?? 0) + 0.8, m.pos.z);
      const pl = ctx.cats.player?.pos;
      const dist = pl ? Math.hypot(m.pos.x - pl.x, m.pos.z - pl.z) : 0;
      d.querySelector('.l').textContent = m.label || '';
      d.querySelector('.m').textContent = dist > 3 ? `${Math.round(dist)} m` : '';
      let x, y;
      if (sc && sc.on) { x = sc.x; y = sc.y; }
      else {  // pin to the screen edge in the marker's direction
        const v = V.set(m.pos.x, m.pos.y ?? 0, m.pos.z).applyMatrix4(ctx.camera.matrixWorldInverse);
        const ang = Math.atan2(-v.y, v.x);
        x = innerWidth / 2 + Math.cos(ang) * (innerWidth / 2 - 40); y = innerHeight / 2 + Math.sin(ang) * (innerHeight / 2 - 40);
        if (v.z > 0) { x = innerWidth / 2 + Math.sign(v.x || 1) * (innerWidth / 2 - 40); }
      }
      const hw = Math.max(40, (d.querySelector('.l').offsetWidth || 0) / 2 + 6);   // keep a long label on screen
      x = Math.min(innerWidth - hw, Math.max(hw, x));
      d.style.transform = `translate(${Math.round(x - 40)}px, ${Math.round(y - 8)}px)`;
      d.style.width = '80px';
    }
    for (const [id, d] of markerEls) if (!seen.has(id)) { d.remove(); markerEls.delete(id); }
  }

  function toast(text) {
    if (!text) return;
    const now = performance.now();
    for (const [t, at] of recentToasts) if (now - at >= 4000) recentToasts.delete(t);
    if (recentToasts.has(text)) return;   // de-duplicate bursts
    recentToasts.set(text, now);
    const d = document.createElement('div'); d.className = 'wv-toast wv-glass wv-fade wv-serif'; d.textContent = text;
    toasts.appendChild(d); toastList.push({ d, until: now + 3200 + Math.min(3000, text.length * 40) });
    requestAnimationFrame(() => d.classList.add('on'));
    while (toastList.length > 3) { const o = toastList.shift(); o.d.remove(); }
  }

  function updateToasts() {
    const now = performance.now();
    for (const t of toastList) if (now > t.until && !t.gone) {
      t.gone = true; t.d.classList.remove('on'); setTimeout(() => t.d.remove(), 500);
    }
    for (let i = toastList.length - 1; i >= 0; i--) if (toastList[i].gone && now > toastList[i].until + 600) toastList.splice(i, 1);
  }

  return {
    toast, setPrompt, project,
    update({ target, wheelOpen, panelOpen }) {
      updateClock(); updateNeeds(); updateToasts();
      hintTimer -= 1 / 60;
      if (hintTimer < 0 && !hint.dataset.faded) { hint.dataset.faded = '1'; hint.style.opacity = '0'; }
      const cat = target ? ctx.cats.get(target) : null;
      const t = cat ? ctx.society.graph?.trust?.(cat.id) ?? 0 : 0;
      setTrust(panelOpen ? null : cat, t, wheelOpen);
      updateMarkers();
      for (const d of [clock, needs]) d.style.opacity = panelOpen ? '.35' : '';
    },
  };
}
