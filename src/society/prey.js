// src/society/prey.js -- OWNER D6. Mice and butterflies: spawning, behaviour, detection, pounces, carrying.
// Rendering: three instanced meshes in total (mice, left wings, right wings), no shadows.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash01, hashString } from '../core/rng.js';
import { clamp, dist2d, facingCos } from './graph.js';

const CAP = 40;
/** How far prey notices a cat, by the cat's gait (sneaking is the way to hunt). */
const DETECT = { idle: 0.9, sneak: 1.35, walk: 3.2, trot: 4.6, run: 7.5 };
const WING_COLS = ['#e08a2a', '#f2efe2', '#f0cf3a', '#7fa8d8', '#c45a2a'];

export function createPrey(S) {
  const { ctx } = S, THREE = ctx.THREE;
  const list = new Map();
  let n = 0, spawnT = 0, pounceNo = 0;
  const rngs = new Map();

  // ---- meshes
  const mouseGeo = (() => {
    const body = new THREE.SphereGeometry(1, 10, 7); body.scale(0.035, 0.03, 0.06); body.translate(0, 0.03, 0);
    const head = new THREE.ConeGeometry(0.022, 0.05, 8); head.rotateX(Math.PI / 2); head.translate(0, 0.033, 0.075);
    const earL = new THREE.SphereGeometry(0.012, 6, 4); earL.scale(1, 1, 0.4); earL.translate(0.015, 0.055, 0.058);
    const earR = earL.clone(); earR.translate(-0.03, 0, 0);
    const tail = new THREE.CylinderGeometry(0.003, 0.005, 0.09, 4); tail.rotateX(Math.PI / 2 - 0.25); tail.translate(0, 0.02, -0.1);
    return mergeGeometries([body, head, earL, earR, tail].map(g => g.toNonIndexed()));
  })();
  const wingGeo = side => {
    const g = new THREE.BufferGeometry(), s = side;
    // fore and hind wing as two triangles fanning from the hinge (x = 0)
    const v = [0, 0, 0.012, s * 0.05, 0.004, 0.032, s * 0.042, 0, -0.004,  0, 0, 0, s * 0.04, -0.002, -0.004, s * 0.028, -0.004, -0.03];
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g;
  };
  const mouseMat = new THREE.MeshStandardMaterial({ color: '#7d6b5a', roughness: 0.85 });
  const wingMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, side: THREE.DoubleSide, emissive: '#221100', emissiveIntensity: 0.15 });
  const mice = new THREE.InstancedMesh(mouseGeo, mouseMat, CAP);
  const wingL = new THREE.InstancedMesh(wingGeo(1), wingMat, CAP), wingR = new THREE.InstancedMesh(wingGeo(-1), wingMat, CAP);
  for (const m of [mice, wingL, wingR]) { m.count = 0; m.frustumCulled = false; m.castShadow = false; m.name = 'society:prey'; }
  const col = new THREE.Color();
  for (let i = 0; i < CAP; i++) { col.set(WING_COLS[i % WING_COLS.length]); wingL.setColorAt(i, col); wingR.setColorAt(i, col); }
  const group = new THREE.Group(); group.name = 'society:prey'; group.add(mice, wingL, wingR);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);

  function rngFor(x, z) {
    const cx = Math.floor(x / 64), cz = Math.floor(z / 64), key = `${cx},${cz}|${ctx.time.day}`;
    if (!rngs.has(key)) { if (rngs.size > 64) rngs.clear(); rngs.set(key, ctx.rngFor('prey', `${cx},${cz}`, ctx.time.day)); }
    return rngs.get(key);
  }

  function spawn(kind, at) {
    if (kind !== 'mouse' && kind !== 'butterfly') return null;
    if ([...list.values()].filter(p => p.kind === kind).length >= CAP) return null;
    const id = 'p' + (++n), y = ctx.world.heightAt(at.x, at.z);
    const p = { id, kind, pos: { x: at.x, y: kind === 'butterfly' ? y + 0.8 : y, z: at.z }, state: kind === 'mouse' ? 'idle' : 'flutter',
      heading: hash01(ctx.seedNum, n, 3) * 6.283, t: 0, next: 0, anchor: { x: at.x, z: at.z }, phase: hash01(ctx.seedNum, n, 5) * 6.283,
      vel: { x: 0, z: 0 }, fleeUntil: 0, hideUntil: 0, by: null, slot: n };
    list.set(id, p);
    ctx.events.emit('prey:spawn', { id, kind });
    return id;
  }

  /** Seeded natural spawning around the player (mice in grass and gardens, butterflies over flowers by day). */
  function populate() {
    const pp = ctx.cats.player?.pos; if (!pp) return;
    const day = ctx.time.hour >= 7 && ctx.time.hour < 19 && ctx.weather?.state?.kind !== 'storm';
    const near = [...list.values()].filter(p => dist2d(p.pos, pp) < 35);
    const r = rngFor(pp.x, pp.z);
    for (const kind of ['mouse', 'butterfly']) {
      if (kind === 'butterfly' && !day) continue;
      if (near.filter(p => p.kind === kind).length >= (kind === 'mouse' ? 4 : 5)) continue;
      for (let tries = 0; tries < 6; tries++) {
        const a = r.range(0, 6.283), d = r.range(10, 30), x = pp.x + Math.sin(a) * d, z = pp.z + Math.cos(a) * d;
        const b = ctx.world.biomeAt(x, z), w = b.weights ?? {};
        const ok = kind === 'mouse' ? (w.meadow ?? 0) + (w.wetland ?? 0) * 0.5 > 0.35 || S.terr.poisNear({ x, z }, 8, 'garden').length
          : (ctx.world.flowerDensityAt?.(x, z) ?? 0.3) > 0.15 && (w.rocky ?? 0) < 0.6;
        if (ok && !ctx.world.waterAt?.(x, z)) { spawn(kind, { x, z }); break; }
      }
    }
  }

  function catSpeedGait(c) {
    if (c.isPlayer) return S.player.speed < 0.15 ? 'idle' : S.player.gait;
    return c.motion?.speed < 0.15 ? 'idle' : c.motion?.gait ?? 'walk';
  }

  function update(dt) {
    spawnT -= dt; if (spawnT <= 0) { spawnT = 3; populate(); }
    const pp = ctx.cats.player?.pos;
    const cats = ctx.cats.all();
    const butterflyHours = ctx.time.hour >= 6.5 && ctx.time.hour < 20;
    for (const p of [...list.values()]) {
      p.t += dt;
      if (p.state === 'gone') { list.delete(p.id); continue; }
      if (p.state === 'carried') {
        const c = ctx.cats.get(p.by); if (!c || c.carrying !== p.id) { p.state = 'gone'; continue; }
        const h = S.headOf(c); p.pos.x = h.x + Math.sin(c.heading) * 0.09; p.pos.y = h.y - 0.06; p.pos.z = h.z + Math.cos(c.heading) * 0.09; p.heading = c.heading + 1.4;
        continue;
      }
      if (pp && dist2d(p.pos, pp) > 70 && !cats.some(c => c.ai?.preyId === p.id)) { list.delete(p.id); continue; }
      if (p.kind === 'butterfly' && !butterflyHours) { p.pos.y += dt * 1.5; if (p.t > 4) p.state = 'gone'; continue; }
      // detection
      if (p.state !== 'hidden' && S.t > p.fleeUntil) {
        for (const c of cats) {
          if (c.ai?.huntPhase === 'pounce' && c.state === 'hunt') continue;   // the pounce is the strike, not an approach (C2-06)
          const d = dist2d(c.pos, p.pos); if (d > 8) continue;
          const g = catSpeedGait(c);
          if (d < DETECT[g] * (p.kind === 'butterfly' ? 0.8 : 1)) { flee(p, c.pos); break; }
        }
      }
      if (p.kind === 'mouse') mouseStep(p, dt); else butterflyStep(p, dt);
    }
    playerPounce();
    draw();
  }

  function flee(p, from) {
    if (p.state === 'fleeing') return;
    p.state = 'fleeing'; p.fleeUntil = S.t + 2.5;
    const dx = p.pos.x - from.x, dz = p.pos.z - from.z, d = Math.hypot(dx, dz) || 1;
    p.vel.x = dx / d; p.vel.z = dz / d;
    // mice dash for a wall or woodpile if one is near (hide in it)
    if (p.kind === 'mouse') {
      const hide = (ctx.colliders.near?.(p.pos.x, p.pos.z, 5) ?? []).find(s => s.type === 'box' && String(s.id).startsWith('s:'));
      if (hide) { p.hideAt = { x: hide.x, z: hide.z }; }
    }
  }

  function mouseStep(p, dt) {
    let sp = 0;
    if (p.state === 'hidden') { if (S.t > p.hideUntil) { p.state = 'idle'; } return; }
    if (p.state === 'fleeing') {
      sp = 2.8;
      if (p.hideAt) { const dx = p.hideAt.x - p.pos.x, dz = p.hideAt.z - p.pos.z, d = Math.hypot(dx, dz); if (d < 0.6) { p.state = 'hidden'; p.hideUntil = S.t + 12; p.hideAt = null; return; } p.vel.x = dx / d; p.vel.z = dz / d; }
      if (S.t > p.fleeUntil) { p.state = 'idle'; p.next = p.t + 1.5; p.anchor = { x: p.pos.x, z: p.pos.z }; }
    } else {
      if (p.t > p.next) {   // nibble, then a little scurry within 2 m of its patch
        const r = hash01(hashString(p.id), Math.floor(p.t * 10), 7), a = r * 6.283;
        p.state = p.state === 'scurry' ? 'idle' : (r < 0.55 ? 'scurry' : 'idle');
        p.next = p.t + (p.state === 'scurry' ? 0.35 + r * 0.5 : 1.2 + r * 2.5);
        const tx = p.anchor.x + Math.sin(a) * 1.5 - p.pos.x, tz = p.anchor.z + Math.cos(a) * 1.5 - p.pos.z, d = Math.hypot(tx, tz) || 1;
        p.vel.x = tx / d; p.vel.z = tz / d;
      }
      sp = p.state === 'scurry' ? 1.1 : 0;
    }
    if (sp) {
      p.pos.x += p.vel.x * sp * dt; p.pos.z += p.vel.z * sp * dt; p.heading = Math.atan2(p.vel.x, p.vel.z);
      const r = ctx.colliders.resolve?.(p.pos.x, p.pos.z, 0.05, p.pos.y); if (r) { p.pos.x = r.x; p.pos.z = r.z; }
    }
    p.pos.y = ctx.world.heightAt(p.pos.x, p.pos.z);
  }

  function butterflyStep(p, dt) {
    const fleeing = p.state === 'fleeing';
    if (fleeing && S.t > p.fleeUntil) { p.state = 'flutter'; p.anchor = { x: p.pos.x, z: p.pos.z }; }
    const k = p.t + p.phase, gy = ctx.world.heightAt(p.pos.x, p.pos.z);
    // a wandering lissajous around its flower patch, with jittery bobbing; fleeing lifts and drifts away
    const tx = p.anchor.x + Math.sin(k * 0.37) * 2.2 + Math.sin(k * 1.3) * 0.4, tz = p.anchor.z + Math.cos(k * 0.29) * 2.2 + Math.cos(k * 1.7) * 0.4;
    if (fleeing) { p.pos.x += p.vel.x * 1.6 * dt; p.pos.z += p.vel.z * 1.6 * dt; }
    else { p.pos.x += (tx - p.pos.x) * Math.min(1, dt * 1.2); p.pos.z += (tz - p.pos.z) * Math.min(1, dt * 1.2); }
    const wind = ctx.weather?.state?.wind; if (wind) { p.pos.x += wind.x * wind.speed * 0.03 * dt; p.pos.z += wind.z * wind.speed * 0.03 * dt; }
    const ty = gy + (fleeing ? 1.8 : 0.55 + 0.35 * Math.sin(k * 0.8) + 0.12 * Math.sin(k * 5.1));
    p.pos.y += (clamp(ty, gy + 0.3, gy + 2) - p.pos.y) * Math.min(1, dt * 2.5);
    p.pos.y = clamp(p.pos.y, gy + 0.3, gy + 2);
    p.heading = Math.atan2(tx - p.pos.x + p.vel.x * (fleeing ? 3 : 0), tz - p.pos.z + p.vel.z * (fleeing ? 3 : 0));
  }

  /** The player pounces with Space while sneaking (or recently sneaking) with prey within ~2.8 m in front. */
  function playerPounce() {
    const pl = ctx.cats.player; if (!pl || pl.carrying) return;
    const edge = S.player.jumpEdge || !!pl.intent.pounce;
    if (!edge || S.t - S.player.sneakT > 1.5) return;
    let best = null, bd = 2.8;
    for (const p of list.values()) {
      if (p.state === 'hidden' || p.state === 'carried' || p.state === 'gone') continue;
      const d = Math.hypot(p.pos.x - pl.pos.x, (p.pos.y - pl.pos.y) * 0.5, p.pos.z - pl.pos.z);
      if (d < bd && (facingCos(pl, p.pos) > 0.3 || d < 0.9)) { bd = d; best = p; }
    }
    if (best) resolvePounce(pl, best, bd);
  }

  /** `awareAtLaunch` (NPC pounces): judge the prey as it was when the leap began, not as it is on landing. */
  function resolvePounce(c, p, d, awareAtLaunch) {
    if (!p || p.state === 'carried' || p.state === 'gone' || p.state === 'hidden') return false;
    const aware = awareAtLaunch ?? p.state === 'fleeing';
    let chance = c.isPlayer ? 0.86 : 0.45 + 0.3 * c.traits.boldness + 0.2 * c.traits.playfulness;
    if (aware) chance -= 0.5;
    if (p.kind === 'butterfly') chance -= 0.15;
    if (d > 2.3) chance -= 0.2;
    const roll = hash01(ctx.seedNum, hashString(c.id), ++pounceNo, 41);
    if (roll < chance) {
      p.state = 'carried'; p.by = c.id; c.carrying = p.id;
      ctx.events.emit('prey:caught', { id: p.id, kind: p.kind, by: c.id });
      if (!c.isPlayer) { c.ai.eatUntil = S.t + 6; (c.ai.timers ??= []).push({ t: S.t + 1.5, fn: () => consume(p.id, c) }); }
      return true;
    }
    flee(p, c.pos); p.fleeUntil = S.t + 3;
    ctx.events.emit('prey:escaped', { id: p.id, kind: p.kind });
    return false;
  }

  function consume(id, c) {
    const p = list.get(id); if (p) p.state = 'gone';
    if (c && c.carrying === id) c.carrying = null;
    if (c && !c.isPlayer) c.needs.hunger = clamp(c.needs.hunger + 0.45, 0, 1);
  }

  function draw() {
    let mi = 0, bi = 0;
    for (const p of list.values()) {
      if (p.state === 'hidden' || p.state === 'gone') continue;
      if (p.kind === 'mouse' && mi < CAP) {
        e.set(p.state === 'carried' ? 0.6 : 0, p.heading, p.state === 'carried' ? 0.4 : 0); q.setFromEuler(e);
        m4.compose(v.set(p.pos.x, p.pos.y, p.pos.z), q, one); mice.setMatrixAt(mi++, m4);
      } else if (p.kind === 'butterfly' && bi < CAP) {
        const flap = p.state === 'carried' ? 0.2 : Math.sin((p.t + p.phase) * (p.state === 'fleeing' ? 34 : 22)) * 0.9 + 0.25;
        e.set(0, p.heading, flap, 'YZX'); q.setFromEuler(e); m4.compose(v.set(p.pos.x, p.pos.y, p.pos.z), q, one); wingL.setMatrixAt(bi, m4);
        e.set(0, p.heading, -flap, 'YZX'); q.setFromEuler(e); m4.compose(v, q, one); wingR.setMatrixAt(bi, m4);
        bi++;
      }
    }
    mice.count = mi; wingL.count = wingR.count = bi;
    mice.instanceMatrix.needsUpdate = wingL.instanceMatrix.needsUpdate = wingR.instanceMatrix.needsUpdate = true;
  }

  return {
    group,
    get: id => list.get(id) ?? null,
    list: () => [...list.values()].filter(p => p.state !== 'gone').map(p => ({ id: p.id, kind: p.kind, pos: { ...p.pos }, state: p.state })),
    spawn: (kind, at) => spawn(kind, at ?? { x: ctx.cats.player.pos.x + 3, z: ctx.cats.player.pos.z + 3 }),
    /** Spawn prey near a hunting NPC (seeded), returns id. */
    spawnNear(c) {
      const r = rngFor(c.pos.x, c.pos.z), a = r.range(0, 6.283), d = r.range(4.5, 7);
      const kind = ctx.time.hour >= 7 && ctx.time.hour < 19 && r.chance(0.35) ? 'butterfly' : 'mouse';
      return spawn(kind, { x: c.pos.x + Math.sin(a) * d, z: c.pos.z + Math.cos(a) * d });
    },
    nearestFor(c, r, skip) {
      let best = null, bd = r;
      for (const p of list.values()) {
        if (p.state === 'hidden' || p.state === 'carried' || p.state === 'gone' || skip?.(p)) continue;
        const d = dist2d(p.pos, c.pos); if (d < bd && !ctx.cats.npcs().some(o => o !== c && o.ai?.preyId === p.id)) { bd = d; best = p; }
      }
      return best;
    },
    resolvePounce, consume, update,
    clear() { list.clear(); draw(); },
  };
}
