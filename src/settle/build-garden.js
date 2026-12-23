// src/settle/build-garden.js -- OWNER D3. Gardens (raised beds of weathered boards, dark soil, overgrown plants),
// the trodden yard and paths draped on the terrain, and weed tufts along walls and buildings.
import { sub, mat, box, quad, drape, disc } from './geom.js';
import { tint, col, rngOf } from './kit.js';
import { toWorld } from './layout.js';

// foliage atlas cells (2x2): weeds, broad leaves, foxglove, cow parsley
const CELL = [[0, 0.5, 0.5, 1], [0.5, 0.5, 1, 1], [0, 0, 0.5, 0.5], [0.5, 0, 1, 0.5]];
// vertex colours are multipliers on the atlas (which carries the hue): near white at the tips, darker at the base
const PLANT_COL = [['#f2f4e4', '#8a9070'], ['#e4ecd8', '#7a8468'], ['#f4e8f0', '#848a70'], ['#ffffff', '#8a9070']];

/** A crossed-quad plant at world (x, z): kind 0..3, height h. */
export function plant(B, H, rng, x, z, kind, h) {
  const y = H(x, z) - 0.02, yaw = rng.range(0, Math.PI), [c, bc] = PLANT_COL[kind];
  const o = { color: tint(rng, c, 0.12, 0.03), baseColor: tint(rng, bc, 0.1), seed: 1, lean: rng.range(-0.08, 0.08) * h };
  const w = h * (kind === 2 ? 0.55 : 0.9);
  for (const a of [0, Math.PI / 2]) quad(B, mat(x, y, z, yaw + a), w, h, CELL[kind], o);
}

export function garden(env, g, seed) {
  const { B, H } = env, rng = rngOf(seed);
  disc(B.ground, g.x, g.z, Math.max(g.w, g.d) * 0.55, H, { color: col('#5f5a3c'), rings: 3, sectors: 18, seed, lift: 0.015, tex: 2.2 });
  for (const bd of g.beds) {
    const p = toWorld(g, bd.lx, bd.lz), y = H(p.x, p.z), m = mat(p.x, y, p.z, g.yaw), br = rngOf(bd.seed);
    // soil mound and board edging
    box(B.ground, sub(m, 0, 0.1, 0), bd.w - 0.06, 0.2, bd.d - 0.06, { color: tint(br, '#3b2e22', 0.08), seed: br.uint32(), jitter: 0.03, tex: 1.5, skip: [3] });
    const bc = { color: tint(br, '#6e5f4c', 0.12), seed: br.uint32(), tex: 1.6, moss: 0.5, mossLow: true, ground: y };
    for (const s of [-1, 1]) {
      box(B.timber, sub(m, s * bd.w / 2, 0.13, 0, br.range(-0.03, 0.03), 0, br.range(-0.06, 0.06)), 0.04, 0.26, bd.d, bc);
      box(B.timber, sub(m, 0, 0.13, s * bd.d / 2), bd.w + 0.04, 0.26, 0.04, bc);
    }
    // overgrown rows: mostly weeds and leaves, the odd foxglove or cow parsley gone to seed
    const n = Math.round(bd.d * 6);
    for (let k = 0; k < n; k++) {
      const lx = br.range(-bd.w / 2 + 0.12, bd.w / 2 - 0.12), lz = br.range(-bd.d / 2 + 0.12, bd.d / 2 - 0.12);
      const q = toWorld({ x: p.x, z: p.z, c: Math.cos(g.yaw), s: Math.sin(g.yaw) }, lx, lz);
      const kind = br.chance(0.12) ? 2 : br.chance(0.15) ? 3 : br.chance(0.5) ? 1 : 0;
      const h = kind === 2 ? br.range(0.8, 1.3) : kind === 3 ? br.range(0.7, 1.1) : br.range(0.3, 0.6);
      // plants stand on the soil top
      plant(B.plants, (x, z) => H(x, z) + 0.2, br, q.x, q.z, kind, h);
    }
  }
  // tall weeds along the inside of the fence
  for (let k = 0; k < 14; k++) {
    const side = k % 4, t = rng.range(-0.45, 0.45);
    const lx = side < 2 ? (side ? 1 : -1) * (g.w / 2 - 0.25) : t * g.w, lz = side < 2 ? t * g.d : (side === 2 ? 1 : -1) * (g.d / 2 - 0.25);
    const q = toWorld(g, lx, lz);
    plant(B.plants, H, rng, q.x, q.z, rng.chance(0.3) ? 3 : 0, rng.range(0.5, 0.95));
  }
}

/** Yard and paths: a trodden earth disc and draped ribbons. */
export function groundwork(env, h, seed) {
  const { B, H } = env, rng = rngOf(seed);
  disc(B.ground, h.yard.x, h.yard.z, h.yard.r, H, { color: col('#6b604a'), rim: col('#4c6230'), rings: 5, sectors: 32, seed, lift: 0.02, tex: 2.5 });
  h.paths.forEach((p, k) => drape(B.ground, p, k === 0 ? 1.3 : 1.0, H, { color: tint(rng, '#706650', 0.05), seed: seed + k, lift: 0.03, tex: 2 }));
}

/** Weed tufts at the foot of a straight run from a to b (walls, building faces). */
export function weedsAlong(env, a, b, n, seed, off = 0.5) {
  const { B, H } = env, rng = rngOf(seed), dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
  for (let k = 0; k < n; k++) {
    const t = rng.next(), s = rng.chance(0.5) ? 1 : -1, o = off + rng.range(0, 0.35);
    const x = a.x + dx * t - (dz / L) * o * s, z = a.z + dz * t + (dx / L) * o * s;
    plant(B.plants, H, rng, x, z, rng.chance(0.2) ? 3 : rng.chance(0.4) ? 1 : 0, rng.range(0.3, 0.75));
  }
}
