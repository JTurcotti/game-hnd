// src/society/index.js -- OWNER D6 (Society). Facade: createSociety(ctx). Interface: docs/SPEC-systems.md "D6 Society".
// Modules: graph (trust/relations/respect/learned), territory (colonies, territories, schedules), mood (needs, mood,
// body language), actions (player actions, outcome table, introductions), ai (NPC state machine), prey (mice,
// butterflies), happenings (stand-off, storm, treed). Notes: docs/notes-D6.md.
import { PLAYER_ID, TRUST, RELATION } from '../core/types.js';
import { createGraph, clamp } from './graph.js';
import { createTerritory } from './territory.js';
import { updateNeeds, updateMood, composeExpr, startMouth } from './mood.js';
import { createActions } from './actions.js';
import { createAI } from './ai.js';
import { createPrey } from './prey.js';
import { createHappenings } from './happenings.js';

export function createSociety(ctx) {
  const THREE = ctx.THREE;
  const S = { ctx, t: 0, dt: 0, actionNo: 0, storm: false,
    player: { speed: 0, gait: 'trot', stillFor: 0, sneakT: -99, jumpEdge: false, sitting: false, sheltered: false, lookAt: null } };
  const follows = new Map();          // followerId -> leaderId
  const parentDay = new Map();        // catId -> absDays of last litter
  let lastConceiveDay = -1, focusCat = null, focusUntil = 0, focusOn = false;

  S.graph = createGraph(S);
  S.terr = createTerritory(S);
  S.leaderOf = id => follows.get(id) ?? null;
  S.followers = leaderId => [...follows].filter(([, l]) => l === leaderId).map(([f]) => f);
  S.setFollow = (followerId, leaderId) => {
    if (!followerId) return;
    if (leaderId) follows.set(followerId, leaderId); else follows.delete(followerId);
  };
  S.headOf = c => {
    if (!c) return null;
    try { const v = c.body?.headPosition?.(new THREE.Vector3()); if (v && Number.isFinite(v.x)) return { x: v.x, y: v.y, z: v.z }; } catch (e) { /* stub body */ }
    const s = ctx.genetics.scaleForAge?.(c.ageDays) ?? 1;
    return { x: c.pos.x + Math.sin(c.heading) * 0.2 * s, y: c.pos.y + 0.26 * s, z: c.pos.z + Math.cos(c.heading) * 0.2 * s };
  };
  S.vocal = (c, kind, intensity = 0.6) => {
    if (!c) return;
    if (c.stage === 'kitten' && kind === 'meow') kind = 'mew';
    ctx.events.emit('cat:vocal', { id: c.id, kind, intensity: clamp(intensity, 0, 1) });
    if (kind !== 'purr' && kind !== 'hiss' && !c.ai.mouth) startMouth(c, 'meow', kind === 'yowl' ? 1.1 : 0.45);
  };
  S.setFocusFor = (c, secs) => { focusCat = c.id; focusUntil = S.t + secs; };
  S.companyOf = c => {
    let n = 0;
    for (const o of ctx.cats.near(c.pos, 3, x => x !== c)) {
      if (c.isPlayer) { if (S.graph.befriended(o.id)) n++; }
      else if (o.isPlayer) { if (S.graph.trust(c.id) >= 45) n++; }
      else if (S.graph.relation(c.id, o.id) >= 20) n++;
    }
    return n;
  };
  S.markParent = id => parentDay.set(id, ctx.time.absDays);
  S.onBefriend = id => {
    const c = ctx.cats.get(id); if (!c) return;
    ctx.events.emit('social:befriend', { id });
    S.vocal(c, 'purr', 0.8); c.ai.greet = 5; c.ai.purrT = S.t + 4;
    // toast comes from D9 on social:befriend (D10 dedupe)
    // friends of a friend warm to you; that friend's rivals cool
    for (const o of ctx.cats.npcs()) {
      if (o.id === id) continue;
      const r = S.graph.relation(o.id, id);
      if (r >= RELATION.FRIEND) S.graph.addTrust(o.id, 5); else if (r <= RELATION.RIVAL) S.graph.addTrust(o.id, -3);
    }
  };
  S.hearMeow = p => {
    for (const c of ctx.cats.near(p.pos, 15, x => !x.isPlayer)) c.mood.interest = clamp(c.mood.interest + 0.12, 0, 1);
    S.happen.onMeow();
  };
  S.prey = createPrey(S);
  S.happen = createHappenings(S);
  S.ai = createAI(S);
  S.startFlee = (c, from, secs) => S.ai.startFlee(c, from, secs);
  const actions = createActions(S);

  ctx.scene?.add(S.prey.group);

  function trackPlayer(dt) {
    const p = ctx.cats.player; if (!p) return;
    const P = S.player, sp = p.motion?.speed ?? 0;
    P.speed = sp; P.gait = p.intent?.gait ?? 'trot';
    if (sp > 0.3) { P.stillFor = 0; P.sitting = false; } else P.stillFor += dt;
    if ((P.gait === 'sneak' && Math.hypot(p.intent.move.x, p.intent.move.z) > 0.05) || ctx.input?.held?.('sneak')) P.sneakT = S.t;
    P.jumpEdge = !!p.intent?.jump;
    P.sheltered = S.storm && S.happen.inShelter(p);
    const f = actions.focusTarget(); P.lookAt = f ? S.headOf(ctx.cats.get(f)) : null;
  }

  function matingCheck() {
    const day = Math.floor(ctx.time.absDays); if (day === lastConceiveDay) return;
    const preg = new Set((ctx.genetics.pregnancies?.() ?? []).map(x => x.motherId));
    const g = S.graph, recent = id => ctx.time.absDays - (parentDay.get(id) ?? -99) < 3;
    const adults = ctx.cats.npcs().filter(c => c.stage === 'adult' && g.befriended(c.id) && !recent(c.id));
    for (const f of adults) if (f.sex === 'F' && !preg.has(f.id)) for (const m of adults) {
      if (m.sex !== 'M' || g.relation(f.id, m.id) < 50 || g.relation(m.id, f.id) < 50) continue;
      try { ctx.genetics.conceive(f.id, m.id, {}); } catch (e) { console.error('[society] conceive', e); }
      lastConceiveDay = day; S.markParent(f.id); S.markParent(m.id); return;
    }
  }

  const api = {
    graph: S.graph,
    start() {
      ctx.events.on('weather:change', e => S.happen.onWeather(e));
      ctx.events.on('lightning', e => S.happen.onLightning(e ?? {}));
      ctx.events.on('time:hour', () => matingCheck());
      ctx.events.on('cat:born', e => { S.markParent(e.motherId); if (e.fatherId) S.markParent(e.fatherId); });
      ctx.events.on('cat:remove', ({ id }) => { follows.delete(id); for (const [f, l] of [...follows]) if (l === id) follows.delete(f); S.graph.removeCat(id); });
      S.terr.start();
      S.ai.placeGreeter();                       // C1-18 (D15): one awake, curious cat near the spawn
      if (ctx.weather?.state?.kind === 'storm') S.happen.onWeather({ from: 'clear', to: 'storm' });
    },
    initCat(cat, opts = {}) {
      cat.ai = cat.ai ?? {};
      if (cat.isPlayer) { if (opts.trust !== undefined) S.graph.setTrust(cat.id, opts.trust); return; }
      if (!cat.colonyId && cat.motherId) cat.colonyId = ctx.cats.get(cat.motherId)?.colonyId ?? null;
      S.terr.assign(cat, opts);
    },
    update(dt) {
      if (!(dt > 0)) return;
      S.dt = dt; S.t += dt;
      try {
        trackPlayer(dt);
        S.prey.update(dt);
        S.happen.update(dt);
        for (const c of ctx.cats.all()) {
          if (c.flags?.photoHold) continue;
          updateNeeds(S, c, dt);
          if (!c.isPlayer) { updateMood(S, c, dt); S.ai.update(c, dt); }
          composeExpr(S, c, dt);
        }
        // DoF on the cat being interacted with
        const on = focusCat && S.t < focusUntil && ctx.cats.get(focusCat);
        if (on) { ctx.render?.setFocus?.(S.headOf(ctx.cats.get(focusCat))); focusOn = true; }
        else if (focusOn) { ctx.render?.setFocus?.(null); focusOn = false; focusCat = null; }
      } catch (e) { console.error('[society] update', e); }
    },
    focusTarget: () => actions.focusTarget(),
    cycleTarget: () => actions.cycleTarget(),
    availableActions: targetId => actions.availableActions(targetId),
    playerAction: (actionId, targetId) => {
      try { return actions.playerAction(actionId, targetId); }
      catch (e) { console.error('[society] action', e); return { ok: false, outcome: 'na', trustDelta: 0, text: 'error' }; }
    },
    colonies: () => S.terr.list(),
    colony: id => S.terr.list().find(c => c.id === id) ?? null,
    setDisposition: (colonyId, d) => S.terr.setDisposition(colonyId, d),
    setFollow: (followerId, leaderId) => S.setFollow(followerId, leaderId ?? null),
    followers: leaderId => S.followers(leaderId ?? PLAYER_ID),
    learned: catId => S.graph.learned(catId),
    happen: (kind, opts = {}) => { try { return S.happen.happen(kind, opts); } catch (e) { console.error('[society] happen', e); return null; } },
    happenings: () => S.happen.list(),
    setAutoHappenings: on => S.happen.setAuto(on),
    prey: { list: () => S.prey.list(), spawn: (kind, pos) => S.prey.spawn(kind, pos), get: id => S.prey.get(id) },
    /** Coarse skip: needs reset to schedule, trust and relation drift, mating checks, cats placed per schedule. */
    fastForward(days) {
      if (!(days > 0)) return;
      const g = S.graph;
      S.happen.endAll('skipped');
      for (const c of ctx.cats.npcs()) {
        Object.assign(c.needs, { hunger: 0.8, energy: 0.8, social: 0.65, comfort: 0.85 });
        const tr = g.trust(c.id);
        if (tr >= TRUST.BEFRIEND) g.setTrust(c.id, Math.max(TRUST.BEFRIEND, tr - 0.5 * days), true);
        else g.setTrust(c.id, tr + clamp(TRUST.START_DEFAULT - tr, -days, days), true);
        c.ai.fleeUntil = 0; c.ai.interactUntil = 0; c.ai.until = 0; c.ai.goal = null;
        if (!S.leaderOf(c.id) && !(c.stage === 'kitten' && c.motherId) && !c.flags.lost && !c.flags.photoHold) {
          const act = c.ai.schedule?.[ctx.time.phase] ?? 'wander';
          const sp = c.ai.spots?.[act === 'nap' ? 'nap' : act === 'social' ? 'social' : act === 'shelter' ? 'shelter' : 'home'];
          if (sp) { const x = sp.x + Math.sin(c.id.length + days) * 1.5, z = sp.z + Math.cos(c.id.length * 3 + days); c.pos.set(x, ctx.world.heightAt(x, z), z); }
        }
      }
      for (const e of g.edges()) if (Math.abs(e.relation) < RELATION.FRIEND && e.relation > RELATION.RIVAL) g.setRelation(e.from, e.to, e.relation - Math.sign(e.relation) * Math.min(Math.abs(e.relation), days), true);
      for (const c of ctx.cats.npcs()) if (c.stage === 'kitten' && c.motherId && !S.leaderOf(c.id)) { const m = ctx.cats.get(c.motherId); if (m) c.pos.set(m.pos.x + 0.8, m.pos.y, m.pos.z + 0.4); }
      for (let d = 0; d < Math.min(5, Math.ceil(days)); d++) { lastConceiveDay = -1; matingCheck(); }
    },
    snapshot(id) {
      const c = ctx.cats.get(id); if (!c) return {};
      if (c.isPlayer) return { following: null, leading: S.followers(id), target: actions.focusTarget(), happening: null, schedule: null, learnedCount: 0 };
      return { following: S.leaderOf(id), leading: S.followers(id), target: c.ai.preyId ?? null, happening: S.happen.activeFor(id),
        schedule: c.ai.schedule ? { ...c.ai.schedule, now: c.ai.act ?? null } : null, learnedCount: S.graph.learned(id).length,
        met: !!c.ai.met, coax: c.ai.coax ?? 0, wary: !!c.ai.wary, greeter: !!c.ai.wasGreeter };
    },
    serialize: () => {
      const gs = S.graph.serialize();
      return { trust: gs.trust, relations: gs.relations, colonies: S.terr.serialize(), learned: gs.learned, happenings: S.happen.serialize(),
        follows: Object.fromEntries(follows), respectBonus: gs.respectBonus, met: ctx.cats.npcs().filter(c => c.ai.met).map(c => c.id),
        parents: Object.fromEntries(parentDay), lastConceiveDay };
    },
    deserialize(o) {
      if (!o) return;
      S.graph.deserialize(o);
      S.terr.deserialize(o.colonies);
      S.happen.deserialize(o.happenings);
      follows.clear(); for (const [f, l] of Object.entries(o.follows ?? {})) if (ctx.cats.get(f) && ctx.cats.get(l)) follows.set(f, l);
      for (const id of o.met ?? []) { const c = ctx.cats.get(id); if (c) c.ai.met = true; }
      parentDay.clear(); for (const [k, v] of Object.entries(o.parents ?? {})) parentDay.set(k, v);
      lastConceiveDay = o.lastConceiveDay ?? -1;
    },
    /** Builder test hook (not part of the contract). */
    _S: S,
  };
  return api;
}
