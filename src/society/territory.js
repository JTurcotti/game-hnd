// src/society/territory.js -- OWNER D6. Colonies (one per hamlet), territories, daily schedules, start spawning.
// Falls back to synthetic territories ('soc:' POIs around spawn) when settlements has no hamlets (stub D3).
import { NPC_COUNT, TRUST, PLAYER_ID } from '../core/types.js';
import { clamp, dist2d } from './graph.js';

const SYN_NAMES = ['Thornbrook', 'Ashby Hollow', 'Mossgate', 'Wrenfield', 'Coldharbour', 'Elderleigh'];

export function createTerritory(S) {
  const { ctx } = S;
  const colonies = new Map();          // id -> {id, name, hamletId, memberIds, keystoneId, disposition, center, radius}
  const synthetic = [];                // fallback POIs (only when D3 gives no hamlets)

  const T = {
    colonies,
    synthetic,
    poi(id) { return synthetic.find(p => p.id === id) ?? ctx.settlements.poi?.(id) ?? null; },
    poisNear(pos, r, kind) {
      const real = ctx.settlements.poisNear?.(pos, r, kind) ?? [];
      if (real.length || !synthetic.length) return real;
      return synthetic.filter(p => (!kind || p.kind === kind) && dist2d(p.pos, pos) <= r)
        .sort((a, b) => dist2d(a.pos, pos) - dist2d(b.pos, pos));
    },
    shelters(pos, r) {
      const real = (ctx.settlements.poisNear?.(pos, r) ?? []).filter(p => p.shelter);
      const all = real.length ? real : synthetic.filter(p => p.shelter);
      return all.filter(p => dist2d(p.pos, pos) <= r).sort((a, b) => dist2d(a.pos, pos) - dist2d(b.pos, pos));
    },
    colonyOf: id => colonies.get(ctx.cats.get(id)?.colonyId) ?? null,
    list() {
      return [...colonies.values()].map(c => ({ id: c.id, name: c.name, hamletId: c.hamletId, memberIds: T.members(c.id),
        keystoneId: T.keystone(c.id), disposition: c.disposition }));
    },
    members: colId => ctx.cats.npcs().filter(c => c.colonyId === colId).map(c => c.id),
    keystone(colId) {
      let best = null, bv = -Infinity;
      for (const id of T.members(colId)) { const c = ctx.cats.get(id); if (c.stage === 'kitten') continue; const r = S.graph.respect(id); if (r > bv) { bv = r; best = id; } }
      return best;
    },

    /** Build colonies from hamlets (or synthetic ones), then spawn the NPCs. */
    start() {
      const rng = ctx.rngFor('society', 'init');
      let hamlets = ctx.settlements.hamlets?.() ?? [];
      if (!hamlets.length) hamlets = makeSynthetic(rng);
      hamlets.forEach((h, i) => colonies.set('col' + i, { id: 'col' + i, name: h.name, hamletId: h.id,
        center: { x: h.center.x, z: h.center.z }, radius: h.radius ?? 25, disposition: 'open' }));
      const cols = [...colonies.values()];
      // one or two wary colonies, never the start hamlet when there is a choice
      const nWary = cols.length >= 4 ? 2 : 1, cand = cols.length > 1 ? cols.slice(1) : cols;
      rng.shuffle(cand).slice(0, nWary).forEach(c => { c.disposition = 'wary'; });
      // 12 NPCs: one stray, the rest round-robin (the start colony first)
      const spawned = [];
      for (let i = 0; i < NPC_COUNT; i++) {
        const col = i === NPC_COUNT - 1 ? null : cols[i % cols.length];
        const home = col ? pickHome(col, rng) : null;
        const c0 = col ? col.center : strayCenter(cols, rng);
        const a = rng.range(0, Math.PI * 2), r = rng.range(2, 9);
        const x = (home?.pos.x ?? c0.x) + Math.sin(a) * r, z = (home?.pos.z ?? c0.z) + Math.cos(a) * r;
        const cat = ctx.cats.spawn({ pos: { x, z }, heading: rng.range(-Math.PI, Math.PI), ageDays: rng.range(6, 30),
          colonyId: col?.id ?? null, homePoiId: home?.id ?? null, _strayCenter: col ? null : c0 });
        spawned.push(cat);
      }
      seedRelations(rng, spawned);
      seedKittens(rng);
    },

    /** Per-cat territory + schedule (called from initCat). */
    assign(cat, opts) {
      const rng = ctx.rngFor('society', 'cat', cat.id);
      const col = colonies.get(cat.colonyId);
      const mother = cat.motherId ? ctx.cats.get(cat.motherId) : null;
      if (!cat.homePoiId && mother) cat.homePoiId = mother.homePoiId;
      const home = cat.homePoiId ? T.poi(cat.homePoiId) : null;
      const center = home?.pos ?? col?.center ?? opts._strayCenter ?? { x: cat.pos.x, z: cat.pos.z };
      const t = cat.traits;
      const ai = cat.ai;
      ai.home = { x: center.x, z: center.z };
      ai.radius = col ? clamp(col.radius + rng.range(8, 18), 18, 45) : 35;
      const nap = T.poisNear(center, 60, 'napSpot')[0];
      const shelter = T.shelters(center, 120)[0];
      const a = rng.range(0, Math.PI * 2), d = rng.range(12, 26);
      ai.spots = {
        home: ai.home,
        nap: nap ? { x: nap.pos.x, z: nap.pos.z } : { x: center.x + rng.range(-6, 6), z: center.z + rng.range(-6, 6) },
        hunt: { x: center.x + Math.sin(a) * d, z: center.z + Math.cos(a) * d },
        social: col ? { x: col.center.x, z: col.center.z } : ai.home,
        shelter: shelter ? { x: shelter.pos.x, z: shelter.pos.z } : ai.home,
      };
      ai.schedule = {
        night: t.boldness > 0.75 ? 'hunt' : 'shelter',
        dawn: t.boldness > 0.35 ? 'hunt' : 'groom',
        noon: rng.chance(0.75) ? 'nap' : 'groom',
        golden: t.playfulness > 0.6 ? 'play' : 'wander',
        dusk: t.sociability > 0.35 ? 'social' : 'wander',
      };
      if (!S.graph.hasTrust(cat.id) || opts.trust !== undefined) {
        let tr = opts.trust;
        if (tr === undefined) tr = !col ? 15 : TRUST.START_DEFAULT + (col.disposition === 'wary' ? -10 : 10);
        S.graph.setTrust(cat.id, tr, true);
      }
      // kittens and cats spawned later: warm to colony mates
      if (col) for (const m of T.members(col.id)) if (m !== cat.id && S.graph.relation(cat.id, m) === 0) {
        const v = mother && (m === mother.id) ? 80 : rng.int(10, 50);
        S.graph.setRelation(cat.id, m, v, true);
        if (S.graph.relation(m, cat.id) === 0) S.graph.setRelation(m, cat.id, mother && m === mother.id ? 85 : rng.int(10, 50), true);
      }
    },
    serialize: () => [...colonies.values()].map(c => ({ ...c })),
    deserialize(list) { if (!list?.length) return; colonies.clear(); for (const c of list) colonies.set(c.id, { ...c }); },
    setDisposition(colId, d) { const c = colonies.get(colId); if (c) c.disposition = d; },
  };

  function makeSynthetic(rng) {
    const sp = ctx.world.spawnPoint(), out = [];
    const n = 4, a0 = rng.range(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + i * Math.PI * 2 / n, r = i === 0 ? 14 : 34;
      const cx = sp.x + Math.sin(a) * r, cz = sp.z + Math.cos(a) * r, y = ctx.world.heightAt(cx, cz);
      const hid = 'soc:h' + i;
      synthetic.push({ id: `soc:barn:${i}`, kind: 'barn', name: `${SYN_NAMES[i]} barn`, pos: { x: cx, y, z: cz }, radius: 5,
        hamletId: hid, shelter: true, capacity: 8, sunny: false, tags: ['synthetic'] });
      const nx = cx + Math.sin(a + 1.3) * 9, nz = cz + Math.cos(a + 1.3) * 9;
      synthetic.push({ id: `soc:nap:${i}`, kind: 'napSpot', name: `${SYN_NAMES[i]} sunny bank`, pos: { x: nx, y: ctx.world.heightAt(nx, nz), z: nz },
        radius: 2.5, hamletId: hid, shelter: false, capacity: 3, sunny: true, tags: ['synthetic'] });
      const gx = cx + Math.sin(a - 1.4) * 8, gz = cz + Math.cos(a - 1.4) * 8;
      synthetic.push({ id: `soc:garden:${i}`, kind: 'garden', name: `${SYN_NAMES[i]} garden`, pos: { x: gx, y: ctx.world.heightAt(gx, gz), z: gz },
        radius: 4, hamletId: hid, shelter: false, capacity: 0, sunny: true, tags: ['synthetic'] });
      out.push({ id: hid, name: SYN_NAMES[i], center: { x: cx, z: cz }, radius: 14, poiIds: [] });
    }
    return out;
  }

  function pickHome(col, rng) {
    const ps = T.poisNear(col.center, col.radius + 20).filter(p => ['barn', 'napSpot', 'garden'].includes(p.kind));
    return ps.length ? rng.pick(ps) : null;
  }
  function strayCenter(cols, rng) {
    // between two territories: a stray lives on the edges
    const a = cols[0].center, b = cols[cols.length > 1 ? 1 : 0].center;
    return { x: (a.x + b.x) / 2 + rng.range(-8, 8), z: (a.z + b.z) / 2 + rng.range(-8, 8) };
  }

  function seedRelations(rng, cats) {
    const g = S.graph;
    for (const a of cats) for (const b of cats) {
      if (a === b) continue;
      if (a.colonyId && a.colonyId === b.colonyId) g.setRelation(a.id, b.id, rng.int(10, 50), true);
      else g.setRelation(a.id, b.id, rng.int(-10, 15), true);
    }
    // 1-2 rival pairs in neighbouring territories
    const cols = [...colonies.values()]; if (cols.length < 2) return;
    const nPairs = rng.chance(0.5) ? 2 : 1;
    const used = new Set();
    for (let p = 0; p < nPairs; p++) {
      const ca = cols[p % cols.length];
      const cb = cols.filter(c => c !== ca).sort((x, y) => dist2d(x.center, ca.center) - dist2d(y.center, ca.center))[0];
      const A = cats.filter(c => c.colonyId === ca.id && !used.has(c.id)), B = cats.filter(c => c.colonyId === cb.id && !used.has(c.id));
      if (!A.length || !B.length) continue;
      const a = rng.pick(A), b = rng.pick(B); used.add(a.id); used.add(b.id);
      g.setRelation(a.id, b.id, rng.int(-75, -40), true); g.setRelation(b.id, a.id, rng.int(-70, -35), true);
    }
  }

  function seedKittens(rng) {
    const cols = [...colonies.values()], n = rng.chance(0.5) ? 2 : 1;
    for (let i = 0; i < n && i < cols.length; i++) {
      const col = cols[i === 0 ? 0 : 1 + rng.int(0, cols.length - 2)];
      const mates = T.members(col.id).map(id => ctx.cats.get(id));
      const mother = mates.find(c => c.sex === 'F'), father = mates.find(c => c.sex === 'M') ?? ctx.cats.npcs().find(c => c.sex === 'M');
      if (!mother) continue;
      let kit = null;
      try { kit = father ? ctx.genetics.breed(mother, father, ctx.rngFor('society', 'kitten', i))?.[0] : null; } catch (e) { kit = null; }
      const k = ctx.cats.spawn({ ...(kit ? { sex: kit.sex, genome: kit.genome, traits: kit.traits } : {}),
        ageDays: rng.range(0.4, 1.6), motherId: mother.id, fatherId: father?.id ?? null, colonyId: col.id, homePoiId: mother.homePoiId,
        pos: { x: mother.pos.x + 0.8, z: mother.pos.z + 0.5 } });
      S.markParent?.(mother.id); if (father) S.markParent?.(father.id);
      void k;
    }
  }
  void PLAYER_ID;
  return T;
}
