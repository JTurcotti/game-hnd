// src/core/debug.js -- OWNER D1. window.__cat: the scripted-test and critic hook (docs/SPEC.md "Debug hook").
// Everything here delegates to subsystem interfaces, so it works against stubs and real builds alike.
import { PLAYER_ID } from './types.js';
import { SHOTS } from './shots.js';

const v3 = p => p && { x: +p.x.toFixed(3), y: +p.y.toFixed(3), z: +p.z.toFixed(3) };

export function installDebug(ctx) {
  const errors = [];
  addEventListener('error', e => errors.push(String(e.message || e)));
  addEventListener('unhandledrejection', e => errors.push('unhandled: ' + String(e.reason?.message || e.reason)));
  const origErr = console.error.bind(console);
  console.error = (...a) => { errors.push(a.map(String).join(' ')); origErr(...a); };

  const need = id => { const c = ctx.cats.get(id); if (!c) throw new Error('no cat ' + id); return c; };

  function snapshot(c) {
    const g = ctx.society.graph;
    return {
      id: c.id, name: c.name, sex: c.sex, isPlayer: c.isPlayer, ageDays: +c.ageDays.toFixed(3), stage: c.stage,
      pos: v3(c.pos), heading: +c.heading.toFixed(3), state: c.state,
      needs: { ...c.needs }, mood: { ...c.mood }, traits: { ...c.traits },
      expr: { posture: c.expr.posture, tail: c.expr.tail, ears: c.expr.ears, eyelids: c.expr.eyelids, pupils: c.expr.pupils, whiskers: c.expr.whiskers, mouth: c.expr.mouth, furPuff: c.expr.furPuff },
      motion: { ...c.motion }, colonyId: c.colonyId, homePoiId: c.homePoiId, motherId: c.motherId, fatherId: c.fatherId,
      coat: c.coat.label, carrying: c.carrying,
      trust: c.isPlayer ? null : g.trust(c.id), befriended: c.isPlayer ? null : g.befriended(c.id),
      ...ctx.society.snapshot(c.id),          // D6 extras: following, leading, target, happening, learnedCount ...
    };
  }

  /** Resolve an anchor spec to a world point {x,z}. See SPEC "Anchors". */
  function anchor(a = { type: 'spawn' }) {
    const sp = ctx.world.spawnPoint();
    switch (a.type) {
      case 'spawn': return sp;
      case 'xz': return { x: a.x, z: a.z };
      case 'hamlet': { const h = ctx.settlements.hamlets()[a.index ?? 0]; if (!h) throw new Error('no hamlet ' + a.index); return { x: h.center.x, z: h.center.z }; }
      case 'poi': {
        const l = ctx.settlements.pois().filter(p => !a.kind || p.kind === a.kind)
          .sort((p, q) => Math.hypot(p.pos.x - sp.x, p.pos.z - sp.z) - Math.hypot(q.pos.x - sp.x, q.pos.z - sp.z));
        const p = l[a.index ?? 0]; if (!p) throw new Error('no poi ' + a.kind); return { x: p.pos.x, z: p.pos.z };
      }
      case 'biome': return spiral(sp, (x, z) => ctx.world.biomeAt(x, z).weights[a.biome] > (a.min ?? 0.7) && !ctx.world.waterAt(x, z) && !ctx.settlements.isReserved(x, z));
      case 'water': return spiral(sp, (x, z) => { const w = ctx.world.waterAt(x, z); return w && (!a.kind || w.kind === a.kind); });
      default: throw new Error('bad anchor ' + a.type);
    }
  }
  function spiral(c, ok, step = 8, maxR = 800) {
    if (ok(c.x, c.z)) return { x: c.x, z: c.z };
    for (let r = step; r <= maxR; r += step)
      for (let i = 0, n = Math.ceil(2 * Math.PI * r / step); i < n; i++) {
        const a = (i / n) * 2 * Math.PI, x = c.x + Math.sin(a) * r, z = c.z + Math.cos(a) * r;
        if (ok(x, z)) return { x, z };
      }
    throw new Error('anchor search failed');
  }

  function teleport(x, z, o = {}) {
    const p = ctx.cats.player;
    p.pos.set(x, o.y ?? ctx.world.heightAt(x, z), z);
    if (o.heading !== undefined) p.heading = o.heading;
    p.motion.climbNode = null; p.loco = {};
    ctx.world.update(0, p.pos, { sync: true });     // load chunks around the new position synchronously
    ctx.settlements.update(0, p.pos, { sync: true });
    return v3(p.pos);
  }

  function setCoat(c, preset) {
    c.genome = ctx.genetics.genomeFor(preset, c.sex); c.coat = ctx.genetics.coatOf(c.genome); c.body.setCoat(c.coat);
  }

  const api = {
    get seed() { return ctx.seed; },
    get frame() { return ctx.frameNo; },
    errors,
    ctx,                                   // escape hatch for builders' own tests; scenarios must not use it
    ready() { return new Promise(res => { const t = () => (ctx.started && ctx.world.isReady()) ? res(true) : setTimeout(t, 50); t(); }); },
    pause(on = true) { ctx.paused = on; },
    /** Run frames synchronously. {draw:false} skips rendering except the last frame (fast). */
    step(frames = 1, dt = 1 / 60, o = {}) { for (let i = 0; i < frames; i++) ctx.frame(dt, true, o.draw ?? true ? true : i === frames - 1); return ctx.frameNo; },
    /** Drive the player (controller bypassed) toward (x,z) until within `within` m. Returns {arrived, frames, pos}. */
    walkTo(x, z, o = {}) {
      const p = ctx.cats.player, within = o.within ?? 0.6, max = o.maxFrames ?? 3600, dt = o.dt ?? 1 / 30;
      ctx.playerController.enabled = false;
      let f = 0;
      // Blocked by a collider (wall, fence)? When 20 frames bring under 0.15 m of progress, sidestep at an angle
      // for a while, alternating sides, so the straight line is not the only way there.
      let best = Infinity, lastF = 0, detour = 0, side = 1, tries = 0;
      try {
        for (; f < max; f++) {
          const dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz);
          if (d <= within) break;
          if (d < best - 0.15) { best = d; lastF = f; }
          else if (f - lastF >= 20 && !detour) { detour = 30 + 15 * (tries >> 1); side = (tries++ & 1) ? -side : side; lastF = f; best = d; }
          let mx = dx / d, mz = dz / d;
          if (detour) { detour--; const a = side * 1.25, ca = Math.cos(a), sa = Math.sin(a); [mx, mz] = [mx * ca - mz * sa, mx * sa + mz * ca]; }
          p.intent.move.x = mx; p.intent.move.z = mz; p.intent.gait = o.gait ?? 'trot';
          ctx.frame(dt, true, f % 30 === 0);
        }
      } finally { p.intent.move.x = p.intent.move.z = 0; ctx.playerController.enabled = true; }
      return { arrived: Math.hypot(x - p.pos.x, z - p.pos.z) <= within, frames: f, pos: v3(p.pos) };
    },
    /** Make the player traverse the climb graph to nodeId. Returns {arrived, frames, node}. */
    climbTo(nodeId, o = {}) {
      const p = ctx.cats.player, max = o.maxFrames ?? 1200;
      // Not standing at the graph yet: walk to the target climbable's nearest ground node first.
      const tn = ctx.climb.node(nodeId);
      if (tn && !p.motion.climbNode && !ctx.climb.nodesNear(p.pos, 1.6).length) {
        const g = ctx.climb.nodesNear(tn.pos, 8, n => n.kind === 'ground' && n.climbableId === tn.climbableId)[0]
          ?? ctx.climb.nodesNear(tn.pos, 8, n => n.kind === 'ground')[0];
        if (g) api.walkTo(g.pos.x, g.pos.z, { within: 0.5, maxFrames: max });
      }
      ctx.playerController.enabled = false; p.intent.climbTo = nodeId;
      let f = 0;
      try { for (; f < max && p.motion.climbNode !== nodeId; f++) ctx.frame(1 / 30, true, f % 30 === 0); }
      finally { p.intent.climbTo = null; ctx.playerController.enabled = true; }
      return { arrived: p.motion.climbNode === nodeId, frames: f, node: p.motion.climbNode };
    },
    /** Hold an input action for n frames (e.g. press('jump',1), press('sneak',60)). */
    press(action, frames = 1) {
      const as = [].concat(action);                    // an array holds several together, e.g. press(['sneak','jump'])
      for (let i = 0; i < frames; i++) { for (const a of as) ctx.input.inject(a, true); ctx.frame(1 / 60, true, false); }
      for (const a of as) ctx.input.inject(a, false);
    },
    teleport, anchor,
    teleportTo(a, off = [0, 0], o = {}) { const p = anchor(a); return teleport(p.x + off[0], p.z + off[1], o); },
    player: () => snapshot(ctx.cats.player),
    time: () => ({ day: ctx.time.day, hour: +ctx.time.hour.toFixed(3), phase: ctx.time.phase, absDays: ctx.time.absDays }),
    setTime(hour, day) { ctx.time.set(hour, day); return api.time(); },
    setTimeScale(s) { ctx.time.scale = s; },
    advanceDays(n) { ctx.time.advanceDays(n); ctx.society.fastForward(n); ctx.frame(1 / 60, true); return api.time(); },
    weather: () => ({ ...ctx.weather.state }),
    setWeather(kind, o = { instant: true }) { ctx.weather.set(kind, o); return api.weather(); },
    spawnCat(o = {}) {
      if (o.preset) { o.genome = ctx.genetics.genomeFor(o.preset, o.sex); }
      if (o.near) { const p = ctx.cats.player.pos; o.pos = { x: p.x + o.near[0], z: p.z + o.near[1] }; }
      return ctx.cats.spawn(o).id;
    },
    removeCat: id => ctx.cats.remove(id),
    cats: () => ctx.cats.all().map(snapshot),
    cat: id => snapshot(need(id)),
    setCat(id, patch) {
      const c = need(id);
      if (patch.pos) c.pos.set(patch.pos.x, patch.pos.y ?? ctx.world.heightAt(patch.pos.x, patch.pos.z), patch.pos.z);
      if (patch.heading !== undefined) c.heading = patch.heading;
      for (const k of ['needs', 'mood', 'traits', 'expr', 'flags']) if (patch[k]) Object.assign(c[k], patch[k]);
      if (patch.trust !== undefined) ctx.society.graph.setTrust(id, patch.trust);
      if (patch.preset) setCoat(c, patch.preset);
      if (patch.bornDay !== undefined) c.bornDay = patch.bornDay;
      return snapshot(c);
    },
    actions: targetId => ctx.society.availableActions(targetId),
    act: (actionId, targetId) => ctx.society.playerAction(actionId, targetId ?? ctx.society.focusTarget()),
    focus: () => ctx.society.focusTarget(),
    social() {
      const g = ctx.society.graph, trust = {};
      for (const c of ctx.cats.npcs()) trust[c.id] = g.trust(c.id);
      return { trust, relations: g.edges(), colonies: ctx.society.colonies(), respect: Object.fromEntries(ctx.cats.npcs().map(c => [c.id, g.respect(c.id)])) };
    },
    setTrust: (id, v) => ctx.society.graph.setTrust(id, v),
    setRelation: (a, b, v) => ctx.society.graph.setRelation(a, b, v),
    learned: id => ctx.society.learned(id),
    follow: (followerId, leaderId = PLAYER_ID) => ctx.society.setFollow(followerId, leaderId),
    happen: (kind, o = {}) => ctx.society.happen(kind, o),
    happenings: () => ctx.society.happenings(),
    /** Tests: false stops spontaneous happenings; happen() still starts them on demand. */
    autoHappenings: on => ctx.society.setAutoHappenings?.(on),
    arcs: () => ctx.story.arcs(),
    forceArc: (type, o = {}) => ctx.story.forceArc(type, o),
    advanceArc: id => ctx.story.advance(id),
    standing: colonyId => ctx.story.standing(colonyId),
    breed: (motherId, fatherId, o = {}) => ctx.genetics.conceive(motherId, fatherId, { immediate: true, ...o }),
    pregnancies: () => ctx.genetics.pregnancies(),
    genome: id => structuredClone(need(id).genome),
    coat: id => ({ ...need(id).coat }),
    explainCoat: id => ctx.genetics.explain(need(id).genome),
    prey: () => ctx.society.prey.list(),
    spawnPrey: (kind, pos) => ctx.society.prey.spawn(kind, pos ?? (() => { const p = ctx.cats.player.pos; return { x: p.x + 3, z: p.z + 3 }; })()),
    hamlets: () => ctx.settlements.hamlets(),
    pois: kind => ctx.settlements.pois().filter(p => !kind || p.kind === kind),
    worldAt: (x, z) => ({ height: ctx.world.heightAt(x, z), ...ctx.world.biomeAt(x, z), water: ctx.world.waterAt(x, z), reserved: ctx.settlements.isReserved(x, z) }),
    climbNodes: (x, y, z, r = 5) => ctx.climb.nodesNear({ x, y, z }, r),
    climbPath: (fromId, toId) => ctx.climb.path(fromId, toId),
    chunks: () => ctx.world.loadedChunks(),
    renderInfo: () => ctx.render.info(),
    camera(pose) { ctx.cameraRig.setOverride(pose ?? null); ctx.cameraRig.update(0); },
    orbit(o) { Object.assign(ctx.cameraRig, o); ctx.cameraRig.setOverride(null); ctx.cameraRig.update(0); },
    ui: visible => ctx.ui.setVisible(visible),
    /** Photo mode: pause, pose cats, place camera, hide UI. See SPEC "Photo mode". */
    photo(o = {}) {
      ctx.paused = o.pause ?? true;
      for (const pc of o.cats ?? []) {
        const c = need(pc.id === 'player' ? PLAYER_ID : pc.id);
        if (pc.preset) setCoat(c, pc.preset);
        if (pc.pos) c.pos.set(pc.pos.x, ctx.world.heightAt(pc.pos.x, pc.pos.z), pc.pos.z);
        if (pc.heading !== undefined) c.heading = pc.heading;
        if (pc.expr) Object.assign(c.expr, pc.expr);
        c.intent.move.x = c.intent.move.z = 0; c.motion.speed = 0; c.motion.gait = 'idle';
        c.flags.photoHold = true;          // D6 must not overwrite expr/pose while photoHold is set
      }
      if (o.focus !== undefined) ctx.render.setFocus(o.focus);
      if (o.camera) ctx.cameraRig.setOverride(o.camera);
      ctx.ui.setVisible(!(o.hideUI ?? true));
      ctx.frame(0, true);                   // dt=0 frame: bodies snap to expr, camera placed, frame rendered
      return api.renderInfo();
    },
    endPhoto() { for (const c of ctx.cats.all()) delete c.flags.photoHold; ctx.cameraRig.setOverride(null); ctx.render.setFocus(null); ctx.ui.setVisible(true); ctx.paused = false; },
    save: () => ctx.save.save(), load: () => ctx.save.load(),
    exportSave: () => ctx.save.exportJSON(), importSave: json => ctx.save.importJSON(json),
    events: (since = 0) => ctx.events.since(since),
    shots: () => SHOTS.map(s => s.id),
    async shot(id) {
      const s = SHOTS.find(x => x.id === id); if (!s) throw new Error('no shot ' + id);
      if (s.seed !== ctx.seed) throw new Error(`shot ${id} needs ?seed=${s.seed}&nosave=1`);
      await api.ready();
      api.endPhoto();
      api.setWeather(s.weather); api.setTime(s.hour, 0);
      const a = anchor(s.anchor), px = a.x + (s.player?.[0] ?? 0), pz = a.z + (s.player?.[1] ?? 0);
      teleport(px, pz, { heading: s.heading ?? 0 });
      if (s.playerPreset) setCoat(ctx.cats.player, s.playerPreset);
      const ids = [];
      for (const [i, sc] of (s.cats ?? []).entries())
        ids.push(api.spawnCat({ id: `shot${i}`, preset: sc.preset, sex: sc.sex, ageDays: sc.ageDays ?? 8, pos: { x: px + sc.at[0], z: pz + sc.at[1] }, heading: sc.heading ?? 0, trust: sc.trust }));
      api.step(s.settle ?? 30);                // let streaming, weather and AI settle
      for (const [i, sc] of (s.cats ?? []).entries()) if (sc.onWall) {   // D15: seat the cat on the nearest stone wall top
        const c = ctx.cats.get(ids[i]), n = ctx.climb.nodesNear(c.pos, 5, x => x.kind === 'top' && x.surface === 'stone')
          .sort((a, b) => Math.hypot(a.pos.x - c.pos.x, a.pos.z - c.pos.z) - Math.hypot(b.pos.x - c.pos.x, b.pos.z - c.pos.z))[0];
        if (n) { c.pos.set(n.pos.x, n.pos.y, n.pos.z); c.motion.climbNode = n.id; c.motion.onClimbable = true; }
      }
      const P = ctx.cats.player.pos, rel = v => [P.x + v[0], P.y + v[1], P.z + v[2]];
      const cats = [{ id: 'player', expr: s.playerExpr, heading: s.heading ?? 0 },
        ...(s.cats ?? []).map((sc, i) => ({ id: ids[i], expr: sc.expr, heading: sc.heading ?? 0 }))];
      return api.photo({ cats, camera: { pos: rel(s.cam.from), target: rel(s.cam.at), fov: s.cam.fov ?? 50 },
        focus: s.focus ? new ctx.THREE.Vector3(...rel(s.focus)) : null, hideUI: true });
    },
  };
  window.__cat = api;
  return api;
}
