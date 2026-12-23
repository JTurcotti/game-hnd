// src/cat/locomotion.js -- OWNER D4. Intent -> pos/heading/motion: acceleration and turning, colliders, ground from
// max(heightAt, topAt), deep water blocks, steep slopes slow, gravity, jumps/climbs on the climb graph, pounces.
// Private state lives in cat.loco: {vel, vy, leap, onNode, route, pose}.
import * as THREE from 'three';

export const GAIT_SPEED = { sneak: 0.6, walk: 1.1, trot: 2.4, run: 6.0 };
const G = 13, STEP_UP = 0.28, CLIMB_SPEED = 1.3, NODE_WALK = 0.9;

export function createLocomotion(ctx) {
  const tmp = new THREE.Vector3();
  const isPlayer = c => c.isPlayer || c.id === 'player';
  const emit = (c, name, p) => { if (isPlayer(c)) ctx.events?.emit(name, p); };
  const scaleOf = c => (ctx.genetics?.scaleForAge ? ctx.genetics.scaleForAge(c.ageDays) : 1);
  const node = id => (id ? ctx.climb?.node?.(id) ?? null : null);

  function groundAt(x, z, y, step = STEP_UP) {
    const h = ctx.world?.heightAt ? ctx.world.heightAt(x, z) : 0;
    const t = ctx.colliders?.topAt ? ctx.colliders.topAt(x, z, y, step) : -Infinity;
    return Math.max(h, t);
  }
  function deepWater(x, z) { const w = ctx.world?.waterAt?.(x, z); return !!(w && w.depth > 0.25); }

  function startLeap(c, to, { dur, peak, nodeId = null, kind = 'jump' }) {
    const L = c.loco;
    L.leap = { from: c.pos.clone(), to: new THREE.Vector3(to.x, to.y, to.z), t: 0, dur, peak, nodeId, kind };
    L.onNode = null; L.vy = 1; c.motion.airborne = true; c.motion.grounded = false;
    const dx = to.x - c.pos.x, dz = to.z - c.pos.z;
    if (Math.hypot(dx, dz) > 0.05) c.heading = Math.atan2(dx, dz);
    if (kind !== 'pounce') emit(c, 'player:jump', {});
  }

  function land(c, fall) {
    const L = c.loco; L.vy = 0; c.motion.airborne = false; c.motion.grounded = true;
    emit(c, 'player:land', { fall: Math.max(0, fall) });
  }

  // try a jump/climb towards a climb node within 1.2 m ahead (reach grows with height difference a little)
  function tryClimb(c, s) {
    if (!ctx.climb?.nodesNear) return false;
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading), L = c.loco;
    const ahead = { x: c.pos.x + fx * 0.6 * s, y: c.pos.y + 0.5, z: c.pos.z + fz * 0.6 * s };
    const cands = ctx.climb.nodesNear(ahead, 2.6) || [];
    let best = null, bestScore = -Infinity;
    for (const n of cands) {
      if (n.id === L.onNode) continue;
      const dx = n.pos.x - c.pos.x, dz = n.pos.z - c.pos.z, dh = Math.hypot(dx, dz), dy = n.pos.y - c.pos.y;
      if (dh > 1.2 * Math.max(s, 0.6) + 0.15) continue;
      const fwd = dh < 0.15 ? 1 : (dx * fx + dz * fz) / dh;
      if (fwd < 0.3 || dy < 0.15 || dy > 4) continue;
      const score = fwd * 2 + Math.min(dy, 1.6) - dh;
      if (score > bestScore) { bestScore = score; best = n; }
    }
    if (!best) return false;
    const dy = best.pos.y - c.pos.y;
    if (dy > 1.5 * Math.max(s, 0.6)) {                      // too high to leap: climb (trunks, tall walls)
      L.route = { nodes: [best.id], i: 0, from: c.pos.clone(), t: 0, mode: 'climb' };
      L.pose = 'climb';
      return true;
    }
    startLeap(c, best.pos, { dur: 0.32 + 0.12 * Math.hypot(best.pos.x - c.pos.x, dy, best.pos.z - c.pos.z), peak: Math.max(0.12, 0.25 * s), nodeId: best.id });
    return true;
  }

  function stepLeap(c, dt) {
    const L = c.loco, lp = L.leap;
    lp.t = Math.min(1, lp.t + dt / lp.dur);
    const u = lp.t;
    c.pos.lerpVectors(lp.from, lp.to, u);
    c.pos.y += 4 * lp.peak * u * (1 - u);
    L.vy = (lp.to.y - lp.from.y) / lp.dur + 4 * lp.peak * (1 - 2 * u) / lp.dur;
    c.motion.speed = lp.from.distanceTo(lp.to) / lp.dur; c.motion.gait = 'run';
    if (u >= 1) {
      L.leap = null;
      land(c, lp.from.y + lp.peak - lp.to.y);
      if (lp.nodeId) {
        const n = node(lp.nodeId);
        const ground = groundAt(c.pos.x, c.pos.z, c.pos.y + 0.05, 0.2);
        if (n && n.kind !== 'ground' && ground < c.pos.y - 0.05) L.onNode = lp.nodeId;   // branch etc: no ground support
        if (n) emit(c, 'player:climb', { nodeId: lp.nodeId });
      }
    }
  }

  function stepRoute(c, dt, s) {   // traversing climb-graph nodes (climb edges or AI routes)
    const L = c.loco, r = L.route, id = r.nodes[r.i], n = node(id);
    if (!n) { L.route = null; L.pose = null; return; }
    const dx = n.pos.x - c.pos.x, dy = n.pos.y - c.pos.y, dz = n.pos.z - c.pos.z, d = Math.hypot(dx, dy, dz);
    const mode = r.mode || 'walk';
    if (mode === 'jump' || mode === 'drop') {
      startLeap(c, n.pos, { dur: 0.3 + 0.1 * d, peak: mode === 'jump' ? 0.25 : 0.05, nodeId: id, kind: mode });
      advanceRoute(c);
      return;
    }
    const speed = (mode === 'climb' ? CLIMB_SPEED : NODE_WALK) * (0.6 + 0.4 * s);
    L.pose = mode === 'climb' && Math.abs(dy) > 0.3 ? 'climb' : null;
    if (Math.hypot(dx, dz) > 0.05) c.heading = Math.atan2(dx, dz);
    const stepLen = Math.min(d, speed * dt);
    if (d > 1e-4) c.pos.addScaledVector(tmp.set(dx, dy, dz).divideScalar(d), stepLen);
    c.motion.speed = speed; c.motion.gait = 'walk'; c.motion.airborne = false; c.motion.grounded = true;
    if (d - stepLen < 0.02) {
      L.onNode = id; if (L.pose === 'climb') L.pose = null;
      emit(c, 'player:climb', { nodeId: id });
      advanceRoute(c);
    }
  }
  function advanceRoute(c) {
    const L = c.loco, r = L.route; if (!r) return;
    r.i++;
    if (r.i >= r.nodes.length) { L.route = null; L.pose = null; return; }
    const prev = r.nodes[r.i - 1], nb = ctx.climb?.neighbors?.(prev) || [];
    r.mode = (nb.find(e => e.to === r.nodes[r.i]) || {}).mode || 'walk';
  }

  function stepOnNode(c, dt, s, it) {   // standing on a branch/ledge without collider support
    const L = c.loco, n = node(L.onNode);
    if (!n) { L.onNode = null; return; }
    c.pos.set(n.pos.x, n.pos.y, n.pos.z);
    c.motion.speed = 0; c.motion.gait = 'idle'; c.motion.grounded = true; c.motion.airborne = false;
    const len = Math.hypot(it.move.x, it.move.z);
    if (it.jump) { it.jump = false; if (tryClimb(c, s)) return; }
    if (len < 0.3) return;
    const mx = it.move.x / len, mz = it.move.z / len;
    let best = null, bd = 0.6;
    for (const e of ctx.climb?.neighbors?.(L.onNode) || []) {
      const m = node(e.to); if (!m) continue;
      const dx = m.pos.x - n.pos.x, dz = m.pos.z - n.pos.z, h = Math.hypot(dx, dz);
      const dot = h < 0.05 ? (m.pos.y < n.pos.y ? 0.7 : 0) : (dx * mx + dz * mz) / h;
      if (dot > bd) { bd = dot; best = e; }
    }
    if (best) { L.route = { nodes: [best.to], i: 0, mode: best.mode }; L.onNode = null; return; }
    // no edge that way: hop down to the ground
    const tx = n.pos.x + mx * 0.5 * s, tz = n.pos.z + mz * 0.5 * s;
    startLeap(c, { x: tx, y: groundAt(tx, tz, n.pos.y - 0.3, 0), z: tz }, { dur: 0.35 + 0.08 * n.pos.y, peak: 0.1, kind: 'drop' });
  }

  function stepGround(c, dt, s, it) {
    const L = c.loco, m = c.motion;
    const len = Math.min(1, Math.hypot(it.move.x, it.move.z));
    const gait = GAIT_SPEED[it.gait] ? it.gait : 'walk';
    let target = len * GAIT_SPEED[gait] * (0.5 + 0.5 * s);
    // heading
    const face = it.face && (Math.abs(it.face.x) + Math.abs(it.face.z) > 1e-4) ? it.face : (len > 0.01 ? it.move : null);
    let err = 0;
    if (face) {
      const want = Math.atan2(face.x, face.z);
      err = Math.atan2(Math.sin(want - c.heading), Math.cos(want - c.heading));
      const rate = (gait === 'run' ? 6 : 8) * dt;
      c.heading += THREE.MathUtils.clamp(err, -rate, rate);
      c.heading = Math.atan2(Math.sin(c.heading), Math.cos(c.heading));
    }
    if (len > 0.01) target *= Math.max(0.15, Math.cos(Math.min(Math.PI / 2, Math.abs(err))));
    const acc = target > L.speed ? (gait === 'run' ? 9 : 7) : 10;
    L.speed += THREE.MathUtils.clamp(target - L.speed, -acc * dt, acc * dt);
    if (L.speed < 0.005) L.speed = 0;
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    let nx = c.pos.x + fx * L.speed * dt, nz = c.pos.z + fz * L.speed * dt;
    // steep slopes slow, deep water blocks
    if (L.speed > 0 && m.grounded) {
      const h0 = groundAt(c.pos.x, c.pos.z, c.pos.y), h1 = groundAt(nx, nz, c.pos.y);
      const grade = (h1 - h0) / Math.max(1e-4, L.speed * dt);
      if (grade > 0.84 && h1 - h0 > STEP_UP * s) { nx = c.pos.x + fx * L.speed * dt * 0.3; nz = c.pos.z + fz * L.speed * dt * 0.3; L.speed *= 0.9; }
    }
    if (deepWater(nx, nz)) { nx = c.pos.x; nz = c.pos.z; L.speed *= 0.5; }
    const r = ctx.colliders?.resolve ? ctx.colliders.resolve(nx, nz, 0.15 * s, c.pos.y + 0.05) : { x: nx, z: nz };
    if (!deepWater(r.x, r.z)) { c.pos.x = r.x; c.pos.z = r.z; }
    // vertical
    const ground = groundAt(c.pos.x, c.pos.z, c.pos.y + 0.02, STEP_UP * s + 0.02);
    if (m.airborne || c.pos.y > ground + 0.04) {
      if (!m.airborne) { m.airborne = true; m.grounded = false; L.fallFrom = c.pos.y; L.vy = Math.min(L.vy, 0); }
      L.vy -= G * dt; c.pos.y += L.vy * dt;
      if (c.pos.y <= ground) { c.pos.y = ground; land(c, (L.fallFrom ?? ground) - ground); }
    } else {
      c.pos.y = ground; m.grounded = true; m.airborne = false; L.vy = 0;
    }
    // jump, climb, pounce
    if (it.pounce && m.grounded) {
      const p = it.pounce, d = Math.hypot(p.x - c.pos.x, p.z - c.pos.z);
      if (d < 3.5) startLeap(c, { x: p.x, y: groundAt(p.x, p.z, c.pos.y + 0.3), z: p.z }, { dur: 0.3 + d * 0.1, peak: 0.12 + d * 0.06, kind: 'pounce' });
      it.pounce = null;
    } else if (it.jump && m.grounded) {
      if (!tryClimb(c, s)) { L.vy = 3.4 * Math.sqrt(s); m.airborne = true; m.grounded = false; L.fallFrom = c.pos.y; c.pos.y += 0.01; emit(c, 'player:jump', {}); }
    }
    it.jump = false;
    m.speed = L.speed;
    m.gait = L.speed < 0.05 ? 'idle' : (L.speed > (GAIT_SPEED.trot + GAIT_SPEED.run) / 2 * (0.5 + 0.5 * s) ? 'run' : gait === 'run' && L.speed > GAIT_SPEED.trot ? 'run' : gait);
    if (gait === 'run' && L.speed < GAIT_SPEED.trot * 0.9) m.gait = L.speed < GAIT_SPEED.walk ? 'walk' : 'trot';
    const hTerrain = ctx.world?.heightAt ? ctx.world.heightAt(c.pos.x, c.pos.z) : 0;
    m.onClimbable = m.grounded && c.pos.y > hTerrain + 0.2;
  }

  function startRouteTo(c, targetId, s) {
    const L = c.loco;
    const near = (ctx.climb?.nodesNear?.(c.pos, 1.6) || [])[0];
    const from = L.onNode || near?.id;
    if (!from) return false;
    const path = from === targetId ? [from] : ctx.climb?.path?.(from, targetId);
    if (!path || !path.length) return false;
    L.route = { nodes: path, i: 0, mode: 'walk' };
    if (path[0] === L.onNode) advanceRoute(c);
    L.routeTarget = targetId; L.onNode = null;
    return true;
  }

  return {
    GAIT_SPEED,
    step(c, dt) {
      if (!(dt > 0)) return;
      const it = c.intent, m = c.motion;
      c.loco ??= {};
      const L = c.loco; L.speed ??= 0; L.vy ??= 0;
      const s = scaleOf(c);
      try {
        if (it.climbTo && L.routeTarget !== it.climbTo && !L.leap) { if (!startRouteTo(c, it.climbTo, s)) L.routeTarget = it.climbTo; }
        if (!it.climbTo) L.routeTarget = null;
        if (L.leap) stepLeap(c, dt);
        else if (L.route) stepRoute(c, dt, s);
        else if (L.onNode) stepOnNode(c, dt, s, it);
        else stepGround(c, dt, s, it);
        m.climbNode = L.onNode || (L.route ? L.route.nodes[L.route.i] : null);
        if (L.onNode) m.onClimbable = true;
        if (L.leap || L.route || L.onNode) { L.speed = L.route ? m.speed : 0; it.jump = false; }
        if (L.leap) it.pounce = null;
      } catch (e) { console.error('[locomotion]', e); }
    },
    /** Teleport helper for tests/D6: drop any route, leap or node state. */
    reset(c) { if (c.loco) { c.loco.leap = c.loco.route = c.loco.onNode = null; c.loco.pose = null; c.loco.speed = 0; c.loco.vy = 0; } c.motion.airborne = false; c.motion.grounded = true; },
  };
}
