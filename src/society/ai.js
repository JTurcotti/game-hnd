// src/society/ai.js -- OWNER D6. NPC behaviour: the state machine, schedules, following, reactions to the player.
// Priority each frame: photoHold > happening role > flee > storm shelter > eat > follow > play/interact
//   > kitten-with-mother > urgent needs (hunt, nap) > reactions to the player > the daily schedule.
import { PLAYER_ID } from '../core/types.js';
import { clamp, dist2d, facingCos } from './graph.js';
import { pulse } from './mood.js';
import { hash01, hashString } from '../core/rng.js';

export function createAI(S) {
  const { ctx } = S;
  const rnd = (c, salt) => hash01(hashString(c.id), Math.floor(S.t * 0.25) + (c.ai.rn = (c.ai.rn ?? 0) + 1), salt);

  function setState(c, st) {
    if (c.state === st) return;
    const from = c.state; c.state = st; c.ai.stateT = S.t;
    ctx.events.emit('cat:state', { id: c.id, state: st, from });
  }
  /** Steer toward pt. Returns true when within stop radius (intent zeroed). */
  function moveTo(c, pt, gait = 'walk', stop = 0.8) {
    const dx = pt.x - c.pos.x, dz = pt.z - c.pos.z, d = Math.hypot(dx, dz);
    const it = c.intent;
    if (d <= stop) { it.move.x = 0; it.move.z = 0; return true; }
    const slow = d < stop + 1 ? Math.max(0.35, (d - stop)) : 1;
    it.move.x = dx / d * slow; it.move.z = dz / d * slow; it.gait = gait; it.face = null;
    // stuck detection: replan if barely moving for 3 s
    const ai = c.ai;
    if ((c.motion.speed ?? 1) < 0.05) { ai.stuck = (ai.stuck ?? 0) + S.dt; if (ai.stuck > 3) { ai.stuck = 0; ai.goal = null; ai.until = 0; } }
    else ai.stuck = 0;
    return false;
  }
  function still(c, facePt) {
    c.intent.move.x = 0; c.intent.move.z = 0;
    c.intent.face = facePt ? { x: facePt.x - c.pos.x, z: facePt.z - c.pos.z } : null;
  }
  function randomIn(c, center, r, salt) {
    const a = rnd(c, salt) * Math.PI * 2, d = Math.sqrt(rnd(c, salt + 1)) * r;
    return { x: center.x + Math.sin(a) * d, z: center.z + Math.cos(a) * d };
  }

  function startFlee(c, from, secs = 4) {
    c.ai.fleeUntil = S.t + secs; c.ai.fleeFrom = { x: from.x, z: from.z }; c.ai.fleeGait = 'run';
    pulse(c, { fear: 0.3 });
    if (S.leaderOf(c.id) === PLAYER_ID && c.mood.fear > 0.8) S.setFollow(c.id, null);
  }

  /** Effects of the player's presence and movement on one NPC. */
  function sensePlayer(c, dt) {
    const p = ctx.cats.player, ai = c.ai, g = S.graph;
    const d = Math.hypot(p.pos.x - c.pos.x, p.pos.z - c.pos.z);
    ai.playerDist = d;
    if (!ai.met && d < 10) {   // first meeting: coloured by the cats you have befriended
      ai.met = true;
      let sum = 0, best = null;
      for (const f of ctx.cats.npcs()) if (f !== c && g.befriended(f.id)) { const r = g.relation(c.id, f.id); sum += r; if (!best || Math.abs(r) > Math.abs(g.relation(c.id, best.id))) best = f; }
      const adj = clamp(Math.round(sum / 100 * 12), -12, 15);
      if (adj) { g.addTrust(c.id, adj); if (best) g.learn(c.id, `${c.name} ${adj > 0 ? 'is warmer to you because you are friends with' : 'is cooler to you because you are friends with'} ${best.name}`); }
    }
    if (ai.away && d < 6 && g.befriended(c.id)) { ai.away = false; ai.greet = 4; S.vocal(c, c.stage === 'kitten' ? 'mew' : 'trill', 0.6); }
    if (d > 18) ai.away = true;
    if (d > 7 || c.flags.photoHold) return;
    const gait = S.player.gait, moving = S.player.speed > 0.3;
    if (moving && gait === 'run' && d < 6 && !g.befriended(c.id)) {
      g.addTrust(c.id, -2.5 * (1 - 0.6 * c.traits.boldness) * dt);
      pulse(c, { fear: 0.5 * dt * (1 - c.traits.boldness) * 2 });
      if (c.traits.boldness < 0.45 && c.state !== 'flee' && !['treed', 'standoff', 'shelter'].includes(c.state)) startFlee(c, p.pos, 3 + 3 * (1 - c.traits.boldness));
    } else if (moving && (gait === 'walk' || gait === 'sneak') && d > 1.2 && d < 6 && facingCos(c, p.pos) > 0.5 && g.trust(c.id) < 45) {
      g.addTrust(c.id, 0.35 * (0.5 + c.traits.sociability) * dt);       // a slow, polite approach from in front
      pulse(c, { interest: 0.05 * dt });
    }
    if (g.befriended(c.id) && d < 2.5 && c.mood.contentment > 0.5 && S.t > (ai.purrT ?? 0)) { ai.purrT = S.t + 7; S.vocal(c, 'purr', c.mood.contentment); }
  }

  function follow(c, L, dt) {
    const ai = c.ai, d = dist2d(c.pos, L.pos);
    if (d > 35) {   // the leader teleported or ran far ahead: catch up off-screen
      const bx = L.pos.x - Math.sin(L.heading) * 2, bz = L.pos.z - Math.cos(L.heading) * 2;
      c.pos.set(bx, ctx.world.heightAt(bx, bz), bz); return;
    }
    const slot = (S.followers(L.id).indexOf(c.id) + 1) || 1;
    const back = 1.3 + 0.6 * slot, side = (slot % 2 ? 1 : -1) * 0.6 * Math.ceil(slot / 2);
    const s = Math.sin(L.heading), co = Math.cos(L.heading);
    const pt = { x: L.pos.x - s * back + co * side, z: L.pos.z - co * back - s * side };
    const gait = d > 5 ? 'run' : d > 2.8 ? 'trot' : 'walk';
    const arrived = moveTo(c, pt, gait, 0.5);
    if (arrived) still(c, L.pos);
    const sheltered = S.storm && S.happen.inShelter(c) && S.happen.inShelter(L);
    setState(c, sheltered ? 'shelter' : (arrived && (L.isPlayer ? S.player.sitting : L.state === 'sit')) ? 'sit' : 'follow');
  }

  const HUNT_LEASH = 12;          // m from where the hunt began that a hunter will chase prey (C2-06)
  function hunt(c, dt) {
    const ai = c.ai;
    if (c.state !== 'hunt' || !ai.huntFrom) { ai.huntFrom = { x: c.pos.x, z: c.pos.z }; ai.huntEsc = {}; }
    setState(c, 'hunt');
    const esc = ai.huntEsc, from = ai.huntFrom;
    // a mouse that escaped twice, or that ran beyond the leash, is given up on: search elsewhere
    const skip = q => (esc[q.id] ?? 0) >= 2 || dist2d(q.pos, from) > HUNT_LEASH;
    let prey = ai.preyId ? S.prey.get(ai.preyId) : null;
    if (prey && (prey.state === 'caught' || prey.state === 'hidden' || prey.state === 'gone' || prey.state === 'carried')) { prey = null; ai.preyId = null; }
    if (prey && ai.huntPhase !== 'pounce' && skip(prey)) { prey = null; ai.preyId = null; }
    if (!prey) {
      prey = S.prey.nearestFor(c, 22, skip);
      if (prey) { ai.preyId = prey.id; ai.huntPhase = 'approach'; }
      else {
        ai.huntPhase = 'search'; ai.searchT = (ai.searchT ?? 0) + dt;
        if (ai.searchT > 2.5) { ai.searchT = 0; const id = S.prey.spawnNear(c); if (id) ai.preyId = id; }
        if (!ai.goal || moveTo(c, ai.goal, 'walk', 1)) ai.goal = randomIn(c, ai.spots.hunt, 10, 3);
        return;
      }
    }
    ai.preyPt = { x: prey.pos.x, y: prey.pos.y, z: prey.pos.z };
    const d = dist2d(c.pos, prey.pos);
    if (ai.huntPhase === 'pounce') {
      still(c, prey.pos);
      if (S.t >= ai.pounceAt) {
        ai.huntPhase = 'approach';
        if (!S.prey.resolvePounce(c, prey, ai.pounceFrom, ai.pounceAware)) esc[prey.id] = (esc[prey.id] ?? 0) + 1;
        ai.preyId = null;
      }
      return;
    }
    if (d < 2.0) {
      if (ai.huntPhase !== 'wiggle') { ai.huntPhase = 'wiggle'; ai.wiggleT = S.t + 0.5 + rnd(c, 9) * 0.6; }
      still(c, prey.pos);
      if (S.t >= ai.wiggleT) {
        ai.huntPhase = 'pounce'; ai.pounceAt = S.t + 0.35; ai.pounceFrom = d; ai.pounceAware = prey.state === 'fleeing';
        c.intent.pounce = { x: prey.pos.x, y: prey.pos.y, z: prey.pos.z };
      }
      return;
    }
    ai.huntPhase = d < 6 ? 'stalk' : 'approach';
    moveTo(c, prey.pos, d < 6 ? 'sneak' : 'walk', 1.6);
  }

  /** The schedule activity for the current phase, run as a sequence of short bouts. */
  function scheduled(c, dt) {
    const ai = c.ai, act = ai.schedule?.[ctx.time.phase] ?? 'wander';
    if (act !== ai.act) { ai.act = act; ai.until = 0; ai.goal = null; }
    if (act === 'hunt') return hunt(c, dt);
    const spot = act === 'nap' ? ai.spots.nap : act === 'social' ? ai.spots.social : act === 'shelter' ? ai.spots.shelter : ai.home;
    if (S.t >= (ai.until ?? 0)) {     // pick the next bout
      const r = rnd(c, 5);
      const t = c.traits;
      ai.bout = act === 'nap' || act === 'shelter' ? (r < 0.8 ? 'nap' : 'groom')
        : act === 'groom' ? (r < 0.5 ? 'groom' : r < 0.8 ? 'sit' : 'wander')
        : act === 'play' ? (r < 0.45 ? 'play' : r < 0.85 ? 'wander' : 'sit')
        : act === 'social' ? (r < 0.4 ? 'visit' : r < 0.7 ? 'sit' : 'groom')
        : (r < 0.55 ? 'wander' : r < 0.75 ? 'watch' : r < 0.9 ? 'sit' : 'groom');
      if (c.stage === 'kitten' && rnd(c, 6) < 0.5) ai.bout = 'play';
      ai.until = S.t + (ai.bout === 'nap' ? 40 + 40 * rnd(c, 7) : 8 + 14 * rnd(c, 8)) * (0.8 + 0.4 * (1 - t.playfulness));
      ai.goal = ai.bout === 'wander' ? randomIn(c, ai.home, ai.radius, 11)
        : ai.bout === 'visit' ? friendSpot(c) ?? spot
        : randomIn(c, spot, act === 'nap' || act === 'shelter' ? 1.5 : 4, 13);
      ai.napPose = rnd(c, 14) < 0.5 ? 'loaf' : 'lie';
      ai.playPhase = 'run';
    }
    const goal = ai.goal ?? spot;
    const there = moveTo(c, goal, ai.bout === 'play' ? 'trot' : 'walk', ai.bout === 'wander' ? 1.2 : 0.7);
    if (!there && ai.bout !== 'play') { setState(c, 'wander'); return; }
    switch (ai.bout) {
      case 'nap': still(c); setState(c, 'nap'); break;
      case 'groom': still(c); setState(c, 'groom'); break;
      case 'sit': still(c); setState(c, 'sit'); break;
      case 'watch': still(c); ai.watchPt = null; setState(c, 'watch'); break;
      case 'visit': still(c); setState(c, 'sit'); break;
      case 'play': {
        setState(c, 'play');
        if (there) {   // chase an imaginary leaf: crouch, wiggle, dash
          if (ai.playPhase === 'run') { ai.playPhase = 'crouch'; ai.playT = S.t + 0.8 + rnd(c, 15); }
          else if (S.t > ai.playT) { ai.playPhase = 'run'; ai.goal = randomIn(c, c.pos, 3.5, 17); }
          if (ai.playPhase === 'crouch') still(c);
        }
        break;
      }
      default: ai.until = S.t; break;    // wander arrived: next bout
    }
  }
  function friendSpot(c) {
    const fs = S.graph.friendsOf(c.id).map(id => ctx.cats.get(id)).filter(f => f && !f.isPlayer && dist2d(f.pos, c.pos) < 60);
    if (!fs.length) return null;
    const f = fs[Math.floor(rnd(c, 19) * fs.length) % fs.length];
    return { x: f.pos.x + 1.1, z: f.pos.z + 0.6 };
  }

  function update(c, dt) {
    const ai = c.ai;
    if (c.flags.photoHold) return;
    c.intent.pounce = null;
    if (ai.timers?.length) ai.timers = ai.timers.filter(x => (x.t <= S.t ? (x.fn(), false) : true));
    sensePlayer(c, dt);
    if (ai.happ) return;                          // a happening drives this cat (happenings.js)
    const p = ctx.cats.player;
    if (!c.flags.lost) ai.lostPt = null;
    if (c.flags.lost) { ai.lostPt ??= { x: c.pos.x, z: c.pos.z }; if (moveTo(c, ai.lostPt, 'walk', 1.5)) still(c, p.pos); pulse(c, { fear: 0.3 * dt }); if (S.leaderOf(c.id)) ai.lostPt = null; else { setState(c, 'sit'); return; } }
    if (S.t < (ai.fleeUntil ?? 0)) {
      const f = ai.fleeFrom, dx = c.pos.x - f.x, dz = c.pos.z - f.z, d = Math.hypot(dx, dz) || 1;
      moveTo(c, { x: c.pos.x + dx / d * 5, z: c.pos.z + dz / d * 5 }, ai.fleeGait ?? 'run', 0.1);
      setState(c, 'flee'); return;
    }
    const L = S.leaderOf(c.id) ? ctx.cats.get(S.leaderOf(c.id)) : null;
    if ((S.storm || S.t < (ai.shelterLeave ?? 0)) && !L) { if (S.happen.seekShelter(c, moveTo, still, setState)) return; }
    if (S.t < (ai.eatUntil ?? 0)) { still(c); setState(c, 'eat'); return; }
    if (L) return follow(c, L, dt);
    if (S.t < (ai.playUntil ?? 0) && ai.playWith === PLAYER_ID && ai.playerDist < 6) {
      setState(c, 'play');
      const ph = Math.floor((S.t - ai.playUntil) * 1.2) % 3;
      ai.playPhase = ph === 0 ? 'crouch' : 'run';
      if (ph === 0) still(c, p.pos); else moveTo(c, { x: p.pos.x + Math.sin(S.t * 2 + 1) * 1.4, z: p.pos.z + Math.cos(S.t * 2) * 1.4 }, 'trot', 0.4);
      return;
    }
    if (S.t < (ai.interactUntil ?? 0) && ai.playerDist < 5) { still(c, p.pos); ai.lookPt = S.headOf(p); setState(c, 'interact'); return; }
    if (c.stage === 'kitten' && c.motherId) {
      const m = ctx.cats.get(c.motherId);
      if (m && dist2d(m.pos, c.pos) > 3.5) { moveTo(c, m.pos, dist2d(m.pos, c.pos) > 6 ? 'run' : 'trot', 1.2); setState(c, 'follow'); return; }
      if (m && (m.state === 'nap' || m.state === 'sit') && c.needs.hunger < 0.6) { moveTo(c, m.pos, 'walk', 0.5); setState(c, 'nurse'); c.needs.hunger = Math.min(1, c.needs.hunger + 0.02 * dt); return; }
    }
    if (c.needs.hunger < 0.35 && c.stage !== 'kitten') return hunt(c, dt);
    if (c.needs.energy < 0.18) { if (moveTo(c, ai.spots.nap, 'walk', 0.8)) { still(c); setState(c, 'nap'); } else setState(c, 'wander'); return; }
    if (greeting(c, p)) return;
    if (ai.intrude) { const o = ctx.cats.get(ai.intrude); if (o) { moveTo(c, o.pos, 'walk', 3); setState(c, 'wander'); return; } }
    // story flags (D7): a lost kitten cowers at its spot; a mother asks the player; arc members watch, ears back
    const arc = c.flags.arc;
    if (arc?.role === 'mother' && arc.ask) { if (moveTo(c, p.pos, ai.playerDist > 8 ? 'trot' : 'walk', 1.5)) { still(c, p.pos); } setState(c, 'approach'); return; }
    if ((arc?.role === 'member' || arc?.role === 'keystone') && arc.watch === 'player' && ai.playerDist < 25) { ai.wary = true; ai.watchPt = S.headOf(p); still(c, p.pos); setState(c, 'watch'); return; }
    // reactions to a nearby player
    const g = S.graph, tr = g.trust(c.id), d = ai.playerDist;
    const col = S.terr.colonyOf(c.id);
    if (d < 14 && col?.disposition === 'wary' && tr < 45 && dist2d(p.pos, col.center) < col.radius + 10) {
      ai.wary = true; ai.watchPt = S.headOf(p); still(c, p.pos); setState(c, 'watch'); return;
    }
    ai.wary = false;
    const stillP = S.player.stillFor > 1.5;
    if (d < 9 && d > 1.6 && stillP && (g.befriended(c.id) || (tr >= 30 && c.traits.sociability > 0.5 && c.mood.interest > 0.45)) && c.state !== 'nap') {
      if (moveTo(c, p.pos, 'walk', 1.3)) { still(c, p.pos); ai.greet = Math.max(ai.greet ?? 0, 1); }
      setState(c, 'approach'); return;
    }
    if (d < 5 && tr < 35 && c.state !== 'nap' && c.mood.fear > 0.25) { ai.watchPt = S.headOf(p); still(c, p.pos); setState(c, 'watch'); return; }
    if (d < 2.2 && c.state !== 'nap') { still(c, p.pos); if (!['sit', 'watch', 'groom', 'interact'].includes(c.state)) setState(c, tr > 40 ? 'sit' : 'watch'); return; }
    scheduled(c, dt);
  }

  /** The opening-minute greeter (C1-18): it lingers awake at its spot until the player first comes near, then
   *  the normal reactions (approach when the player is still, sit beside them) take over. */
  function greeting(c, p) {
    const gr = c.ai.greeter;
    if (!gr) return false;
    // an arc only offered to the player (the lost kitten's mother, not yet asking) keeps the role (C2-09)
    const arc = c.flags.arc, arcOn = arc && !(arc.role === 'mother' && !arc.ask);
    if (S.t > gr.until || c.ai.playerDist < 9 || c.needs.energy < 0.18 || arcOn) { c.ai.greeter = null; return false; }
    if (S.t > (gr.boutT ?? 0)) { gr.pose = rnd(c, 31) < 0.2 ? 'groom' : 'sit'; gr.boutT = S.t + 6 + 6 * rnd(c, 32); }   // hold each bout for seconds
    if (moveTo(c, gr, 'walk', 1.2)) { still(c, p.pos); c.ai.lookPt = S.headOf(p); setState(c, gr.pose); }
    else setState(c, 'wander');
    return true;
  }
  /** New game only: move the friendliest adult of the start colony to ~11 m ahead of the player, awake and curious. */
  function placeGreeter() {
    const p = ctx.cats.player; if (!p) return null;
    const cands = ctx.cats.npcs().filter(c => c.stage !== 'kitten' && !c.flags.arc && !c.flags.lost);
    if (!cands.length) return null;
    const near = cands.map(c => ({ c, d: dist2d(c.pos, p.pos) })).sort((a, b) => a.d - b.d).slice(0, 4);
    const pick = near.sort((a, b) => (b.c.traits.sociability + b.c.traits.boldness) - (a.c.traits.sociability + a.c.traits.boldness))[0].c;
    let spot = null;
    for (const [r, a] of [[11, 0.35], [11, -0.35], [12, 0.8], [12, -0.8], [10, 0], [13, 1.3], [13, -1.3], [14, 2]]) {
      const h = p.heading + a, x = p.pos.x + Math.sin(h) * r, z = p.pos.z + Math.cos(h) * r;
      if (ctx.world.waterAt?.(x, z)) continue;
      const res = ctx.colliders?.resolve?.(x, z, 0.5, ctx.world.heightAt(x, z) + 0.2);
      if (res?.hit) continue;
      spot = { x, z }; break;
    }
    if (!spot) return null;
    pick.pos.set(spot.x, ctx.world.heightAt(spot.x, spot.z), spot.z);
    pick.heading = Math.atan2(p.pos.x - spot.x, p.pos.z - spot.z);
    pick.needs.energy = Math.max(pick.needs.energy, 0.85);
    pick.mood.interest = Math.max(pick.mood.interest, 0.7);
    pick.traits.sociability = Math.max(pick.traits.sociability, 0.6);
    if (S.graph.trust(pick.id) < 32) S.graph.setTrust(pick.id, 32, true);
    pick.ai.greeter = { x: spot.x, z: spot.z, until: S.t + 180 };
    pick.ai.wasGreeter = true;                 // kept after the role ends, so scripted tests can tell it apart
    setState(pick, 'sit');
    return pick.id;
  }

  return { update, setState, moveTo, still, startFlee, placeGreeter };
}
