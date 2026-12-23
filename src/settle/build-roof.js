// src/settle/build-roof.js -- OWNER D3. Roofs: gable roofs of corrugated tin sheets (barn) or slate courses (cottage)
// over purlins and sarking, and mono-pitch roofs (sheds, lean-to). Each adds its eave ledges, slope and ridge
// nodes to a ClimbBuilder so cats can walk the ridge.
import { mat, sub, box } from './geom.js';
import { tint, col } from './kit.js';

/**
 * Gable roof over a building frame m0 (local x across, z along, y up from the floor). o = {W, L, eave, pitch,
 * ov (overhang), end (gable overhang), kind:'tin'|'slate', holes:[{side, z0, z1, r0, r1}], rng, ground}.
 * Returns {ridgeY, ledges:{1:[ids], -1:[ids]}, ridge:[ids]} in local units, with nodes in world positions.
 */
export function gableRoof(env, m0, o, cb) {
  const { B } = env, rng = o.rng, tanP = Math.tan(o.pitch), ov = o.ov ?? 0.4, end = o.end ?? 0.3;
  const rise = (o.W / 2) * tanP, ridgeY = o.eave + rise, Ls = (o.W / 2 + ov) / Math.cos(o.pitch), Lz = o.L + 2 * end;
  const wp = (lx, ly, lz) => { const v = { x: lx, y: ly, z: lz }; const e = m0.elements;
    return { x: e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12], y: e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13], z: e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14] }; };
  const hole = (s, z, r) => (o.holes || []).some(h => h.side === s && z > h.z0 && z < h.z1 && r > h.r0 && r < h.r1);
  for (const s of [-1, 1]) {
    // slope frame: origin at the ridge, local x runs down the slope (outwards), z along the roof
    const slope = sub(m0, 0, ridgeY, 0, 0, 0, -s * o.pitch).multiply(mat(0, 0, 0, s > 0 ? 0 : Math.PI));
    // purlins and rafters (visible through holes and from inside the barn)
    for (let r = 0.7; r < Ls - 0.2; r += 1.1) box(B.timber, sub(slope, r, -0.12, 0), 0.1, 0.12, Lz - 0.2, { color: tint(rng, '#4a3c2e'), seed: rng.uint32(), tex: 1 });
    if (o.kind === 'tin') {
      const n = Math.ceil(Lz / 0.84);
      for (let k = 0; k < n; k++) {
        const z = -Lz / 2 + (k + 0.5) * (Lz / n);
        if (hole(s, z, Ls / 2)) continue;
        const shift = rng.range(-0.04, 0.04), lift = (k % 2) * 0.014;
        box(B.tin, sub(slope, Ls / 2 + shift, lift + 0.01, z, rng.range(-0.012, 0.012), 0, 0), Ls, 0.018, Lz / n + 0.07,
          { color: tint(rng, '#d8c6b4', 0.12, 0.05), seed: rng.uint32(), tex: 1, uvOff: [rng.next() * 9, rng.next() * 9], moss: 0.25 });
      }
    } else {
      box(B.timber, sub(slope, Ls / 2, -0.03, 0), Ls, 0.03, Lz, { color: col('#2a241e'), seed: 3, tex: 1 });   // sarking
      for (let r = 0.1, row = 0; r < Ls; r += 0.21, row++) {
        let z = -Lz / 2;
        while (z < Lz / 2) {
          const seg = Math.min(Lz / 2 - z, rng.range(1.2, 3.5)), zm = z + seg / 2; z += seg;
          if (hole(s, zm, r)) continue;
          box(B.slate, sub(slope, r + 0.15, 0.025 + 0.004 * (row % 2), zm, 0, 0, -0.045), 0.32, 0.022, seg + 0.002,
            { color: tint(rng, '#4d5157', 0.07, 0.03), seed: rng.uint32(), tex: 1, uvOff: [rng.next() * 4, Math.floor(rng.next() * 4) * 0.25], moss: 1.0, lichen: 0.25, skip: [3] });
        }
      }
    }
    // bargeboards along both gable edges
    for (const ez of [-1, 1]) box(B.timber, sub(slope, Ls / 2, -0.06, ez * (Lz / 2 + 0.02)), Ls + 0.05, 0.22, 0.035, { color: tint(rng, '#5a4a3a'), seed: rng.uint32() });
  }
  // ridge capping
  for (const s of [-1, 1]) {
    const m = sub(m0, 0, ridgeY + 0.03, 0, 0, 0, -s * o.pitch).multiply(mat(s * 0.11, 0.0, 0));
    box(o.kind === 'tin' ? B.tin : B.slate, m, 0.26, 0.03, Lz + 0.02, { color: tint(rng, o.kind === 'tin' ? '#c8b29a' : '#55585c', 0.05), seed: rng.uint32(), tex: 1, moss: 0.6 });
  }
  // climb nodes: ridge every ~1 m, eave ledges both sides, a slope rung every ~3 m
  const n = Math.max(2, Math.round(o.L)), ridge = [], ledges = { 1: [], [-1]: [] };
  for (let k = 0; k < n; k++) {
    const z = -o.L / 2 + 0.3 + (o.L - 0.6) * k / (n - 1);
    ridge.push(cb.node(wp(0, ridgeY + 0.06, z), 'ridge', 'roof'));
    for (const s of [-1, 1]) ledges[s].push(cb.node(wp(s * (o.W / 2 + 0.05), o.eave + 0.04, z), 'ledge', 'roof'));
  }
  cb.chain(ridge); cb.chain(ledges[1]); cb.chain(ledges[-1]);
  for (let k = 0; k < n; k += 3) for (const s of [-1, 1]) {
    const z = -o.L / 2 + 0.3 + (o.L - 0.6) * k / (n - 1);
    const mid = cb.node(wp(s * o.W / 4, o.eave + rise / 2 + 0.06, z), 'top', 'roof');
    cb.edge(ledges[s][k], mid, 'climb'); cb.edge(mid, ridge[k], 'climb');
  }
  return { ridgeY, ledges, ridge, wp };
}

/**
 * Mono-pitch roof in frame m0 from x0 (low edge, height yLo) to x1 (high edge, yHi), spanning z0..z1.
 * Adds ledge nodes along both edges and rungs; returns {low:[ids], high:[ids]}.
 */
export function monoRoof(env, m0, o, cb) {
  const { B } = env, rng = o.rng, dx = o.x1 - o.x0, dy = o.yHi - o.yLo, Ls = Math.hypot(dx, dy), ang = Math.atan2(dy, Math.abs(dx));
  const sgn = Math.sign(dx), Lz = o.z1 - o.z0, zc = (o.z0 + o.z1) / 2;
  const wp = (lx, ly, lz) => { const e = m0.elements; return { x: e[0] * lx + e[4] * ly + e[8] * lz + e[12], y: e[1] * lx + e[5] * ly + e[9] * lz + e[13], z: e[2] * lx + e[6] * ly + e[10] * lz + e[14] }; };
  const slope = sub(m0, (o.x0 + o.x1) / 2, (o.yLo + o.yHi) / 2, zc, 0, 0, sgn * ang);
  const ovL = o.ov ?? 0.25, n = Math.ceil((Lz + 2 * ovL) / 0.84);
  for (let k = 0; k < n; k++) {
    if (o.holes?.includes(k)) continue;
    const z = -Lz / 2 - ovL + (k + 0.5) * ((Lz + 2 * ovL) / n);
    box(o.kind === 'slate' ? B.slate : B.tin, sub(slope, rng.range(-0.04, 0.04), 0.02 + (k % 2) * 0.014, z, rng.range(-0.015, 0.015)), Ls + 0.35, 0.018, (Lz + 2 * ovL) / n + 0.07,
      { color: tint(rng, '#d8c6b4', 0.14, 0.06), seed: rng.uint32(), tex: 1, uvOff: [rng.next() * 9, rng.next() * 9], moss: 0.3 });
  }
  box(B.timber, sub(slope, 0, -0.09, 0), 0.1, 0.12, Lz + 0.3, { color: tint(rng, '#4a3c2e'), seed: rng.uint32() });
  const m = Math.max(2, Math.round(Lz)), low = [], high = [];
  for (let k = 0; k < m; k++) {
    const z = o.z0 + 0.25 + (Lz - 0.5) * k / (m - 1);
    low.push(cb.node(wp(o.x0 + sgn * 0.12, o.yLo + 0.06, z), 'ledge', 'roof'));
    high.push(cb.node(wp(o.x1 - sgn * 0.15, o.yHi + 0.04, z), 'ledge', 'roof'));
  }
  cb.chain(low); cb.chain(high);
  for (let k = 0; k < m; k += 2) cb.edge(low[k], high[k], Ls > 2 ? 'climb' : 'walk');
  return { low, high, wp };
}
