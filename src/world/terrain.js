// src/world/terrain.js -- OWNER D2. Chunk terrain meshes: a height grid per LOD with skirts (no cracks between
// LODs), normals from the pure height function (continuous across chunks), and vertex colours per biome, rock,
// banks and stream beds. buildTerrain is a generator that yields between rows so streaming stays within budget.
import * as THREE from 'three';
import { WORLD } from '../core/types.js';
import { smoothstep } from './noise.js';

const CH = WORLD.CHUNK_SIZE;
export const LOD_RES = [64, 32, 16];          // quads per side: 1 m, 2 m, 4 m
const lin = h => new THREE.Color(h);
const PAL = {
  meadow: lin('#4f6b2a'), meadowDry: lin('#6b7a34'), wood: lin('#4a3d2a'), moss: lin('#5d7a34'),
  dry: lin('#b9a35c'), dryDark: lin('#8d8252'), rock: lin('#8a8578'), rockDark: lin('#6c685e'),
  wet: lin('#4b5a2a'), mud: lin('#4a4234'), bank: lin('#6b5a40'), bed: lin('#3d3a2c'), earth: lin('#5e4a34'),
};

const W = { meadow: 0, woodland: 0, rocky: 0, wetland: 0 }, cAcc = new THREE.Color(), cTmp = new THREE.Color();
/** Vertex colour (linear) for one point. */
function colourAt(core, x, z, h, slope, out) {
  core.field.biomeFields(x, z, W);
  const f = core.field, cl = f.clump(x, z, 22, 6), cl2 = f.clump(x, z, 7, 7);
  const c = cAcc.setRGB(0, 0, 0), t = cTmp;
  const add = (w) => { c.r += t.r * w; c.g += t.g * w; c.b += t.b * w; };
  t.copy(PAL.meadow).lerp(PAL.meadowDry, smoothstep(0.55, 0.85, cl) * 0.6); add(W.meadow);
  t.copy(PAL.wood).lerp(PAL.moss, smoothstep(0.4, 0.8, cl) * 0.7).lerp(PAL.earth, cl2 * 0.25); add(W.woodland);
  t.copy(PAL.dry).lerp(PAL.dryDark, cl2 * 0.6); add(W.rocky);
  t.copy(PAL.wet).lerp(PAL.mud, smoothstep(0.5, 0.8, cl) * 0.5); add(W.wetland);
  const rock = core.rockAt(x, z, slope);
  if (rock > 0) c.lerp(t.copy(PAL.rock).lerp(PAL.rockDark, cl2 * 0.7), rock);
  else if (slope > 0.4) c.lerp(PAL.earth, smoothstep(0.4, 0.6, slope) * 0.5);
  const wd = core.waterDist(x, z, 3);
  if (wd < 2.5) c.lerp(PAL.bank, smoothstep(2.5, 0.4, wd) * 0.75);
  if (wd < 0.2) c.lerp(PAL.bed, smoothstep(0.2, -0.6, wd));
  return out.copy(c);
}

/** Generator: yields between rows; returns a BufferGeometry in world coordinates (mesh at origin). */
export function* buildTerrain(core, cx, cz, lod) {
  const n = LOD_RES[lod], step = CH / n, x0 = cx * CH, z0 = cz * CH, N = n + 3;   // grid with a 1-cell border
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) H[j * N + i] = core.heightAt(x0 + (i - 1) * step, z0 + (j - 1) * step);
    if (j % 8 === 7) yield;
  }
  const verts = (n + 1) * (n + 1), skirt = 4 * (n + 1);
  const pos = new Float32Array((verts + skirt) * 3), nor = new Float32Array((verts + skirt) * 3), col = new Float32Array((verts + skirt) * 3);
  const C = new THREE.Color();
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const gi = (j + 1) * N + (i + 1), k = (j * (n + 1) + i) * 3;
      const x = x0 + i * step, z = z0 + j * step, h = H[gi];
      const dx = (H[gi + 1] - H[gi - 1]) / (2 * step), dz = (H[gi + N] - H[gi - N]) / (2 * step);
      const l = Math.hypot(dx, 1, dz);
      pos[k] = x; pos[k + 1] = h; pos[k + 2] = z;
      nor[k] = -dx / l; nor[k + 1] = 1 / l; nor[k + 2] = -dz / l;
      colourAt(core, x, z, h, Math.hypot(dx, dz), C);
      col[k] = C.r; col[k + 1] = C.g; col[k + 2] = C.b;
    }
    if (j % 8 === 7) yield;
  }
  const idx = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    if ((i + j) & 1) { idx.push(a, c, b, b, c, d); } else { idx.push(a, c, d, a, d, b); }
  }
  // skirts: each edge ring copied 3 m down (hides any gap to a coarser neighbour)
  const drop = 1.5 + step * 0.6;
  const edges = [
    Array.from({ length: n + 1 }, (_, i) => i),                         // z = z0
    Array.from({ length: n + 1 }, (_, i) => n * (n + 1) + i),           // z = z1
    Array.from({ length: n + 1 }, (_, j) => j * (n + 1)),               // x = x0
    Array.from({ length: n + 1 }, (_, j) => j * (n + 1) + n),           // x = x1
  ];
  let sv = verts;
  edges.forEach((e, ei) => {
    const base = sv;
    for (const v of e) {
      pos[sv * 3] = pos[v * 3]; pos[sv * 3 + 1] = pos[v * 3 + 1] - drop; pos[sv * 3 + 2] = pos[v * 3 + 2];
      for (let q = 0; q < 3; q++) { nor[sv * 3 + q] = nor[v * 3 + q]; col[sv * 3 + q] = col[v * 3 + q] * 0.8; }
      sv++;
    }
    for (let k = 0; k < n; k++) {             // both windings: visible from either side
      const a = e[k], b = e[k + 1], c = base + k, d = base + k + 1;
      idx.push(a, b, c, b, d, c, a, c, b, b, c, d);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}
