// src/story/worldstate.js -- OWNER D7. Read-only views of other subsystems' state, through their SPEC interfaces
// only, plus the two local adapters D7 needs (see docs/notes-D7.md and .hnd/D7-spec-requests.md).
import { PLAYER_ID } from '../core/types.js';

export const possessive = n => (/s$/.test(n) ? n + "'" : n + "'s");

export function createWorldState(ctx) {
  const dispOverride = new Map();          // colonyId -> disposition set by an arc (adapter until D6 has a setter)

  const soc = () => ctx.society;
  const safe = (f, dflt) => { try { const v = f(); return v ?? dflt; } catch { return dflt; } };

  function colonies() {
    const list = safe(() => soc().colonies(), []);
    return list.map(c => dispOverride.has(c.id) ? { ...c, disposition: dispOverride.get(c.id) } : c);
  }
  function colony(id) { return colonies().find(c => c.id === id) || null; }

  /** Members of a colony: the colony's memberIds plus any living cat whose colonyId matches (kittens born later). */
  function members(colonyId) {
    const col = colony(colonyId); const ids = new Set(col?.memberIds || []);
    for (const c of ctx.cats.npcs ? ctx.cats.npcs() : []) if (c.colonyId === colonyId) ids.add(c.id);
    ids.delete(PLAYER_ID);
    return [...ids].filter(id => ctx.cats.get(id));
  }

  const stageOf = id => ctx.cats.get(id)?.stage ?? null;
  const trust = id => safe(() => soc().graph.trust(id), 20);
  const setTrust = (id, v) => { try { soc().graph.setTrust(id, v); } catch (e) { console.warn('story: setTrust', e); } };
  const respect = id => safe(() => soc().graph.respect(id), 0);
  const relation = (a, b) => safe(() => soc().graph.relation(a, b), 0);

  /** Highest-respect member (SC9 step 1), ties broken by the colony's own keystoneId, then by id. */
  function keystoneOf(colonyId) {
    const col = colony(colonyId); const ms = members(colonyId).filter(id => ctx.cats.get(id)?.stage !== 'kitten');
    if (!ms.length) return col?.keystoneId ?? null;
    let best = null, bestR = -Infinity;
    for (const id of ms) {
      const r = respect(id) + (id === col?.keystoneId ? 1e-6 : 0);
      if (r > bestR || (r === bestR && id < best)) { best = id; bestR = r; }
    }
    return best;
  }

  function hamlet(id) { return safe(() => ctx.settlements.hamlets(), []).find(h => h.id === id) || null; }
  function poi(id) { return id ? safe(() => ctx.settlements.poi(id), null) : null; }

  /** Home point of a cat: its home POI, else its colony's hamlet centre, else its current position. */
  function homeOf(cat) {
    const p = poi(cat.homePoiId); if (p) return { x: p.pos.x, z: p.pos.z, name: p.name || 'home', poiId: p.id };
    const col = colony(cat.colonyId); const h = col && hamlet(col.hamletId);
    if (h) return { x: h.center.x, z: h.center.z, name: h.name, poiId: null };
    return { x: cat.pos.x, z: cat.pos.z, name: col?.name ? `the ${possessive(col.name)} ground` : 'home', poiId: null };
  }

  /** Is `id` following the player? Uses followers() and snapshot().following, whichever D6 provides. */
  function followsPlayer(id) {
    if (safe(() => soc().followers(PLAYER_ID), []).includes(id)) return true;
    return safe(() => soc().snapshot(id)?.following, null) === PLAYER_ID;
  }
  function setFollow(id, leader) { try { soc().setFollow(id, leader); } catch (e) { console.warn('story: setFollow', e); } }

  /** Adapter: D6 owns colony disposition. Use society.setDisposition if present (requested), else remember it here. */
  function setDisposition(colonyId, d) {
    dispOverride.set(colonyId, d);
    try {
      if (typeof soc().setDisposition === 'function') soc().setDisposition(colonyId, d);
      else { const c = soc().colony(colonyId); if (c && typeof c === 'object') c.disposition = d; }
    } catch (e) { console.warn('story: setDisposition', e); }
  }

  /** Natural landmarks between rMin and rMax of `home`: D3 POIs first, then D2 landmarks. */
  function landmarksAround(home, rMin, rMax) {
    const out = [];
    const natural = new Set(['oak', 'rocks', 'pond', 'napSpot', 'woodpile', 'wall']);
    for (const p of safe(() => ctx.settlements.pois(), [])) {
      if (!natural.has(p.kind) || p.hamletId) continue;
      const d = Math.hypot(p.pos.x - home.x, p.pos.z - home.z);
      if (d >= rMin && d <= rMax) out.push({ x: p.pos.x, z: p.pos.z, kind: p.kind, name: p.name || null, src: p.id });
    }
    if (ctx.world.landmarksNear) {
      for (const l of safe(() => ctx.world.landmarksNear({ x: home.x, y: 0, z: home.z }, rMax), [])) {
        const d = Math.hypot(l.pos.x - home.x, l.pos.z - home.z);
        if (d >= rMin && d <= rMax) out.push({ x: l.pos.x, z: l.pos.z, kind: l.kind, name: null, src: l.id });
      }
    }
    out.sort((a, b) => (a.src < b.src ? -1 : a.src > b.src ? 1 : 0));   // load-order independent
    return out;
  }

  const biomeAt = (x, z) => safe(() => ctx.world.biomeAt(x, z).biome, 'meadow');
  const dry = (x, z) => !safe(() => ctx.world.waterAt && ctx.world.waterAt(x, z), null);
  const heightAt = (x, z) => safe(() => ctx.world.heightAt(x, z), 0);

  return { colonies, colony, members, stageOf, trust, setTrust, respect, relation, keystoneOf, hamlet, poi, homeOf,
    followsPlayer, setFollow, setDisposition, dispOverride, landmarksAround, biomeAt, dry, heightAt };
}
