// src/cat/rig.js -- OWNER D4. The shared procedural cat: bone table, lofted skinned geometry and shell geometries.
// Bind pose: cat faces +z, +y up, left side is +x, ground at y=0. All bind rotations are identity, so a bone's rest
// direction is simply its child's local position. Geometry is built once and shared by every cat.
import * as THREE from 'three';

// [name, parent, absolute bind position]
export const BONE_DEFS = [
  ['root', null, [0, 0, 0]],
  ['pelvis', 'root', [0, 0.235, -0.15]],
  ['spine1', 'pelvis', [0, 0.243, -0.07]],
  ['spine2', 'spine1', [0, 0.248, 0.02]],
  ['spine3', 'spine2', [0, 0.245, 0.11]],
  ['neck', 'spine3', [0, 0.258, 0.168]],
  ['head', 'neck', [0, 0.312, 0.215]],
  ['jaw', 'head', [0, 0.292, 0.238]],
  ['earL', 'head', [0.031, 0.348, 0.222]],
  ['earR', 'head', [-0.031, 0.348, 0.222]],
  ['tail0', 'pelvis', [0, 0.258, -0.225]],
  ['tail1', 'tail0', [0, 0.258, -0.315]],
  ['tail2', 'tail1', [0, 0.258, -0.405]],
  ['tail3', 'tail2', [0, 0.258, -0.495]],
  ['tail4', 'tail3', [0, 0.258, -0.585]],
  ['fUpL', 'spine3', [0.05, 0.2, 0.13]], ['fLoL', 'fUpL', [0.05, 0.115, 0.115]], ['fFtL', 'fLoL', [0.05, 0.03, 0.125]],
  ['fUpR', 'spine3', [-0.05, 0.2, 0.13]], ['fLoR', 'fUpR', [-0.05, 0.115, 0.115]], ['fFtR', 'fLoR', [-0.05, 0.03, 0.125]],
  ['hUpL', 'pelvis', [0.055, 0.205, -0.17]], ['hLoL', 'hUpL', [0.055, 0.125, -0.115]], ['hFtL', 'hLoL', [0.055, 0.065, -0.19]],
  ['hUpR', 'pelvis', [-0.055, 0.205, -0.17]], ['hLoR', 'hUpR', [-0.055, 0.125, -0.115]], ['hFtR', 'hLoR', [-0.055, 0.065, -0.19]],
];
export const BONE_INDEX = Object.fromEntries(BONE_DEFS.map((b, i) => [b[0], i]));
export const ABS = Object.fromEntries(BONE_DEFS.map(b => [b[0], new THREE.Vector3(...b[2])]));
// toe tips (end of each foot bone) and tail tip, in bind space
export const TIPS = {
  fFtL: new THREE.Vector3(0.05, 0.006, 0.152), fFtR: new THREE.Vector3(-0.05, 0.006, 0.152),
  hFtL: new THREE.Vector3(0.055, 0.006, -0.158), hFtR: new THREE.Vector3(-0.055, 0.006, -0.158),
  tail4: new THREE.Vector3(0, 0.258, -0.675),
};
// eyes (C2-02): 1.3x the old radius, set lower and further forward so more of each eyeball shows
export const EYE = { r: 0.014, L: new THREE.Vector3(0.0275, 0.318, 0.2735), R: new THREE.Vector3(-0.0275, 0.318, 0.2735) };

/** Make a fresh skeleton (bones + Skeleton). Returns {bones, byName, skeleton}. */
export function makeSkeleton() {
  const bones = [], byName = {};
  for (const [name, parent, p] of BONE_DEFS) {
    const b = new THREE.Bone(); b.name = name;
    const pp = parent ? ABS[parent] : new THREE.Vector3();
    b.position.set(p[0] - pp.x, p[1] - pp.y, p[2] - pp.z);
    b.userData.rest = b.position.clone();
    if (parent) byName[parent].add(b);
    bones.push(b); byName[name] = b;
  }
  byName.root.updateMatrixWorld(true);
  return { bones, byName, skeleton: new THREE.Skeleton(bones) };
}

// ---- loft builder ---------------------------------------------------------------------------------------------
// Control ring: {c:[x,y,z], rx, rt (radius toward "up" side), rb (opposite), w:{bone:weight}, part, fur}
const cr = (a, b, c, d, t) => { // uniform Catmull-Rom on scalars
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
};

function lerpW(wa, wb, t) {
  const o = {};
  for (const k in wa) o[k] = (o[k] || 0) + wa[k] * (1 - t);
  for (const k in wb) o[k] = (o[k] || 0) + wb[k] * t;
  return o;
}

/** Builds one lofted tube. side: lateral reference vector. strandSign: +1 strand along path, -1 against.
 *  capStart/capEnd: pole points (arrays) or null. Pushes into the accumulator `acc`. */
function loft(acc, ctrl, { sub = 4, seg = 20, side = [1, 0, 0], strandSign = 1, capStart = null, capEnd = null, partOf }) {
  const n = ctrl.length, rings = [];
  const get = i => ctrl[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < sub || (i === n - 2 && k === sub); k++) {
      const t = k / sub, a = get(i - 1), b = get(i), c = get(i + 1), d = get(i + 2);
      const f = key => cr(a[key], b[key], c[key], d[key], t);
      rings.push({
        c: new THREE.Vector3(cr(a.c[0], b.c[0], c.c[0], d.c[0], t), cr(a.c[1], b.c[1], c.c[1], d.c[1], t), cr(a.c[2], b.c[2], c.c[2], d.c[2], t)),
        rx: f('rx'), rt: f('rt'), rb: f('rb'), fur: f('fur'), w: lerpW(b.w, c.w, t), part: t < 0.5 ? b.part : c.part,
        s: (i + t) / (n - 1),
      });
    }
  }
  const sideV = new THREE.Vector3(...side).normalize();
  const base = acc.pos.length / 3;
  const tan = new THREE.Vector3(), up = new THREE.Vector3(), sd = new THREE.Vector3(), p = new THREE.Vector3();
  const lastUp = new THREE.Vector3();
  rings.forEach((r, ri) => {
    const prev = rings[Math.max(0, ri - 1)].c, next = rings[Math.min(rings.length - 1, ri + 1)].c;
    tan.subVectors(next, prev).normalize();
    sd.copy(sideV).addScaledVector(tan, -sideV.dot(tan)).normalize();
    up.crossVectors(tan, sd).normalize();
    // The first ring picks the upward side; later rings keep turning the same way. Re-picking per ring flipped
    // the frame where a leg path zigzags (hind knee and hock), so a strip joined each vertex to the opposite side
    // of the next ring: the twisted band read as a hard crease and a box-like paw (C2-05).
    if (ri === 0 ? (up.y < -0.2 || (Math.abs(up.y) <= 0.2 && up.z < 0)) : up.dot(lastUp) < 0) up.negate();
    lastUp.copy(up);
    for (let j = 0; j < seg; j++) {
      const th = (j / seg) * Math.PI * 2, sn = Math.sin(th), cs = Math.cos(th);
      p.copy(r.c).addScaledVector(sd, cs * r.rx).addScaledVector(up, sn * (sn > 0 ? r.rt : r.rb));
      acc.push(p, r.w, r.part, r.s, sn, cs, tan.clone().multiplyScalar(strandSign), r.fur);
    }
  });
  // Wind every face outward. Whether the ring runs clockwise depends on the frame flip above, and the trunk came
  // out inside-out (C1-02: its far inner wall was drawn, in the shadow of its near wall, so coats read dark).
  const P = i => new THREE.Vector3(acc.pos[i * 3], acc.pos[i * 3 + 1], acc.pos[i * 3 + 2]);
  const outward = (i0, i1, i2, from) => P(i1).sub(P(i0)).cross(P(i2).sub(P(i0))).dot(P(i0).sub(from)) >= 0;
  for (let ri = 0; ri < rings.length - 1; ri++) {
    for (let j = 0; j < seg; j++) {
      const a = base + ri * seg + j, b = base + ri * seg + (j + 1) % seg, c = a + seg, d = b + seg;
      if (outward(a, c, b, rings[ri].c)) acc.idx.push(a, c, b, b, c, d); else acc.idx.push(a, b, c, b, d, c);
    }
  }
  const cap = (pole, ri) => {
    const r = rings[ri], pi = acc.pos.length / 3;
    tan.subVectors(new THREE.Vector3(...pole), r.c).normalize();
    acc.push(new THREE.Vector3(...pole), r.w, r.part, ri === 0 ? 0 : 1, 0, 0, tan.clone().multiplyScalar(strandSign), r.fur);
    for (let j = 0; j < seg; j++) {
      const a = base + ri * seg + j, b = base + ri * seg + (j + 1) % seg;
      if (outward(pi, a, b, rings[ri === 0 ? 1 : ri - 1].c)) acc.idx.push(pi, a, b); else acc.idx.push(pi, b, a);
    }
  };
  if (capStart) cap(capStart, 0);
  if (capEnd) cap(capEnd, rings.length - 1);
  void partOf;
}

function makeAcc() {
  const acc = { pos: [], skinI: [], skinW: [], surf: [], strand: [], fur: [], idx: [] };
  acc.push = (p, w, part, s, sn, cs, strand, fur) => {
    acc.pos.push(p.x, p.y, p.z);
    const e = Object.entries(w).filter(x => x[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const tot = e.reduce((t, x) => t + x[1], 0) || 1;
    for (let i = 0; i < 4; i++) { acc.skinI.push(e[i] ? BONE_INDEX[e[i][0]] : 0); acc.skinW.push(e[i] ? e[i][1] / tot : 0); }
    acc.surf.push(part, s, sn, cs); acc.strand.push(strand.x, strand.y, strand.z); acc.fur.push(fur);
  };
  return acc;
}

const R = (c, rx, rt, rb, w, part = 0, fur = 1) => ({ c, rx, rt, rb: rb ?? rt, w, part, fur });
// parts: 0 trunk, 1 front leg, 2 hind leg, 3 tail, 4 head, 5 ear

function trunkCtrl() {
  // Side profile (C1-01): the back rises gently to the hips, the waist tucks up, and the chest is deep and round.
  return [
    R([0, 0.236, -0.25], 0.024, 0.022, 0.024, { pelvis: 1 }),
    R([0, 0.238, -0.237], 0.054, 0.052, 0.056, { pelvis: 1 }),
    R([0, 0.238, -0.207], 0.073, 0.064, 0.074, { pelvis: 1 }),
    R([0, 0.237, -0.166], 0.077, 0.066, 0.078, { pelvis: 1 }),
    R([0, 0.234, -0.11], 0.068, 0.06, 0.072, { pelvis: 0.6, spine1: 0.4 }),
    R([0, 0.232, -0.042], 0.063, 0.056, 0.066, { spine1: 0.5, spine2: 0.5 }),
    R([0, 0.23, 0.032], 0.071, 0.059, 0.094, { spine2: 0.7, spine3: 0.3 }),
    R([0, 0.232, 0.093], 0.076, 0.062, 0.106, { spine3: 1 }),
    R([0, 0.245, 0.14], 0.066, 0.061, 0.09, { spine3: 0.6, neck: 0.4 }),
    R([0, 0.267, 0.176], 0.043, 0.048, 0.058, { neck: 0.85, spine3: 0.15 }, 0, 1),
    // head (C2-02): cheeks clearly wider than the neck, a blunt furred muzzle with whisker pads, no bald cone tip
    R([0, 0.3, 0.2], 0.058, 0.046, 0.046, { neck: 0.35, head: 0.65 }, 4, 0.8),
    R([0, 0.316, 0.222], 0.074, 0.05, 0.047, { head: 1 }, 4, 0.65),
    R([0, 0.315, 0.245], 0.071, 0.047, 0.044, { head: 1 }, 4, 0.55),
    R([0, 0.306, 0.266], 0.054, 0.039, 0.042, { head: 1 }, 4, 0.5),
    R([0, 0.299, 0.281], 0.042, 0.03, 0.033, { head: 1 }, 4, 0.45),
    R([0, 0.297, 0.292], 0.032, 0.022, 0.026, { head: 1 }, 4, 0.38),
    R([0, 0.297, 0.299], 0.019, 0.013, 0.016, { head: 1 }, 4, 0.3),
  ];
}
function frontLegCtrl(sx) {
  const x = 0.05 * sx, L = sx > 0 ? 'L' : 'R';
  return [
    R([0.036 * sx, 0.218, 0.118], 0.03, 0.04, 0.042, { spine3: 1 }, 1, 0.9),
    R([0.043 * sx, 0.186, 0.127], 0.03, 0.038, 0.034, { spine3: 0.4, ['fUp' + L]: 0.6 }, 1, 0.9),
    R([x, 0.14, 0.12], 0.023, 0.025, 0.025, { ['fUp' + L]: 0.55, ['fLo' + L]: 0.45 }, 1, 0.75),
    R([x, 0.085, 0.117], 0.017, 0.018, 0.018, { ['fLo' + L]: 1 }, 1, 0.65),
    R([x, 0.04, 0.122], 0.0135, 0.015, 0.014, { ['fLo' + L]: 0.5, ['fFt' + L]: 0.5 }, 1, 0.55),
    // paw (C2-05): a rounded oval, wider than the wrist and flattened at the sole, swelling in over three rings
    R([x, 0.025, 0.129], 0.0165, 0.019, 0.015, { ['fFt' + L]: 1 }, 1, 0.5),
    R([x, 0.013, 0.136], 0.02, 0.025, 0.018, { ['fFt' + L]: 1 }, 1, 0.42),
    R([x, 0.005, 0.141], 0.018, 0.022, 0.016, { ['fFt' + L]: 1 }, 1, 0.35),
  ];
}
function hindLegCtrl(sx) {
  const x = 0.055 * sx, L = sx > 0 ? 'L' : 'R';
  return [
    R([0.042 * sx, 0.226, -0.17], 0.038, 0.06, 0.058, { pelvis: 1 }, 2, 0.95),
    R([0.049 * sx, 0.19, -0.152], 0.036, 0.062, 0.052, { pelvis: 0.4, ['hUp' + L]: 0.6 }, 2, 0.95),
    // knee and hock (C2-05): the thigh tapers over an extra ring with spread weights, so the bent knee shows no crease
    R([x, 0.145, -0.13], 0.029, 0.037, 0.031, { ['hUp' + L]: 0.65, ['hLo' + L]: 0.35 }, 2, 0.8),
    R([x, 0.122, -0.141], 0.024, 0.029, 0.026, { ['hUp' + L]: 0.35, ['hLo' + L]: 0.65 }, 2, 0.75),
    R([x, 0.1, -0.155], 0.019, 0.021, 0.021, { ['hUp' + L]: 0.1, ['hLo' + L]: 0.9 }, 2, 0.7),
    R([x, 0.068, -0.183], 0.0135, 0.015, 0.016, { ['hLo' + L]: 0.5, ['hFt' + L]: 0.5 }, 2, 0.55),
    // paw: same rounded oval as the forepaw
    R([x, 0.026, -0.172], 0.0145, 0.017, 0.014, { ['hFt' + L]: 1 }, 2, 0.45),
    R([x, 0.011, -0.165], 0.019, 0.024, 0.017, { ['hFt' + L]: 1 }, 2, 0.4),
    R([x, 0.004, -0.161], 0.017, 0.021, 0.015, { ['hFt' + L]: 1 }, 2, 0.35),
  ];
}
function tailCtrl() {
  const B = ['tail0', 'tail1', 'tail2', 'tail3', 'tail4'], z0 = -0.2, out = [];
  const pts = [-0.2, -0.24, -0.29, -0.34, -0.39, -0.44, -0.49, -0.54, -0.59, -0.635, -0.665];
  for (const z of pts) {
    const bi = Math.max(0, Math.min(4, (-0.225 - z) / 0.09)), i0 = Math.floor(bi), t = bi - i0;
    const w = z > -0.225 ? { pelvis: 0.5, tail0: 0.5 } : lerpW({ [B[i0]]: 1 }, { [B[Math.min(4, i0 + 1)]]: 1 }, t);
    const r = 0.022 - (z0 - z) * 0.017;
    out.push(R([0, 0.258, z], r, r, r, w, 3, 0.95));
  }
  return out;
}
function earCtrl(sx) {
  const L = sx > 0 ? 'earL' : 'earR';
  return [
    R([0.026 * sx, 0.326, 0.222], 0.02, 0.008, 0.014, { head: 1 }, 5, 0.3),
    R([0.031 * sx, 0.345, 0.222], 0.019, 0.005, 0.011, { head: 0.3, [L]: 0.7 }, 5, 0.25),
    R([0.036 * sx, 0.362, 0.22], 0.012, 0.004, 0.008, { [L]: 1 }, 5, 0.25),
    R([0.04 * sx, 0.377, 0.218], 0.005, 0.0025, 0.004, { [L]: 1 }, 5, 0.3),
  ];
}

function finish(acc) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(acc.skinI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(acc.skinW, 4));
  g.setAttribute('aSurf', new THREE.Float32BufferAttribute(acc.surf, 4));
  g.setAttribute('aStrand', new THREE.Float32BufferAttribute(acc.strand, 3));
  g.setAttribute('aFur', new THREE.Float32BufferAttribute(acc.fur, 1));
  g.setIndex(acc.idx);
  g.computeVertexNormals();
  return g;
}

/** Post-process: jaw weights on the lower muzzle, no fur around the eyes and nose, strands tangent to the surface. */
function shapeDetails(g) {
  const pos = g.attributes.position, nrm = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const fur = g.attributes.aFur, st = g.attributes.aStrand, surf = g.attributes.aSurf;
  const p = new THREE.Vector3(), n = new THREE.Vector3(), s = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i); n.fromBufferAttribute(nrm, i); s.fromBufferAttribute(st, i);
    const part = surf.getX(i);
    if (part === 4 && p.z > 0.245 && p.y < 0.298) {           // lower muzzle and chin follow the jaw
      const w = Math.min(1, (0.298 - p.y) / 0.008) * Math.min(1, (p.z - 0.245) / 0.015);
      si.setXYZW(i, BONE_INDEX.jaw, BONE_INDEX.head, 0, 0); sw.setXYZW(i, w, 1 - w, 0, 0);
    }
    const de = Math.min(p.distanceTo(EYE.L), p.distanceTo(EYE.R));
    let f = fur.getX(i) * THREE.MathUtils.smoothstep(de, EYE.r * 1.05, EYE.r * 2.2);
    // nose leather: bare only on the small patch coat.js paints, so lips and chin keep their fur
    if (part === 4 && p.z > 0.286 && p.y > 0.289 && p.y < 0.303 && Math.abs(p.x) < (p.y - 0.288) * 0.9 + 0.002) f *= 0.15;
    if (part === 5) { const back = n.z < 0 ? 1 : 0.35; f *= back; } // inner ear nearly bare
    fur.setX(i, f);
    if (part === 0 || part === 3) s.y -= 0.3;                  // hair flows down the flanks too
    s.addScaledVector(n, -s.dot(n));                          // strand in the tangent plane
    if (s.lengthSq() < 1e-8) s.set(0, -1, 0);
    s.normalize(); st.setXYZ(i, s.x, s.y, s.z);
  }
}

let shared = null;
/** Builds (once) and returns {base, shells16, shells6} geometries shared by all cats. */
export function sharedGeometry() {
  if (shared) return shared;
  const acc = makeAcc();
  loft(acc, trunkCtrl(), { sub: 4, seg: 26, strandSign: -1, capStart: [0, 0.236, -0.252], capEnd: [0, 0.297, 0.302] });
  for (const sx of [1, -1]) {
    // legs are closed at the top (inside the trunk) so a swung leg never shows an open tube end on the flank
    loft(acc, frontLegCtrl(sx), { sub: 3, seg: 14, capStart: [0.03 * sx, 0.238, 0.116], capEnd: [0.05 * sx, 0.0, 0.144] });
    loft(acc, hindLegCtrl(sx), { sub: 3, seg: 14, capStart: [0.034 * sx, 0.248, -0.172], capEnd: [0.055 * sx, 0.0, -0.161] });
    loft(acc, earCtrl(sx), { sub: 2, seg: 8, capEnd: [0.041 * sx, 0.384, 0.217] });
  }
  loft(acc, tailCtrl(), { sub: 3, seg: 11, capEnd: [0, 0.258, -0.68] });
  const base = finish(acc);
  shapeDetails(base);
  shared = { base, shells16: shellGeometry(base, 16), shells6: shellGeometry(base, 6) };
  return shared;
}

/** N copies of the base, each with aShell = (i+1)/N, concatenated inner to outer (one draw call). */
function shellGeometry(base, N) {
  const g = new THREE.BufferGeometry(), cnt = base.attributes.position.count, idx = base.index.array;
  for (const [name, a] of Object.entries(base.attributes)) {
    const arr = new a.array.constructor(a.array.length * N);
    for (let k = 0; k < N; k++) arr.set(a.array, k * a.array.length);
    g.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
  }
  const sh = new Float32Array(cnt * N), ix = new Uint32Array(idx.length * N);
  for (let k = 0; k < N; k++) {
    sh.fill((k + 1) / N, k * cnt, (k + 1) * cnt);
    for (let i = 0; i < idx.length; i++) ix[k * idx.length + i] = idx[i] + k * cnt;
  }
  g.setAttribute('aShell', new THREE.BufferAttribute(sh, 1));
  g.setIndex(new THREE.BufferAttribute(ix, 1));
  return g;
}

/** Both eyes as one geometry; attribute aEye = (local x, local y, local z, side) normalised to the eye radius.
 *  Each eye gazes forward and slightly outward. Positions are in head-bone space (bind minus head position). */
export function eyeGeometry() {
  const parts = [];
  for (const [side, c] of [[1, EYE.L], [-1, EYE.R]]) {
    const g = new THREE.SphereGeometry(EYE.r, 20, 14);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, 0.42 * side, 0));
    const p = g.attributes.position, eye = new Float32Array(p.count * 4), v = new THREE.Vector3();
    // sphere's pole axis is y; our gaze axis is +z: local coords measured before rotation
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).divideScalar(EYE.r);
      eye.set([v.x * side, v.y, v.z, side], i * 4);
    }
    g.setAttribute('aEye', new THREE.BufferAttribute(eye, 4));
    g.applyQuaternion(q);
    g.translate(c.x - ABS.head.x, c.y - ABS.head.y, c.z - ABS.head.z);
    parts.push(g);
  }
  return mergeSimple(parts);
}

function mergeSimple(gs) {
  const out = new THREE.BufferGeometry(), names = Object.keys(gs[0].attributes);
  for (const n of names) {
    const len = gs.reduce((t, g) => t + g.attributes[n].array.length, 0), arr = new Float32Array(len);
    let o = 0; for (const g of gs) { arr.set(g.attributes[n].array, o); o += g.attributes[n].array.length; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, gs[0].attributes[n].itemSize));
  }
  const idx = []; let off = 0;
  for (const g of gs) { for (const i of g.index.array) idx.push(i + off); off += g.attributes.position.count; }
  out.setIndex(idx);
  return out;
}
