// src/settle/build-house.js -- OWNER D3. Stone cottages (closed shells, no interiors): coursed rubble walls laid
// stone by stone around door and window openings, quoins, lintels and sills, timber windows with dark panes (some
// broken), a faded door, a gable chimney, ivy, and a slate roof with a few slipped slates.
import { mat, sub, box, cylinder, quad } from './geom.js';
import { tint, col, ClimbBuilder, rngOf } from './kit.js';
import { gableRoof } from './build-roof.js';

const RUBBLE = ['#9a8f7c', '#8d8270', '#a3988a', '#857a69', '#968b78', '#a09080'];

/** Subtract [a,b] intervals from [u0,u1]. */
function cut(u0, u1, holes) {
  let segs = [[u0, u1]];
  for (const [a, b] of holes) segs = segs.flatMap(([s, e]) => (b <= s || a >= e) ? [[s, e]] : [[s, a], [b, e]].filter(([x, y]) => y - x > 0.06));
  return segs;
}

/**
 * Lay one face of rubble masonry. face: {m (frame whose local x runs along the face and +z points outwards),
 * u0, u1, yBase, yTop(u) (top height at u), openings:[{u0,u1,y0,y1}], quoins:[bool,bool]}.
 */
function masonry(env, rng, face, ground) {
  const { B } = env;
  let y = face.yBase, row = 0;
  const maxTop = Math.max(face.yTop(face.u0), face.yTop((face.u0 + face.u1) / 2), face.yTop(face.u1));
  while (y < maxTop - 0.04) {
    const ch = Math.min(rng.range(0.15, 0.24), maxTop - y), yc = y + ch / 2;
    // usable range on this course: limited by the top line (gables) and openings
    let a = face.u0, b = face.u1;
    if (face.gable) { const half = face.gable(y + ch); a = Math.max(a, -half); b = Math.min(b, half); }
    if (b - a > 0.1) {
      const holes = face.openings.filter(o => y + ch > o.y0 && y < o.y1).map(o => [o.u0, o.u1]);
      for (const [s, e] of cut(a, b, holes)) {
        let u = s, first = true;
        while (u < e - 0.03) {
          const atQuoin = first && s === face.u0 && face.quoins?.[0];
          let len = atQuoin ? (row % 2 ? 0.55 : 0.3) : rng.range(0.22, 0.48);
          if (e - (u + len) < 0.15) len = e - u;
          const uc = u + len / 2, depth = rng.range(0.12, 0.18);
          const endQuoin = face.quoins?.[1] && e === face.u1 && u + len >= e - 0.01;
          const quoin = atQuoin || endQuoin;
          box(B.stone, sub(face.m, uc, yc, -depth / 2 + 0.02 + rng.range(-0.012, 0.012), rng.range(-0.03, 0.03), rng.range(-0.02, 0.02), rng.range(-0.03, 0.03)),
            len * 0.965, ch * rng.range(0.88, 0.98), depth,
            { color: tint(rng, quoin ? '#aca290' : rng.pick(RUBBLE), 0.1, 0.04), ground, jitter: 0.018, seed: rng.uint32(), tex: 0.9,
              uvOff: [rng.next() * 7, rng.next() * 7], moss: 0.7, mossLow: true, lichen: 0.45, ao: 0.4 });
          u += len; first = false;
        }
      }
    }
    y += ch; row++;
  }
}

export function house(env, hs, idx, seed) {
  const { B, H } = env, rng = rngOf(seed), c = Math.cos(hs.yaw), s = Math.sin(hs.yaw);
  const P = (lx, lz) => ({ x: hs.x + lx * c + lz * s, z: hs.z - lx * s + lz * c });
  const hx = hs.W / 2, hz = hs.L / 2, tanP = Math.tan(hs.pitch), ridge = hs.eave + hx * tanP;
  const gs = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => { const p = P(a, b); return H(p.x, p.z); });
  const gMin = Math.min(...gs), floor = Math.max(...gs) + 0.1, m0 = mat(hs.x, floor, hs.z, hs.yaw), base = gMin - floor - 0.1;
  const dS = hs.doorSide;
  // openings in face coordinates. Long faces (x = +-hx) run along z; gable faces (z = +-hz) along x.
  const door = { u0: -0.45, u1: 0.45, y0: base, y1: 1.95 };
  const winFront = [{ u0: -hz * 0.62 - 0.4, u1: -hz * 0.62 + 0.4, y0: 0.85, y1: 1.8 }, { u0: hz * 0.62 - 0.4, u1: hz * 0.62 + 0.4, y0: 0.85, y1: 1.8 }];
  const winBack = [{ u0: -0.4, u1: 0.4, y0: 0.9, y1: 1.75 }];
  const winGable = [{ u0: -0.3, u1: 0.3, y0: hs.eave + 0.2, y1: hs.eave + 0.85 }];
  // faces: frame local x along the face, +z outwards
  const faces = [
    { m: sub(m0, dS * hx, 0, 0, dS > 0 ? Math.PI / 2 : -Math.PI / 2), open: [door, ...winFront], sign: dS },
    { m: sub(m0, -dS * hx, 0, 0, dS > 0 ? -Math.PI / 2 : Math.PI / 2), open: winBack, sign: -dS },
  ];
  const gableM = [sub(m0, 0, 0, hz, 0), sub(m0, 0, 0, -hz, Math.PI)];
  // the face frames flip u for some faces; openings are symmetric about 0 so this is fine (u is mirrored)
  for (const f of faces) masonry(env, rng, { m: f.m, u0: -hz - 0.14, u1: hz + 0.14, yBase: base, yTop: () => hs.eave, openings: f.open, quoins: [true, true] }, gMin);
  gableM.forEach((m, k) => {
    const chimneyHere = (k === 0 ? 1 : -1) === hs.chimneyEnd;
    masonry(env, rng, { m, u0: -hx, u1: hx, yBase: base, yTop: u => hs.eave + (hx - Math.abs(u)) * tanP, gable: y => y <= hs.eave ? hx : hx - (y - hs.eave) / tanP,
      openings: chimneyHere ? [] : winGable, quoins: [false, false] }, gMin);
  });
  // core (dark hearting) behind the stones, stepped under the gables
  box(B.stone, sub(m0, 0, (hs.eave + base) / 2, 0), hs.W - 0.2, hs.eave - base, hs.L - 0.2, { color: col('#3a352e'), seed: 2, ground: gMin });
  for (let k = 0; k < 4; k++) { const y0 = hs.eave + k * (ridge - hs.eave) / 4, w = 2 * (hx - (y0 + (ridge - hs.eave) / 8 - hs.eave) / tanP) - 0.2;
    if (w > 0.2) box(B.stone, sub(m0, 0, y0 + (ridge - hs.eave) / 8, 0), w, (ridge - hs.eave) / 4, hs.L - 0.2, { color: col('#3a352e'), seed: 2 }); }
  // window furniture: frame, mullion and transom, panes (some broken), lintel, sill
  const windowAt = (fm, o, k) => {
    const w = o.u1 - o.u0, h = o.y1 - o.y0, uc = (o.u0 + o.u1) / 2, yc = (o.y0 + o.y1) / 2, wm = sub(fm, uc, yc, -0.1);
    const tim = { color: tint(rng, '#8a8070', 0.1), seed: rng.uint32(), tex: 1.6, moss: 0.2 };
    box(B.timber, sub(wm, 0, h / 2 - 0.03, 0), w, 0.06, 0.08, tim); box(B.timber, sub(wm, 0, -h / 2 + 0.03, 0), w, 0.06, 0.08, tim);
    box(B.timber, sub(wm, -w / 2 + 0.03, 0, 0), 0.06, h, 0.08, tim); box(B.timber, sub(wm, w / 2 - 0.03, 0, 0), 0.06, h, 0.08, tim);
    box(B.timber, sub(wm, 0, 0, 0.01), 0.04, h, 0.05, tim); box(B.timber, sub(wm, 0, h * 0.12, 0.01), w, 0.04, 0.05, tim);
    for (const [qx, qy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const broken = (k + qx + qy * 2 + 7) % 4 === hs.broken % 4 && rng.chance(0.7);
      box(B.glass, sub(wm, qx * w / 4, qy * h / 4 + h * 0.06 * (qy > 0 ? 0.5 : 0.5), -0.01), w / 2 - 0.06, h / 2 - 0.07, 0.01,
        { color: broken ? col('#050505') : tint(rng, '#1e2629', 0.15), seed: 1, skip: [1, 0, 2, 3, 5] });
    }
    box(B.stone, sub(fm, uc, o.y1 + 0.09, 0.0), w + 0.45, 0.18, 0.2, { color: tint(rng, '#a8a090', 0.06), seed: rng.uint32(), jitter: 0.01, moss: 0.6, lichen: 0.6 });
    box(B.stone, sub(fm, uc, o.y0 - 0.04, 0.05), w + 0.2, 0.08, 0.22, { color: tint(rng, '#a49c8a', 0.06), seed: rng.uint32(), moss: 0.9, lichen: 0.5 });
  };
  const fF = faces[0].m;
  winFront.forEach((o, k) => windowAt(fF, o, k)); winBack.forEach((o, k) => windowAt(faces[1].m, o, k + 2));
  gableM.forEach((m, k) => { if ((k === 0 ? 1 : -1) !== hs.chimneyEnd) windowAt(m, winGable[0], 5); });
  // door: boards in the opening, lintel, stone step
  const dm = sub(fF, 0, 0, -0.12);
  for (let k = 0; k < 4; k++) box(B.timber, sub(dm, -0.34 + k * 0.226, 0.95, 0), 0.22, 1.9, 0.04, { color: tint(rng, hs.doorColor, 0.08), seed: rng.uint32(), tex: 1.6, moss: 0.25, mossLow: true, ground: floor });
  box(B.stone, sub(fF, 0, 2.04, 0), 1.4, 0.2, 0.2, { color: tint(rng, '#a8a090', 0.05), seed: rng.uint32(), moss: 0.6, lichen: 0.6 });
  const st = sub(fF, 0, -0.05, 0.32), stepG = floor - 0.05;
  box(B.stone, st, 1.2, 0.18 + (floor - gMin), 0.45, { color: tint(rng, '#9c9482', 0.05), seed: rng.uint32(), moss: 0.6, mossLow: true, ground: gMin });
  // chimney stack on one gable
  const ce = hs.chimneyEnd, chTop = ridge + 0.85;
  const chm = sub(m0, 0, 0, ce * (hz - 0.2));
  for (let y = hs.eave - 0.5, row = 0; y < chTop; row++) {
    const ch = rng.range(0.16, 0.22);
    for (const [ox, oz, w2, d2] of [[0, 0.26, 0.72, 0.16], [0, -0.26, 0.72, 0.16], [0.34, 0, 0.16, 0.52], [-0.34, 0, 0.16, 0.52]])
      box(B.stone, sub(chm, ox, y + ch / 2, oz, rng.range(-0.03, 0.03)), w2 + (row % 2) * 0.04, ch * 0.94, d2, { color: tint(rng, rng.pick(RUBBLE), 0.1), seed: rng.uint32(), jitter: 0.015, moss: 0.6, lichen: 0.6 });
    y += ch;
  }
  box(B.stone, sub(chm, 0, chTop + 0.05, 0), 0.82, 0.1, 0.62, { color: tint(rng, '#a49c8a', 0.05), seed: rng.uint32() });
  cylinder(B.stone, sub(chm, 0.12 * ce, chTop + 0.3, 0), 0.12, 0.4, 9, { color: col('#9a5a3c'), rTop: 0.095, seed: 1, tex: 0.5, capColor: col('#1a1410'), caps: true });
  // roof
  const cb = new ClimbBuilder(`s:${env.hid}:house${idx}`, 'roof');
  const holes = [];
  for (let k = 0; k < hs.roofHoles; k++) { const z0 = rng.range(-hz + 1, hz - 2); holes.push({ side: rng.chance(0.5) ? 1 : -1, z0, z1: z0 + rng.range(0.4, 1.0), r0: rng.range(0.6, 2), r1: 0 }); holes[k].r1 = holes[k].r0 + rng.range(0.3, 0.7); }
  gableRoof(env, m0, { W: hs.W + 0.1, L: hs.L, eave: hs.eave, pitch: hs.pitch, ov: 0.3, end: 0.25, kind: 'slate', holes, rng }, cb);
  // ivy up the back corner: a ground node and a scramble to the eave
  const ivyM = sub(faces[1].m, hz - 0.9, 0, 0.06);
  for (let k = 0; k < 26; k++) {
    const y = rng.range(base + 0.1, hs.eave - 0.2), u = rng.range(-0.9, 0.9) * (1 - (y - base) / (hs.eave * 1.6));
    quad(B.plants, sub(ivyM, u, y, 0.02 + rng.range(0, 0.06), rng.range(-0.3, 0.3), -0.25), rng.range(0.45, 0.8), rng.range(0.45, 0.8), [0.5, 0.5, 1, 1],
      { color: tint(rng, '#b8c8a0', 0.15), baseColor: tint(rng, '#8a9a78', 0.1), seed: 1 });
  }
  const ivyBase = ivyM.elements, gx = ivyBase[12] + ivyBase[8] * 0.5, gz = ivyBase[14] + ivyBase[10] * 0.5;
  const ivyTop = cb.nodes.filter(n => n.kind === 'ledge').reduce((best, n) => { const d = Math.hypot(n.pos.x - gx, n.pos.z - gz); return d < best[0] ? [d, n] : best; }, [Infinity, null])[1];
  if (ivyTop) cb.edge(cb.node({ x: gx, y: H(gx, gz), z: gz }, 'ground', 'stone'), ivyTop.id, 'climb');
  env.climbs.push(cb);
  const pc = P(0, 0);
  env.colliders.push({ id: `s:${env.hid}:house${idx}`, type: 'box', x: pc.x, z: pc.z, hx: hx + 0.05, hz: hz + 0.05, rot: -hs.yaw, top: Infinity });
  const sp = st.elements;
  env.colliders.push({ id: `s:${env.hid}:house${idx}:step`, type: 'box', x: sp[12], z: sp[14], hx: 0.6, hz: 0.22, rot: -hs.yaw, top: floor + 0.04 });
  return { floor };
}
