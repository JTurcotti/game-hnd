// src/settle/pois.js -- OWNER D3. Points of interest as pure data: hamlet POIs from the layouts, plus natural
// POIs (south-facing nap spots, rocky lookouts, ponds copied from world.chunkWater) inside PLAY_RADIUS.
// Poi = {id, kind, name, pos:{x,y,z}, radius, hamletId|null, shelter, capacity, sunny, tags:[]}
import { WORLD } from '../core/types.js';
import { hash01 } from '../core/rng.js';
import { toWorld } from './layout.js';

export function hamletPois(ctx, h) {
  const H = (x, z) => ctx.world.heightAt(x, z), out = [];
  const add = (kind, name, p, o = {}) => {
    const n = out.filter(q => q.kind === kind).length;
    out.push({ id: `p:${h.id}:${kind}${n}`, kind, name, pos: { x: p.x, y: p.y ?? H(p.x, p.z), z: p.z }, radius: o.radius ?? 2,
      hamletId: h.id, shelter: !!o.shelter, capacity: o.capacity ?? 1, sunny: !!o.sunny, tags: o.tags ?? [] });
  };
  const b = h.barn;
  add('barn', `${h.name} barn`, toWorld(b, 0, 0.5), { radius: 5.5, shelter: true, capacity: 8, tags: ['indoor', 'hay', 'dry'] });
  if (h.shed) add('shed', `${h.name} old shed`, toWorld(h.shed, 0, 0), { radius: 1.8, shelter: true, capacity: 3, tags: ['indoor', 'dry'] });
  h.houses.forEach((hs, k) => add('house', `${h.name} cottage${h.houses.length > 1 ? ' ' + (k + 1) : ''}`,
    toWorld(hs, hs.doorSide * (hs.W / 2 + 0.9), 0), { radius: 3, capacity: 2, sunny: false, tags: ['doorstep'] }));
  h.woodpiles.forEach(w => {
    const front = toWorld({ x: w.x, z: w.z, c: Math.cos(w.yaw), s: Math.sin(w.yaw) }, 0.9 * w.front, 0);
    add('woodpile', `${h.name} woodpile`, front, { radius: 1.6, capacity: 1, tags: ['climb', 'mice'] });
  });
  // walls: one POI per intact straight run of >= 4 m, 1.2 m off its outer face; sunny when that face looks south
  for (const w of h.walls) {
    const L = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z); if (L < 4 || w.collapse) continue;
    const mx = (w.a.x + w.b.x) / 2, mz = (w.a.z + w.b.z) / 2;
    let px = -(w.b.z - w.a.z) / L, pz = (w.b.x - w.a.x) / L;
    if (px * (mx - h.center.x) + pz * (mz - h.center.z) < 0) { px = -px; pz = -pz; }
    add('wall', `${h.name} dry-stone wall`, { x: mx + px * 1.2, z: mz + pz * 1.2 }, { radius: 3, capacity: 2, sunny: pz < -0.3,
      tags: ['climb', 'outside'] });
    w.outer = { x: px, z: pz };
  }
  h.fences.filter(f => !f.low).forEach(f => {
    const m = f.pts[Math.floor(f.pts.length / 2)];
    add('fence', `${h.name} paddock fence`, m, { radius: 3, capacity: 2, tags: ['climb'] });
  });
  h.gardens.forEach(g => add('garden', `${h.name} garden`, { x: g.x, z: g.z }, { radius: 3.5, capacity: 3, sunny: true, tags: ['plants', 'butterflies'] }));
  if (h.birdbath) add('birdbath', `${h.name} bird bath`, h.birdbath, { radius: 1.5, capacity: 2, sunny: true, tags: ['water', 'birds'] });
  if (h.well) add('well', `${h.name} well`, h.well, { radius: 1.6, capacity: 2, tags: ['water', 'climb'] });
  h.naps.forEach(n => add('napSpot', `${h.name} sunny corner`, n, { radius: 1.4, capacity: 2, sunny: true, tags: n.tags }));
  // a wall-top nap spot on the sunniest intact wall
  const top = h.walls.filter(w => w.outer && w.outer.z < -0.3)[0];
  if (top) { const x = (top.a.x * 0.35 + top.b.x * 0.65), z = (top.a.z * 0.35 + top.b.z * 0.65);
    add('napSpot', `${h.name} warm wall top`, { x, y: H(x, z) + top.h, z }, { radius: 1, capacity: 1, sunny: true, tags: ['wallTop', 'high'] }); }
  h.oaks.forEach(o => add('oak', `${h.name} old oak`, o, { radius: 4, capacity: 3, tags: ['climb', 'landmark', 'shade'] }));
  h.poiIds = out.map(p => p.id);
  return out;
}

/** Natural POIs inside PLAY_RADIUS. reserved(x,z) keeps them off hamlet ground. */
export function naturalPois(ctx, reserved) {
  const w = ctx.world, seed = ctx.seedNum, out = [], R = WORLD.PLAY_RADIUS;

  const STEP = 48;
  for (let ix = -Math.ceil(R / STEP); ix <= Math.ceil(R / STEP); ix++) for (let iz = -Math.ceil(R / STEP); iz <= Math.ceil(R / STEP); iz++) {
    const x = (ix + hash01(seed, ix, iz, 301)) * STEP, z = (iz + hash01(seed, ix, iz, 302)) * STEP;
    if (x * x + z * z > R * R) continue;
    const roll = hash01(seed, ix, iz, 303);
    if (roll > 0.42) continue;
    if (w.waterAt(x, z) || reserved(x, z)) continue;
    const n = w.normalAt(x, z), b = w.biomeAt(x, z).weights;
    const south = n.z < -0.05 && n.y > 0.94, flatOpen = n.y > 0.995 && b.woodland < 0.4 && roll < 0.05;
    if (b.rocky > 0.55 && roll < 0.2) {
      out.push(poi('rocks', `rocky outcrop`, x, w.heightAt(x, z), z, 4, { sunny: n.z < -0.05, capacity: 3, tags: ['lookout', 'warm'] }));
    } else if ((south || flatOpen) && b.woodland < 0.6 && b.wetland < 0.5) {
      out.push(poi('napSpot', south ? 'sun-warmed slope' : 'open sunny patch', x, w.heightAt(x, z), z, 1.5,
        { sunny: true, capacity: 2, tags: south ? ['southSlope'] : ['flat'] }));
    }
  }
  // ponds: copied from the world for every chunk in the play radius, deduplicated
  const C = WORLD.CHUNK_SIZE, n = Math.ceil(R / C), seen = new Set();
  for (let cx = -n; cx <= n; cx++) for (let cz = -n; cz <= n; cz++) {
    if (((cx + 0.5) * C) ** 2 + ((cz + 0.5) * C) ** 2 > (R + C) ** 2) continue;
    let water; try { water = w.chunkWater(cx, cz); } catch (e) { console.error('[settle] chunkWater', e); continue; }
    for (const p of water?.ponds ?? []) {
      const key = Math.round(p.x) + ',' + Math.round(p.z); if (seen.has(key)) continue; seen.add(key);
      out.push(poi('pond', 'pond', p.x, p.level ?? w.heightAt(p.x, p.z), p.z, (p.r ?? 4) + 2, { capacity: 4, tags: ['water'] }));
    }
  }
  return out;
}

function poi(kind, name, x, y, z, radius, o) {
  const id = `p:n:${kind}:${Math.round(x)},${Math.round(z)}`;
  return { id, kind, name, pos: { x, y, z }, radius, hamletId: null, shelter: false, capacity: o.capacity ?? 1, sunny: !!o.sunny, tags: o.tags ?? [] };
}
