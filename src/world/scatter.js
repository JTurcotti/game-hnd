// src/world/scatter.js -- OWNER D2. Per-chunk content: trees, bushes, rocks, boulders, outcrops, logs, stumps,
// reeds, plus the colliders and climbables they register. Placement uses a global jittered grid hashed with
// hash01(seedNum, gx, gz, salt), so a chunk's content never depends on load order.
import * as THREE from 'three';
import { hash01 } from '../core/rng.js';
import { WORLD } from '../core/types.js';
import { TREE_INFO } from './models.js';

const CH = WORLD.CHUNK_SIZE;
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
const matrix = (x, y, z, rx, ry, rz, sx, sy, sz) => { E.set(rx, ry, rz, 'YXZ'); Q.setFromEuler(E); return Array.from(M4.compose(P.set(x, y, z), Q, S.set(sx, sy, sz)).elements); };

/** Iterate a jittered grid of `cell` metres inside chunk (cx,cz): fn(x, z, gx, gz). */
function grid(seedNum, cx, cz, cell, salt, fn) {
  const g0x = Math.floor(cx * CH / cell), g0z = Math.floor(cz * CH / cell), n = Math.ceil(CH / cell);
  for (let gx = g0x; gx <= g0x + n; gx++) for (let gz = g0z; gz <= g0z + n; gz++) {
    const x = (gx + hash01(seedNum, gx, gz, salt)) * cell, z = (gz + hash01(seedNum, gx, gz, salt + 1)) * cell;
    if (x < cx * CH || x >= (cx + 1) * CH || z < cz * CH || z >= (cz + 1) * CH) continue;
    fn(x, z, gx, gz);
  }
}

/**
 * Build the content of chunk (cx,cz). `models.info[species]` gives branch data.
 * Returns {trees, bushes, rocks:{round, angular}, logs, stumps, reeds, landmarks, colliders, climbables}.
 */
export function scatterChunk(core, ctx, models, cx, cz) {
  const { seedNum, field } = core, h01 = (a, b, s) => hash01(seedNum, a, b, s);
  const W = { meadow: 0, woodland: 0, rocky: 0, wetland: 0 };
  const reserved = (x, z) => { try { return !!ctx.settlements?.isReserved?.(x, z); } catch { return false; } };
  const sp = core.spawnPoint();
  const out = { trees: [], bushes: [], rocks: { round: [], angular: [], crag: [] }, logs: [], stumps: [], reeds: [], landmarks: [], colliders: [], climbables: [] };
  const key = cx + ',' + cz;
  const nearSpawn = (x, z, r) => Math.hypot(x - sp.x, z - sp.z) < r;
  let nTree = 0;

  // --- trees ---
  const oaks = [];
  try {
    for (const p of ctx.settlements?.poisNear?.({ x: (cx + 0.5) * CH, y: 0, z: (cz + 0.5) * CH }, CH * 0.75, 'oak') || [])
      if (p.pos.x >= cx * CH && p.pos.x < (cx + 1) * CH && p.pos.z >= cz * CH && p.pos.z < (cz + 1) * CH) oaks.push(p);
  } catch (e) { console.error(e); }
  const addTree = (species, x, z, s, rot, sy, tint) => {
    const info = models.info[species], tr = info.trunkR * s;
    let y = core.heightAt(x, z);
    for (let a = 0; a < 4; a++) y = Math.min(y, core.heightAt(x + Math.cos(a * 1.57) * tr, z + Math.sin(a * 1.57) * tr));
    y -= 0.08;
    const id = `w:tree:${key}:${nTree++}`;
    const br = info.branches[0], c = Math.cos(rot), sn = Math.sin(rot);
    const lowY = br.a[1] * s * sy;
    const climbable = lowY <= 2.2;
    const t = { id, species, x, y, z, height: info.height * s * sy, climbId: climbable ? id : null, s, sy, rot, tint,
      m: matrix(x, y, z, 0, rot, 0, s, s * sy, s) };
    out.trees.push(t);
    out.colliders.push({ id: 'w:trunk:' + key + ':' + (nTree - 1), type: 'circle', x, z, r: tr * 1.05, top: Infinity });
    if (climbable) {
      // model -> world for a branch point (rotation about y: x' = x c + z s, z' = -x s + z c)
      const w = (p, f) => ({ x: x + (p[0] * c + p[2] * sn) * s, y: y + p[1] * s * sy + f, z: z + (-p[0] * sn + p[2] * c) * s });
      const a = w(br.a, 0), b = w(br.b, 0);
      const mid = { x: a.x + (b.x - a.x) * 0.55, y: a.y + (b.y - a.y) * 0.55 + 0.1, z: a.z + (b.z - a.z) * 0.55 };
      const dx = b.x - a.x, dz = b.z - a.z, dl = Math.hypot(dx, dz) || 1;
      const gx = x + dx / dl * (tr + 0.45), gz = z + dz / dl * (tr + 0.45);
      out.climbables.push({ id, kind: 'tree', nodes: [
        { id: id + '#0', pos: { x: gx, y: core.heightAt(gx, gz), z: gz }, kind: 'ground', surface: 'bark' },
        { id: id + '#1', pos: mid, kind: 'branch', surface: 'bark' },
      ], edges: [{ a: id + '#0', b: id + '#1', mode: 'climb', cost: 2.5 }] });
    }
  };
  for (const p of oaks) addTree('oak', p.pos.x, p.pos.z, 1.45, h01(Math.floor(p.pos.x), Math.floor(p.pos.z), 9) * 6.283, 1, 1);
  const clearOfOaks = (x, z) => oaks.every(p => Math.hypot(p.pos.x - x, p.pos.z - z) > 9);

  grid(seedNum, cx, cz, 5, 11, (x, z, gx, gz) => {
    const { temp } = field.biomeFields(x, z, W);
    const grove = field.clump(x, z, 60, 4);
    const p = W.woodland * 0.6 * (0.55 + 0.9 * grove) + W.meadow * 0.05 * Math.max(0, grove * 2 - 1.1) + W.wetland * 0.06 + W.rocky * 0.035;
    if (h01(gx, gz, 13) >= p) return;
    if (nearSpawn(x, z, 8) || !clearOfOaks(x, z) || core.waterDist(x, z, 4) < 2.2 || reserved(x, z)) return;
    const slope = core.slopeAt(x, z); if (slope > 0.65) return;
    if (core.rockAt(x, z, slope) > 0.55) return;
    const r = h01(gx, gz, 14);
    let sp;
    if (W.rocky > 0.5) sp = 'pine';
    else if (W.wetland > 0.5) sp = r < 0.75 ? 'birch' : 'oak';
    else if (W.woodland > 0.5) sp = temp < 0.44 ? (r < 0.7 ? 'pine' : 'birch') : (r < 0.55 ? 'oak' : r < 0.88 ? 'birch' : 'pine');
    else sp = r < 0.7 ? 'oak' : 'birch';
    const s = { oak: [0.8, 1.3], birch: [0.8, 1.15], pine: [0.75, 1.15] }[sp];
    const sc = s[0] + (s[1] - s[0]) * h01(gx, gz, 15);
    addTree(sp, x, z, sc, h01(gx, gz, 16) * 6.283, 0.9 + 0.2 * h01(gx, gz, 17), 0.85 + 0.3 * h01(gx, gz, 18));
  });

  // --- bushes (undergrowth) ---
  grid(seedNum, cx, cz, 3, 21, (x, z, gx, gz) => {
    field.biomeFields(x, z, W);
    const p = W.woodland * 0.32 * (0.4 + field.clump(x, z, 20, 5)) + W.meadow * 0.03 + W.wetland * 0.05 + W.rocky * 0.04;
    if (h01(gx, gz, 23) >= p || nearSpawn(x, z, 5) || core.waterDist(x, z, 3) < 1 || reserved(x, z)) return;
    const s = 0.7 + 0.9 * h01(gx, gz, 24), y = core.heightAt(x, z) - 0.1;
    out.bushes.push({ x, y, z, tint: 0.8 + 0.35 * h01(gx, gz, 26), m: matrix(x, y, z, 0, h01(gx, gz, 25) * 6.283, 0, s, s * (0.8 + 0.4 * h01(gx, gz, 27)), s) });
  });

  // --- small rocks and scree ---
  grid(seedNum, cx, cz, 4, 31, (x, z, gx, gz) => {
    field.biomeFields(x, z, W);
    const rock = core.rockAt(x, z);
    const p = W.rocky * 0.22 + rock * 0.35 + 0.012;
    if (h01(gx, gz, 33) >= p || reserved(x, z) || core.waterDist(x, z, 2) < 0.2) return;
    const s = 0.12 + 0.45 * h01(gx, gz, 34) ** 2, y = core.heightAt(x, z) - 0.35 * s;
    out.rocks.angular.push({ x, y, z, m: matrix(x, y, z, (h01(gx, gz, 35) - 0.5) * 0.6, h01(gx, gz, 36) * 6.283, 0, s * 1.3, s, s) });
  });

  // --- boulders (landmarks, colliders, some climbable) and outcrops ---
  let nB = 0;
  const addBoulder = (x, z, sx, sy, sz, rot, kind, gx, gz) => {
    const y = core.heightAt(x, z) - 0.3 * sy;
    const rec = { x, y, z, m: matrix(x, y, z, 0, rot, 0, sx, sy, sz) };
    out.rocks[kind].push(rec);
    const top = y + sy * (kind === 'round' ? 0.95 : 1.15);
    const height = top - core.heightAt(x, z);
    if (height < 0.45) return;
    const id = `w:boulder:${key}:${nB++}`, r = Math.min(sx, sz) * 0.85;
    out.colliders.push({ id, type: 'circle', x, z, r, top });
    let climbId = null;
    if (height <= 1.7) {
      climbId = id;
      const gxp = x + (r + 0.5) * Math.cos(rot), gzp = z + (r + 0.5) * Math.sin(rot);
      out.climbables.push({ id, kind: 'boulder', nodes: [
        { id: id + '#0', pos: { x: gxp, y: core.heightAt(gxp, gzp), z: gzp }, kind: 'ground', surface: 'stone' },
        { id: id + '#1', pos: { x, y: top, z }, kind: 'top', surface: 'stone' },
      ], edges: [{ a: id + '#0', b: id + '#1', mode: 'jump', cost: 1.5 }] });
    }
    out.landmarks.push({ id, kind: 'boulder', pos: { x, y: top, z }, climbId });
  };
  grid(seedNum, cx, cz, 12, 41, (x, z, gx, gz) => {
    field.biomeFields(x, z, W);
    const p = W.rocky * 0.3 + W.woodland * 0.06 + W.meadow * 0.035 + W.wetland * 0.02;
    if (h01(gx, gz, 43) >= p || nearSpawn(x, z, 6) || core.waterDist(x, z, 4) < 1.5 || reserved(x, z)) return;
    const s = 0.6 + 1.1 * h01(gx, gz, 44);
    addBoulder(x, z, s * (1 + 0.3 * h01(gx, gz, 45)), s * (0.75 + 0.4 * h01(gx, gz, 46)), s, h01(gx, gz, 47) * 6.283, 'round', gx, gz);
  });
  grid(seedNum, cx, cz, 14, 51, (x, z, gx, gz) => {
    field.biomeFields(x, z, W);
    if (W.rocky < 0.45 || h01(gx, gz, 53) > 0.7 || core.rockAt(x, z) < 0.22 || reserved(x, z)) return;
    const n = 2 + Math.floor(h01(gx, gz, 54) * 4);
    for (let k = 0; k < n; k++) {
      const a = h01(gx, gz, 60 + k) * 6.283, d = k === 0 ? 0 : 1.2 + 2.2 * h01(gx, gz, 70 + k);
      const s = (k === 0 ? 1.8 : 0.9) + 1.6 * h01(gx, gz, 80 + k);
      addBoulder(x + Math.cos(a) * d, z + Math.sin(a) * d, s * 0.9, s * (1.1 + 0.6 * h01(gx, gz, 90 + k)), s * 0.7, a, 'crag', gx, gz);
    }
  });

  // --- fallen logs (climbable) ---
  let nL = 0;
  grid(seedNum, cx, cz, 16, 101, (x, z, gx, gz) => {
    field.biomeFields(x, z, W);
    const p = W.woodland * 0.2 + W.meadow * 0.012 + W.wetland * 0.03;
    if (h01(gx, gz, 103) >= p || nearSpawn(x, z, 6) || reserved(x, z) || core.waterDist(x, z, 5) < 2) return;
    const len = 3 + 3 * h01(gx, gz, 104), r = 0.22 + 0.16 * h01(gx, gz, 105), a = h01(gx, gz, 106) * 6.283;
    const ux = Math.cos(a), uz = Math.sin(a);
    const h0 = core.heightAt(x - ux * len / 2, z - uz * len / 2), h1 = core.heightAt(x + ux * len / 2, z + uz * len / 2), hm = core.heightAt(x, z);
    if (Math.abs(h1 - h0) > 1.0 || Math.max(h0, h1) - hm > 0.5) return;
    const y = (h0 + h1) / 2 + r * 0.75, pitch = Math.atan2(h1 - h0, len);
    const id = `w:log:${key}:${nL++}`;
    out.logs.push({ x, y, z, m: matrix(x, y, z, 0, -a, pitch, len, r, r) });
    const top = y + r;
    out.colliders.push({ id, type: 'box', x, z, hx: len / 2, hz: r * 0.9, rot: a, top: top + Math.abs(h1 - h0) / 2 });
    const nodes = [], edges = [], nTop = Math.max(2, Math.round(len));
    for (let k = 0; k <= nTop; k++) {
      const t = -0.45 + 0.9 * k / nTop;
      nodes.push({ id: `${id}#${k}`, pos: { x: x + ux * len * t, y: top + (h1 - h0) * t, z: z + uz * len * t }, kind: 'top', surface: 'bark' });
      if (k > 0) edges.push({ a: `${id}#${k - 1}`, b: `${id}#${k}`, mode: 'walk', cost: len / nTop });
    }
    const mid = Math.floor(nTop / 2);
    for (const side of [-1, 1]) {
      const gx2 = x - uz * side * (r + 0.55), gz2 = z + ux * side * (r + 0.55), gid = `${id}#g${side > 0 ? 1 : 0}`;
      nodes.push({ id: gid, pos: { x: gx2, y: core.heightAt(gx2, gz2), z: gz2 }, kind: 'ground', surface: 'bark' });
      edges.push({ a: gid, b: `${id}#${mid}`, mode: 'jump', cost: 1.2 });
    }
    out.climbables.push({ id, kind: 'log', nodes, edges });
    out.landmarks.push({ id, kind: 'log', pos: { x, y: top, z }, climbId: id });
  });

  // --- stumps ---
  let nS = 0;
  grid(seedNum, cx, cz, 14, 111, (x, z, gx, gz) => {
    field.biomeFields(x, z, W);
    const p = W.woodland * 0.12 + W.meadow * 0.015;
    if (h01(gx, gz, 113) >= p || nearSpawn(x, z, 5) || reserved(x, z) || core.waterDist(x, z, 3) < 1.5) return;
    const r = 0.28 + 0.18 * h01(gx, gz, 114), hh = 0.35 + 0.4 * h01(gx, gz, 115), y = core.heightAt(x, z) - 0.05;
    const id = `w:stump:${key}:${nS++}`;
    out.stumps.push({ x, y, z, m: matrix(x, y, z, 0, h01(gx, gz, 116) * 6.283, 0, r, hh, r) });
    out.colliders.push({ id, type: 'circle', x, z, r: r * 1.05, top: y + hh });
    out.landmarks.push({ id, kind: 'stump', pos: { x, y: y + hh, z }, climbId: null });
  });

  // --- reeds along water ---
  const cw = core.chunkWater(cx, cz);
  const addReed = (x, z, salt) => {
    if (x < cx * CH - 20 || x >= (cx + 1) * CH + 20 || z < cz * CH - 20 || z >= (cz + 1) * CH + 20 || reserved(x, z)) return;
    const wd = core.waterDist(x, z, 3); if (wd < -0.9 || wd > 2.2) return;
    const s = 0.7 + 0.6 * hash01(seedNum, salt, 3), y = core.heightAt(x, z) - 0.05;
    out.reeds.push({ x, y, z, m: matrix(x, y, z, 0, hash01(seedNum, salt, 4) * 6.283, 0, s, s * (0.8 + 0.4 * hash01(seedNum, salt, 5)), s) });
  };
  cw.ponds.forEach((pd, pi) => {
    field.biomeFields(pd.x, pd.z, W);
    const n = Math.round(pd.r * 6.283 / 1.3 * (0.5 + 0.6 * W.wetland + 0.2 * W.meadow));
    for (let k = 0; k < n; k++) {
      const salt = Math.floor(pd.x * 7 + pd.z * 13) + k * 31;
      if (hash01(seedNum, salt, 1) < 0.3) continue;
      const a = hash01(seedNum, salt, 2) * 6.283, d = pd.r + (hash01(seedNum, salt, 6) - 0.45) * 2.6;
      addReed(pd.x + Math.cos(a) * d, pd.z + Math.sin(a) * d, salt);
    }
  });
  for (const st of cw.streams) for (let i = 1; i < st.points.length; i++) {
    const a = st.points[i - 1], b = st.points[i];
    if (b.x < cx * CH || b.x >= (cx + 1) * CH || b.z < cz * CH || b.z >= (cz + 1) * CH) continue;
    field.biomeFields(b.x, b.z, W);
    const p = W.wetland * 0.9 + W.meadow * 0.25 + W.woodland * 0.12;
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    for (const side of [-1, 1]) {
      const salt = Math.floor(b.x * 11) * 7 + Math.floor(b.z * 11) * 3 + side;
      if (hash01(seedNum, salt, 7) >= p) continue;
      const off = b.w / 2 + 0.1 + 1.2 * hash01(seedNum, salt, 8);
      addReed(b.x - dz / l * side * off, b.z + dx / l * side * off, salt);
    }
  }
  return out;
}
