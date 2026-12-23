// src/world/models.js -- OWNER D2. Procedural geometry: trees (3 species x 2 LODs), bushes, rocks, logs, stumps, reeds.
// Every model is built once per page from a seeded Rng, then drawn as InstancedMesh (instances.js).
import * as THREE from 'three';
import { Rng, hashString } from '../core/rng.js';
import { makeSimplex } from './noise.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Accumulates indexed triangles with position, normal, uv and colour. */
class Builder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  vert(p, n, u, v, col = [1, 1, 1]) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(u, v); this.c.push(...col); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
  /** Tube along points with radii; uv u wraps `uRep` times, v runs `vScale` per metre. */
  tube(pts, radii, radial, { uRep = 1, vScale = 0.5, col = [1, 1, 1], cap = false } = {}) {
    const rings = [];
    let len = 0;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], t = (k + 1 < pts.length ? pts[k + 1].clone().sub(p) : p.clone().sub(pts[k - 1])).normalize();
      if (k > 0) len += p.distanceTo(pts[k - 1]);
      const ref = Math.abs(t.y) < 0.95 ? V(0, 1, 0) : V(1, 0, 0);
      const a = new THREE.Vector3().crossVectors(t, ref).normalize(), b = new THREE.Vector3().crossVectors(t, a).normalize();
      const ring = [];
      for (let r = 0; r <= radial; r++) {
        const ang = (r / radial) * Math.PI * 2, n = a.clone().multiplyScalar(Math.cos(ang)).addScaledVector(b, Math.sin(ang));
        ring.push(this.vert(p.clone().addScaledVector(n, radii[k]), n, (r / radial) * uRep, len * vScale, col));
      }
      rings.push(ring);
    }
    for (let k = 0; k + 1 < rings.length; k++) for (let r = 0; r < radial; r++) {
      const a = rings[k][r], b = rings[k][r + 1], c = rings[k + 1][r], d = rings[k + 1][r + 1];
      this.tri(a, c, b); this.tri(b, c, d);
    }
    if (cap) {
      const e = pts[pts.length - 1], t = e.clone().sub(pts[pts.length - 2]).normalize();
      const ci = this.vert(e, t, 0.5, len * vScale, cap);
      const ring = rings[rings.length - 1];
      for (let r = 0; r < radial; r++) {
        const q = new THREE.Vector3().fromArray(this.p, ring[r] * 3), q2 = new THREE.Vector3().fromArray(this.p, ring[r + 1] * 3);
        this.tri(ci, this.vert(q, t, 0, 0, cap), this.vert(q2, t, 0, 0, cap));
      }
    }
  }
  /** One leaf card: quad of size s at p, facing roughly `face`, lit with normal `nrm`. */
  card(p, s, face, nrm, rng, shade = 1, stretch = 1) {
    const f = face.clone().normalize();
    const ref = Math.abs(f.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0);
    let a = new THREE.Vector3().crossVectors(f, ref).normalize(), b = new THREE.Vector3().crossVectors(f, a).normalize();
    const rot = rng.next() * Math.PI * 2, ca = Math.cos(rot), sa = Math.sin(rot);
    [a, b] = [a.clone().multiplyScalar(ca).addScaledVector(b, sa), b.clone().multiplyScalar(ca).addScaledVector(a, -sa)];
    a.multiplyScalar(s * 0.5); b.multiplyScalar(s * 0.5 * stretch);
    const col = [shade, shade, shade];
    const v0 = this.vert(p.clone().sub(a).sub(b), nrm, 0, 0, col), v1 = this.vert(p.clone().add(a).sub(b), nrm, 1, 0, col);
    const v2 = this.vert(p.clone().add(a).add(b), nrm, 1, 1, col), v3 = this.vert(p.clone().sub(a).add(b), nrm, 0, 1, col);
    this.tri(v0, v1, v2); this.tri(v0, v2, v3);
  }
}

/** Cards scattered through a crown blob centred at c with radius r; normals point out of `crownC`. */
function blob(B, rng, c, r, n, size, crownC, crownR, { droop = 0, flat = 0 } = {}) {
  for (let k = 0; k < n; k++) {
    const d = V(rng.normal(), rng.normal() * (1 - flat * 0.6), rng.normal()).normalize();
    const p = c.clone().addScaledVector(d, r * Math.cbrt(rng.range(0.15, 1)));
    p.y -= droop * rng.next();
    const out = p.clone().sub(crownC); const depth = Math.min(1, out.length() / crownR);
    const nrm = out.normalize().lerp(V(0, 1, 0), 0.3).normalize();
    const face = nrm.clone().lerp(V(rng.normal(), rng.normal(), rng.normal()).normalize(), 0.55);
    const shade = 0.7 + 0.4 * depth * (0.8 + 0.2 * Math.min(1, (p.y - crownC.y + crownR) / (2 * crownR)));
    B.card(p, size * rng.range(0.8, 1.25), face, nrm, rng, shade);
  }
}

function curve(start, dir, len, segs, rng, up = 0, wob = 0.15) {
  const pts = [start.clone()]; const d = dir.clone().normalize(); const p = start.clone();
  for (let k = 1; k <= segs; k++) {
    d.y += up / segs; d.x += rng.range(-wob, wob); d.z += rng.range(-wob, wob); d.normalize();
    p.addScaledVector(d, len / segs); pts.push(p.clone());
  }
  return pts;
}
const taper = (n, r0, r1) => Array.from({ length: n }, (_, k) => r0 + (r1 - r0) * (k / (n - 1)));

// ---------------- trees ----------------
const SPECIES = {
  oak: { height: 9.5, trunkR: 0.36, lowBranch: 2.0 },
  birch: { height: 11, trunkR: 0.16, lowBranch: 2.15 },
  pine: { height: 14, trunkR: 0.3, lowBranch: 2.5 },
};
export const TREE_INFO = SPECIES;

/** Returns {near:{bark, leaves}, far:{bark, leaves}, info:{height, trunkR, branches:[{a:[x,y,z], b:[x,y,z]}]}}. */
export function buildTree(species) {
  const rng = new Rng(hashString('tree|' + species));
  const S = SPECIES[species];
  const NB = new Builder(), NL = new Builder(), FB = new Builder(), FL = new Builder();
  const branches = [];               // climbable low branches, model space
  const crowns = [];                 // [centre, radius] used for far LOD
  if (species === 'oak') {
    const top = V(0.15, 3.3, -0.1);
    const tr = [V(0, -0.3, 0), V(0, 0.3, 0), V(0.05, 1.4, 0), V(0.1, 2.4, -0.05), top];
    NB.tube(tr, [0.6, 0.5, 0.38, 0.33, 0.27], 10, { uRep: 3, vScale: 0.45 });
    FB.tube([tr[0], top], [0.45, 0.25], 5, { uRep: 2, vScale: 0.45 });
    const crownC = V(0, 6.1, 0), crownR = 3.8;
    const specs = [[2.0, 0, 3.4, 0.05, 0.16], [2.6, 2.3, 3.0, 0.5, 0.14], [3.0, 4.1, 2.9, 0.7, 0.13], [3.2, 1.2, 2.6, 1.1, 0.13], [3.25, 5.3, 2.5, 1.0, 0.12], [3.3, 3.2, 2.4, 1.6, 0.12]];
    for (const [h, ang, len, up, r] of specs) {
      const st = V(0.04 * h, h, 0), dir = V(Math.cos(ang), 0.25 + up * 0.35, Math.sin(ang));
      const pts = curve(st, dir, len, 4, rng, up * 0.4, 0.12);
      NB.tube(pts, taper(pts.length, r, r * 0.35), 6, { uRep: 1, vScale: 0.6 });
      if (h === 2.0) branches.push({ a: pts[0].toArray(), b: pts[3].toArray() });
      const end = pts[pts.length - 1];
      for (let s = 0; s < 2; s++) {
        const sp = curve(end, V(dir.x + rng.range(-0.8, 0.8), 0.6 + rng.next() * 0.6, dir.z + rng.range(-0.8, 0.8)), 1.6, 2, rng, 0.2, 0.2);
        NB.tube(sp, taper(sp.length, r * 0.35, 0.03), 4, { vScale: 0.6 });
        crowns.push([sp[sp.length - 1].clone(), rng.range(1.5, 2.0)]);
      }
      crowns.push([end.clone().add(V(0, 0.4, 0)), rng.range(1.7, 2.2)]);
    }
    crowns.push([V(0.2, 7.6, 0), 2.3], [V(-0.6, 8.3, 0.4), 1.7]);
    for (const [c, r] of crowns) blob(NL, rng, c, r, 15, 1.35, crownC, crownR);
    for (let k = 0; k < crowns.length; k += 2) blob(FL, rng, crowns[k][0], crowns[k][1] * 1.1, 3, 2.9, crownC, crownR);
  } else if (species === 'birch') {
    const tr = []; for (let k = 0; k <= 8; k++) tr.push(V(0.05 * Math.sin(k * 0.9), k * 11 / 8 - (k === 0 ? 0.3 : 0), 0.05 * Math.cos(k * 1.3)));
    NB.tube(tr, tr.map((_, k) => k === 0 ? 0.24 : 0.17 * (1 - k / 9) + 0.02), 8, { uRep: 1, vScale: 0.35 });
    FB.tube([tr[0], tr[8]], [0.17, 0.03], 5, { uRep: 1, vScale: 0.35 });
    const crownC = V(0, 7.2, 0), crownR = 3.6;
    for (let h = 2.15, k = 0; h < 10.4; h += rng.range(0.55, 0.9), k++) {
      const ang = k * 2.4 + rng.range(-0.3, 0.3), len = (h < 3 ? 1.6 : 1.2 + 1.4 * Math.sin((h - 2) / 8.6 * Math.PI)) * rng.range(0.8, 1.1);
      const st = V(0, h, 0), dir = V(Math.cos(ang), 0.75 - (h < 3 ? 0.55 : 0), Math.sin(ang));
      const pts = curve(st, dir, len, 3, rng, -0.3, 0.1);
      NB.tube(pts, taper(pts.length, 0.06, 0.015), 4, { vScale: 0.6 });
      if (branches.length === 0) branches.push({ a: pts[0].toArray(), b: pts[2].toArray() });
      if (h > 3.4) crowns.push([pts[pts.length - 1].clone().add(V(0, -0.2, 0)), rng.range(0.9, 1.3)]);
    }
    crowns.push([V(0, 10.6, 0), 1.0]);
    for (const [c, r] of crowns) blob(NL, rng, c, r, 9, 0.95, crownC, crownR, { droop: 0.4 });
    for (let k = 0; k < crowns.length; k += 2) blob(FL, rng, crowns[k][0], crowns[k][1] * 1.3, 3, 2.1, crownC, crownR);
  } else {
    const tr = []; for (let k = 0; k <= 7; k++) tr.push(V(0, k * 14 / 7 - (k === 0 ? 0.3 : 0), 0));
    NB.tube(tr, tr.map((_, k) => k === 0 ? 0.42 : 0.3 * (1 - k / 7.5) + 0.02), 9, { uRep: 2, vScale: 0.4 });
    FB.tube([tr[0], tr[7]], [0.32, 0.03], 5, { uRep: 2, vScale: 0.4 });
    // a dead low stub branch to climb onto
    const stub = curve(V(0, 2.5, 0), V(1, 0.1, 0.2), 1.1, 2, rng, -0.05, 0.05);
    NB.tube(stub, [0.08, 0.06, 0.03], 5, { vScale: 0.6 });
    branches.push({ a: stub[0].toArray(), b: stub[2].toArray() });
    const crownC = V(0, 8.5, 0), crownR = 5;
    for (let h = 3.6, w = 0; h < 13.6; h += 0.85, w++) {
      const f = (h - 3.6) / 10, len = 3.0 * (1 - f) + 0.5;
      for (let b = 0; b < 5; b++) {
        const ang = b * 1.2566 + w * 0.7 + rng.range(-0.2, 0.2), dir = V(Math.cos(ang), 0.05, Math.sin(ang));
        const pts = curve(V(0, h, 0), dir, len, 3, rng, -0.35, 0.06);
        if (f < 0.75) NB.tube(pts, taper(pts.length, 0.05 * (1 - f) + 0.015, 0.01), 3, { vScale: 0.6 });
        for (let k = 1; k < pts.length; k++) {
          for (let q = 0; q < 2; q++) {
            const p = pts[k].clone().add(V(rng.range(-0.25, 0.25), rng.range(-0.15, 0.1), rng.range(-0.25, 0.25)));
            const nrm = V(dir.x * 0.6, 0.8, dir.z * 0.6).normalize();
            NL.card(p, 1.25 * (1 - f * 0.4), V(rng.range(-0.3, 0.3), 1, rng.range(-0.3, 0.3)), nrm, rng, 0.75 + 0.35 * (k / pts.length) * (0.8 + 0.2 * f), 1.3);
          }
        }
      }
    }
    // far LOD: stacked cone of downward-facing cards
    for (let h = 4, k = 0; h < 13.5; h += 1.6, k++) {
      const r = 3.2 * (1 - (h - 4) / 10.5) + 0.5;
      for (let b = 0; b < 4; b++) {
        const ang = b * 1.57 + k * 0.6, nrm = V(Math.cos(ang), 0.7, Math.sin(ang)).normalize();
        FL.card(V(Math.cos(ang) * r * 0.55, h, Math.sin(ang) * r * 0.55), r * 1.5, V(Math.cos(ang) * 0.6, 0.3, Math.sin(ang) * 0.6), nrm, rng, 0.75, 1.2);
      }
    }
  }
  return {
    near: { bark: NB.geometry(), leaves: NL.geometry() },
    far: { bark: FB.geometry(), leaves: FL.geometry() },
    info: { height: S.height, trunkR: S.trunkR, branches },
  };
}

// ---------------- undergrowth, rocks, logs, stumps, reeds ----------------
export function buildBush() {
  const rng = new Rng(hashString('bush')), B = new Builder();
  const C = V(0, 0.55, 0);
  for (let k = 0; k < 4; k++) {
    const c = V(rng.range(-0.45, 0.45), rng.range(0.35, 0.7), rng.range(-0.45, 0.45));
    blob(B, rng, c, rng.range(0.45, 0.65), 13, 0.75, C, 0.9, { flat: 0.3 });
  }
  return B.geometry();
}

/** Rounded (smooth), crag (smooth granite outcrop stone) or angular (faceted, small) rock, unit size, base at y=0 sunk 0.25 below. */
export function buildRock(kind) {
  const sx = makeSimplex(hashString('rock|' + kind));
  let g = new THREE.IcosahedronGeometry(1, kind === 'round' ? 3 : kind === 'crag' ? 2 : 1);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const d = v.clone().normalize();
    const amp = kind === 'round' ? 0.18 : kind === 'crag' ? 0.26 : 0.32;
    let n = sx(d.x * 1.3 + d.y * 0.7, d.z * 1.3 - d.y * 0.5) * amp + sx(d.x * 3.1 + 5, d.z * 3.1 + d.y * 2) * amp * 0.35;
    if (kind === 'crag') n += sx(d.x * 7.3 - 2, d.z * 7.3 + d.y * 5) * 0.05 - Math.abs(sx(d.y * 4 + 3, d.x * 2 + d.z * 2)) * 0.08;  // granite: fine lumps, worn joints
    v.copy(d).multiplyScalar(1 + n);
    v.y = v.y * (kind === 'round' ? 0.62 : 0.8) + 0.35;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  if (kind !== 'angular') g = mergeVertices(g);        // smooth (round, crag); the small angular rock keeps its facets
  g.computeVertexNormals();
  const q = g.attributes.position, uv = new Float32Array(q.count * 2);
  for (let i = 0; i < q.count; i++) { uv[i * 2] = q.getX(i) * 0.5 + q.getZ(i) * 0.2; uv[i * 2 + 1] = q.getY(i) * 0.5; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

/** Fallen log along +x, length 1 and radius 1 (instances scale x by length and y/z by radius). */
export function buildLog() {
  const B = new Builder(), rng = new Rng(hashString('log'));
  const pts = []; for (let k = 0; k <= 6; k++) pts.push(V(-0.5 + k / 6, 0, 0));
  B.tube(pts, pts.map((_, k) => 1 - 0.08 * k / 6), 10, { uRep: 2, vScale: 1.2, cap: [1.7, 1.45, 1.1] });
  const back = [V(-0.5, 0, 0), V(-0.5001, 0, 0)];
  B.tube(back, [1, 0.999], 10, { cap: [1.7, 1.45, 1.1] });
  for (let s = 0; s < 3; s++) { const st = V(rng.range(-0.3, 0.3), 0.6, rng.range(-0.3, 0.3)); B.tube([st, st.clone().add(V(rng.range(-0.1, 0.1), 0.9, rng.range(-0.4, 0.4)))], [0.18, 0.06], 4, {}); }
  return B.geometry();
}

export function buildStump() {
  const B = new Builder();
  B.tube([V(0, -0.2, 0), V(0, 0.15, 0), V(0, 1, 0)], [1.35, 1.05, 0.92], 10, { uRep: 2, vScale: 1, cap: [1.7, 1.45, 1.1] });
  return B.geometry();
}

export function buildReeds() {
  const rng = new Rng(hashString('reeds')), B = new Builder();
  for (let k = 0; k < 18; k++) {
    const bx = rng.range(-0.35, 0.35), bz = rng.range(-0.35, 0.35), h = rng.range(1.0, 1.8), ang = rng.next() * 6.28;
    const lean = V(Math.cos(ang), 0, Math.sin(ang)).multiplyScalar(rng.range(0.1, 0.35)), side = V(-Math.sin(ang), 0, Math.cos(ang));
    const segs = 4, w0 = rng.range(0.025, 0.045);
    let prev = null;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, p = V(bx, h * t, bz).addScaledVector(lean, t * t * h), w = w0 * (1 - t * 0.9);
      const tint = 0.55 + 0.45 * t, col = [0.37 + 0.2 * tint, 0.4 + 0.15 * tint, 0.2 + 0.1 * tint];
      const n = V(Math.cos(ang), 0.3, Math.sin(ang)).normalize();
      const a = B.vert(p.clone().addScaledVector(side, -w), n, 0, t, col), b = B.vert(p.clone().addScaledVector(side, w), n, 1, t, col);
      if (prev) { B.tri(prev[0], prev[1], b); B.tri(prev[0], b, a); }
      prev = [a, b];
    }
  }
  for (let k = 0; k < 4; k++) {                        // cattails: stem + brown head
    const x = rng.range(-0.25, 0.25), z = rng.range(-0.25, 0.25), h = rng.range(1.4, 1.9);
    B.tube([V(x, 0, z), V(x + 0.05, h, z)], [0.012, 0.01], 3, { col: [0.45, 0.5, 0.25] });
    B.tube([V(x + 0.05, h, z), V(x + 0.05, h + 0.22, z)], [0.035, 0.03], 6, { col: [0.32, 0.2, 0.12] });
  }
  return B.geometry();
}
