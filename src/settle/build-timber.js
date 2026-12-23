// src/settle/build-timber.js -- OWNER D3. Timber fences (leaning posts, sagging and missing rails), woodpiles
// (stacked logs with pale cut ends) and the old shed (boarded, leaning, door ajar, tin mono-pitch roof).
import { mat, sub, box, cylinder } from './geom.js';
import { tint, col, ClimbBuilder, rngOf } from './kit.js';
import { monoRoof } from './build-roof.js';

const TIMBER = ['#6e5a46', '#6a5644', '#75624e', '#7a7064', '#645242'];

/** Fence along a polyline f = {pts, h, low}. Posts every ~2.2 m, two rails (three on paddock fences). */
export function fence(env, f, idx, seed) {
  const { B, H } = env, rng = rngOf(seed), h = f.h;
  const posts = [];
  for (let s = 0; s < f.pts.length - 1; s++) {
    const a = f.pts[s], b = f.pts[s + 1], L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.round(L / (f.low ? 1.6 : 2.2)));
    for (let k = s === 0 ? 0 : 1; k <= n; k++) posts.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n });
  }
  const tops = [];
  for (const p of posts) {
    p.g = H(p.x, p.z); p.top = p.g + h + rng.range(-0.04, 0.04);
    const ph = p.top - p.g + 0.08 + 0.25;
    box(B.timber, mat(p.x, p.g + ph / 2 - 0.25, p.z, rng.range(0, 3), rng.range(-0.05, 0.05), rng.range(-0.05, 0.05)), 0.1, ph, 0.1,
      { color: tint(rng, rng.pick(TIMBER), 0.1), ground: p.g, seed: rng.uint32(), tex: 0.7, uvOff: [rng.next() * 5, rng.next() * 5], moss: 0.5, mossLow: true, lichen: 0.4, jitter: 0.012 });
    env.colliders.push({ id: `s:${env.hid}:fence${idx}:p${env.colliders.length}`, type: 'circle', x: p.x, z: p.z, r: 0.08, top: p.top + 0.05 });
  }
  const rails = f.low ? [0.92, 0.45] : [0.92, 0.6, 0.28];
  const cb = new ClimbBuilder(`s:${env.hid}:fence${idx}`, 'fence');
  let prevTop = null;
  for (let k = 0; k < posts.length - 1; k++) {
    const a = posts[k], b = posts[k + 1], dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
    const yaw = Math.atan2(-dz / L, dx / L), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    rails.forEach((r, ri) => {
      const missing = ri > 0 && rng.chance(0.14);
      if (missing) {
        if (rng.chance(0.6)) { const gy = H(mx, mz);    // fallen rail in the grass
          box(B.timber, mat(mx + rng.range(-0.4, 0.4), gy + 0.04, mz + rng.range(-0.4, 0.4), yaw + rng.range(-0.4, 0.4), 0, rng.range(-0.05, 0.05)), L * 0.9, 0.08, 0.06,
            { color: tint(rng, '#5f5040', 0.1), ground: gy - 0.05, seed: rng.uint32(), moss: 0.8, tex: 0.7 }); }
        return;
      }
      const ya = a.g + (a.top - a.g) * r, yb = b.g + (b.top - b.g) * r, sag = ri === 0 ? rng.range(0, 0.04) : rng.range(0, 0.08);
      const roll = Math.atan2(yb - ya, L);
      box(B.timber, mat(mx, (ya + yb) / 2 - sag, mz, yaw + rng.range(-0.02, 0.02), rng.range(-0.06, 0.06), roll), Math.hypot(L, yb - ya) + 0.12, 0.1, 0.055,
        { color: tint(rng, rng.pick(TIMBER), 0.1), seed: rng.uint32(), tex: 0.7, uvOff: [rng.next() * 5, 0], moss: 0.35, lichen: 0.3, jitter: 0.01 });
      if (ri === 0) {
        env.colliders.push({ id: `s:${env.hid}:fence${idx}:r${env.colliders.length}`, type: 'box', x: mx, z: mz, hx: L / 2, hz: 0.05, rot: Math.atan2(dz, dx),
          base: Math.min(ya, yb) - 0.1, top: Math.max(ya, yb) + 0.05 });
        const n = Math.max(1, Math.round(L / 0.9));
        for (let j = prevTop === null ? 0 : 1; j <= n; j++) {
          const t = j / n, id = cb.node({ x: a.x + dx * t, y: ya + (yb - ya) * t + 0.05, z: a.z + dz * t }, 'top', 'wood');
          if (prevTop !== null) cb.edge(prevTop, id, 'walk');
          prevTop = id;
        }
        for (const s of [-1, 1]) {
          const gx = mx - dz / L * 0.5 * s, gz = mz + dx / L * 0.5 * s;
          cb.edge(cb.node({ x: gx, y: H(gx, gz), z: gz }, 'ground', 'wood'), prevTop, 'jump');
        }
      }
    });
  }
  if (cb.nodes.length) env.climbs.push(cb);
}

/** A woodpile w = {x, z, yaw, len (along local z), depth (local x), h, front}. */
export function woodpile(env, w, idx, seed) {
  const { B, H } = env, rng = rngOf(seed), f = mat(w.x, 0, w.z, w.yaw), gy = H(w.x, w.z);
  const r0 = 0.1, rows = Math.floor((w.h - 0.05) / (r0 * 1.8));
  const bark = ['#4a3a2c', '#54402e', '#3f3226', '#5a4836'];
  for (let row = 0; row < rows; row++) {
    const inset = row >= rows - 2 ? (row - rows + 3) * 0.18 : 0, span = w.len - 2 * inset;
    for (let z = -span / 2 + r0 + (row % 2) * r0 * 0.9; z < span / 2 - r0 * 0.8; z += r0 * 2 * rng.range(0.92, 1.05)) {
      const r = r0 * rng.range(0.75, 1.15), y = gy + r + row * r0 * 1.8 + rng.range(-0.01, 0.01);
      const m = sub(f, rng.range(-0.04, 0.04), 0, z, rng.range(-0.08, 0.08)).multiply(mat(0, y, 0, 0, 0, Math.PI / 2 + rng.range(-0.05, 0.05)));
      const cap = tint(rng, '#c9a878', 0.1);
      cylinder(B.timber, m, r, w.depth * rng.range(0.9, 1.05), rng.chance(0.3) ? 5 : 7, { color: tint(rng, rng.pick(bark), 0.12), capColor: cap,
        rimColor: tint(rng, '#7a5a3c', 0.08), ground: gy, seed: rng.uint32(), tex: 0.5, phase: rng.range(0, 3), moss: row === 0 ? 0.6 : 0.2, mossLow: true });
    }
  }
  // end stakes
  for (const s of [-1, 1]) box(B.timber, sub(f, 0, gy + w.h / 2, s * (w.len / 2 + 0.04), 0, 0, rng.range(-0.06, 0.06)), 0.07, w.h + 0.2, 0.07,
    { color: tint(rng, '#5a4a3a'), ground: gy, seed: rng.uint32(), tex: 0.7 });
  const top = gy + rows * r0 * 1.8;
  env.colliders.push({ id: `s:${env.hid}:wood${idx}`, type: 'box', x: w.x, z: w.z, hx: w.depth / 2, hz: w.len / 2, rot: -w.yaw, top });
  const cb = new ClimbBuilder(`s:${env.hid}:wood${idx}`, 'woodpile'), n = Math.max(2, Math.round((w.len - 0.8) / 0.6) + 1), ids = [];
  const wpt = (lx, lz) => ({ x: w.x + lx * Math.cos(w.yaw) + lz * Math.sin(w.yaw), z: w.z - lx * Math.sin(w.yaw) + lz * Math.cos(w.yaw) });
  for (let k = 0; k < n; k++) { const p = wpt(0, -w.len / 2 + 0.4 + (w.len - 0.8) * k / (n - 1)); ids.push(cb.node({ x: p.x, y: top + 0.03, z: p.z }, 'top', 'wood')); }
  cb.chain(ids);
  for (let k = 0; k < n; k += 2) { const p = wpt(w.front * (w.depth / 2 + 0.45), -w.len / 2 + 0.4 + (w.len - 0.8) * k / (n - 1));
    cb.edge(cb.node({ x: p.x, y: H(p.x, p.z), z: p.z }, 'ground', 'wood'), ids[k], 'jump'); }
  env.climbs.push(cb);
  return top;
}

/** Vertical boards between local z0..z1 at local x = xw (or along x for gable walls), heights from yFn. */
export function boards(env, m0, o) {
  const { B } = env, rng = o.rng;
  let u = o.u0, idx = 0;
  while (u < o.u1 - 0.02) {
    const bw = Math.min(rng.range(0.19, 0.27), o.u1 - u), uc = u + bw / 2; u += bw; idx++;
    if (o.skip?.(uc, idx)) continue;
    if (rng.chance(o.missing ?? 0.035)) continue;
    const y0 = o.y0 + (rng.chance(0.12) ? rng.range(0.1, 0.45) : 0), y1 = o.yTop(uc) - (rng.chance(0.05) ? rng.range(0.1, 0.4) : 0);
    if (y1 - y0 < 0.1) continue;
    const pos = o.alongX ? [uc, (y0 + y1) / 2, o.w] : [o.w, (y0 + y1) / 2, uc];
    const dims = o.alongX ? [bw * 0.97, y1 - y0, 0.03] : [0.03, y1 - y0, bw * 0.97];
    box(B.timber, sub(m0, pos[0], pos[1], pos[2], rng.range(-0.01, 0.01), 0, rng.range(-0.008, 0.008)), dims[0], dims[1], dims[2],
      { color: o.color ? tint(rng, o.color, 0.1) : tint(rng, rng.pick(TIMBER), 0.1, 0.04), ground: o.ground, seed: rng.uint32(), tex: 1.6,
        uvOff: [rng.next() * 9, rng.next() * 9], moss: 0.3, mossLow: true, lichen: 0.15 });
  }
}

/** The old shed s = {x, z, yaw, W, L, lo, hi, lean, doorAjar}: front (door) at local +x, low roof edge at the front. */
export function shed(env, s, seed) {
  const { B, H } = env, rng = rngOf(seed);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const c = Math.cos(s.yaw), sn = Math.sin(s.yaw), lx = a * s.W / 2, lz = b * s.L / 2; return H(s.x + lx * c + lz * sn, s.z - lx * sn + lz * c); });
  const gMin = Math.min(...corners), floor = Math.max(...corners) + 0.04;
  const m0 = mat(s.x, floor, s.z, s.yaw, 0, s.lean);
  const hx = s.W / 2, hz = s.L / 2, yAt = x => s.hi + (s.lo - s.hi) * (x + hx) / s.W;
  box(B.stone, sub(m0, 0, -0.12 - (floor - gMin) / 2, 0), s.W + 0.1, 0.3 + (floor - gMin), s.L + 0.1, { color: tint(rng, '#8a8070'), ground: gMin, seed: rng.uint32(), moss: 0.8, mossLow: true });
  const g = gMin;
  boards(env, m0, { rng, u0: -hz, u1: hz, w: -hx, y0: 0.05, yTop: () => s.hi, ground: g });
  boards(env, m0, { rng, u0: -hz, u1: hz, w: hx, y0: 0.05, yTop: () => s.lo, ground: g, skip: z => Math.abs(z - 0.1) < 0.45 });
  for (const e of [-1, 1]) boards(env, m0, { rng, u0: -hx, u1: hx, w: e * hz, y0: 0.05, yTop: yAt, ground: g, alongX: true });
  box(B.timber, sub(m0, hx + 0.02, 1.82, 0.1), 0.06, 0.1, 1.0, { color: tint(rng, '#4a3c2e'), seed: rng.uint32() });   // lintel
  // door, hinged at z = -0.35, swung outwards by doorAjar
  const door = sub(m0, hx + 0.03, 0.92, -0.35, s.doorAjar - Math.PI / 2);
  for (let k = 0; k < 4; k++) box(B.timber, sub(door, 0.1 + k * 0.2, 0, 0, 0, 0, rng.range(-0.01, 0.01)), 0.19, 1.72, 0.03, { color: tint(rng, '#5e6a5c', 0.1), seed: rng.uint32(), tex: 1.6, moss: 0.3 });
  box(B.timber, sub(door, 0.4, 0, 0.03, 0, 0, 0.75), 0.08, 1.05, 0.03, { color: tint(rng, '#56604f'), seed: rng.uint32() });
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(B.timber, sub(m0, a * (hx - 0.05), (a > 0 ? s.lo : s.hi) / 2, b * (hz - 0.05)), 0.1, a > 0 ? s.lo : s.hi, 0.1, { color: tint(rng, '#4e4032'), seed: rng.uint32() });
  const cb = new ClimbBuilder(`s:${env.hid}:shed`, 'roof');
  const roof = monoRoof(env, m0, { rng, x0: hx + 0.25, x1: -hx - 0.25, yLo: s.lo - 0.05, yHi: s.hi + 0.04, z0: -hz, z1: hz, holes: rng.chance(0.5) ? [rng.int(1, 3)] : [] }, cb);
  const gp = roof.wp(hx + 0.9, 0, 0.9), gid = cb.node({ x: gp.x, y: H(gp.x, gp.z), z: gp.z }, 'ground', 'wood');
  cb.edge(gid, roof.low[Math.floor(roof.low.length / 2)], 'climb');
  env.climbs.push(cb);
  const c = Math.cos(s.yaw), sn = Math.sin(s.yaw), P = (lx, lz) => ({ x: s.x + lx * c + lz * sn, z: s.z - lx * sn + lz * c });
  const wall = (lx, lz, ex, ez, top) => { const p = P(lx, lz); env.colliders.push({ id: `s:${env.hid}:shed:${env.colliders.length}`, type: 'box', x: p.x, z: p.z, hx: ex, hz: ez, rot: -s.yaw, top }); };
  wall(-hx, 0, 0.08, hz, floor + s.hi); wall(0, -hz, hx, 0.08, floor + s.lo); wall(0, hz, hx, 0.08, floor + s.lo);
  wall(hx, -hz + 0.25, 0.08, 0.25, floor + s.lo); wall(hx, hz - 0.45, 0.08, 0.45, floor + s.lo);
  return { floor };
}
