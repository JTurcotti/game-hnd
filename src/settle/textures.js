// src/settle/textures.js -- OWNER D3. Procedural canvas textures (albedo + normal) and the shared settlement
// materials. Albedo maps are near-neutral detail; the palette colour comes from vertex colours (ART.md), so one
// material serves every hamlet. Built once, deterministic (own hash, no Math.random).
import * as THREE from 'three';
import { hash01, Rng } from '../core/rng.js';

function noise2(x, y, salt, period) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hash01(((xi + a) % period + period) % period, ((yi + b) % period + period) % period, salt);
  return (h(0, 0) * (1 - u) + h(1, 0) * u) * (1 - v) + (h(0, 1) * (1 - u) + h(1, 1) * u) * v;
}
/** Tileable fBm on [0,1)^2 with base frequency f (integer). */
function fbm(x, y, f, oct, salt) {
  let s = 0, a = 0.5, n = 0;
  for (let o = 0; o < oct; o++) { const p = f << o; s += a * noise2(x * p, y * p, salt + o, p); n += a; a *= 0.5; }
  return s / n;
}

function canvas(n) { const c = document.createElement('canvas'); c.width = c.height = n; return c; }

/** Make an albedo canvas and a normal canvas from per-pixel functions: fn(u,v) -> {r,g,b,h} (0..1, h = height). */
function paint(n, fn, strength) {
  const ca = canvas(n), cn = canvas(n), ga = ca.getContext('2d'), gn = cn.getContext('2d');
  const ia = ga.createImageData(n, n), inn = gn.createImageData(n, n), H = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const p = fn(x / n, y / n), k = (y * n + x) * 4;
    ia.data[k] = p.r * 255; ia.data[k + 1] = p.g * 255; ia.data[k + 2] = p.b * 255; ia.data[k + 3] = p.a === undefined ? 255 : p.a * 255;
    H[y * n + x] = p.h;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const hx = H[y * n + (x + 1) % n] - H[y * n + (x - 1 + n) % n], hy = H[((y + 1) % n) * n + x] - H[((y - 1 + n) % n) * n + x];
    let nx = -hx * strength, ny = hy * strength, nz = 1; const l = Math.hypot(nx, ny, nz);
    const k = (y * n + x) * 4;
    inn.data[k] = (nx / l * 0.5 + 0.5) * 255; inn.data[k + 1] = (ny / l * 0.5 + 0.5) * 255; inn.data[k + 2] = (nz / l * 0.5 + 0.5) * 255; inn.data[k + 3] = 255;
  }
  ga.putImageData(ia, 0, 0); gn.putImageData(inn, 0, 0);
  return { albedo: ca, normal: cn };
}

const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// Stone: granular rock with pits, pale lichen rosettes and a few dark seams. Neutral grey-beige.
function stonePix(u, v) {
  const f = fbm(u, v, 4, 5, 11), g = fbm(u, v, 16, 3, 23), pit = ss(0.62, 0.8, fbm(u, v, 24, 2, 31));
  const lich = ss(0.68, 0.74, fbm(u, v, 6, 4, 41)), orange = ss(0.8, 0.84, fbm(u, v, 5, 3, 53));
  let l = 0.8 + (f - 0.5) * 0.22 + (g - 0.5) * 0.14 - pit * 0.08;
  let r = l, gg = l * 0.98, b = l * 0.93;
  r += lich * 0.14; gg += lich * 0.15; b += lich * 0.02;
  r += orange * 0.22; gg += orange * 0.06; b -= orange * 0.1;
  return { r: Math.min(1, r), g: Math.min(1, gg), b: Math.min(1, b), h: f * 0.6 + g * 0.4 - pit * 0.3 + lich * 0.1 };
}
// Weathered timber: straight fine grain along v in boards about 1/6 of a tile wide, faint seams, small knots and
// silvered patches. Low contrast: at barn scale the grain must read as texture, not as a pattern (C1-11).
function woodPix(u, v) {
  const board = Math.floor(u * 6), bu = u * 6 - board, bh = hash01(board, 3, 59);
  const warp = fbm(u, v, 3, 2, 61) * 0.03, grain = Math.sin((u * 150 + warp * 40 + bh * 9 + fbm(u * 4, v * 0.2, 6, 2, 67) * 1.5) * Math.PI);
  const seam = ss(0.06, 0, Math.min(bu, 1 - bu));
  const crack = ss(0.95, 0.995, Math.abs(Math.sin((u * 40 + warp * 9) * Math.PI))) * ss(0.5, 0.75, fbm(u, v, 4, 2, 71));
  const knot = ss(0.82, 0.88, fbm(u, v, 9, 2, 73));
  const silver = ss(0.45, 0.7, fbm(u, v, 3, 4, 79));
  let l = 0.8 + grain * 0.035 + (bh - 0.5) * 0.08 + (fbm(u, v, 12, 3, 83) - 0.5) * 0.08 - seam * 0.22 - crack * 0.15 - knot * 0.15;
  const r = l * (1 + 0.04 - silver * 0.06), g = l * (1 - silver * 0.02), b = l * (0.92 + silver * 0.1);
  return { r: Math.min(1, r), g: Math.min(1, g), b: Math.min(1, b), h: grain * 0.12 - seam * 0.9 - crack * 0.4 - knot * 0.2 };
}
// Slate: 1 m tile = 4 rows of slates, each row with staggered vertical joints, chips and a little sheen variation.
function slatePix(u, v) {
  const row = Math.floor(v * 4), rv = v * 4 - row, width = 0.3 + 0.12 * hash01(row, 5, 7);
  const uu = u + row * 0.37, col = Math.floor(uu / width), cu = uu / width - col;
  const joint = Math.min(cu, 1 - cu) * width * 100;            // cm from a joint
  const dark = hash01(row, col, 91) * 0.16, chip = ss(0.82, 0.88, fbm(u, v, 10, 3, 97)) * (rv > 0.6 ? 1 : 0);
  let l = 0.72 - dark + (fbm(u, v, 20, 3, 101) - 0.5) * 0.1 - ss(1.2, 0, joint) * 0.4 - chip * 0.25 - ss(0.8, 1, rv) * 0.12;
  return { r: l * 0.97, g: l, b: l * 1.06, h: -ss(1.2, 0, joint) - chip * 0.4 + rv * 0.3 };
}
// Corrugated tin: corrugation ridges across u (13 per metre), rust running down v from bolt lines, galvanised patches.
function tinPix(u, v) {
  const corr = Math.sin(u * 13 * Math.PI * 2), streak = fbm(u * 1, v * 0.15, 16, 3, 111);
  const rust = ss(0.35, 0.65, streak * 0.7 + fbm(u, v, 4, 4, 113) * 0.5), galv = 1 - rust;
  const pit = ss(0.7, 0.8, fbm(u, v, 32, 2, 117));
  const l = 0.55 + corr * 0.06 + (fbm(u, v, 24, 2, 119) - 0.5) * 0.15 - pit * 0.15;
  const r = l * (galv * 0.95 + rust * 1.15), g = l * (galv * 0.97 + rust * 0.9), b = l * (galv * 1.0 + rust * 0.72);
  return { r: Math.min(1, r), g: Math.min(1, g), b: Math.min(1, b), h: corr * 0.5 - pit * 0.2 };
}
// Ground: packed earth with fine grit and a few small pebbles (paths, yards, garden soil); low contrast (C1-11).
function groundPix(u, v) {
  const f = fbm(u, v, 4, 4, 131), grit = fbm(u, v, 48, 2, 133), peb = ss(0.74, 0.8, fbm(u, v, 56, 2, 137));
  const l = 0.72 + (f - 0.5) * 0.12 + (grit - 0.5) * 0.08 + peb * 0.1;
  return { r: Math.min(1, l * 1.02), g: Math.min(1, l), b: Math.min(1, l * 0.94), h: f * 0.15 + grit * 0.25 + peb * 0.4 };
}

/** Foliage atlas (2x2 cells, alpha): 0 weeds and seed grasses, 1 broad leaves, 2 foxglove spikes, 3 cow parsley. */
function foliageAtlas(n) {
  const c = canvas(n), g = c.getContext('2d'), h = n / 2;
  const R = new Rng(20261222), rnd = () => R.next();
  const greens = ['#4f6b2a', '#5d7a34', '#6f8a3a', '#7f9a3e', '#46602a', '#8f8a4e'];
  const blade = (x0, y0, len, ang, w, col) => {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0);
    const cx = x0 + Math.sin(ang) * len * 0.5, cy = y0 - Math.cos(ang * 0.6) * len * 0.6;
    g.quadraticCurveTo(cx, cy, x0 + Math.sin(ang) * len, y0 - Math.cos(ang) * len); g.stroke();
  };
  // cell 0: weeds and seed heads
  for (let i = 0; i < 70; i++) {
    const x = h * (0.1 + 0.8 * rnd()), len = h * (0.35 + 0.6 * rnd()), a = (rnd() - 0.5) * 0.9;
    blade(x, h - 2, len, a, 1.5 + rnd() * 2.5, greens[Math.floor(rnd() * greens.length)]);
    if (rnd() < 0.25) { g.fillStyle = '#b9a35c'; g.beginPath(); g.ellipse(x + Math.sin(a) * len, h - 2 - Math.cos(a) * len, 2.5, 7, a, 0, 7); g.fill(); }
  }
  // cell 1: broad leaves (dock, bolted cabbage)
  for (let i = 0; i < 16; i++) {
    const x = h + h * (0.2 + 0.6 * rnd()), y = h - 4, len = h * (0.3 + 0.45 * rnd()), a = (rnd() - 0.5) * 1.6;
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = greens[Math.floor(rnd() * 4)];
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.45, -len * 0.5, 0, -len); g.quadraticCurveTo(-len * 0.45, -len * 0.5, 0, 0); g.fill();
    g.strokeStyle = 'rgba(200,210,150,0.5)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -len * 0.95); g.stroke(); g.restore();
  }
  // cell 2: foxglove spikes over a leaf rosette
  for (let i = 0; i < 5; i++) {
    const x = h * (0.2 + 0.6 * rnd()), top = h + h * (0.05 + 0.2 * rnd()), base = n - 4;
    blade(x, base, base - top, (rnd() - 0.5) * 0.1, 3, '#4c6b2c');
    for (let k = 0; k < 14; k++) {
      const y = top + (base - top) * 0.6 * (k / 14), side = k % 2 ? 1 : -1;
      g.fillStyle = k < 3 ? '#a77fbf' : (rnd() < 0.5 ? '#b25f9a' : '#9b6bc2');
      g.beginPath(); g.ellipse(x + side * 4, y + 5, 4, 6.5, side * 0.4, 0, 7); g.fill();
    }
  }
  for (let i = 0; i < 20; i++) blade(h * (0.1 + 0.8 * rnd()), n - 3, h * 0.25 * (0.4 + rnd()), (rnd() - 0.5) * 2.2, 5, greens[1]);
  // cell 3: cow parsley umbels and a few daisies
  for (let i = 0; i < 7; i++) {
    const x = h + h * (0.15 + 0.7 * rnd()), top = h + h * (0.1 + 0.35 * rnd()), base = n - 3;
    blade(x, base, base - top, (rnd() - 0.5) * 0.3, 2, '#5d7a34');
    for (let k = 0; k < 40; k++) {
      const a = rnd() * Math.PI * 2, r = rnd() * 16;
      g.fillStyle = rnd() < 0.8 ? '#f2efe6' : '#e8e2c8'; g.beginPath(); g.arc(x + Math.cos(a) * r, top + Math.sin(a) * r * 0.45, 1.8, 0, 7); g.fill();
    }
  }
  for (let i = 0; i < 18; i++) blade(h + h * (0.05 + 0.9 * rnd()), n - 3, h * 0.3 * (0.3 + rnd()), (rnd() - 0.5) * 1.8, 3, greens[2]);
  return c;
}

let cache = null;
/** The shared settlement materials (created once per page). */
export function settlementMaterials(ctx) {
  if (cache) return cache;
  const tex = (cv, srgb, aniso = 4) => {
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  // The albedo maps carry pattern around ~0.75 sRGB (about 0.5 linear) and the vertex colours carry the palette hue,
  // so each material's colour is a gain that brings the product back to the ART palette values.
  const gain = k => new THREE.Color(1, 1, 1).multiplyScalar(k);
  const mk = (pix, n, strength, rough, k, extra = {}) => {
    const p = paint(n, pix, strength);
    return new THREE.MeshStandardMaterial({ map: tex(p.albedo, true), normalMap: tex(p.normal, false), vertexColors: true,
      color: gain(k), roughness: rough, metalness: 0, ...extra });
  };
  const stone = mk(stonePix, 256, 6, 0.92, 1.85), timber = mk(woodPix, 256, 3, 0.7, 2.6), slate = mk(slatePix, 256, 5, 0.62, 1.6),
    tin = mk(tinPix, 256, 10, 0.55, 1.7, { metalness: 0.35 }), ground = mk(groundPix, 128, 3, 0.97, 1.7);
  stone.name = 'settle-stone'; timber.name = 'settle-timber'; slate.name = 'settle-slate'; tin.name = 'settle-tin'; ground.name = 'settle-ground';
  ground.polygonOffset = true; ground.polygonOffsetFactor = -2; ground.polygonOffsetUnits = -2;
  const plants = new THREE.MeshStandardMaterial({ map: tex(foliageAtlas(512), true), vertexColors: true, alphaTest: 0.45, color: gain(1.25),
    side: THREE.DoubleSide, roughness: 0.8, metalness: 0, name: 'settle-plants' });
  const glass = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.12, metalness: 0.1, name: 'settle-glass' });
  cache = { stone, timber, slate, tin, ground, plants, glass };
  for (const m of Object.values(cache)) { try { ctx.render?.registerWetMaterial?.(m); } catch (e) { console.error('[settle] wet', e); } }
  return cache;
}
export const MATERIAL_KEYS = ['stone', 'timber', 'slate', 'tin', 'ground', 'plants', 'glass'];
