// src/world/index.js -- OWNER D2 (World). Facade: createWorld(ctx). Interface: docs/SPEC-systems.md "D2 World".
// Pure queries live in core.js; chunk streaming, LOD, content registration and instancing live here.
import * as THREE from 'three';
import { WORLD } from '../core/types.js';
import { hashString } from '../core/rng.js';
import { makeWorldCore } from './core.js';
import { buildTree, buildBush, buildRock, buildLog, buildStump, buildReeds } from './models.js';
import { makeMaterials, updateSway } from './materials.js';
import { buildTerrain } from './terrain.js';
import { scatterChunk } from './scatter.js';
import { makePools } from './instances.js';

const CH = WORLD.CHUNK_SIZE, LR = WORLD.LOAD_RADIUS, UR = WORLD.UNLOAD_RADIUS;
const BUDGET_MS = 4;
const lodFor = d => d <= 1 ? 0 : d === 2 ? 1 : 2;      // Chebyshev chunk distance -> LOD

export function createWorld(ctx) {
  const core = makeWorldCore(ctx.seed, { isReserved: (x, z) => { try { return !!ctx.settlements?.isReserved?.(x, z); } catch { return false; } } });
  const chunks = new Map();          // key -> {cx, cz, key, lod, mesh, content, registered, loaded}
  const jobs = new Map();            // key -> {cx, cz, lod, withContent, d, gen}
  let models = null, mats = null, pools = null, group = null;
  let focus = { x: 0, z: 0 }, lastRebuild = null, dirty = false, contentReady = false, started = false;
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const emit = (n, p) => { try { ctx.events?.emit?.(n, p); } catch (e) { console.error(e); } };

  function setupGraphics() {
    mats = makeMaterials(ctx);
    const trees = {}; for (const sp of ['oak', 'birch', 'pine']) trees[sp] = buildTree(sp);
    models = { trees, info: { oak: trees.oak.info, birch: trees.birch.info, pine: trees.pine.info },
      bush: buildBush(), rockRound: buildRock('round'), rockAngular: buildRock('angular'), rockCrag: buildRock('crag'), log: buildLog(), stump: buildStump(), reeds: buildReeds() };
    pools = makePools(ctx, models, mats);
    group = new THREE.Group(); group.name = 'world';
    group.add(pools.group);
    ctx.scene.add(group);
  }

  // ---- registration of colliders and climbables ----
  function register(ch) {
    const c = ch.content; if (!c || ch.registered) return;
    for (const s of c.colliders) ctx.colliders?.add?.(s);
    for (const cl of c.climbables) { try { ctx.climb?.add?.(cl); } catch (e) { console.error(e); } }
    ch.registered = true;
  }
  function unregister(ch) {
    const c = ch.content; if (!c || !ch.registered) return;
    for (const s of c.colliders) ctx.colliders?.remove?.(s.id);
    for (const cl of c.climbables) { try { ctx.climb?.remove?.(cl.id); } catch (e) { console.error(e); } }
    ch.registered = false;
  }

  // ---- jobs: generators that yield to respect the frame budget ----
  function* chunkJob(key, cx, cz, lod, withContent) {
    const geo = yield* buildTerrain(core, cx, cz, lod);
    let ch = chunks.get(key);
    if (!ch) chunks.set(key, ch = { cx, cz, key, lod, mesh: null, content: null, registered: false, loaded: false });
    const hadMesh = !!ch.mesh;
    if (ch.mesh) { group.remove(ch.mesh); ch.mesh.geometry.dispose(); }
    ch.mesh = new THREE.Mesh(geo, mats.terrain);
    ch.mesh.name = 'w:terrain:' + key; ch.mesh.receiveShadow = true; ch.mesh.castShadow = false;
    ch.mesh.matrixAutoUpdate = false; ch.mesh.updateMatrix();
    group.add(ch.mesh);
    const lodChanged = hadMesh && ch.lod !== lod;
    ch.lod = lod;
    if (withContent && !ch.content) {
      yield;
      ch.content = scatterChunk(core, ctx, models, cx, cz);
      register(ch);
      dirty = true;
    }
    if (ch.content && !ch.loaded) { ch.loaded = true; emit('chunk:load', { cx, cz, key, lod }); }
    else if (lodChanged && ch.loaded) emit('chunk:lod', { cx, cz, key, lod });
  }

  function unload(ch) {
    unregister(ch);
    if (ch.mesh) { group.remove(ch.mesh); ch.mesh.geometry.dispose(); }
    chunks.delete(ch.key); jobs.delete(ch.key);
    if (ch.loaded) emit('chunk:unload', { cx: ch.cx, cz: ch.cz, key: ch.key });
    dirty = true;
  }

  function schedule(f) {
    const pcx = Math.floor(f.x / CH), pcz = Math.floor(f.z / CH);
    for (const ch of [...chunks.values()]) if (Math.max(Math.abs(ch.cx - pcx), Math.abs(ch.cz - pcz)) > UR) unload(ch);
    for (const [k, j] of jobs) if (Math.max(Math.abs(j.cx - pcx), Math.abs(j.cz - pcz)) > UR) jobs.delete(k);
    const want = [];
    for (let dx = -LR; dx <= LR; dx++) for (let dz = -LR; dz <= LR; dz++) want.push([Math.max(Math.abs(dx), Math.abs(dz)), dx * dx + dz * dz, pcx + dx, pcz + dz]);
    want.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
    for (const [d, , cx, cz] of want) {
      const key = cx + ',' + cz, lod = lodFor(d), ch = chunks.get(key), j = jobs.get(key);
      const needContent = contentReady && !(ch && ch.content);
      if (ch && ch.lod === lod && !needContent) { if (j) jobs.delete(key); continue; }
      if (j && j.lod === lod && j.withContent === needContent) { j.d = d; continue; }
      jobs.set(key, { cx, cz, lod, withContent: needContent, d, gen: chunkJob(key, cx, cz, lod, needContent) });
    }
  }

  function runJobs(sync) {
    const t0 = now();
    const order = [...jobs.entries()].sort((a, b) => a[1].d - b[1].d);
    for (const [k, j] of order) {
      while (true) {
        let r;
        try { r = j.gen.next(); } catch (e) { console.error('world chunk job', k, e); jobs.delete(k); break; }
        if (r.done) { jobs.delete(k); break; }
        if (!sync && now() - t0 > BUDGET_MS) return;
      }
      if (!sync && now() - t0 > BUDGET_MS) return;
    }
  }

  function rebuildIfNeeded() {
    if (!pools) return;
    const moved = !lastRebuild || Math.hypot(focus.x - lastRebuild.x, focus.z - lastRebuild.z) > 6;
    if (dirty || moved) {
      try { pools.rebuild(chunks.values(), focus); } catch (e) { console.error(e); }
      lastRebuild = { x: focus.x, z: focus.z }; dirty = false;
    }
  }

  function isReady() {
    if (!started) return false;
    const pcx = Math.floor(focus.x / CH), pcz = Math.floor(focus.z / CH);
    for (let dx = -LR; dx <= LR; dx++) for (let dz = -LR; dz <= LR; dz++) {
      const ch = chunks.get((pcx + dx) + ',' + (pcz + dz)); if (!ch || !ch.loaded) return false;
    }
    return true;
  }

  const inR = (o, pos, r) => (o.x - pos.x) ** 2 + (o.z - pos.z) ** 2 <= r * r;
  const d2 = (o, pos) => (o.x - pos.x) ** 2 + (o.z - pos.z) ** 2;
  function eachChunkNear(pos, r, fn) {
    for (let i = Math.floor((pos.x - r) / CH); i <= Math.floor((pos.x + r) / CH); i++)
      for (let j = Math.floor((pos.z - r) / CH); j <= Math.floor((pos.z + r) / CH); j++) {
        const ch = chunks.get(i + ',' + j); if (ch?.content) fn(ch.content);
      }
  }

  const api = {
    core,
    start() {
      setupGraphics();
      const sp = core.spawnPoint();
      focus = { x: sp.x, z: sp.z };
      // Terrain now (synchronously); content waits for the first update, after settlements.start(), so that
      // reserved ground and D3's oak POIs are known and content never depends on start order.
      schedule(focus); runJobs(true);
      started = true;
    },
    update(dt, f, opts = {}) {
      try {
        updateSway(ctx, dt || 0);
        if (f) focus = { x: f.x, z: f.z };
        let sync = !!opts?.sync;
        if (!contentReady && started) { contentReady = true; sync = true; }
        schedule(focus);
        runJobs(sync);
        rebuildIfNeeded();
      } catch (e) { console.error('world.update', e); }
    },
    isReady,
    spawnPoint: () => core.spawnPoint(),
    heightAt: (x, z) => core.heightAt(x, z),
    normalAt: (x, z, out = new THREE.Vector3()) => core.normalAt(x, z, out),
    biomeAt: (x, z) => core.biomeAt(x, z),
    grassDensityAt: (x, z) => core.grassDensityAt(x, z),
    flowerDensityAt: (x, z) => core.flowerDensityAt(x, z),
    waterAt: (x, z) => core.waterAt(x, z),
    chunkWater: (cx, cz) => core.chunkWater(cx, cz),
    loadedChunks: () => [...chunks.values()].filter(c => c.loaded).map(c => ({ cx: c.cx, cz: c.cz, lod: c.lod })).sort((a, b) => a.cx - b.cx || a.cz - b.cz),
    treesNear(pos, r) {
      const out = [];
      eachChunkNear(pos, r, c => { for (const t of c.trees) if (inR(t, pos, r)) out.push({ id: t.id, species: t.species, x: t.x, z: t.z, height: t.height, climbId: t.climbId }); });
      return out.sort((a, b) => d2(a, pos) - d2(b, pos));
    },
    /** Bushes within r of pos as soft camera occluders: {x, z, r (canopy radius), top (canopy top height)}. */
    bushesNear(pos, r) {
      const out = [];
      eachChunkNear(pos, r, c => { for (const b of c.bushes) if (inR(b, pos, r)) {
        const m = b.m, sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]);
        out.push({ x: b.x, z: b.z, r: 0.95 * sx, top: b.y + 1.2 * sy });
      } });
      return out;
    },
    landmarksNear(pos, r) {
      const out = [];
      eachChunkNear(pos, r, c => { for (const l of c.landmarks) if (inR(l.pos, pos, r)) out.push({ id: l.id, kind: l.kind, pos: { ...l.pos }, climbId: l.climbId }); });
      return out.sort((a, b) => d2(a.pos, pos) - d2(b.pos, pos));
    },
    serialize: () => null,
    deserialize: () => {},
    // ---- extras (not in the fixed interface; for D10/D11 tests) ----
    /** Hash of chunk (cx,cz)'s instance matrices: fresh (pure) by default, or of the loaded chunk with {loaded:true}. */
    contentHash(cx, cz, { loaded = false } = {}) {
      const c = loaded ? chunks.get(cx + ',' + cz)?.content : scatterChunk(core, ctx, models, cx, cz);
      if (!c) return null;
      const parts = [...c.trees, ...c.bushes, ...c.rocks.round, ...c.rocks.angular, ...(c.rocks.crag ?? []), ...c.logs, ...c.stumps, ...c.reeds].map(o => o.m.map(v => v.toFixed(4)).join(','));
      return hashString(parts.join(';')) + ':' + parts.length;
    },
    stats() {
      let trees = 0, climbTrees = 0, landmarks = 0, reeds = 0;
      for (const ch of chunks.values()) if (ch.content) { trees += ch.content.trees.length; climbTrees += ch.content.trees.filter(t => t.climbId).length; landmarks += ch.content.landmarks.length; reeds += ch.content.reeds.length; }
      const counts = pools ? Object.fromEntries(Object.entries(pools.pools).map(([k, p]) => [k, p.mesh.count])) : {};
      return { chunks: chunks.size, loaded: [...chunks.values()].filter(c => c.loaded).length, jobs: jobs.size, trees, climbTrees, landmarks, reeds, pools: counts };
    },
  };
  return api;
}
