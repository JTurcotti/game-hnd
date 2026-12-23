// src/world/textures.js -- OWNER D2. Procedural canvas textures: leaf clusters per species and bark per species.
// Drawn once per page with a seeded Rng (cosmetic, but deterministic anyway).
import * as THREE from 'three';
import { Rng, hashString } from '../core/rng.js';

// Canvas pixels are sRGB: read the colour back in sRGB (THREE.Color stores linear values).
const _srgb = { r: 0, g: 0, b: 0 };
const hex = (c, k = 1) => { const v = new THREE.Color(c).getRGB(_srgb, THREE.SRGBColorSpace); return `rgb(${(v.r * 255 * k) | 0},${(v.g * 255 * k) | 0},${(v.b * 255 * k) | 0})`; };
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, { repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

const LEAF = {
  oak: { base: '#4c6b2c', hi: '#6f8b3a', lo: '#2f4a1e', n: 230, len: [9, 15], wid: 0.55, lobed: true },
  birch: { base: '#7f9a3e', hi: '#a3b856', lo: '#55702a', n: 260, len: [6, 10], wid: 0.6 },
  pine: { base: '#2f4a2e', hi: '#4a6a3a', lo: '#1d3020', n: 0 },
  bush: { base: '#46622a', hi: '#66823a', lo: '#2b401c', n: 260, len: [6, 11], wid: 0.6 },
};

/** Binary alpha, and transparent texels take the base colour so mipmaps never darken the card edges. */
function hardenAlpha(g, S, base) {
  const d = g.getImageData(0, 0, S, S), a = d.data, b = new THREE.Color(base);
  const br = Math.round(Math.pow(b.r, 1 / 2.2) * 255), bg = Math.round(Math.pow(b.g, 1 / 2.2) * 255), bb = Math.round(Math.pow(b.b, 1 / 2.2) * 255);
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3] > 110) a[i + 3] = 255; else { a[i] = br; a[i + 1] = bg; a[i + 2] = bb; a[i + 3] = 0; }
  }
  g.putImageData(d, 0, 0);
}

/** RGBA leaf-cluster card: many small leaves (or needle sprays for pine) on a transparent ground. */
export function leafTexture(kind) {
  const L = LEAF[kind], S = 256, c = canvas(S, S), g = c.getContext('2d');
  const rng = new Rng(hashString('leaf|' + kind));
  g.clearRect(0, 0, S, S);
  const cols = [L.lo, L.base, L.base, L.hi];
  if (kind === 'pine') {
    // drooping sprays: a twig with needles on both sides
    for (let s = 0; s < 26; s++) {
      const x0 = rng.range(20, S - 20), y0 = rng.range(16, S * 0.55), ang = Math.PI / 2 + rng.range(-0.7, 0.7), len = rng.range(60, 120);
      g.strokeStyle = hex('#3a2a1e'); g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len); g.stroke();
      for (let k = 0; k < len; k += 2.2) {
        const px = x0 + Math.cos(ang) * k, py = y0 + Math.sin(ang) * k, nl = 9 + 6 * Math.sin(k / len * Math.PI);
        for (const side of [-1, 1]) {
          const a = ang + side * rng.range(0.6, 1.1);
          g.strokeStyle = hex(rng.pick(cols), rng.range(0.85, 1.15)); g.lineWidth = 1.1;
          g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * nl, py + Math.sin(a) * nl); g.stroke();
        }
      }
    }
  } else {
    // shadowed leaf masses first (solid core), then twigs, then lit leaves on top
    for (let m = 0; m < 7; m++) {
      const a = rng.next() * 6.283, r = rng.range(0, S * 0.18);
      g.fillStyle = hex(L.lo, rng.range(0.9, 1.15));
      g.beginPath(); g.ellipse(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, rng.range(40, 70), rng.range(34, 60), rng.next() * 3, 0, 6.283); g.fill();
    }
    g.strokeStyle = hex('#3d2f22'); g.lineWidth = 1.4;
    for (let s = 0; s < 10; s++) {
      g.beginPath(); g.moveTo(S / 2 + rng.range(-20, 20), S / 2 + rng.range(-20, 20));
      g.lineTo(rng.range(10, S - 10), rng.range(10, S - 10)); g.stroke();
    }
    for (let i = 0; i < L.n * 1.8; i++) {
      const r = Math.sqrt(rng.next()) * S * 0.46, a = rng.next() * Math.PI * 2;
      const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r * 0.92;
      const len = rng.range(L.len[0], L.len[1]) * 1.5, w = len * L.wid, rot = rng.next() * Math.PI * 2;
      const shade = 0.85 + 0.3 * (r / (S * 0.5)) * rng.range(0.7, 1.2);
      g.save(); g.translate(x, y); g.rotate(rot);
      g.fillStyle = hex(rng.pick(cols), shade);
      g.beginPath();
      if (L.lobed) { for (let k = 0; k <= 12; k++) { const t = k / 12 * Math.PI * 2, rr = 1 + 0.18 * Math.cos(t * 5); g.lineTo(Math.cos(t) * len * 0.5 * rr, Math.sin(t) * w * 0.5 * rr); } }
      else g.ellipse(0, 0, len * 0.5, w * 0.5, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(30,40,15,0.3)'; g.lineWidth = 0.6;
      g.beginPath(); g.moveTo(-len * 0.5, 0); g.lineTo(len * 0.5, 0); g.stroke();
      g.restore();
    }
  }
  hardenAlpha(g, S, L.base);
  return tex(c);
}

/** Bark: colour map tiling in u (around) and v (along). Birch gets lenticels and dark marks. */
export function barkTexture(kind) {
  const W = 128, H = 256, c = canvas(W, H), g = c.getContext('2d');
  const rng = new Rng(hashString('bark|' + kind));
  const base = { oak: '#5a4a3a', birch: '#d9d4c7', pine: '#6b4a33', log: '#4e4032' }[kind];
  g.fillStyle = hex(base); g.fillRect(0, 0, W, H);
  if (kind === 'birch') {
    for (let i = 0; i < 70; i++) {               // horizontal lenticels
      const y = rng.range(0, H), x = rng.range(0, W), l = rng.range(6, 22);
      g.fillStyle = `rgba(43,38,34,${rng.range(0.4, 0.85)})`; g.fillRect(x, y, l, rng.range(1, 2.5)); g.fillRect(x - W, y, l, 2);
    }
    for (let i = 0; i < 9; i++) {                // dark diamond marks
      const y = rng.range(0, H), x = rng.range(0, W), s = rng.range(6, 16);
      g.fillStyle = 'rgba(43,38,34,0.9)'; g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.8, y); g.lineTo(x, y + s * 0.6); g.lineTo(x - s * 0.8, y); g.fill();
    }
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,255,250,${rng.range(0, 0.12)})`; g.fillRect(rng.range(0, W), rng.range(0, H), rng.range(2, 8), 1); }
  } else {
    // vertical furrows (oak, log) or plates (pine)
    const plates = kind === 'pine';
    for (let i = 0; i < (plates ? 60 : 34); i++) {
      const x = rng.range(0, W), w = rng.range(2, plates ? 14 : 6);
      let y = 0;
      while (y < H) {
        const l = plates ? rng.range(10, 26) : rng.range(30, 90);
        g.fillStyle = plates ? hex(rng.pick(['#7a5539', '#5a3c28', '#8a6244']), rng.range(0.8, 1.1)) : `rgba(25,18,12,${rng.range(0.35, 0.7)})`;
        g.fillRect(x, y, w, l - (plates ? 2 : 0)); if (x + w > W) g.fillRect(x - W, y, w, l);
        y += l + rng.range(0, plates ? 3 : 20);
      }
    }
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${rng.next() < 0.5 ? '0,0,0' : '255,240,220'},${rng.range(0, 0.1)})`; g.fillRect(rng.range(0, W), rng.range(0, H), 1, rng.range(2, 9)); }
    if (kind !== 'pine') for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(93,122,52,${rng.range(0.15, 0.4)})`; g.beginPath(); g.ellipse(rng.range(0, W), rng.range(0, H), rng.range(4, 12), rng.range(6, 20), 0, 0, 7); g.fill(); }
  }
  return tex(c, { repeat: true });
}

/** Reed blade texture is not needed (vertex colours); this is a small grey-green lichen speckle for rocks. */
export function rockTexture() {
  const S = 128, c = canvas(S, S), g = c.getContext('2d'), rng = new Rng(hashString('rock'));
  g.fillStyle = '#8a8578'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 1400; i++) { const v = rng.range(0.7, 1.25); g.fillStyle = hex('#8a8578', v); g.fillRect(rng.range(0, S), rng.range(0, S), rng.range(1, 3), rng.range(1, 3)); }
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(184,176,138,${rng.range(0.25, 0.6)})`; g.beginPath(); g.arc(rng.range(0, S), rng.range(0, S), rng.range(1.5, 5), 0, 7); g.fill(); }
  for (let i = 0; i < 18; i++) { g.strokeStyle = 'rgba(40,38,34,0.35)'; g.lineWidth = 1; g.beginPath(); let x = rng.range(0, S), y = rng.range(0, S); g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += rng.range(-14, 14); y += rng.range(-14, 14); g.lineTo(x, y); } g.stroke(); }
  return tex(c, { repeat: true });
}
