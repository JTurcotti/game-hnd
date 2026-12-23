// src/settle/geom.js -- OWNER D3. Merged-geometry accumulator: every hamlet collects its pieces into one bucket per
// material, then each bucket becomes one BufferGeometry (one draw call per material per hamlet).
// Pieces carry per-vertex colour: a base tint, contact darkening near the ground, and moss on north faces and tops.
import * as THREE from 'three';
import { hash01 } from '../core/rng.js';

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Color(), _m3 = new THREE.Matrix3();
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1);

/** Matrix from position and yaw/pitch/roll (YXZ: yaw about +y, then pitch about local x, then roll about local z). */
export function mat(x, y, z, yaw = 0, pitch = 0, roll = 0) {
  _e.set(pitch, yaw, roll, 'YXZ'); _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q, _s);
}
/** Child matrix: parent * local. */
export const sub = (parent, x, y, z, yaw = 0, pitch = 0, roll = 0) => parent.clone().multiply(mat(x, y, z, yaw, pitch, roll));

/** Smooth value noise in 3D (for moss and colour variation), 0..1. */
export function vnoise(x, y, z, salt = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const h = (a, b, c) => hash01(xi + a, yi + b, zi + c, salt);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), v),
    l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), v), w);
}

const MOSS = new THREE.Color('#5d7a34'), LICHEN = new THREE.Color('#b8b08a'), DIRT = new THREE.Color('#3a3024');

export class Bucket {
  constructor(name) { this.name = name; this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  get vertexCount() { return this.p.length / 3; }
  /**
   * Shade and append one vertex. o: {color: THREE.Color (linear), ground (world y of the piece's ground),
   * ao (darkening strength near ground, default 0.45), moss (0..1 amount on north faces/tops), lichen (0..1)}.
   */
  vert(px, py, pz, nx, ny, nz, u, v, o, col = o.color) {
    this.p.push(px, py, pz); this.n.push(nx, ny, nz); this.uv.push(u, v);
    _c.copy(col);
    if (o.moss) {
      const north = Math.max(0, nz) * 0.7 + Math.max(0, ny) * 0.5 + (o.mossLow ? Math.max(0, 1 - (py - (o.ground ?? py)) / 0.5) * 0.4 : 0);
      const m = north * o.moss * THREE.MathUtils.smoothstep(vnoise(px * 1.3, py * 1.3, pz * 1.3, 77), 0.35, 0.75);
      _c.lerp(MOSS, Math.min(0.85, m));
    }
    if (o.lichen) {
      const l = o.lichen * THREE.MathUtils.smoothstep(vnoise(px * 2.7, py * 2.7, pz * 2.7, 91), 0.62, 0.8);
      _c.lerp(LICHEN, l);
    }
    if (o.ground !== undefined) {
      const hgt = py - o.ground, ao = o.ao ?? 0.45;
      if (hgt < 0.35) { const t = 1 - Math.max(0, hgt) / 0.35; _c.lerp(DIRT, t * t * ao * 0.6); _c.multiplyScalar(1 - t * ao * 0.5); }
    }
    if (o.shade) _c.multiplyScalar(o.shade);
    this.c.push(_c.r, _c.g, _c.b);
  }
  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.vertexCount > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// Box faces: normal axis, then the two in-face axes (u, v) as [axis, sign]. Corner order is CCW seen from outside.
const FACES = [
  [[1, 0, 0], [2, -1], [1, 1]], [[-1, 0, 0], [2, 1], [1, 1]],
  [[0, 1, 0], [0, 1], [2, -1]], [[0, -1, 0], [0, 1], [2, 1]],
  [[0, 0, 1], [0, 1], [1, 1]], [[0, 0, -1], [0, -1], [1, 1]],
];

/**
 * Add a box of size (w,h,d) centred at the origin of matrix m. UVs are in metres / o.tex (default 1) with a random
 * offset o.uvOff, so merged pieces never repeat the same texture patch. o.jitter moves the 8 corners (shared by
 * the 3 faces meeting there) by up to that many metres, seeded by o.seed. o.skip: face indices to omit.
 */
export function box(B, m, w, h, d, o) {
  const hs = [w / 2, h / 2, d / 2], tex = o.tex ?? 1, uo = o.uvOff ?? [0, 0], seed = o.seed ?? 0, j = o.jitter ?? 0;
  const corner = (sx, sy, sz) => {
    const k = (sx > 0 ? 1 : 0) + (sy > 0 ? 2 : 0) + (sz > 0 ? 4 : 0);
    return [sx * hs[0] + (j ? (hash01(seed, k, 1) - 0.5) * 2 * j : 0),
      sy * hs[1] + (j ? (hash01(seed, k, 2) - 0.5) * 2 * j : 0),
      sz * hs[2] + (j ? (hash01(seed, k, 3) - 0.5) * 2 * j : 0)];
  };
  _m3.setFromMatrix4(m);
  FACES.forEach((f, fi) => {
    if (o.skip?.includes(fi)) return;
    const [nrm, [ua, us], [va, vs]] = f;
    const na = nrm.findIndex(x => x !== 0), ns = nrm[na];
    const quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
      const s = [0, 0, 0]; s[na] = ns; s[ua] = a * us; s[va] = b * vs;
      return { c: corner(s[0], s[1], s[2]), u: a, v: b };
    });
    // flat normal from the (possibly jittered) quad diagonals
    const p = quad.map(q => q.c);
    const d1 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]], d2 = [p[3][0] - p[1][0], p[3][1] - p[1][1], p[3][2] - p[1][2]];
    _n.set(d1[1] * d2[2] - d1[2] * d2[1], d1[2] * d2[0] - d1[0] * d2[2], d1[0] * d2[1] - d1[1] * d2[0]).normalize();
    if (_n.x * nrm[0] + _n.y * nrm[1] + _n.z * nrm[2] < 0) _n.negate();
    _n.applyMatrix3(_m3).normalize();
    const nx = _n.x, ny = _n.y, nz = _n.z, base = B.vertexCount;
    for (const q of quad) {
      _v.set(q.c[0], q.c[1], q.c[2]).applyMatrix4(m);
      B.vert(_v.x, _v.y, _v.z, nx, ny, nz, (q.u * hs[ua]) / tex + uo[0], (q.v * hs[va]) / tex + uo[1], o, o.faceColor?.[fi] ?? o.color);
    }
    B.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
}

/**
 * Cylinder along local +y, centred, radius r (rTop optional), height h, seg sides, with caps. o.capColor tints cap
 * centres (log ends get a pale centre fading to a darker rim).
 */
export function cylinder(B, m, r, h, seg, o) {
  const rt = o.rTop ?? r, tex = o.tex ?? 1, uo = o.uvOff ?? [0, 0], ph = o.phase ?? 0;
  _m3.setFromMatrix4(m);
  const base = B.vertexCount, slope = (r - rt) / h;
  for (let k = 0; k <= seg; k++) {
    const a = ph + (k / seg) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
    _n.set(s, slope, c).normalize().applyMatrix3(_m3).normalize();
    const u = (k / seg) * Math.PI * 2 * r / tex + uo[0];
    for (const [rr, y, v] of [[r, -h / 2, 0], [rt, h / 2, h / tex]]) {
      _v.set(s * rr, y, c * rr).applyMatrix4(m);
      B.vert(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z, u, v + uo[1], o);
    }
  }
  for (let k = 0; k < seg; k++) { const a = base + k * 2; B.i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  if (o.caps === false) return;
  for (const [y, rr, sgn] of [[h / 2, rt, 1], [-h / 2, r, -1]]) {
    _n.set(0, sgn, 0).applyMatrix3(_m3).normalize();
    const nx = _n.x, ny = _n.y, nz = _n.z, cb = B.vertexCount;
    _v.set(0, y, 0).applyMatrix4(m);
    B.vert(_v.x, _v.y, _v.z, nx, ny, nz, 0.5 + uo[0], 0.5 + uo[1], o, o.capColor ?? o.color);
    for (let k = 0; k < seg; k++) {
      const a = ph + (k / seg) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
      _v.set(s * rr, y, c * rr).applyMatrix4(m);
      B.vert(_v.x, _v.y, _v.z, nx, ny, nz, 0.5 + s * rr / tex + uo[0], 0.5 + c * rr / tex + uo[1], o, o.rimColor ?? o.color);
    }
    for (let k = 0; k < seg; k++) {
      const a = cb + 1 + k, b = cb + 1 + ((k + 1) % seg);
      if (sgn > 0) B.i.push(cb, a, b); else B.i.push(cb, b, a);
    }
  }
}

/** A vertical quad (w x h) standing on the local origin, facing local +z; uv rect [u0,v0,u1,v1]. For plants. */
export function quad(B, m, w, h, rect, o) {
  _m3.setFromMatrix4(m);
  _n.set(0, 0.35, 1).normalize().applyMatrix3(_m3).normalize();   // tilted up: plants light like foliage
  const nx = _n.x, ny = _n.y, nz = _n.z, base = B.vertexCount;
  const lean = o.lean ?? 0;
  for (const [x, y, u, v] of [[-w / 2, 0, rect[0], rect[1]], [w / 2, 0, rect[2], rect[1]], [w / 2 + lean, h, rect[2], rect[3]], [-w / 2 + lean, h, rect[0], rect[3]]]) {
    _v.set(x, y, 0).applyMatrix4(m);
    B.vert(_v.x, _v.y, _v.z, nx, ny, nz, u, v, o, y === 0 ? (o.baseColor ?? o.color) : o.color);
  }
  B.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/**
 * A ribbon draped on the terrain along a polyline (paths), subdivided about every `step` m; y = heightAt + lift.
 * Width varies a little along its length (seeded), so paths look trodden rather than ruled.
 */
export function drape(B, pts, width, heightAt, o) {
  const step = o.step ?? 1, lift = o.lift ?? 0.025, tex = o.tex ?? 2;
  const samples = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / step));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) samples.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n });
  }
  let dist = 0;
  for (let k = 0; k < samples.length; k++) {
    const p = samples[k], q = samples[Math.min(k + 1, samples.length - 1)], r = samples[Math.max(k - 1, 0)];
    const dx = q.x - r.x, dz = q.z - r.z, L = Math.hypot(dx, dz) || 1, px = -dz / L, pz = dx / L;
    if (k) dist += Math.hypot(p.x - samples[k - 1].x, p.z - samples[k - 1].z);
    const wv = width * (0.8 + 0.4 * hash01(o.seed ?? 0, k, 5)) / 2;
    const ends = (k === 0 || k === samples.length - 1) ? 0.6 : 1;
    for (const s of [-1, 1]) {
      const x = p.x + px * wv * s * ends, z = p.z + pz * wv * s * ends;
      B.vert(x, heightAt(x, z) + lift, z, 0, 1, 0, (s * wv) / tex, dist / tex, o);
    }
    if (k) { const a = B.vertexCount - 4; B.i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
}

/** A disc patch draped on the terrain (yards, garden ground), rings x sectors, with a ragged rim. */
export function disc(B, cx, cz, r, heightAt, o) {
  const rings = o.rings ?? 4, sec = o.sectors ?? 20, lift = o.lift ?? 0.02, tex = o.tex ?? 2, base = B.vertexCount;
  B.vert(cx, heightAt(cx, cz) + lift, cz, 0, 1, 0, cx / tex, cz / tex, o);
  // o.rim (a colour): the outer rings blend into it, so a yard fades into the grass instead of ending on a hard polygon
  const mid = o.rim ? o.color.clone().lerp(o.rim, 0.45) : null, ph = hash01(o.seed ?? 0, 3, 7) * 6.283;
  for (let ri = 1; ri <= rings; ri++) for (let k = 0; k < sec; k++) {
    const a = (k / sec) * Math.PI * 2, wob = 0.5 + 0.25 * Math.sin(a * 3 + ph) + 0.25 * Math.sin(a * 5 - ph * 2);
    const rr = r * (ri / rings) * (ri === rings ? 0.8 + 0.2 * wob + 0.15 * hash01(o.seed ?? 0, k, 9) : ri === rings - 1 && o.rim ? 0.9 + 0.12 * wob : 1);
    const x = cx + Math.sin(a) * rr, z = cz + Math.cos(a) * rr;
    B.vert(x, heightAt(x, z) + lift, z, 0, 1, 0, x / tex, z / tex, o, o.rim && ri === rings ? o.rim : o.rim && ri === rings - 1 ? mid : o.color);
  }
  for (let k = 0; k < sec; k++) B.i.push(base, base + 1 + k, base + 1 + ((k + 1) % sec));
  for (let ri = 1; ri < rings; ri++) for (let k = 0; k < sec; k++) {
    const a = base + 1 + (ri - 1) * sec, b = a + sec, k1 = (k + 1) % sec;
    B.i.push(a + k, b + k, b + k1, a + k, b + k1, a + k1);
  }
}
