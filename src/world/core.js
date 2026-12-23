// src/world/core.js -- OWNER D2. The pure world queries (no three.js, no DOM): height, normal, biome, water,
// spawn point and grass/flower density. index.js wraps these into the facade.
import { hashString } from '../core/rng.js';
import { makeField } from './field.js';
import { makeWater } from './water.js';
import { smoothstep, clamp01 } from './noise.js';

export function makeWorldCore(seed, { isReserved = () => false } = {}) {
  const seedNum = hashString(seed);
  const field = makeField(seed);
  const water = makeWater(field, seedNum);
  const { heightAt, waterAt, waterDist } = water;
  const W = { meadow: 0, woodland: 0, rocky: 0, wetland: 0 };

  function normalAt(x, z, out = { x: 0, y: 1, z: 0 }) {
    const e = 0.4;
    const dx = heightAt(x + e, z) - heightAt(x - e, z), dz = heightAt(x, z + e) - heightAt(x, z - e);
    const nx = -dx, ny = 2 * e, nz = -dz, l = Math.hypot(nx, ny, nz);
    if (out.set) return out.set(nx / l, ny / l, nz / l);
    out.x = nx / l; out.y = ny / l; out.z = nz / l; return out;
  }
  const slopeAt = (x, z) => { const n = normalAt(x, z); return Math.sqrt(1 - n.y * n.y) / n.y; };   // tan of the slope

  /** Rock exposure 0..1 (rocky biome and steep ground anywhere). */
  function rockAt(x, z, slope = slopeAt(x, z)) {
    field.biomeFields(x, z, W);
    const crag = W.rocky * (0.35 + 0.65 * field.clump(x, z, 30, 3));
    return clamp01(Math.max(smoothstep(0.55, 0.95, slope), smoothstep(0.35, 0.8, crag) * smoothstep(0.1, 0.4, slope + 0.25 * crag)));
  }

  function grassDensityAt(x, z) {
    if (isReserved(x, z)) return 0;
    const wd = waterDist(x, z, 4);
    if (wd < 0.3) return 0;
    const slope = slopeAt(x, z), rock = rockAt(x, z, slope);
    field.biomeFields(x, z, W);
    let d = W.meadow * 1.0 + W.woodland * (0.25 + 0.3 * field.clump(x, z, 18, 1)) + W.rocky * 0.45 + W.wetland * 0.8;
    d *= 1 - rock;
    d *= smoothstep(0.3, 1.2, wd);
    return clamp01(d);
  }

  function flowerDensityAt(x, z) {
    const g = grassDensityAt(x, z);
    if (g <= 0) return 0;
    field.biomeFields(x, z, W);
    const patch = smoothstep(0.45, 0.8, field.clump(x, z, 26, 2));
    return clamp01(g * (W.meadow * (0.15 + 0.85 * patch) + W.woodland * 0.12 * patch + W.wetland * 0.25 * patch + W.rocky * 0.1 * patch));
  }

  /** Dry, gentle meadow within 40 m of the origin (deterministic search, best score wins). */
  let spawn = null;
  function spawnPoint() {
    if (spawn) return spawn;
    let best = null, bs = -Infinity;
    for (let r = 0; r <= 40; r += 4) {
      const n = r === 0 ? 1 : Math.round(2 * Math.PI * r / 4);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2, x = r * Math.cos(a), z = r * Math.sin(a);
        field.biomeFields(x, z, W);
        if (waterDist(x, z, 14) < 10) continue;
        const sc = W.meadow * 2 - slopeAt(x, z) * 6 - r * 0.004;
        if (sc > bs) { bs = sc; best = { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 }; }
      }
    }
    return (spawn = best || { x: 0, z: 0 });
  }

  return { seed, seedNum, field, water, heightAt, normalAt, slopeAt, rockAt, waterAt, waterDist,
    biomeAt: field.biomeAt, chunkWater: water.chunkWater, grassDensityAt, flowerDensityAt, spawnPoint,
    setReserved(fn) { isReserved = fn; } };
}
