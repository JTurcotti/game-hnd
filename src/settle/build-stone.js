// src/settle/build-stone.js -- OWNER D3. Dry-stone walls (individual battered courses, upright cope stones, a dark
// hearting core, collapsed stretches with rubble, gateposts), the well and the bird bath.
// Each builder appends geometry to env.B buckets, colliders to env.colliders and climbables to env.climbs.
import { mat, box, cylinder } from './geom.js';
import { tint, col, ClimbBuilder, rngOf } from './kit.js';

const STONES = ['#9a8f7c', '#8f8574', '#a59b88', '#8a7f6c', '#9d9282', '#968a76'];

/** One dry-stone wall segment w = {a, b, h, collapse:[t0,t1]|null, gate:[bool,bool], seed}. */
export function dryWall(env, w, idx) {
  const { B, H } = env, rng = rngOf(w.seed);
  const dx = w.b.x - w.a.x, dz = w.b.z - w.a.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, px = -uz, pz = ux;
  const yaw = Math.atan2(-uz, ux), hw0 = 0.3, hwT = 0.2, Ht = w.h;
  const at = t => ({ x: w.a.x + ux * t, z: w.a.z + uz * t });
  const g = t => { const p = at(t); return H(p.x, p.z); };
  // standing height along the wall: collapsed stretch drops to ~0.45 m with 0.7 m ramps
  const c0 = w.collapse ? w.collapse[0] * L : Infinity, c1 = w.collapse ? w.collapse[1] * L : -Infinity;
  const topH = t => {
    if (t < c0 - 0.7 || t > c1 + 0.7) return Ht;
    const k = t < c0 ? (c0 - t) / 0.7 : t > c1 ? (t - c1) / 0.7 : 0;
    return 0.45 + (Ht - 0.45) * k * k;
  };
  const hwAt = y => hw0 - (hw0 - hwT) * Math.min(1, y / Ht);
  const stoneOpt = (seed, ground, hex) => ({ color: tint(rng, hex ?? rng.pick(STONES), 0.12, 0.04), ground, jitter: 0.022, seed,
    tex: 0.5, uvOff: [rng.next() * 7, rng.next() * 7], moss: 0.85, mossLow: true, lichen: 0.6, ao: 0.5 });
  // courses on both faces
  let y = 0;
  const courses = [];
  while (y < Ht - 0.24) { const ch = rng.range(0.13, 0.2) * (y < 0.3 ? 1.15 : 1); courses.push([y, ch]); y += ch; }
  for (const [y0, ch] of courses) for (const s of [-1, 1]) {
    let t = rng.range(-0.25, 0);
    while (t < L) {
      const len = rng.range(0.22, 0.5) * (y0 < 0.3 ? 1.25 : 1), t0 = Math.max(0, t), t1 = Math.min(L, t + len);
      t += len;
      if (t1 - t0 < 0.08) continue;
      const tm = (t0 + t1) / 2;
      if (y0 + ch * 0.5 > topH(tm) - 0.18) continue;
      const depth = rng.range(0.18, 0.27), yc = y0 + ch / 2, lat = s * (hwAt(yc) - depth / 2 + 0.012);
      const p = at(tm), gy = g(tm);
      const m = mat(p.x + px * lat, gy + yc, p.z + pz * lat, yaw + rng.range(-0.06, 0.06), rng.range(-0.04, 0.04) + s * 0.05, rng.range(-0.05, 0.05));
      box(B.stone, m, (t1 - t0) * 0.97, ch * rng.range(0.9, 1.02), depth, stoneOpt(rng.uint32(), gy));
    }
  }
  // cope stones: on edge, leaning a little like a row of books
  for (let t = 0.08; t < L - 0.05; t += rng.range(0.12, 0.17)) {
    const th = topH(t); if (th < Ht - 0.02) continue;
    const ht = rng.range(0.2, 0.28), p = at(t), gy = g(t);
    const m = mat(p.x, gy + Ht - 0.24 + ht / 2, p.z, yaw + rng.range(-0.08, 0.08), rng.range(-0.05, 0.05), rng.range(-0.16, 0.16));
    box(B.stone, m, rng.range(0.08, 0.14), ht, 2 * hwT + rng.range(0.04, 0.12), stoneOpt(rng.uint32(), gy));
  }
  // hearting core (hidden fill so no light leaks between stones), 1.5 m pieces at the local ground
  for (let t = 0; t < L; t += 1.5) {
    const t1 = Math.min(L, t + 1.5), tm = (t + t1) / 2, th = Math.min(topH(t), topH(t1), topH(tm)) - 0.1, p = at(tm), gy = g(tm);
    box(B.stone, mat(p.x, gy + th / 2 - 0.1, p.z, yaw), t1 - t + 0.02, th + 0.2, 2 * (hwT + 0.02), { color: col('#4a443a'), ground: gy, tex: 1.2, seed: 1, moss: 0.2 });
  }
  // collapsed stretch: tumbled stones on the ground both sides
  if (w.collapse) for (let k = 0; k < 34; k++) {
    const t = rng.range(c0 - 0.5, c1 + 0.5), s = rng.chance(0.5) ? 1 : -1, off = s * rng.range(0.35, 1.5), p = at(t);
    const x = p.x + px * off, z = p.z + pz * off, gy = H(x, z), sz = rng.range(0.16, 0.36);
    box(B.stone, mat(x, gy + sz * 0.25, z, rng.range(0, 6.3), rng.range(-0.5, 0.5), rng.range(-0.5, 0.5)), sz * 1.4, sz * 0.6, sz, stoneOpt(rng.uint32(), gy - 0.1));
  }
  // gateposts: tall slabs at gateway ends
  w.gate.forEach((isGate, e) => {
    if (!isGate) return;
    const t = e === 0 ? 0.12 : L - 0.12, p = at(t), gy = g(t);
    box(B.stone, mat(p.x, gy + 0.68, p.z, yaw + rng.range(-0.05, 0.05), 0, rng.range(-0.03, 0.03)), 0.3, 1.5, 0.55,
      { ...stoneOpt(rng.uint32(), gy, '#8e8676'), jitter: 0.03 });
  });
  // colliders: 2 m boxes, walkable tops
  for (let t = 0; t < L; t += 2) {
    const t1 = Math.min(L, t + 2), tm = (t + t1) / 2, p = at(tm);
    env.colliders.push({ id: `s:${env.hid}:wall${idx}:${env.colliders.length}`, type: 'box', x: p.x, z: p.z, hx: (t1 - t) / 2, hz: hw0,
      rot: Math.atan2(uz, ux), top: g(tm) + Math.min(topH(t), topH(t1), topH(tm)) });
  }
  // climbable: top nodes ~1 m apart, ground nodes both faces ~3 m apart
  const cb = new ClimbBuilder(`s:${env.hid}:wall${idx}`, 'wall');
  const n = Math.max(2, Math.round(L / 1)), tops = [];
  for (let k = 0; k < n; k++) {
    const t = 0.35 + (L - 0.7) * k / (n - 1), p = at(t);
    tops.push({ t, id: cb.node({ x: p.x, y: g(t) + topH(t) + 0.02, z: p.z }, 'top', 'stone'), h: topH(t) });
  }
  for (let k = 1; k < tops.length; k++) cb.edge(tops[k - 1].id, tops[k].id, Math.abs(tops[k].h - tops[k - 1].h) > 0.3 ? 'jump' : 'walk');
  for (let k = 0; k < tops.length; k += 3) for (const s of [-1, 1]) {
    const p = at(tops[k].t), x = p.x + px * s * (hw0 + 0.38), z = p.z + pz * s * (hw0 + 0.38);
    const gid = cb.node({ x, y: H(x, z), z }, 'ground', 'stone');
    cb.edge(gid, tops[k].id, 'jump');
  }
  env.climbs.push(cb);
  return cb;
}

/** The well: a ring of coursed stones, dark water deep inside, two posts with a slate hood and a windlass. */
export function well(env, wl) {
  const { B, H } = env, rng = rngOf(wl.seed), gy = H(wl.x, wl.z), R = 0.72, top = 0.78;
  for (let y = 0, row = 0; y < top - 0.05; row++) {
    const ch = rng.range(0.14, 0.18), n = 14;
    for (let k = 0; k < n; k++) {
      const a = (k + (row % 2) * 0.5) / n * Math.PI * 2;
      box(B.stone, mat(wl.x + Math.sin(a) * R, gy + y + ch / 2, wl.z + Math.cos(a) * R, a + Math.PI / 2 + rng.range(-0.05, 0.05), 0, rng.range(-0.03, 0.03)),
        2 * Math.PI * R / n * 0.97, ch * 0.95, 0.26, { color: tint(rng, rng.pick(STONES), 0.12), ground: gy, jitter: 0.018, seed: rng.uint32(), moss: 0.9, mossLow: true, lichen: 0.5, uvOff: [rng.next() * 5, 0] });
    }
    y += ch;
  }
  // flat cap stones
  for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2;
    box(B.stone, mat(wl.x + Math.sin(a) * R, gy + top + 0.04, wl.z + Math.cos(a) * R, a + Math.PI / 2), 0.47, 0.08, 0.36, { color: tint(rng, '#a39985', 0.1), ground: gy, jitter: 0.015, seed: rng.uint32(), moss: 0.6, lichen: 0.8 }); }
  cylinder(B.stone, mat(wl.x, gy - 0.2, wl.z), R - 0.1, 0.9, 14, { color: col('#2a2620'), caps: false, ground: gy - 2 });
  cylinder(B.glass, mat(wl.x, gy - 0.6, wl.z), R - 0.12, 0.02, 14, { color: col('#1c2a2a') });
  // posts, hood and windlass
  const yawW = rng.range(0, Math.PI);
  const loc = (lx) => ({ x: wl.x + Math.cos(yawW) * lx, z: wl.z - Math.sin(yawW) * lx });
  for (const s of [-1, 1]) { const p = loc(s * (R + 0.05));
    box(B.timber, mat(p.x, gy + 0.95, p.z, yawW, 0, s * 0.02), 0.1, 1.9, 0.1, { color: tint(rng, '#5e4c3a'), ground: gy, seed: rng.uint32(), tex: 0.8 }); }
  cylinder(B.timber, mat(wl.x, gy + 1.35, wl.z, yawW, 0, Math.PI / 2), 0.07, 2 * R + 0.2, 8, { color: tint(rng, '#6e5a46'), capColor: col('#a08a68') });
  for (const s of [-1, 1]) {
    const m = mat(wl.x, gy + 2.02, wl.z, yawW, s * -0.62, 0).multiply(mat(0, 0, s * 0.36));
    box(B.slate, m, 2 * R + 0.5, 0.05, 0.82, { color: tint(rng, '#4d5157', 0.06), seed: rng.uint32(), moss: 0.9, tex: 1 });
  }
  env.colliders.push({ id: `s:${env.hid}:well`, type: 'circle', x: wl.x, z: wl.z, r: R + 0.13, top: gy + top + 0.08 });
  const cb = new ClimbBuilder(`s:${env.hid}:well`, 'wall'), ring = [];
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; ring.push(cb.node({ x: wl.x + Math.sin(a) * R, y: gy + top + 0.09, z: wl.z + Math.cos(a) * R }, 'top', 'stone')); }
  cb.chain([...ring, ring[0]]);
  for (const k of [0, 4]) { const a = k / 8 * Math.PI * 2, x = wl.x + Math.sin(a) * (R + 0.55), z = wl.z + Math.cos(a) * (R + 0.55);
    cb.edge(cb.node({ x, y: H(x, z), z }, 'ground', 'stone'), ring[k], 'jump'); }
  env.climbs.push(cb);
}

/** The bird bath: a stepped octagonal pedestal, a shallow basin with a lip and still water. */
export function birdbath(env, bb) {
  const { B, H } = env, rng = rngOf(bb.seed), gy = H(bb.x, bb.z), o = c => ({ color: tint(rng, c, 0.05), ground: gy, moss: 0.7, mossLow: true, lichen: 0.9, seed: rng.uint32(), phase: 0.39 });
  const tilt = rng.range(-0.04, 0.04);
  cylinder(B.stone, mat(bb.x, gy + 0.05, bb.z), 0.3, 0.12, 8, o('#a49a86'));
  cylinder(B.stone, mat(bb.x, gy + 0.38, bb.z, 0, tilt), 0.13, 0.58, 8, { ...o('#9d927e'), rTop: 0.1 });
  cylinder(B.stone, mat(bb.x, gy + 0.7, bb.z, 0, tilt), 0.12, 0.08, 8, { ...o('#a59b88'), rTop: 0.38 });
  cylinder(B.stone, mat(bb.x, gy + 0.77, bb.z, 0, tilt), 0.4, 0.07, 12, { ...o('#a8a08e'), caps: false });
  cylinder(B.glass, mat(bb.x, gy + 0.775, bb.z, 0, tilt), 0.36, 0.02, 12, { color: col('#5e7d6e') });
  env.colliders.push({ id: `s:${env.hid}:birdbath`, type: 'circle', x: bb.x, z: bb.z, r: 0.32, top: gy + 0.8 });
}
