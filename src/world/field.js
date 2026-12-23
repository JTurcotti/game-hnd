// src/world/field.js -- OWNER D2. Pure seed functions: biome fields and the uncarved base height.
// No three.js here, so node tests can import it directly.
import { hashString } from '../core/rng.js';
import { makeSimplex, fbm, ridged, smoothstep, clamp01 } from './noise.js';

// Biome centres in (temperature, moisture) space, 0..1 each.
const CENTRES = { meadow: [0.62, 0.40], woodland: [0.48, 0.70], rocky: [0.22, 0.30], wetland: [0.70, 0.93] };
const NAMES = ['meadow', 'woodland', 'rocky', 'wetland'];
const SHARP = 34;              // softmax sharpness: transitions span ~40-80 m

export function makeField(seed) {
  const sx = k => makeSimplex(hashString(seed + '|world|noise|' + k));
  const nCont = sx('cont'), nTemp = sx('temp'), nMoist = sx('moist'), nRoll = sx('roll'), nDet = sx('det'),
    nRidge = sx('ridge'), nWarp = sx('warp');
  const W = { meadow: 0, woodland: 0, rocky: 0, wetland: 0 };

  /** Biome weights into `out` (object with the four names); returns {temp, moist}. */
  function biomeFields(x, z, out = W) {
    const wx = x + 60 * nWarp(x / 420, z / 420), wz = z + 60 * nWarp(z / 420 + 40, x / 420 - 30);
    let temp = clamp01(0.5 + 0.62 * fbm(nTemp, wx / 760, wz / 760, 3));
    let moist = clamp01(0.5 + 0.66 * fbm(nMoist, wx / 560, wz / 560, 3));
    // The origin is always open meadow (spawn), fading out by ~260 m.
    const r2 = (x * x + z * z) / (230 * 230), bias = Math.exp(-r2);
    temp += (CENTRES.meadow[0] - temp) * bias * 0.9; moist += (CENTRES.meadow[1] - moist) * bias * 0.9;
    let sum = 0, mx = -Infinity;
    const sc = [];
    for (let i = 0; i < 4; i++) {
      const c = CENTRES[NAMES[i]], dt = temp - c[0], dm = moist - c[1];
      sc[i] = -SHARP * (dt * dt + dm * dm); if (sc[i] > mx) mx = sc[i];
    }
    for (let i = 0; i < 4; i++) { sc[i] = Math.exp(sc[i] - mx); sum += sc[i]; }
    for (let i = 0; i < 4; i++) out[NAMES[i]] = sc[i] / sum;
    return { temp, moist };
  }

  /** Uncarved terrain height (no streams or ponds). */
  function baseHeight(x, z) {
    const w = W; biomeFields(x, z, w);
    const cont = 9 * fbm(nCont, x / 900, z / 900, 2);
    const roll = fbm(nRoll, x / 170, z / 170, 4), det = fbm(nDet, x / 38, z / 38, 3);
    let h = cont;
    h += w.meadow * (4.5 * roll + 0.9 * det);
    h += w.woodland * (1.5 + 7 * roll + 1.6 * det);
    h += w.wetland * (-3.2 + 1.1 * roll + 0.25 * det);
    if (w.rocky > 0.005) {
      const rg = ridged(nRidge, x / 210, z / 210, 4);
      const crags = smoothstep(0.55, 0.9, rg);
      h += w.rocky * (10 + 26 * rg + 9 * crags + 2.6 * det + 4 * roll);
    }
    return h;
  }

  /** Full biome record for the interface. */
  function biomeAt(x, z) {
    const weights = { meadow: 0, woodland: 0, rocky: 0, wetland: 0 };
    const { temp, moist } = biomeFields(x, z, weights);
    let biome = 'meadow', best = -1;
    for (const n of NAMES) if (weights[n] > best) { best = weights[n]; biome = n; }
    return { biome, temp, moist, weights };
  }

  /** Low-frequency noise in [0,1] for vegetation clumping (groves, flower patches). */
  const clump = (x, z, scale, k = 0) => 0.5 + 0.5 * fbm(nDet, x / scale + 311 * k, z / scale - 177 * k, 2);

  return { biomeFields, baseHeight, biomeAt, clump, NAMES };
}
