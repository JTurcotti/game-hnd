// src/settle/index.js -- OWNER D3 (Settlements + climb graph). Facade: hamlet sites and layouts, POIs and the
// reserved-footprint hash are computed at start (pure data, cheap); meshes, colliders and climbables stream in
// within BUILD_R of a hamlet (a generator job budgeted per frame, or all at once with {sync}) and out beyond DROP_R.
// One merged mesh per material per hamlet. Convention: world south = -z (see docs/notes-D3.md).
import * as THREE from 'three';
import { createClimbGraph } from './climb.js';
import { Bucket } from './geom.js';
import { settlementMaterials, MATERIAL_KEYS } from './textures.js';
import { chooseSites, layoutHamlet, reservedShapes, insideShape, shapeBounds } from './layout.js';
import { hamletPois, naturalPois } from './pois.js';
import { dryWall, well, birdbath } from './build-stone.js';
import { fence, woodpile, shed } from './build-timber.js';
import { barn } from './build-barn.js';
import { house } from './build-house.js';
import { garden, groundwork, weedsAlong } from './build-garden.js';

export { createClimbGraph };

const BUILD_R = 250, DROP_R = 320, PLANT_R = 120, CELL = 16, BUDGET_MS = 4;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function createSettlements(ctx) {
  let H = [], P = [], poiById = new Map(), mats = null;
  const resHash = new Map();
  const built = new Map();        // hamlet index -> {meshes, plants, colliders:[ids], climbs:[ids]}
  let job = null;                 // {i, gen, env}
  const claims = new Map();       // poiId -> Set(claimer)
  const stats = { parts: 0, builds: 0, unbuilds: 0 };

  function hashShape(s) {
    const [x0, z0, x1, z1] = shapeBounds(s);
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = i + ',' + j; (resHash.get(k) || resHash.set(k, []).get(k)).push(s);
    }
  }

  // ---------- building ----------
  function* buildParts(i, env) {
    const h = H[i], r = ctx.rngFor('settle', 'build', i), seed = () => r.uint32();
    groundwork(env, h, seed()); yield;
    barn(env, h.barn, seed()); yield;
    for (let k = 0; k < h.houses.length; k++) { house(env, h.houses[k], k, seed()); yield; }
    if (h.shed) { shed(env, h.shed, seed()); yield; }
    for (let k = 0; k < h.woodpiles.length; k++) { woodpile(env, h.woodpiles[k], k, seed()); yield; }
    for (let k = 0; k < h.walls.length; k++) {
      const w = h.walls[k]; dryWall(env, w, k);
      weedsAlong(env, w.a, w.b, Math.round(Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) * 0.8), seed(), 0.6); yield;
    }
    for (let k = 0; k < h.fences.length; k++) { fence(env, h.fences[k], k, seed()); yield; }
    for (const g of h.gardens) { garden(env, g, seed()); yield; }
    if (h.well) well(env, h.well);
    if (h.birdbath) birdbath(env, h.birdbath);
  }

  function startJob(i) {
    const B = {}; for (const k of MATERIAL_KEYS) B[k] = new Bucket(k);
    const env = { B, H: (x, z) => ctx.world.heightAt(x, z), colliders: [], climbs: [], hid: H[i].id };
    job = { i, env, gen: buildParts(i, env) };
  }

  /** Run the current job until done or the budget runs out. Returns true when finished. */
  function stepJob(sync) {
    const t0 = now();
    while (true) {
      let r;
      try { r = job.gen.next(); } catch (e) { console.error('[settle] build failed', H[job.i]?.id, e); r = { done: true }; }
      stats.parts++;
      if (r.done) { finishJob(); return true; }
      if (!sync && now() - t0 > BUDGET_MS) return false;
    }
  }

  /** Roofs first; lower climbables (walls, woodpiles, fences, well) gain jump edges up to nearby roof ledges. */
  function crossLinks(env) {
    const roofs = env.climbs.filter(c => c.kind === 'roof'), rest = env.climbs.filter(c => c.kind !== 'roof');
    const ledges = roofs.flatMap(c => c.nodes.filter(n => n.kind === 'ledge'));
    for (const cb of rest) for (const n of cb.nodes) {
      if (n.kind === 'ground') continue;
      for (const l of ledges) {
        const dh = Math.hypot(l.pos.x - n.pos.x, l.pos.z - n.pos.z), dy = l.pos.y - n.pos.y;
        if (dh <= 1.3 && dy > 0.3 && dy <= 1.9) {
          const d = Math.hypot(dh, dy);
          cb.edges.push({ a: n.id, b: l.id, mode: 'jump', cost: d * 1.4 + 0.5 });
        }
      }
    }
    return [...roofs, ...rest];
  }

  function finishJob() {
    const { i, env } = job; job = null;
    const rec = { meshes: [], plants: null, colliders: [], climbs: [] };
    try {
      for (const k of MATERIAL_KEYS) {
        const b = env.B[k]; if (!b.i.length) continue;
        const mesh = new THREE.Mesh(b.toGeometry(), mats[k]);
        mesh.name = `settle:${H[i].id}:${k}`; mesh.castShadow = k !== 'ground'; mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false; mesh.updateMatrix();
        ctx.scene.add(mesh); rec.meshes.push(mesh);
        if (k === 'plants') rec.plants = mesh;
      }
      for (const c of env.colliders) { ctx.colliders.add(c); rec.colliders.push(c.id); }
      for (const cb of crossLinks(env)) { ctx.climb.add(cb.toClimbable()); rec.climbs.push(cb.id); }
    } catch (e) { console.error('[settle] finish failed', H[i]?.id, e); }
    built.set(i, rec); stats.builds++;
  }

  function unbuild(i) {
    const rec = built.get(i); if (!rec) return;
    try {
      for (const m of rec.meshes) { ctx.scene.remove(m); m.geometry.dispose(); }
      for (const id of rec.colliders) ctx.colliders.remove(id);
      for (const id of rec.climbs) ctx.climb.remove(id);
    } catch (e) { console.error('[settle] unbuild failed', e); }
    built.delete(i); stats.unbuilds++;
  }

  const edgeDist = (h, p) => Math.hypot(h.center.x - p.x, h.center.z - p.z) - h.radius;

  // ---------- shelter capacity: explicit claims plus NPCs in state 'shelter' inside the radius ----------
  function used(p) {
    let n = claims.get(p.id)?.size ?? 0;
    try {
      for (const c of ctx.cats?.npcs?.() ?? []) {
        if (c.state === 'shelter' && Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z) <= p.radius) n++;
      }
    } catch (e) { /* cats not ready */ }
    return n;
  }

  const api = {
    start() {
      try {
        mats = settlementMaterials(ctx);
        const sites = chooseSites(ctx), names = new Set();
        H = sites.map((f, i) => layoutHamlet(ctx, i, f, names));
        H.flatMap(reservedShapes).forEach(hashShape);
        P = [...H.flatMap(h => hamletPois(ctx, h)), ...naturalPois(ctx, (x, z) => api.isReserved(x, z))];
        poiById = new Map(P.map(p => [p.id, p]));
      } catch (e) { console.error('[settle] start failed', e); }
    },
    update(dt, focus, opts = {}) {
      try {
        const f = focus ?? ctx.cats?.player?.pos ?? ctx.world.spawnPoint();
        for (let i = 0; i < H.length; i++) {
          if (edgeDist(H[i], f) > DROP_R && built.has(i)) unbuild(i);
          const rec = built.get(i);
          if (rec?.plants) rec.plants.visible = Math.hypot(H[i].center.x - f.x, H[i].center.z - f.z) < PLANT_R + H[i].radius;
        }
        if (opts.sync) {
          if (job) stepJob(true);
          for (let i = 0; i < H.length; i++) if (!built.has(i) && edgeDist(H[i], f) < BUILD_R) { startJob(i); stepJob(true); }
          return;
        }
        if (!job) {
          let best = -1, bd = Infinity;
          for (let i = 0; i < H.length; i++) { const d = edgeDist(H[i], f); if (!built.has(i) && d < BUILD_R && d < bd) { bd = d; best = i; } }
          if (best >= 0) startJob(best);
        }
        if (job) stepJob(false);
      } catch (e) { console.error('[settle] update failed', e); }
    },
    hamlets: () => H.map(h => ({ id: h.id, name: h.name, center: { x: h.center.x, y: ctx.world.heightAt(h.center.x, h.center.z), z: h.center.z },
      radius: h.radius, poiIds: [...h.poiIds] })),
    pois: () => P,
    poisNear(pos, r, kind) {
      const out = [];
      for (const p of P) {
        if (kind && p.kind !== kind) continue;
        const d = Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z);
        if (d <= r) out.push([d, p]);
      }
      return out.sort((a, b) => a[0] - b[0]).map(x => x[1]);
    },
    poi: id => poiById.get(id) ?? null,
    shelterNear(pos, r) {
      for (const p of api.poisNear(pos, r)) if (p.shelter && used(p) < p.capacity) return p;
      return null;
    },
    /** D3 extension: claim a shelter slot ahead of arriving (false if full); release when leaving. */
    occupy(poiId, who) {
      const p = poiById.get(poiId); if (!p || !p.shelter || used(p) >= p.capacity) return false;
      (claims.get(poiId) || claims.set(poiId, new Set()).get(poiId)).add(who); return true;
    },
    release(poiId, who) { claims.get(poiId)?.delete(who); },
    isReserved(x, z) {
      const l = resHash.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
      if (!l) return false;
      for (const s of l) if (insideShape(s, x, z)) return true;
      return false;
    },
    serialize: () => null,
    deserialize: () => {},
    /** Test/debug info: built hamlet indices, current job, counters. */
    debugInfo: () => ({ built: [...built.keys()], job: job?.i ?? null, ...stats,
      meshes: [...built.values()].reduce((n, r) => n + r.meshes.length, 0) }),
  };
  return api;
}
