// src/society/happenings.js -- OWNER D6. The three events: territorial stand-off, storm shelter, treed cat.
// Each fires on its own about every 1-2 in-game days (storms come from D8's weather), never two at once.
import { PLAYER_ID } from '../core/types.js';
import { clamp, dist2d } from './graph.js';
import { pulse, startMouth, startBlink } from './mood.js';

export function createHappenings(S) {
  const { ctx } = S;
  const all = [];            // every happening (history kept, newest last)
  let n = 0, checkT = 0;
  let auto = true;           // tests: setAuto(false) stops spontaneous happenings (schedule, rival meetings, intrusions)
  const next = { standoff: null, treed: null };
  const occupancy = new Map();   // shelter poi id -> Set(catIds)
  const active = () => all.find(h => h.state !== 'ended') ?? null;
  const activeOf = kind => all.find(h => h.kind === kind && h.state !== 'ended') ?? null;
  const cat = id => ctx.cats.get(id);

  function begin(kind, actors, extra = {}) {
    const h = { id: 'h' + (++n), kind, state: 'active', actors, startedDay: +ctx.time.absDays.toFixed(3), startT: S.t, ...extra };
    all.push(h); if (all.length > 30) all.splice(0, all.length - 30);
    ctx.events.emit('happening:start', { id: h.id, kind, actors: [...actors] });
    return h;
  }
  function end(h, outcome, payload = {}) {
    if (h.state === 'ended') return;
    h.state = 'ended'; h.outcome = outcome;
    for (const id of h.actors) { const c = cat(id); if (c && c.ai.happ === h.id) { c.ai.happ = null; c.ai.standoff = false; c.ai.standoffRole = null; c.ai.hissing = false; } }
    ctx.events.emit('happening:end', { id: h.id, kind: h.kind, outcome, ...payload });
    next[h.kind] = ctx.time.absDays + 1 + ctx.rngFor('society', 'next', h.kind, Math.floor(ctx.time.absDays)).next();
  }

  // ---------------- storm
  function poiOf(c) {
    if (c.ai.shelterPoi) return S.terr.poi(c.ai.shelterPoi) ?? S.terr.shelters(c.pos, 400).find(p => p.id === c.ai.shelterPoi);
    for (const p of S.terr.shelters(c.pos, 300)) {
      const occ = occupancy.get(p.id) ?? new Set();
      if (occ.size < (p.capacity || 6)) { occ.add(c.id); occupancy.set(p.id, occ); c.ai.shelterPoi = p.id; return p; }
    }
    return null;
  }
  function inShelter(c) {
    return S.terr.shelters(c.pos, 30).some(p => dist2d(p.pos, c.pos) <= Math.max(1.5, p.radius ?? 3));
  }
  /** AI hook: go to (and stay in) shelter during a storm and a few seconds after. Returns true if it drove the cat. */
  function seekShelter(c, moveTo, still, setState) {
    if (!S.storm) { if (c.state === 'shelter' && inShelter(c)) { still(c); return true; } return false; }
    const p = poiOf(c);
    if (!p) { moveTo(c, c.ai.spots.shelter, 'trot', 0.8) && still(c); setState(c, c.ai.spots.shelter && dist2d(c.pos, c.ai.spots.shelter) < 1.5 ? 'shelter' : 'wander'); return true; }
    const r = Math.max(1.5, p.radius ?? 3);
    c.ai.shelterPt ??= { x: p.pos.x + (Math.sin(c.id.length * 7.1 + S.t * 0) * r * 0.45), z: p.pos.z + Math.cos(c.id.charCodeAt(1) * 3.3) * r * 0.45 };
    const d = dist2d(c.pos, p.pos);
    if (d <= r * 0.9 && moveTo(c, c.ai.shelterPt, 'walk', 0.6)) { still(c); setState(c, 'shelter'); }
    else if (d <= r) setState(c, 'shelter');
    else { moveTo(c, c.ai.shelterPt, d > 25 || c.mood.fear > 0.5 ? 'run' : 'trot', 0.6); setState(c, 'wander'); }
    return true;
  }
  function stormStart() {
    if (activeOf('storm')) return;
    const so = activeOf('standoff'); if (so) end(so, 'interrupted');
    S.storm = true; occupancy.clear();
    for (const c of ctx.cats.npcs()) { c.ai.shelterPoi = null; c.ai.shelterPt = null; c.ai.storm = true; }
    begin('storm', ctx.cats.npcs().map(c => c.id));
    ctx.events.emit('ui:toast', { text: 'A storm is rolling in. The cats are heading for shelter.' });
  }
  function stormEnd() {
    const h = activeOf('storm'); S.storm = false;
    for (const c of ctx.cats.npcs()) { c.ai.storm = false; c.ai.shelterLeave = S.t + 2 + 10 * ((c.id.charCodeAt(1) * 37) % 10) / 10; }
    if (!h) return;
    const sheltered = ctx.cats.npcs().filter(c => c.state === 'shelter').length;
    end(h, { sheltered, total: h.actors.length }, { sheltered });
  }

  // ---------------- stand-off
  function startStandoff(a, b) {
    if (!a || !b || a === b) return null;
    const score = c => c.traits.boldness + c.traits.irritability + c.mood.irritation;
    const [ag, de] = score(a) >= score(b) ? [a, b] : [b, a];
    const h = begin('standoff', [ag.id, de.id], { aggressor: ag.id, defender: de.id, tension: 0, endsT: S.t + 14 + 10 * de.traits.boldness });
    for (const [c, o, role] of [[ag, de, 'aggressor'], [de, ag, 'defender']]) {
      c.ai.happ = h.id; c.ai.standoff = true; c.ai.standoffRole = role; c.ai.backingDown = false;
      pulse(c, { irritation: 0.4, fear: role === 'defender' ? 0.3 : 0.05 });
      if (S.leaderOf(c.id)) S.setFollow(c.id, null);
      S.ai.setState(c, 'standoff'); void o;
    }
    S.vocal(ag, 'yowl', 0.9); startMouth(ag, 'meow', 1.2);
    ctx.events.emit('ui:toast', { text: `${ag.name} and ${de.name} are squaring off!` });
    return h;
  }
  function stepStandoff(h, dt) {
    const a = cat(h.aggressor), b = cat(h.defender);
    if (!a || !b) return end(h, 'gone');
    // a defuse by leading one away
    for (const c of [a, b]) if (S.leaderOf(c.id) === PLAYER_ID) {
      c.ai.happ = null; c.ai.standoff = false;
      if (dist2d(a.pos, b.pos) > 7) { S.graph.addRespect(c.id, 0.1); return finish(h, c === a ? b : a, c, 'defused'); }
    }
    for (const [c, o] of [[a, b], [b, a]]) {
      if (c.ai.happ !== h.id) continue;
      c.ai.standoffPt = S.headOf(o);
      const d = dist2d(c.pos, o.pos);
      if (d > 2.4) S.ai.moveTo(c, o.pos, 'walk', 2.0); else if (d < 1.5) { const dx = c.pos.x - o.pos.x, dz = c.pos.z - o.pos.z; S.ai.moveTo(c, { x: c.pos.x + dx, z: c.pos.z + dz }, 'walk', 0.1); }
      else S.ai.still(c, o.pos);
      S.ai.setState(c, 'standoff');
    }
    h.tension = clamp(h.tension + dt * (0.04 + 0.04 * a.traits.irritability), 0, 1);
    a.ai.hissing = Math.sin(S.t * 1.7) > 0.35;
    if (S.t > (h.vocalT ?? 0)) { h.vocalT = S.t + 2.4 + (h.tension * 2); const who = (Math.floor(S.t) % 3) ? a : b; S.vocal(who, who === a && a.ai.hissing ? 'hiss' : 'yowl', 0.6 + h.tension * 0.4); startMouth(who, who === a && a.ai.hissing ? 'hiss' : 'meow', 1.0); }
    if (S.t >= h.endsT) {   // the less determined cat backs down (gracefully if it can keep its cool)
      return finish(h, a, b, b.mood.irritation < 0.75 && b.mood.fear < 0.85 ? 'backedDown' : 'fled');
    }
  }
  function finish(h, stayer, leaver, outcome) {
    S.graph.addRelation(stayer.id, leaver.id, -4); S.graph.addRelation(leaver.id, stayer.id, -4);
    if (outcome === 'backedDown' || outcome === 'defused') { S.graph.addRespect(leaver.id, outcome === 'defused' ? 0.3 : 0.15); startBlink(leaver); }
    if (leaver.ai.happ === h.id) { S.ai.startFlee(leaver, stayer.pos, 4); if (outcome !== 'fled') leaver.ai.fleeGait = 'walk'; }
    for (const c of [stayer, leaver]) pulse(c, { irritation: -0.3, fear: -0.2 });
    end(h, outcome, { backedDown: leaver.id });
    if (outcome === 'defused') ctx.events.emit('ui:toast', { text: `${leaver.name} backs down. Well handled.` });
  }

  // ---------------- treed
  function startTreed(opts = {}) {
    const p = ctx.cats.player;
    let branch = null, ground = null;
    const isTreeBranch = nd => nd.kind === 'branch' && (ctx.climb.climbable(nd.climbableId)?.kind ?? 'tree') === 'tree';
    if (opts.treeClimbId) {
      const cl = ctx.climb.climbable(opts.treeClimbId);
      const ns = (cl?.nodes ?? []).map(x => ctx.climb.node(x.id)).filter(Boolean);
      branch = ns.filter(x => x.kind === 'branch').sort((x, y) => y.pos.y - x.pos.y)[0] ?? null;
      ground = ns.find(x => x.kind === 'ground') ?? null;
    } else {
      const cands = ctx.climb.nodesNear(p.pos, 60, isTreeBranch);
      const good = cands.filter(x => x.pos.y - ctx.world.heightAt(x.pos.x, x.pos.z) >= 1.5);
      branch = (good.length ? good : cands)[0] ?? null;
      if (branch) ground = (ctx.climb.climbable(branch.climbableId)?.nodes ?? []).map(x => ctx.climb.node(x.id)).find(x => x?.kind === 'ground') ?? null;
    }
    if (!branch) { console.warn('[society] treed: no tree branch nearby'); return null; }
    let c = opts.catId ? cat(opts.catId) : null;
    // a cat that lives near the tree (C1-15): never teleport a cat the player just met far away; else a stranger
    if (!c) c = ctx.cats.near(branch.pos, 40, x => !x.isPlayer && x.stage !== 'kitten' && !x.ai.happ && !S.leaderOf(x.id))[0] ?? null;
    if (!c) {
      const at = ground?.pos ?? branch.pos;
      c = ctx.cats.spawn({ pos: { x: at.x, z: at.z }, ageDays: 10 + 10 * (Math.abs(Math.sin(S.t * 12.9898)) % 1), heading: 0 });
    }
    if (!c) return null;
    if (S.leaderOf(c.id)) S.setFollow(c.id, null);
    c.pos.set(branch.pos.x, branch.pos.y, branch.pos.z);
    // Seat the cat on the branch node itself (drop any stale route or leap), so motion.climbNode is the branch at once.
    c.loco = Object.assign(c.loco ?? {}, { leap: null, route: null, onNode: branch.id, routeTarget: branch.id, speed: 0, vy: 0 });
    c.motion.climbNode = branch.id; c.motion.onClimbable = true; c.motion.grounded = true; c.motion.airborne = false;
    c.intent.climbTo = branch.id; c.intent.move.x = c.intent.move.z = 0;
    c.flags.treed = true; c.ai.coax = 0; c.ai.treedNode = branch.id; c.ai.groundNode = ground?.id ?? null;
    const h = begin('treed', [c.id], { branchId: branch.id, groundId: ground?.id ?? null, treeId: branch.climbableId, meowT: S.t + 1 });
    c.ai.happ = h.id; S.ai.setState(c, 'treed'); pulse(c, { fear: 0.5 });
    ctx.events.emit('ui:toast', { text: `You hear frantic meowing from a tree. ${c.name} is stuck!` });
    return h;
  }
  function stepTreed(h, dt) {
    const c = cat(h.actors[0]); if (!c) return end(h, 'gone');
    const p = ctx.cats.player;
    if (h.state === 'active') {
      S.ai.still(c, p.pos); c.ai.watchPt = S.headOf(p);
      if (c.motion.climbNode === h.branchId) c.intent.climbTo = null;
      else if (!c.motion.climbNode) c.intent.climbTo = h.branchId;
      S.ai.setState(c, 'treed');
      if (S.t > h.meowT) {
        const near = dist2d(p.pos, c.pos) < 12;
        h.meowT = S.t + (near ? 3.5 : 6) + (h.n = (h.n ?? 0) + 1) % 3;
        S.vocal(c, c.stage === 'kitten' ? 'mew' : 'meow', near ? 0.6 : 0.9); startMouth(c, 'meow', 0.7);
      }
    } else if (h.state === 'descending') {
      S.ai.setState(c, 'climb');
      const gy = ctx.world.heightAt(c.pos.x, c.pos.z);
      const down = c.motion.grounded && !c.motion.onClimbable && Math.abs(c.pos.y - gy) < 0.3;
      if (down) return rescued(h, c);
      if (S.t - h.descendT > 25) {    // locomotion could not path it: hop down at the trunk
        const g = h.groundId ? ctx.climb.node(h.groundId) : null, x = g?.pos.x ?? c.pos.x, z = g?.pos.z ?? c.pos.z;
        c.intent.climbTo = null; c.pos.set(x, ctx.world.heightAt(x, z), z); return rescued(h, c);
      }
    }
  }
  function playerNearTree(h, c) {
    const p = ctx.cats.player;
    const g = h.groundId ? ctx.climb.node(h.groundId) : null;
    if (g && dist2d(p.pos, g.pos) <= 2.6) return true;
    if (Math.hypot(p.pos.x - c.pos.x, p.pos.y - c.pos.y, p.pos.z - c.pos.z) <= 2.8) return true;
    const pn = p.motion.climbNode;
    return !!pn && (pn === h.branchId || ctx.climb.neighbors(h.branchId).some(e => e.to === pn));
  }
  function coax(h, c, amt, why) {
    if (h.state !== 'active' || !playerNearTree(h, c)) return;
    const before = c.ai.coax; c.ai.coax = Math.min(3, c.ai.coax + amt); pulse(c, { fear: -0.15 * amt, interest: 0.1 });
    if (before < 2 && c.ai.coax >= 2) { ctx.events.emit('ui:toast', { text: `${c.name} is watching you. Lead the way down.` }); S.vocal(c, 'chirp', 0.4); }
    void why;
  }
  function startDescent(c) {
    const h = all.find(x => x.kind === 'treed' && x.state === 'active' && x.actors[0] === c.id); if (!h) return;
    h.state = 'descending'; h.descendT = S.t; c.intent.climbTo = h.groundId ?? null;
  }
  function rescued(h, c) {
    c.flags.treed = false; c.intent.climbTo = null;
    S.graph.addTrust(c.id, 10);
    S.graph.learn(c.id, `${c.name} trusts you since you coaxed ${c.sex === 'F' ? 'her' : 'him'} down a tree`);
    S.vocal(c, 'purr', 0.7);
    end(h, 'rescued');
    ctx.events.emit('ui:toast', { text: `${c.name} is safely down.` });
  }

  // ---------------- scheduling
  function schedule(dt) {
    checkT -= dt; if (checkT > 0) return; checkT = 5;
    const now = ctx.time.absDays;
    for (const k of Object.keys(next)) if (next[k] === null) next[k] = now + 0.6 + ctx.rngFor('society', 'first', k).next();
    if (active()) return;
    const p = ctx.cats.player;
    const free = c => !c.isPlayer && c.stage !== 'kitten' && !c.ai.happ && !S.leaderOf(c.id) && c.state !== 'nap';
    // rivals that meet start a stand-off (emergent); the schedule makes one walk into the other's ground
    const npcs = ctx.cats.npcs().filter(free);
    for (const a of npcs) for (const b of npcs) if (a.id < b.id && S.graph.isRivalPair(a.id, b.id) && dist2d(a.pos, b.pos) < 4.5 && now - (S.lastStandoff ?? -9) > 0.4) {
      S.lastStandoff = now; return startStandoff(a, b);
    }
    if (now >= next.standoff) {
      const pairs = [];
      for (const a of npcs) for (const b of npcs) if (a.id < b.id && S.graph.isRivalPair(a.id, b.id)) pairs.push([a, b]);
      pairs.sort((x, y) => dist2d(x[0].pos, p.pos) - dist2d(y[0].pos, p.pos));
      const pr = pairs.find(([a]) => dist2d(a.pos, p.pos) < 90);
      if (pr) { pr[1].ai.intrude = pr[0].id; pr[1].ai.intrudeUntil = S.t + 60; next.standoff = now + 0.3; }
    }
    if (now >= next.treed) {
      const branch = ctx.climb.nodesNear(p.pos, 40, nd => nd.kind === 'branch')[0];
      if (branch) startTreed({}); else next.treed = now + 0.2;
    }
  }
  function intrusions() {
    for (const c of ctx.cats.npcs()) {
      if (!c.ai.intrude) continue;
      const o = cat(c.ai.intrude);
      if (!o || S.t > c.ai.intrudeUntil || c.ai.happ || S.leaderOf(c.id) || active()) { c.ai.intrude = null; continue; }
      if (dist2d(c.pos, o.pos) < 4) { c.ai.intrude = null; S.lastStandoff = ctx.time.absDays; startStandoff(o, c); }
      else c.ai.goal = { x: o.pos.x, z: o.pos.z }, c.ai.until = S.t + 2;
    }
  }

  return {
    seekShelter, inShelter, startDescent,
    setAuto(on) { auto = !!on; },
    update(dt) {
      if (auto) { schedule(dt); intrusions(); }
      for (const h of all) if (h.state !== 'ended') {
        if (h.kind === 'standoff') stepStandoff(h, dt);
        else if (h.kind === 'treed') stepTreed(h, dt);
      }
    },
    onWeather({ from, to }) { if (to === 'storm') stormStart(); else if (from === 'storm') stormEnd(); },
    onLightning({ intensity }) { for (const c of ctx.cats.npcs()) if (c.state !== 'shelter') pulse(c, { fear: 0.25 * (intensity ?? 1) }); },
    onMeow() { for (const h of all) if (h.kind === 'treed' && h.state === 'active') coax(h, cat(h.actors[0]), 1, 'meow'); },
    onPlayerAction(id, c, res) {
      const h = c.ai.happ ? all.find(x => x.id === c.ai.happ) : null;
      if (!h || h.state === 'ended') return;
      if (h.kind === 'treed' && (id === 'slowBlink' || id === 'sit') && res.outcome !== 'disliked') coax(h, c, id === 'sit' ? 0.5 : 1, id);
      if (h.kind === 'standoff') {
        const other = cat(h.actors.find(x => x !== c.id));
        if (id === 'slowBlink' && other && c.mood.irritation <= other.mood.irritation + 0.05) finish(h, other, c, 'defused');
        else if (id === 'hiss') { h.endsT = Math.min(h.endsT, S.t + 2); pulse(c, { irritation: 0.2, fear: 0.2 }); }
      }
    },
    happen(kind, o = {}) {
      if (kind === 'storm') {
        if (ctx.weather?.state?.kind !== 'storm' && ctx.weather?.set) ctx.weather.set('storm', { instant: true });
        if (!activeOf('storm')) stormStart();
        return activeOf('storm')?.id ?? null;
      }
      const cur = active(); if (cur && cur.kind !== 'storm') end(cur, 'interrupted');
      if (kind === 'standoff') {
        let a = o.a ? cat(o.a) : null, b = o.b ? cat(o.b) : null;
        const p = ctx.cats.player, eligible = x => !x.isPlayer && x.stage !== 'kitten' && !x.ai.happ;
        if (!a || !b) {
          const npcs = ctx.cats.near(p.pos, 400, eligible);
          const pair = npcs.flatMap(x => npcs.filter(y => y.id > x.id && S.graph.isRivalPair(x.id, y.id)).map(y => [x, y]))[0];
          if (pair && !a && !b) [a, b] = pair;
          else {
            a ??= npcs.find(x => x !== b); b ??= npcs.find(x => x !== a && x.colonyId !== a?.colonyId) ?? npcs.find(x => x !== a);
            if (a && b) { S.graph.setRelation(a.id, b.id, -50); S.graph.setRelation(b.id, a.id, -45); }
          }
        }
        if (!a || !b) return null;
        if (dist2d(a.pos, b.pos) > 6) { const x = a.pos.x + 2, z = a.pos.z + 0.6; b.pos.set(x, ctx.world.heightAt(x, z), z); }
        S.lastStandoff = ctx.time.absDays;
        return startStandoff(a, b)?.id ?? null;
      }
      if (kind === 'treed') return startTreed(o)?.id ?? null;
      return null;
    },
    list: () => all.map(h => ({ id: h.id, kind: h.kind, state: h.state, actors: [...h.actors], startedDay: h.startedDay, ...(h.outcome !== undefined ? { outcome: h.outcome } : {}) })),
    activeFor: id => all.find(h => h.state !== 'ended' && h.actors.includes(id))?.id ?? null,
    endAll(outcome) { for (const h of all) if (h.state !== 'ended' && h.kind !== 'storm') end(h, outcome); },
    serialize: () => ({ history: all.filter(h => h.state === 'ended').map(h => ({ id: h.id, kind: h.kind, state: h.state, actors: h.actors, startedDay: h.startedDay, outcome: h.outcome })), next: { ...next }, n }),
    deserialize(o) { if (!o) return; all.length = 0; all.push(...(o.history ?? [])); Object.assign(next, o.next ?? {}); n = o.n ?? all.length; },
  };
}
