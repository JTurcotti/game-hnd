// src/world/noise.js -- OWNER D2. Seeded 2D simplex noise, fBm and ridged fBm (pure, no three.js).
import { Rng } from '../core/rng.js';

const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
const GRAD = new Float64Array([1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 0, 1, 0, -1,
  0.7071, 0.7071, -0.7071, 0.7071, 0.7071, -0.7071, -0.7071, -0.7071]);

/** Make a simplex2(x, z) -> about [-1, 1] from a seed32. */
export function makeSimplex(seed32) {
  const rng = new Rng(seed32);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512), pg = new Uint8Array(512);
  for (let i = 0; i < 512; i++) { perm[i] = p[i & 255]; pg[i] = (perm[i] % 12) * 2; }
  return function simplex2(xin, yin) {
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s), j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t), y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0, tt, g;
    tt = 0.5 - x0 * x0 - y0 * y0;
    if (tt > 0) { g = pg[ii + perm[jj]]; tt *= tt; n += tt * tt * (GRAD[g] * x0 + GRAD[g + 1] * y0); }
    tt = 0.5 - x1 * x1 - y1 * y1;
    if (tt > 0) { g = pg[ii + i1 + perm[jj + j1]]; tt *= tt; n += tt * tt * (GRAD[g] * x1 + GRAD[g + 1] * y1); }
    tt = 0.5 - x2 * x2 - y2 * y2;
    if (tt > 0) { g = pg[ii + 1 + perm[jj + 1]]; tt *= tt; n += tt * tt * (GRAD[g] * x2 + GRAD[g + 1] * y2); }
    return 70 * n;
  };
}

/** fBm of a simplex function: octaves with lacunarity 2 and gain 0.5, normalised to about [-1, 1]. */
export function fbm(sx, x, z, oct) {
  let a = 1, f = 1, s = 0, norm = 0;
  for (let o = 0; o < oct; o++) {
    s += a * sx(x * f + o * 17.3, z * f - o * 9.1);
    norm += a; a *= 0.5; f *= 2.03;
  }
  return s / norm;
}

/** Ridged fBm in [0, 1]: sharp crests (rocky uplands). */
export function ridged(sx, x, z, oct) {
  let a = 1, f = 1, s = 0, norm = 0, w = 1;
  for (let o = 0; o < oct; o++) {
    let n = 1 - Math.abs(sx(x * f - o * 5.7, z * f + o * 3.3));
    n *= n * w; w = Math.min(1, n * 1.6);
    s += a * n; norm += a; a *= 0.5; f *= 2.1;
  }
  return s / norm;
}

export const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
