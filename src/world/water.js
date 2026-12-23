// src/world/water.js -- OWNER D2. Streams and ponds as pure functions of the seed, and the carved height.
// Streams start at seeded springs (one candidate per 160 m cell) on higher ground, follow the steepest descent of
// the base height, widen downhill and end in a pond. Each spring is traced on its own, so the result never depends
// on query or load order. Chunk ponds: some chunks hold one (most wetland chunks do).
import { hash01 } from '../core/rng.js';
import { smoothstep, lerp } from './noise.js';

const SPRING_CELL = 160, STEP = 3, MAX_STEPS = 170, REACH = 4;   // REACH cells * 160 m > 170 * 3 m
const BUCKET = 32, CHUNK = 64;

export function makeWater(field, seedNum) {
  const { baseHeight, biomeFields } = field;
  const traced = new Map();       // spring cell key -> stream | null
  const ensured = new Set();      // query cells whose neighbourhood is traced
  const buckets = new Map();      // bucket key -> [{st, i}] segments, and ponds as {pond}
  const chunkPonds = new Map();   // chunk key -> pond | null
  const W = { meadow: 0, woodland: 0, rocky: 0, wetland: 0 };
  const bkey = (i, j) => i * 100003 + j;

  // ---- chunk ponds ----
  function chunkPond(cx, cz) {
    const k = cx + ',' + cz;
    if (chunkPonds.has(k)) return chunkPonds.get(k);
    let pond = null;
    const x = (cx + 0.2 + 0.6 * hash01(seedNum, cx, cz, 201)) * CHUNK, z = (cz + 0.2 + 0.6 * hash01(seedNum, cx, cz, 202)) * CHUNK;
    biomeFields(x, z, W);
    const p = 0.07 + 0.7 * W.wetland - 0.07 * W.rocky;
    if (hash01(seedNum, cx, cz, 203) < p && W.rocky < 0.3) {
      const r = 4 + 6 * hash01(seedNum, cx, cz, 204) + 5 * W.wetland;
      let sum = 0, mn = Infinity, mx = -Infinity;
      for (let a = 0; a < 8; a++) {
        const h = baseHeight(x + r * Math.cos(a * 0.785), z + r * Math.sin(a * 0.785));
        sum += h; mn = Math.min(mn, h); mx = Math.max(mx, h);
      }
      if (mx - mn < 0.35 * r + 0.8) pond = { x, z, r, level: sum / 8 - 0.25, depth: 0.7 + 0.08 * r, src: 'chunk' };
    }
    chunkPonds.set(k, pond);
    return pond;
  }

  // ---- streams ----
  function addToBuckets(item, minx, minz, maxx, maxz) {
    for (let i = Math.floor(minx / BUCKET); i <= Math.floor(maxx / BUCKET); i++)
      for (let j = Math.floor(minz / BUCKET); j <= Math.floor(maxz / BUCKET); j++) {
        const k = bkey(i, j); let l = buckets.get(k); if (!l) buckets.set(k, l = []); l.push(item);
      }
  }
  function grad(x, z) {
    const e = 2;
    return [(baseHeight(x + e, z) - baseHeight(x - e, z)) / (2 * e), (baseHeight(x, z + e) - baseHeight(x, z - e)) / (2 * e)];
  }
  function trace(ci, cj) {
    const k = bkey(ci, cj);
    if (traced.has(k)) return traced.get(k);
    traced.set(k, null);
    let x = (ci + 0.15 + 0.7 * hash01(seedNum, ci, cj, 101)) * SPRING_CELL, z = (cj + 0.15 + 0.7 * hash01(seedNum, ci, cj, 102)) * SPRING_CELL;
    const h0 = baseHeight(x, z);
    biomeFields(x, z, W);
    const p = 0.12 + 0.55 * smoothstep(1, 12, h0) + 0.15 * W.woodland - 0.4 * W.wetland;
    if (hash01(seedNum, ci, cj, 103) >= p) return null;
    let g = grad(x, z), gl = Math.hypot(g[0], g[1]);
    if (gl < 0.01) return null;                       // no slope: not a spring
    let dx = -g[0] / gl, dz = -g[1] / gl, s = h0 - 0.3;
    const pts = [{ x, z, s, w: 0.6 }];
    let end = 'pond';
    for (let n = 1; n <= MAX_STEPS; n++) {
      g = grad(x, z); gl = Math.hypot(g[0], g[1]);
      const mea = (hash01(seedNum, ci, cj, n, 104) - 0.5) * 0.5;
      let ndx = dx * 0.6 + (gl > 1e-4 ? -g[0] / gl : 0) * 0.4, ndz = dz * 0.6 + (gl > 1e-4 ? -g[1] / gl : 0) * 0.4;
      const c = Math.cos(mea * 0.5), sn = Math.sin(mea * 0.5);
      [ndx, ndz] = [ndx * c - ndz * sn, ndx * sn + ndz * c];
      const l = Math.hypot(ndx, ndz) || 1; dx = ndx / l; dz = ndz / l;
      const nx = x + dx * STEP, nz = z + dz * STEP, h = baseHeight(nx, nz);
      if (h > s + 2.0) break;                         // a pit: would need a deep cut, end here in a pond
      s = Math.min(s - 0.003, h - 0.32);
      x = nx; z = nz;
      pts.push({ x, z, s, w: 0.6 + 0.022 * n });
      const cp = chunkPond(Math.floor(x / CHUNK), Math.floor(z / CHUNK));
      if (cp && Math.hypot(x - cp.x, z - cp.z) < cp.r * 0.8) { end = 'joins'; break; }
    }
    if (pts.length < 8) return null;
    const last = pts[pts.length - 1];
    const st = { id: 'st' + ci + '_' + cj, pts, pond: null };
    if (end === 'pond') {
      const r = 3.5 + last.w * 1.6;
      st.pond = { x: last.x + dx * r * 0.6, z: last.z + dz * r * 0.6, r, level: last.s, depth: 0.6 + 0.06 * r, src: st.id };
      const P = st.pond, m = P.r + 3 + P.r * 0.3;
      addToBuckets({ pond: P }, P.x - m, P.z - m, P.x + m, P.z + m);
    }
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], m = b.w * 1.1 + 2;
      addToBuckets({ st, i }, Math.min(a.x, b.x) - m, Math.min(a.z, b.z) - m, Math.max(a.x, b.x) + m, Math.max(a.z, b.z) + m);
    }
    traced.set(k, st);
    return st;
  }
  function ensure(x, z) {
    const qi = Math.floor(x / SPRING_CELL), qj = Math.floor(z / SPRING_CELL), k = bkey(qi, qj);
    if (ensured.has(k)) return;
    for (let i = qi - REACH; i <= qi + REACH; i++) for (let j = qj - REACH; j <= qj + REACH; j++) trace(i, j);
    ensured.add(k);
  }

  // Nearby water features for a point: calls fn(kind, feature, extra).
  const EMPTY = [];
  function bucketAt(x, z) { ensure(x, z); return buckets.get(bkey(Math.floor(x / BUCKET), Math.floor(z / BUCKET))) || EMPTY; }
  function pondsNear(x, z, out) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) { const p = chunkPond(i, j); if (p) out.push(p); }
    for (const it of bucketAt(x, z)) if (it.pond) out.push(it.pond);
    return out;
  }
  // Segment projection: returns [d, t].
  function seg(a, b, x, z) {
    const vx = b.x - a.x, vz = b.z - a.z, L2 = vx * vx + vz * vz || 1;
    let t = ((x - a.x) * vx + (z - a.z) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    return [Math.hypot(x - a.x - vx * t, z - a.z - vz * t), t];
  }

  const tmpP = [];
  /** Height with ponds and streams carved in. */
  function heightAt(x, z) {
    let h = baseHeight(x, z);
    tmpP.length = 0;
    for (const P of pondsNear(x, z, tmpP)) {
      const d = Math.hypot(x - P.x, z - P.z), bank = 3 + P.r * 0.3;
      if (d < P.r) { const q = d / P.r; h = P.level + 0.12 - (P.depth + 0.22) * (1 - q * q); }
      else if (d < P.r + bank) h = lerp(P.level + 0.12, h, smoothstep(P.r, P.r + bank, d));
    }
    for (const it of bucketAt(x, z)) {
      if (!it.st) continue;
      const a = it.st.pts[it.i], b = it.st.pts[it.i + 1];
      const [d, t] = seg(a, b, x, z);
      const w = lerp(a.w, b.w, t), half = w / 2, bank = 1.2 + 0.6 * w;
      if (d >= half + bank) continue;
      const s = lerp(a.s, b.s, t), bed = s - (0.22 + 0.1 * w);
      const c = d < half ? bed + (s + 0.08 - bed) * (d / half) * (d / half)
        : lerp(s + 0.08, Math.max(h, s + 0.08), smoothstep(half, half + bank, d));
      if (c < h) h = c;
    }
    return h;
  }

  /** null | {kind, level, depth, flow}. `h` may be passed if already known. */
  function waterAt(x, z, h = heightAt(x, z)) {
    tmpP.length = 0;
    for (const P of pondsNear(x, z, tmpP)) {
      if (Math.hypot(x - P.x, z - P.z) < P.r && h < P.level) return { kind: 'pond', level: P.level, depth: P.level - h, flow: { x: 0, z: 0 } };
    }
    let best = null, bd = Infinity;
    for (const it of bucketAt(x, z)) {
      if (!it.st) continue;
      const a = it.st.pts[it.i], b = it.st.pts[it.i + 1];
      const [d, t] = seg(a, b, x, z), w = lerp(a.w, b.w, t);
      if (d < w / 2 + 0.15 && d < bd) {
        const s = lerp(a.s, b.s, t);
        if (h < s) {
          bd = d;
          const L = Math.hypot(b.x - a.x, b.z - a.z) || 1, sp = 0.35 + Math.min(1.2, (a.s - b.s) / L * 25);
          best = { kind: 'stream', level: s, depth: s - h, flow: { x: (b.x - a.x) / L * sp, z: (b.z - a.z) / L * sp } };
        }
      }
    }
    return best;
  }

  /** Distance from (x,z) to the nearest water edge (negative inside water), capped at `cap`. */
  function waterDist(x, z, cap = 12) {
    let best = cap;
    tmpP.length = 0;
    for (const P of pondsNear(x, z, tmpP)) best = Math.min(best, Math.hypot(x - P.x, z - P.z) - P.r);
    for (const it of bucketAt(x, z)) {
      if (!it.st) continue;
      const a = it.st.pts[it.i], b = it.st.pts[it.i + 1], [d, t] = seg(a, b, x, z);
      best = Math.min(best, d - lerp(a.w, b.w, t) / 2);
    }
    return best;
  }

  /** Water features of one chunk (for D8's meshes and D2's reeds). Ponds are listed in the chunk holding their centre. */
  function chunkWater(cx, cz) {
    const x0 = cx * CHUNK, z0 = cz * CHUNK, x1 = x0 + CHUNK, z1 = z0 + CHUNK;
    const streams = [], ponds = [], seen = new Set(), seenP = new Set();
    const cp = chunkPond(cx, cz); if (cp) { ponds.push({ x: cp.x, z: cp.z, r: cp.r, level: cp.level }); seenP.add(cp); }
    for (let i = Math.floor(x0 / BUCKET); i < Math.ceil(x1 / BUCKET); i++)
      for (let j = Math.floor(z0 / BUCKET); j < Math.ceil(z1 / BUCKET); j++) {
        for (const it of bucketAt(i * BUCKET + 1, j * BUCKET + 1)) {
          if (it.pond) {
            const P = it.pond;
            if (!seenP.has(P) && P.x >= x0 && P.x < x1 && P.z >= z0 && P.z < z1) { seenP.add(P); ponds.push({ x: P.x, z: P.z, r: P.r, level: P.level }); }
          } else if (!seen.has(it.st)) seen.add(it.st);
        }
      }
    const inC = p => p.x >= x0 - 2 && p.x < x1 + 2 && p.z >= z0 - 2 && p.z < z1 + 2;
    for (const st of [...seen].sort((a, b) => a.id < b.id ? -1 : 1)) {
      let run = null;
      for (let i = 0; i < st.pts.length; i++) {
        const p = st.pts[i];
        if (inC(p)) {
          if (!run) { run = []; if (i > 0) run.push(st.pts[i - 1]); }
          run.push(p);
        } else if (run) { run.push(p); streams.push(run); run = null; }
      }
      if (run && run.length > 1) streams.push(run);
    }
    return {
      streams: streams.map(r => ({ points: r.map(p => ({ x: p.x, y: p.s, z: p.z, w: p.w })) })),
      ponds,
    };
  }

  return { heightAt, waterAt, waterDist, chunkWater, chunkPond, ensure };
}
