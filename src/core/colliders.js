// src/core/colliders.js -- OWNER D1. Static 2.5D collider registry on a spatial hash.
// D2 registers trunks/rocks/logs, D3 buildings/walls/fences. D4 locomotion and D4 camera query it.
// Shapes: {id, type:'circle', x, z, r, top}  or  {id, type:'box', x, z, hx, hz, rot, top}
//   top = height of the walkable top surface above which the shape no longer blocks (Infinity = never).
const CELL = 8;

export function createColliders() {
  const cells = new Map(), byId = new Map();
  const keys = s => {
    const ext = s.type === 'circle' ? s.r : Math.hypot(s.hx, s.hz);
    const out = [];
    for (let i = Math.floor((s.x - ext) / CELL); i <= Math.floor((s.x + ext) / CELL); i++)
      for (let j = Math.floor((s.z - ext) / CELL); j <= Math.floor((s.z + ext) / CELL); j++) out.push(i + ',' + j);
    return out;
  };
  function add(s) {
    remove(s.id);
    s.top ??= Infinity; s.base ??= -Infinity;
    const k = keys(s); byId.set(s.id, { s, k });
    for (const key of k) (cells.get(key) || cells.set(key, new Set()).get(key)).add(s);
  }
  function remove(id) {
    const e = byId.get(id); if (!e) return;
    for (const key of e.k) cells.get(key)?.delete(e.s);
    byId.delete(id);
  }
  function near(x, z, r) {
    const out = new Set();
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++)
        for (const s of cells.get(i + ',' + j) || []) out.add(s);
    return [...out];
  }
  /** Push point (x,z) with radius r out of all shapes that block at height y. Returns {x,z,hit}. */
  function resolve(x, z, r, y = 0) {
    let hit = false;
    for (const s of near(x, z, r + 4)) {
      if (y >= s.top - 0.05 || y < s.base) continue;
      if (s.type === 'circle') {
        const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz), m = s.r + r;
        if (d < m && d > 1e-6) { x = s.x + dx / d * m; z = s.z + dz / d * m; hit = true; }
      } else {
        const c = Math.cos(s.rot || 0), sn = Math.sin(s.rot || 0);
        let lx = (x - s.x) * c + (z - s.z) * sn, lz = -(x - s.x) * sn + (z - s.z) * c;
        const ox = s.hx + r - Math.abs(lx), oz = s.hz + r - Math.abs(lz);
        if (ox > 0 && oz > 0) {
          if (ox < oz) lx = Math.sign(lx || 1) * (s.hx + r); else lz = Math.sign(lz || 1) * (s.hz + r);
          x = s.x + lx * c - lz * sn; z = s.z + lx * sn + lz * c; hit = true;
        }
      }
    }
    return { x, z, hit };
  }
  /** Highest collider top under (x,z) that is <= y+maxStep, or -Infinity. */
  function topAt(x, z, y, maxStep = 0.35) {
    let best = -Infinity;
    for (const s of near(x, z, 1)) {
      if (!isFinite(s.top) || s.top > y + maxStep) continue;
      let inside;
      if (s.type === 'circle') inside = Math.hypot(x - s.x, z - s.z) <= s.r;
      else { const c = Math.cos(s.rot || 0), sn = Math.sin(s.rot || 0); const lx = (x - s.x) * c + (z - s.z) * sn, lz = -(x - s.x) * sn + (z - s.z) * c; inside = Math.abs(lx) <= s.hx && Math.abs(lz) <= s.hz; }
      if (inside && s.top > best) best = s.top;
    }
    return best;
  }
  return { add, remove, near, resolve, topAt, get count() { return byId.size; } };
}
