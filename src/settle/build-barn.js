// src/settle/build-barn.js -- OWNER D3. The timber barn: stone plinth, post frame, vertical weathered boards with
// gaps (light leaks through them), a south gable door opening with faded red leaves (one swung wide, one ajar),
// hay bales, a tin gable roof with missing sheets, and a boarded lean-to on its +x side.
import { mat, sub, box } from './geom.js';
import { tint, col, ClimbBuilder, rngOf } from './kit.js';
import { gableRoof, monoRoof } from './build-roof.js';
import { boards } from './build-timber.js';

export function barn(env, b, seed) {
  const { B, H } = env, rng = rngOf(seed), c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  const P = (lx, lz) => ({ x: b.x + lx * c + lz * s, z: b.z - lx * s + lz * c });
  const hx = b.W / 2, hz = b.L / 2, lt = b.leanTo, lx1 = hx + lt.width;
  const samples = [];
  for (const [a, d] of [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz], [lx1, lt.z0], [lx1, lt.z1], [0, 0]]) { const p = P(a, d); samples.push(H(p.x, p.z)); }
  const gMin = Math.min(...samples), floor = Math.max(...samples) + 0.05, m0 = mat(b.x, floor, b.z, b.yaw);
  const tanP = Math.tan(b.pitch), gable = x => b.eave + (hx - Math.abs(x)) * tanP;

  // stone plinth (coursed blocks round the footprint, down to the lowest ground)
  const plH = 0.3 + (floor - gMin);
  const plinthRun = (x0, z0, x1, z1) => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 0.62)), yaw = Math.atan2(-(z1 - z0), x1 - x0);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, lx = x0 + (x1 - x0) * t, lz = z0 + (z1 - z0) * t;
      box(B.stone, sub(m0, lx, 0.15 - plH / 2 + 0.03, lz, yaw + rng.range(-0.03, 0.03)), L / n * 0.97, plH, 0.34,
        { color: tint(rng, '#8e8472', 0.12), ground: gMin, seed: rng.uint32(), jitter: 0.02, moss: 0.9, mossLow: true, lichen: 0.4, uvOff: [rng.next() * 7, rng.next() * 7] });
    }
  };
  plinthRun(-hx, -hz, -hx, hz); plinthRun(-hx, hz, hx, hz); plinthRun(hx, hz, hx, -hz);
  plinthRun(-hx, -hz, -b.doorW / 2, -hz); plinthRun(b.doorW / 2, -hz, hx, -hz);
  plinthRun(lx1, lt.z0, lx1, lt.z1); plinthRun(hx, lt.z1, lx1, lt.z1);
  // earth floor inside
  box(B.ground, sub(m0, 0, -0.02, 0), b.W - 0.1, 0.04, b.L - 0.1, { color: col('#5a4a38'), seed: 5, tex: 2, skip: [3] });
  box(B.ground, sub(m0, hx + lt.width / 2, -0.02, (lt.z0 + lt.z1) / 2), lt.width - 0.1, 0.04, lt.z1 - lt.z0 - 0.1, { color: col('#5e4e3a'), seed: 6, tex: 2, skip: [3] });

  // frame: corner and intermediate posts, tie beams, wall plates
  const post = (x, z, h) => box(B.timber, sub(m0, x, h / 2, z, 0, 0, rng.range(-0.01, 0.01)), 0.22, h, 0.22, { color: tint(rng, '#4e3f30'), seed: rng.uint32(), tex: 1.4, ground: floor });
  for (let z = -hz + 0.12; z <= hz - 0.1; z += (b.L - 0.24) / 4) { post(-hx + 0.14, z, b.eave); post(hx - 0.14, z, b.eave);
    box(B.timber, sub(m0, 0, b.eave - 0.15, z), b.W - 0.2, 0.22, 0.2, { color: tint(rng, '#4a3c2e'), seed: rng.uint32(), tex: 1.4 }); }
  for (const sx of [-1, 1]) box(B.timber, sub(m0, sx * (hx - 0.1), b.eave - 0.08, 0), 0.2, 0.16, b.L, { color: tint(rng, '#4a3c2e'), seed: rng.uint32(), tex: 1.4 });
  // collar ties and king posts in each truss (seen through the door)
  for (let z = -hz + 0.12; z <= hz - 0.1; z += (b.L - 0.24) / 4) box(B.timber, sub(m0, 0, (b.eave + gable(0)) / 2, z), 0.14, gable(0) - b.eave, 0.14, { color: tint(rng, '#4a3c2e'), seed: rng.uint32() });

  // boards: long walls, north gable, south gable around the door
  const gaps = new Set(b.missing);
  boards(env, m0, { rng, u0: -hz, u1: hz, w: -hx - 0.02, y0: 0.15, yTop: () => b.eave, ground: gMin, skip: (u, i) => gaps.has(i) });
  boards(env, m0, { rng, u0: -hz, u1: hz, w: hx + 0.02, y0: 0.15, yTop: () => b.eave, ground: gMin, missing: 0.02 });
  boards(env, m0, { rng, u0: -hx, u1: hx, w: hz + 0.02, y0: 0.15, yTop: gable, ground: gMin, alongX: true, skip: (u, i) => gaps.has(i + 40) });
  boards(env, m0, { rng, u0: -hx, u1: hx, w: -hz - 0.02, y0: 0.15, ground: gMin, alongX: true,
    yTop: x => gable(x), skip: x => Math.abs(x) < b.doorW / 2 + 0.05 });
  // boards above the door opening
  boards(env, m0, { rng, u0: -b.doorW / 2 - 0.05, u1: b.doorW / 2 + 0.05, w: -hz - 0.02, y0: b.doorH + 0.12, yTop: gable, ground: gMin, alongX: true, missing: 0.08 });
  box(B.timber, sub(m0, 0, b.doorH + 0.06, -hz - 0.05), b.doorW + 0.5, 0.14, 0.12, { color: tint(rng, '#4a3c2e'), seed: rng.uint32(), tex: 1.4 });
  for (const sx of [-1, 1]) box(B.timber, sub(m0, sx * (b.doorW / 2 + 0.08), b.doorH / 2, -hz - 0.05), 0.16, b.doorH, 0.16, { color: tint(rng, '#4a3c2e'), seed: rng.uint32(), tex: 1.4, ground: floor });

  // the two door leaves: boards with a Z brace, faded red. Left hinged at -doorW/2 swung wide, right ajar.
  const leaf = (hingeX, dir, ang) => {
    const lw = b.doorW / 2, m = sub(m0, hingeX, 0.06, -hz - 0.12, dir > 0 ? ang : -ang);
    for (let k = 0; k < 5; k++) box(B.timber, sub(m, dir * (k + 0.5) * lw / 5, b.doorH / 2 - 0.05, 0, 0, 0, rng.range(-0.006, 0.006)), lw / 5 * 0.96, b.doorH - 0.15, 0.035,
      { color: tint(rng, '#7d3b2a', 0.12, 0.05), seed: rng.uint32(), tex: 1.6, uvOff: [rng.next() * 9, 0], moss: 0.2, mossLow: true, ground: floor - 0.06, lichen: 0.2 });
    for (const y of [0.4, b.doorH - 0.5]) box(B.timber, sub(m, dir * lw / 2, y, -0.035 * 0, 0, 0, 0).multiply(mat(0, 0, -0.035)), lw, 0.14, 0.035, { color: tint(rng, '#6e3426', 0.1), seed: rng.uint32() });
    const diag = Math.atan2(b.doorH - 0.9, lw) * dir;
    box(B.timber, sub(m, dir * lw / 2, b.doorH / 2 - 0.05, -0.035, 0, 0, diag), Math.hypot(lw, b.doorH - 0.9), 0.13, 0.035, { color: tint(rng, '#6e3426', 0.1), seed: rng.uint32() });
  };
  leaf(-b.doorW / 2, 1, b.doorOpen); leaf(b.doorW / 2, -1, b.doorAjar);

  // hay bales stacked at the back
  const bales = [];
  for (let k = 0; k < 7; k++) {
    const row = k < 4 ? 0 : 1, x = -hx + 0.8 + (k % 4) * 0.95 + row * 0.45, z = hz - 0.9 - rng.range(0, 0.25);
    if (row && k - 4 >= 3) continue;
    box(B.timber, sub(m0, x, 0.24 + row * 0.47, z, rng.range(-0.1, 0.1)), 0.9, 0.46, 0.48, { color: tint(rng, '#b89a58', 0.08, 0.04), seed: rng.uint32(), tex: 0.4, uvOff: [rng.next() * 9, rng.next() * 9], jitter: 0.03, ground: floor });
    bales.push({ x, z, top: 0.47 * (row + 1) });
  }
  const loose = [];
  for (let k = 0; k < 6; k++) loose.push([rng.range(-hx + 0.5, hx - 0.5), rng.range(-hz + 2, hz - 2)]);
  for (const [x, z] of loose) box(B.timber, sub(m0, x, 0.02, z, rng.range(0, 3)), rng.range(0.6, 1.4), 0.04, rng.range(0.5, 1.1), { color: tint(rng, '#a88c50', 0.1), seed: rng.uint32(), tex: 0.4, jitter: 0.03, skip: [3] });

  // roofs
  const cb = new ClimbBuilder(`s:${env.hid}:barn`, 'roof');
  const holes = [{ side: -1, z0: -hz + 2 + rng.range(0, 3), z1: 0, r0: 0.8, r1: 2.8 }].map(h => ({ ...h, z1: h.z0 + rng.range(0.9, 1.8) }));
  if (rng.chance(0.6)) holes.push({ side: 1, z0: rng.range(0, hz - 2), z1: 0, r0: 2, r1: 4 }), holes[1].z1 = holes[1].z0 + 0.9;
  const roof = gableRoof(env, m0, { W: b.W, L: b.L, eave: b.eave, pitch: b.pitch, ov: 0.45, end: 0.35, kind: 'tin', holes, rng }, cb);
  // lean-to: posts, outer boards, closed back end, tin mono roof from the barn wall down to the outer wall
  for (const z of [lt.z0, (lt.z0 + lt.z1) / 2, lt.z1]) box(B.timber, sub(m0, lx1 - 0.08, lt.lo / 2, z), 0.16, lt.lo, 0.16, { color: tint(rng, '#4e3f30'), seed: rng.uint32(), ground: floor });
  boards(env, m0, { rng, u0: lt.z0 + 0.6, u1: lt.z1, w: lx1 + 0.02, y0: 0.15, yTop: () => lt.lo, ground: gMin, missing: 0.05 });
  boards(env, m0, { rng, u0: hx, u1: lx1, w: lt.z1 + 0.02, y0: 0.15, yTop: x => lt.hi + (lt.lo - lt.hi) * (x - hx) / lt.width, ground: gMin, alongX: true });
  const lean = monoRoof(env, m0, { rng, x0: lx1 + 0.25, x1: hx + 0.05, yLo: lt.lo - 0.06, yHi: lt.hi + 0.02, z0: lt.z0, z1: lt.z1, holes: [] }, cb);
  // climbing route: ground -> lean-to eave (scramble) -> lean-to top -> barn eave -> ridge
  const mid = Math.floor(lean.low.length / 2), gp = lean.wp(lx1 + 0.9, 0, (lt.z0 + lt.z1) / 2 + 1.2);
  cb.edge(cb.node({ x: gp.x, y: H(gp.x, gp.z), z: gp.z }, 'ground', 'wood'), lean.low[Math.min(mid + 1, lean.low.length - 1)], 'climb');
  const barnLedges = roof.ledges[1];
  lean.high.forEach(id => {
    const p = cb.pos.get(id);
    let best = null, bd = Infinity;
    for (const q of barnLedges) { const pp = cb.pos.get(q), d = Math.hypot(pp.x - p.x, pp.z - p.z); if (d < bd) { bd = d; best = q; } }
    if (best && bd < 1.2) cb.edge(id, best, 'jump');
  });
  env.climbs.push(cb);

  // colliders: wall boxes (tops at the eaves; door gap in the south gable), lean-to walls, bales
  const R = -b.yaw, col2 = (lx, lz, ex, ez, top, tag) => { const p = P(lx, lz); env.colliders.push({ id: `s:${env.hid}:barn:${tag}`, type: 'box', x: p.x, z: p.z, hx: ex, hz: ez, rot: R, top }); };
  col2(-hx, 0, 0.15, hz, floor + b.eave, 'w'); col2(hx, 0, 0.15, hz, floor + b.eave, 'e'); col2(0, hz, hx, 0.15, floor + b.eave, 'n');
  const sideW = (b.W - b.doorW) / 4;
  col2(-hx + sideW, -hz, sideW, 0.15, floor + b.eave, 's1'); col2(hx - sideW, -hz, sideW, 0.15, floor + b.eave, 's2');
  col2(lx1, (lt.z0 + 0.6 + lt.z1) / 2, 0.12, (lt.z1 - lt.z0 - 0.6) / 2, floor + lt.lo, 'lo'); col2(hx + lt.width / 2, lt.z1, lt.width / 2, 0.12, floor + lt.lo, 'le');
  bales.forEach((bl, k) => col2(bl.x, bl.z, 0.45, 0.25, floor + bl.top, 'bale' + k));
  // door leaves block too
  return { floor, roof };
}
