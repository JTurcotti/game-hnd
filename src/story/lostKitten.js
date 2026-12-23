// src/story/lostKitten.js -- OWNER D7. The "Lost kitten" arc: plan (actors, places, texts from world state),
// per-tick stage checks, test advance, and withdrawal. Stages: 0 hear, 1 find, 2 calm, 3 lead, 4 home.
import { PLAYER_ID } from '../core/types.js';
import { compass, distWords, terrainBetween, landmarkName, lostKittenStages, lmAt } from './text.js';

export const LK = { MIN: 120, MAX: 250, START_R: 40, FIND_R: 3, CALM_TRUST: 40, HOME_R: 6, ASK_R: 10,
  NEAR_R: 15, ALONE_DAYS: 1, MEW_EVERY: 4, MEW_HEAR_R: 80, MOTHER_TRUST: 70, REWARD: 25 };

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const KIND_FOR_BIOME = { meadow: 'hollow', woodland: 'log', rocky: 'rise', wetland: 'reeds' };

/** Choose the mother (a female adult member, preferring one with a kitten) and a kitten of hers, if any. */
function chooseFamily(ctx, ws, rng, colonyId) {
  const cats = ws.members(colonyId).map(id => ctx.cats.get(id)).filter(Boolean);
  const adults = cats.filter(c => c.stage === 'adult' || c.stage === 'elder');
  if (!adults.length) return null;
  const kittenOf = m => cats.find(k => k.motherId === m.id && k.stage === 'kitten' && !k.flags?.lost);
  const females = adults.filter(c => c.sex === 'F');
  const withKit = females.filter(kittenOf);
  const mother = withKit.length ? rng.pick(withKit) : rng.pick(females.length ? females : adults);
  return { mother, kitten: kittenOf(mother) || null, adults };
}

/** Pick the lost position: a seeded natural landmark 120-250 m from home (or at opts.distance), dry ground. */
function chooseLostPos(ctx, ws, rng, home, opts) {
  let rMin = LK.MIN, rMax = LK.MAX;
  if (opts.distance) { const d = Math.max(LK.MIN, Math.min(LK.MAX, +opts.distance)); rMin = Math.max(LK.MIN, d - 10); rMax = Math.min(LK.MAX, d + 10); }
  const homeBiome = ws.biomeAt(home.x, home.z);
  const lms = ws.landmarksAround(home, rMin, rMax).filter(l => ws.dry(l.x, l.z));
  if (lms.length) {
    const l = rng.pick(lms); const biome = ws.biomeAt(l.x, l.z);
    return { x: l.x, z: l.z, kind: l.kind, biome, name: l.name || landmarkName(rng, l.kind, biome) };
  }
  // No catalogued landmark in range: read the terrain instead. Sample bearings, prefer a change of biome and
  // a noticeable rise or hollow (the place a kitten would end up), always dry.
  let best = null;
  for (let i = 0; i < 24; i++) {
    const a = rng.range(0, Math.PI * 2), d = rng.range(rMin, rMax);
    const x = home.x + Math.sin(a) * d, z = home.z + Math.cos(a) * d;
    if (!ws.dry(x, z)) continue;
    const y = ws.heightAt(x, z), around = (ws.heightAt(x + 6, z) + ws.heightAt(x - 6, z) + ws.heightAt(x, z + 6) + ws.heightAt(x, z - 6)) / 4;
    const biome = ws.biomeAt(x, z);
    const score = (biome !== homeBiome ? 1 : 0) + Math.min(1, Math.abs(y - around) / 2) + rng.next() * 0.3;
    if (!best || score > best.score) best = { x, z, biome, score, relief: y - around };
  }
  if (!best) { const a = rng.range(0, Math.PI * 2), d = (rMin + rMax) / 2; best = { x: home.x + Math.sin(a) * d, z: home.z + Math.cos(a) * d, biome: homeBiome, relief: 0 }; }
  const kind = best.relief > 0.6 ? 'rise' : best.relief < -0.6 ? 'hollow' : (KIND_FOR_BIOME[best.biome] || 'hollow');
  return { x: best.x, z: best.z, kind, biome: best.biome, name: landmarkName(rng, kind, best.biome) };
}

/** Fill an arc (state 'offered') for colonyId: chooses actors and places, spawns or flags the kitten. */
export function planLostKitten(ctx, ws, rng, arc, colonyId, opts = {}) {
  const col = ws.colony(colonyId); if (!col) return false;
  const fam = chooseFamily(ctx, ws, rng, colonyId); if (!fam) return false;
  const { mother } = fam; const home = ws.homeOf(mother);
  const lp = chooseLostPos(ctx, ws, rng, home, opts);
  let kitten = fam.kitten, fresh = false;
  if (!kitten) {
    const fathers = fam.adults.filter(c => c.sex === 'M' && c.id !== mother.id)
      .sort((a, b) => ws.relation(mother.id, b.id) - ws.relation(mother.id, a.id) || (a.id < b.id ? -1 : 1));
    const father = fathers[0] || null;
    let kit = null;
    try { if (father) kit = ctx.genetics.breed(mother, father, rng)?.[0] || null; } catch (e) { console.warn('story: breed', e); }
    const sex = kit?.sex || (rng.chance(0.5) ? 'F' : 'M');
    const o = { sex, bornDay: ctx.time.absDays - rng.range(0.3, 1.5), motherId: mother.id, fatherId: father?.id ?? null,
      colonyId, homePoiId: mother.homePoiId, pos: { x: lp.x, z: lp.z }, trust: 10, flags: {} };
    if (kit?.genome) { o.genome = kit.genome; o.traits = kit.traits; }
    else { try { o.genome = ctx.genetics.randomGenome(rng, sex); } catch { /* spawn falls back */ } }
    kitten = ctx.cats.spawn(o); fresh = true;
  } else {
    kitten.pos.set(lp.x, ws.heightAt(lp.x, lp.z), lp.z);
    ws.setTrust(kitten.id, Math.min(ws.trust(kitten.id), 15));          // lost and frightened
    ws.setFollow(kitten.id, null);
  }
  kitten.flags.lost = true; kitten.flags.arc = { arcId: arc.id, role: 'kitten' };
  mother.flags.arc = { arcId: arc.id, role: 'mother', ask: false };
  const t = terrainBetween(ctx.world, home, lp), tb = terrainBetween(ctx.world, lp, home);
  const v = { kitten: kitten.name, mother: mother.name, msex: mother.sex, ksex: kitten.sex, colony: col.name,
    home: home.name, landmark: lp.name, dir: compass(home, lp), dist: distWords(dist(home, lp)),
    terrain: t.phrase, terrainBack: tb.phrase };
  Object.assign(arc, {
    state: 'offered', stage: 0, stages: lostKittenStages(rng, v),
    actors: { kittenId: kitten.id, motherId: mother.id, colonyId },
    places: { homePoiId: home.poiId ?? mother.homePoiId ?? null, home: { x: home.x, z: home.z },
      lostPos: { x: +lp.x.toFixed(2), z: +lp.z.toFixed(2) }, landmark: lp.name, biomes: t.biomes },
    offeredDay: ctx.time.absDays, reward: { standing: LK.REWARD },
    vars: { kitten: v.kitten, mother: v.mother, colony: v.colony, home: v.home, landmark: v.landmark, dir: v.dir, lmAt: lmAt(lp.kind) },
    fresh, lastNearDay: null, mewAt: 0,
  });
  return true;
}

/** Undo an offered (not yet started) arc: remove a freshly spawned kitten, or send the mother's own kitten home. */
export function withdrawLostKitten(ctx, ws, arc) {
  const k = ctx.cats.get(arc.actors.kittenId), m = ctx.cats.get(arc.actors.motherId);
  if (k) {
    if (arc.fresh) ctx.cats.remove(k.id);
    else { delete k.flags.lost; delete k.flags.arc; if (m) k.pos.set(m.pos.x + 0.8, m.pos.y, m.pos.z + 0.8); }
  }
  if (m && m.flags.arc?.arcId === arc.id) delete m.flags.arc;
}

function mew(ctx, arc, k, intensity) {
  ctx.events.emit('cat:vocal', { id: k.id, kind: 'mew', intensity });
  arc.mewAt = ctx.time.absDays;
}

/** One stage check. env: {ctx, ws, begin(arc), stageDone(arc), complete(arc), fail(arc, why), note(arc, kind)} */
export function tickLostKitten(env, arc) {
  const { ctx, ws } = env, now = ctx.time.absDays;
  const k = ctx.cats.get(arc.actors.kittenId), m = ctx.cats.get(arc.actors.motherId), p = ctx.cats.player;
  if (!k || !m || !p) { env.fail(arc, 'gone'); return; }
  const dK = dist(p.pos, k.pos);
  if (arc.state === 'offered') {
    if (dK <= LK.START_R) { env.begin(arc); mew(ctx, arc, k, 0.8); return; }
    if (dist(p.pos, m.pos) <= LK.ASK_R && ws.trust(m.id) >= 15) {
      m.flags.arc = { arcId: arc.id, role: 'mother', ask: true };
      ctx.events.emit('cat:vocal', { id: m.id, kind: 'yowl', intensity: 0.7 });
      env.note(arc, 'lkAsk'); env.begin(arc);
    }
    return;
  }
  // active
  if (arc.stage <= 2 && dK <= LK.MEW_HEAR_R && (now - arc.mewAt) * 360 >= LK.MEW_EVERY) mew(ctx, arc, k, arc.stage === 2 ? 0.4 : 0.8);
  if (arc.stage >= 2) {
    if (dK <= LK.NEAR_R || ws.followsPlayer(k.id)) arc.lastNearDay = now;
    else if (arc.lastNearDay != null && now - arc.lastNearDay > LK.ALONE_DAYS) { fetchHome(ctx, ws, arc, k, m); env.fail(arc, 'alone'); return; }
  }
  const id = arc.stages[arc.stage]?.id;
  if (id === 'find' && dK <= LK.FIND_R) { arc.lastNearDay = now; env.stageDone(arc); }
  else if (id === 'calm' && ws.trust(k.id) >= LK.CALM_TRUST) env.stageDone(arc);
  else if (id === 'lead' && ws.followsPlayer(k.id)) env.stageDone(arc);
  else if (id === 'home' && dist(k.pos, m.pos) <= LK.HOME_R) { env.stageDone(arc); finishLostKitten(env, arc); }
}

function fetchHome(ctx, ws, arc, k, m) {
  k.pos.set(m.pos.x + 0.8, m.pos.y, m.pos.z + 0.6);
  delete k.flags.lost; delete k.flags.arc;
  if (m.flags.arc?.arcId === arc.id) delete m.flags.arc;
  if (ws.followsPlayer(k.id)) ws.setFollow(k.id, null);
}

export function finishLostKitten(env, arc) {
  const { ctx, ws } = env;
  const k = ctx.cats.get(arc.actors.kittenId), m = ctx.cats.get(arc.actors.motherId);
  if (m) { ws.setTrust(m.id, Math.max(ws.trust(m.id), LK.MOTHER_TRUST)); if (m.flags.arc?.arcId === arc.id) delete m.flags.arc; }
  if (k) { delete k.flags.lost; delete k.flags.arc; if (ws.followsPlayer(k.id)) ws.setFollow(k.id, null); }
  env.complete(arc);
}

/** Test hook: complete the current stage after fulfilling its preconditions. */
export function advanceLostKitten(env, arc) {
  const { ctx, ws } = env;
  const k = ctx.cats.get(arc.actors.kittenId), m = ctx.cats.get(arc.actors.motherId), p = ctx.cats.player;
  if (!k || !m) return false;
  if (arc.state === 'offered') { env.begin(arc); mew(ctx, arc, k, 0.8); return true; }
  const id = arc.stages[arc.stage]?.id;
  if (id === 'find') { k.pos.set(p.pos.x + 1.5, k.pos.y, p.pos.z + 1.5); arc.lastNearDay = ctx.time.absDays; }
  else if (id === 'calm') ws.setTrust(k.id, Math.max(ws.trust(k.id), LK.CALM_TRUST));
  else if (id === 'lead') ws.setFollow(k.id, PLAYER_ID);
  else if (id === 'home') k.pos.set(m.pos.x + 1, m.pos.y, m.pos.z + 1);
  else return false;
  env.stageDone(arc);
  if (id === 'home') finishLostKitten(env, arc);
  return true;
}
