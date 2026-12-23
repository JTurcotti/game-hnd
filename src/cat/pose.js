// src/cat/pose.js -- OWNER D4. Procedural pose: posture targets, gait cycles, two-bone foot IK on the ground,
// spine/neck/head look, tail shapes, ears. All posture numbers are adult root-space metres/radians.
import * as THREE from 'three';
import { ABS, TIPS } from './rig.js';

export const LEGS = [
  { up: 'fUpL', lo: 'fLoL', ft: 'fFtL', front: true, sx: 1 }, { up: 'fUpR', lo: 'fLoR', ft: 'fFtR', front: true, sx: -1 },
  { up: 'hUpL', lo: 'hLoL', ft: 'hFtL', front: false, sx: 1 }, { up: 'hUpR', lo: 'hLoR', ft: 'hFtR', front: false, sx: -1 },
];
const TAILB = ['tail0', 'tail1', 'tail2', 'tail3', 'tail4'];
const SPINE_Z = ABS.spine3.z - ABS.pelvis.z;   // pelvis to the shoulder bone along z (spine1-3 rest offsets)
const CURL_TAIL = [-0.35, -0.75, -0.8, -0.75, -0.6];   // tail pitch per bone when curled up (toward the belly)

// leg: [x, y, z, footAngle] toe target in root space; footAngle 0 = foot bone pointing down, +pi/2 forward flat.
const legs = (f, h) => [[f[0], f[1], f[2], f[3]], [-f[0], f[1], f[2], f[3]], [h[0], h[1], h[2], h[3]], [-h[0], h[1], h[2], h[3]]];
const fks = (f, h) => [f.slice(), f.slice(), h.slice(), h.slice()];
const BASE = {
  pelvisY: 0.235, chestY: 0.245, pitch: 0, roll: 0, arch: 0, bow: 0, curl: 0, spineYaw: 0, headPitch: 0.05, headYaw: 0, headDrop: 0,
  ik: 1, lift: [0, 0, 0, 0], groom: 0,
  legs: legs([0.05, 0, 0.152, 0.8], [0.055, 0, -0.158, 0.5]), fk: fks([0, 0, 0], [0, 0, 0]),
};
const P = o => ({ ...BASE, ...o });
export const POSTURES = {
  stand: P({}),
  // sit: haunches on the ground, chest raised over vertical forelegs, hind feet flat beside them
  sit: P({ pelvisY: 0.08, chestY: 0.25, pitch: 0.12, arch: 0.1, headPitch: 0.12, headDrop: 0.15, legs: legs([0.04, 0, 0.09, 0.25], [0.06, 0, -0.05, 1.55]) }),
  // loaf: a compact rounded block, back humped, forepaws folded under the chest and hind feet tucked along the flanks
  // loaf: a compact block on folded legs; forearms fold forward under the chest, hind legs fold along the flanks
  // (FK angles are relative to the bind pose; see the bind directions in rig.js)
  loaf: P({ pelvisY: 0.1, chestY: 0.105, arch: 0.25, headPitch: 0.05, headDrop: 0.15, ik: 0, fk: fks([0.73, -2.0, 2.4], [-0.5, 1.1, -1.55]) }),
  // lie on the side: legs stretched out loosely along the ground, head raised and turned upright
  lie: P({ pelvisY: 0.078, chestY: 0.082, roll: 1.3, ik: 0, headPitch: 0.15, headYaw: 0.1, fk: fks([-1.37, 0.09, 0.52], [1.7, -1.1, 1.5]) }),
  // curl: on the side, spine curved nose to tail, legs tucked in toward the belly, tail wrapped round (CURL_TAIL)
  curl: P({ pelvisY: 0.074, chestY: 0.07, roll: 1.3, ik: 0, curl: 1, headPitch: -0.55, headDrop: 0.6, fk: fks([-0.57, -0.91, 0.32], [-0.7, 0, 0]) }),
  // crouch: belly low, hindquarters a little higher than the shoulders, elbows and hocks folded, head low and forward
  crouch: P({ pelvisY: 0.16, chestY: 0.115, headPitch: 0, headDrop: 0.15, legs: legs([0.062, 0, 0.18, 0.9], [0.07, 0, -0.11, 1.0]) }),
  // arch: all four paws planted on stiff straight legs drawn together, hips raised, the back bowed up into a high
  // hump that peaks mid-back and comes down again to level shoulders (bow), head low
  arch: P({ pelvisY: 0.27, chestY: 0.215, bow: 0.33, headPitch: -0.05, headDrop: 0.4, legs: legs([0.045, 0, 0.1, 0.45], [0.05, 0, -0.11, 0.35]) }),
  groom: P({ pelvisY: 0.09, chestY: 0.275, arch: -0.1, headPitch: -0.45, headYaw: 0.25, groom: 1, lift: [1, 0, 0, 0],
    legs: legs([0.03, 0.215, 0.215, 2.4], [0.062, 0, -0.03, 1.55]).map((l, i) => i === 1 ? [-0.042, 0, 0.1, 0.45] : l) }),
  stretch: P({ pelvisY: 0.25, chestY: 0.11, arch: -0.35, headPitch: 0.35, legs: legs([0.05, 0, 0.33, 1.5], [0.055, 0, -0.17, 0.45]) }),
  air: P({ ik: 0, pelvisY: 0.2, chestY: 0.21, fk: fks([-0.9, 0.35, 0.5], [0.9, -0.3, 0.6]) }),
  land: P({ ik: 0, pelvisY: 0.2, chestY: 0.19, headPitch: -0.1, fk: fks([-0.35, 0.05, 0.4], [0.25, 0.45, 0.2]) }),
  climb: P({ ik: 0, pitch: 1.25, pelvisY: 0.12, chestY: 0.12, headPitch: 0.3, fk: fks([-1.25, 0.6, 0.9], [-0.5, 0.9, -0.3]) }),
};
// tail shapes: per-bone pitch (up +) and yaw
export const TAILS = {
  up: [[1.3, 0.15, 0.05, 0.08, 0.3], [0, 0, 0, 0, 0]],
  question: [[1.25, 0.2, 0.15, 0.7, 0.95], [0, 0, 0, 0, 0]],
  neutral: [[-0.4, -0.18, 0.1, 0.22, 0.22], [0, 0.05, 0.08, 0.08, 0.05]],
  low: [[-1.05, -0.2, -0.08, 0.05, 0.12], [0, 0, 0, 0, 0]],
  puffed: [[1.05, 0.45, -0.25, -0.5, -0.35], [0, 0, 0, 0, 0]],
  lashing: [[-0.25, 0.05, 0.05, 0.1, 0.1], [0, 0, 0, 0, 0]],
  wrap: [[-0.5, 0.25, 0.1, 0.05, 0], [0.3, 0.55, 0.65, 0.7, 0.6]],
};
// ears: [pitch forward, yaw out, roll out]
export const EARS = { forward: [0.22, -0.05, 0.05], neutral: [0, 0.2, 0.18], side: [-0.1, 0.85, 0.85], back: [-0.35, 1.35, 0.55], flat: [-0.55, 1.5, 1.3] };
export const GAITS = {
  walk: { stride: 0.36, duty: 0.62, lift: 0.032, offs: [0.25, 0.75, 0, 0.5] },
  trot: { stride: 0.52, duty: 0.5, lift: 0.045, offs: [0, 0.5, 0.5, 0] },
  run: { stride: 1.25, duty: 0.36, lift: 0.075, offs: [0.5, 0.6, 0, 0.1] },
  sneak: { stride: 0.26, duty: 0.7, lift: 0.022, offs: [0.25, 0.75, 0, 0.5] },
};

function lerpTree(cur, tgt, k) {
  for (const key in tgt) {
    const t = tgt[key];
    if (typeof t === 'number') cur[key] += (t - cur[key]) * k;
    else if (Array.isArray(t)) lerpTree(cur[key], t, k);
  }
}
const clone = o => JSON.parse(JSON.stringify(o));
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _n = V(), _pole = V(), _knee = V(), _hip = V();
const _q = Q(), _q2 = Q(), _pq = Q(), _m0 = new THREE.Matrix4(), _m1 = new THREE.Matrix4(), _eu = new THREE.Euler();

export class Poser {
  constructor(ctx, cat, bones) {
    this.ctx = ctx; this.cat = cat; this.b = bones;
    this.cur = clone(POSTURES.stand); this.phase = 0; this.gw = { walk: 0, trot: 0, run: 0, sneak: 0 };
    this.tail = clone(TAILS.neutral); this.ear = EARS.neutral.slice(); this.t = cat.loco?.seedT ?? Math.random() * 100;
    this.headLook = [0, 0]; this.lastHeading = cat.heading; this.turn = 0; this.moveAmt = 0;
    this.blink = 0; this.nextBlink = 2 + Math.random() * 4; this.twitch = [0, 0]; this.nextTwitch = 3;
    this.juv = 0; this.foreShift = 0;
    // rest directions and lateral axes for IK
    for (const L of LEGS) for (const [n, child] of [[L.up, L.lo], [L.lo, L.ft], [L.ft, null]]) {
      const bone = bones[n], d0 = (child ? ABS[child].clone() : TIPS[n].clone()).sub(ABS[n]);
      bone.userData.len = d0.length(); d0.normalize();
      const x0 = new THREE.Vector3(1, 0, 0).addScaledVector(d0, -d0.x).normalize();
      bone.userData.d0 = d0; bone.userData.x0 = x0; bone.userData.z0 = new THREE.Vector3().crossVectors(x0, d0);
    }
  }

  effectivePosture() {
    const c = this.cat, m = c.motion, l = c.loco || {};
    if (l.pose === 'climb') return 'climb';
    if (m.airborne) return (l.vy ?? 0) > -0.5 ? 'air' : 'land';
    const want = c.expr.posture || 'stand';
    if (m.speed > 0.15) return (m.gait === 'sneak' || want === 'crouch') ? 'crouch' : (want === 'arch' && m.speed < 1 ? 'arch' : 'stand');
    return POSTURES[want] ? want : 'stand';
  }

  update(dt, lod) {
    const c = this.cat, b = this.b, e = c.expr, m = c.motion, snap = dt <= 0;
    const k = snap ? 1 : 1 - Math.exp(-dt * 14), kSlow = snap ? 1 : 1 - Math.exp(-dt * 6);
    this.t += dt;
    const pname = this.effectivePosture(), tgt = POSTURES[pname];
    lerpTree(this.cur, tgt, pname === 'air' || pname === 'land' ? Math.max(k, snap ? 1 : 1 - Math.exp(-dt * 20)) : k);
    const cur = this.cur;
    // gait weights and phase
    const g = m.gait === 'idle' ? null : m.gait, s = c.body?.scale ?? 1;
    for (const key in this.gw) this.gw[key] += ((key === g ? 1 : 0) - this.gw[key]) * (snap ? 1 : 1 - Math.exp(-dt * 8));
    const moving = THREE.MathUtils.smoothstep(m.speed, 0.03, 0.25) * (cur.ik > 0.5 && !m.airborne ? 1 : 0);
    this.moveAmt += (moving - this.moveAmt) * (snap ? 1 : 1 - Math.exp(-dt * 10));
    const gcur = GAITS[g] || GAITS.walk;
    if (!snap) this.phase = (this.phase + dt * m.speed / (gcur.stride * s)) % 1;
    // turning
    let dh = c.heading - this.lastHeading; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); this.lastHeading = c.heading;
    if (!snap) this.turn += (dh / dt - this.turn) * (1 - Math.exp(-dt * 6));
    const turn = THREE.MathUtils.clamp(this.turn, -4, 4) * this.moveAmt;
    const run = this.gw.run * this.moveAmt, ph2 = this.phase * Math.PI * 2;
    // --- spine ---
    const bob = -0.006 * Math.cos(ph2 * 2) * this.moveAmt * (1 - run) + 0.012 * Math.sin(ph2) * run;
    // kitten proportions (C2-07), blended by juv (1 newborn, 0 adult) on top of the uniform age scale: legs 0.8x,
    // trunk 0.85x long (shorter spine bones; the forepaws follow), head 1.35x, ears 1.2x, tail about 0.7x
    const juvLeg = 1 - 0.2 * this.juv, bodyLen = 1 - 0.22 * this.juv;
    for (const n of ['spine1', 'spine2', 'spine3']) b[n].position.z = b[n].userData.rest.z * bodyLen;
    this.foreShift = SPINE_Z * (1 - bodyLen);
    let pelvisY = cur.pelvisY * (cur.ik > 0.5 ? juvLeg : 1) + bob, chestY = cur.chestY * (cur.ik > 0.5 ? juvLeg : 1) + bob;
    if (cur.ik > 0.5 && lod <= 1 && !m.airborne && c.loco?.pose !== 'climb') {   // follow the slope under the body
      const gH = this.groundLocal(0, -0.16), gF = this.groundLocal(0, 0.14);
      pelvisY += THREE.MathUtils.clamp(gH, -0.12, 0.12) * 0.9; chestY += THREE.MathUtils.clamp(gF, -0.12, 0.12) * 0.9;
    }
    const bodyPitch = Math.atan2(chestY - pelvisY, 0.26) + cur.pitch + 0.08 * Math.sin(ph2 + 1) * run;
    const arch = cur.arch + 0.22 * Math.sin(ph2) * run;
    b.pelvis.position.set(0, pelvisY, ABS.pelvis.z + (cur.pitch > 0.5 ? -0.1 : 0));
    b.pelvis.quaternion.setFromEuler(_eu.set(-bodyPitch, cur.spineYaw + turn * 0.04, cur.roll - turn * 0.05 * m.speed / 3, 'YXZ'));
    const curl = cur.curl, yawBend = turn * 0.05 + curl * 0.0;
    // bow: one even curve, the hips tilted up by 1.5 bow and each spine bone turning bow back down, so the hump
    // peaks mid-back and the shoulders end low enough for the forepaws to stay planted (arch lifts the whole chest)
    const bow = cur.bow;
    if (bow) b.pelvis.quaternion.multiply(_q.setFromEuler(_eu.set(-1.5 * bow, 0, 0)));
    b.spine1.rotation.set(-arch * 0.55 + curl * 0.55 + bow, yawBend, 0);
    b.spine2.rotation.set(curl * 0.6 + bow, yawBend, 0);
    b.spine3.rotation.set(arch * 0.55 + curl * 0.55 + bow, yawBend, 0);
    // --- head and neck: look target, world-levelled head pitch ---
    this.root().updateMatrixWorld(true);
    const chestFwd = _a.set(0, 0, 1).applyQuaternion(b.spine3.getWorldQuaternion(_q));
    const rootQ = this.root().getWorldQuaternion(_q2), rootInv = _pq.copy(rootQ).invert();
    chestFwd.applyQuaternion(rootInv);
    const chestPitch = Math.asin(THREE.MathUtils.clamp(chestFwd.y, -1, 1));
    let lookYaw = cur.headYaw, lookPitch = cur.headPitch;
    if (e.lookAt && lod <= 1) {
      const hp = b.head.getWorldPosition(_b);
      const d = _c.set(e.lookAt.x - hp.x, e.lookAt.y - hp.y, e.lookAt.z - hp.z).applyQuaternion(rootInv);
      lookYaw = THREE.MathUtils.clamp(Math.atan2(d.x, d.z), -1.3, 1.3); lookPitch = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.7, 0.6);
    }
    if (cur.groom > 0.5) { lookPitch += 0.12 * Math.sin(this.t * 9); }
    this.headLook[0] += (lookYaw - this.headLook[0]) * kSlow; this.headLook[1] += (lookPitch - this.headLook[1]) * kSlow;
    const relPitch = this.headLook[1] - chestPitch;
    const cw = THREE.MathUtils.clamp(curl, 0, 1), unroll = -cur.roll * 0.75 * (1 - cw);
    b.neck.rotation.set((-(relPitch * 0.45) + cur.headDrop * 0.6) * (1 - cw) + 0.55 * cw, this.headLook[0] * 0.4 * (1 - cw), unroll * 0.4, 'YXZ');
    b.head.rotation.set((-(relPitch * 0.55) - cur.headDrop * 0.3) * (1 - cw) + 0.35 * cw, this.headLook[0] * 0.6 * (1 - cw), -turn * 0.03 + unroll * 0.6, 'YXZ');
    b.head.scale.setScalar(1 + 0.35 * this.juv);
    // --- jaw, ears, tail ---
    const mouthT = { closed: 0, open: 0.12, meow: 0.2, hiss: 0.3 }[e.mouth] ?? 0;
    b.jaw.rotation.x += (mouthT - b.jaw.rotation.x) * k;
    this.updateEars(dt, k);
    this.updateTail(dt, kSlow, bodyPitch);
    // --- legs ---
    this.root().updateMatrixWorld(true);
    for (let i = 0; i < 4; i++) this.updateLeg(i, lod, s);
  }

  root() { return this.b.root.parent?.parent ?? this.b.root; }   // body group (root bone -> skin mesh -> group)

  groundY(x, z, yHint) {
    const w = this.ctx.world, cl = this.ctx.colliders;
    const h = w?.heightAt ? w.heightAt(x, z) : 0, t = cl?.topAt ? cl.topAt(x, z, yHint + 0.15, 0.35) : -Infinity;
    return Math.max(h, t);
  }
  groundLocal(lx, lz) {   // ground height relative to the cat's feet level, in root units, at a root-space point
    const c = this.cat, s = c.body?.scale ?? 1, sn = Math.sin(c.heading), cs = Math.cos(c.heading);
    const x = c.pos.x + (lx * cs + lz * sn) * s, z = c.pos.z + (-lx * sn + lz * cs) * s;
    return (this.groundY(x, z, c.pos.y) - c.pos.y) / s;
  }

  updateEars(dt, k) {
    const e = this.cat.expr, tgt = EARS[e.ears] || EARS.neutral;
    for (let i = 0; i < 3; i++) this.ear[i] += (tgt[i] - this.ear[i]) * k;
    if (dt > 0) {
      this.nextTwitch -= dt;
      if (this.nextTwitch < 0) { this.twitch[Math.random() < 0.5 ? 0 : 1] = 1; this.nextTwitch = 2 + Math.random() * 6; }
      this.twitch[0] = Math.max(0, this.twitch[0] - dt * 5); this.twitch[1] = Math.max(0, this.twitch[1] - dt * 5);
    }
    const [p, y, r] = this.ear, tw = this.twitch;
    this.b.earL.rotation.set(p + Math.sin(tw[0] * Math.PI) * 0.25, y + tw[0] * 0.3, -r, 'YXZ');
    this.b.earR.rotation.set(p + Math.sin(tw[1] * Math.PI) * 0.25, -y - tw[1] * 0.3, r, 'YXZ');
    const es = (1 + 0.2 * this.juv) / (1 + 0.35 * this.juv);   // ears ride on the head scale
    this.b.earL.scale.setScalar(es); this.b.earR.scale.setScalar(es);
  }

  updateTail(dt, k, bodyPitch) {
    const e = this.cat.expr, shape = e.tail || 'neutral', tgt = TAILS[shape] || TAILS.neutral;
    lerpTree(this.tail, tgt, k);
    const curl = THREE.MathUtils.clamp(this.cur.curl, 0, 1), lash = shape === 'lashing' ? 1 : 0, sway = 0.12 + 0.1 * (1 - this.moveAmt);
    for (let i = 0; i < 5; i++) {
      const bone = this.b[TAILB[i]], tw = this.t - i * 0.12;
      const yaw = this.tail[1][i] + Math.sin(tw * 1.3) * sway * (i / 5) + lash * Math.sin(this.t * 7 - i * 0.6) * 0.32;
      let pitch = this.tail[0][i] + (i === 0 ? bodyPitch : 0) - (i === 0 ? this.moveAmt * 0.15 : 0);
      // curled up: the tail bends toward the belly (the body is rolled, so body-space yaw would point it skyward)
      pitch += (CURL_TAIL[i] - pitch) * curl; const yawC = yaw * (1 - curl);
      bone.rotation.set(pitch, yawC, 0, 'YXZ');
      bone.scale.setScalar(1 - 0.11 * this.juv);   // compounds along the five bones to about 0.7x length
    }
  }

  footOffset(i) {   // gait offset (z forward, y lift) in root units
    let z = 0, y = 0, tw = 0;
    for (const g in this.gw) {
      const w = this.gw[g]; if (w < 0.01) continue; tw += w;
      const G = GAITS[g], ph = (this.phase + G.offs[i]) % 1, L = G.duty * G.stride;
      if (ph < G.duty) z += w * L * (0.5 - ph / G.duty);
      else { const t = (ph - G.duty) / (1 - G.duty); z += w * L * (-0.5 + t * t * (3 - 2 * t)); y += w * G.lift * Math.sin(Math.PI * t); }
    }
    const a = this.moveAmt / Math.max(1, tw);
    return [z * a, y * a];
  }

  updateLeg(i, lod, s) {
    const L = LEGS[i], b = this.b, cur = this.cur, up = b[L.up], lo = b[L.lo], ft = b[L.ft];
    const fk = cur.fk[i];
    const fkQ = [new THREE.Quaternion().setFromEuler(_eu.set(fk[0], 0, 0)), new THREE.Quaternion().setFromEuler(_eu.set(fk[1], 0, 0)),
      new THREE.Quaternion().setFromEuler(_eu.set(fk[2], 0, 0))];
    const legScale = 1 - 0.2 * this.juv;
    up.scale.setScalar(legScale);
    if (cur.ik < 0.02 || lod >= 2) { up.quaternion.copy(fkQ[0]); lo.quaternion.copy(fkQ[1]); ft.quaternion.copy(fkQ[2]); return; }
    const root = this.root(), lg = cur.legs[i];
    const [oz, oy] = this.footOffset(i);
    // toe target, world
    const toe = _a.set(lg[0], lg[1] * legScale, lg[2] + oz - (L.front ? this.foreShift : 0)).applyMatrix4(root.matrixWorld);
    const lifted = cur.lift[i] > 0.5;
    if (!lifted) toe.y = (lod <= 1 ? this.groundY(toe.x, toe.z, this.cat.pos.y) : this.cat.pos.y) + (0.004 + oy) * s;
    const rootQ = root.getWorldQuaternion(_q2);
    const fdir = _b.set(0, -Math.cos(lg[3]), Math.sin(lg[3])).applyQuaternion(rootQ);
    if (!lifted) { const lift = oy > 0.005 ? Math.min(0.6, oy * 12) : 0; fdir.set(0, -Math.cos(lg[3] - lift), Math.sin(lg[3] - lift)).applyQuaternion(rootQ); }
    const sc = up.getWorldScale(_e).x;
    const la = up.userData.len * sc, lb = lo.userData.len * sc, lf = ft.userData.len * sc;
    const ankle = _c.copy(toe).addScaledVector(fdir, -lf);
    up.getWorldPosition(_hip);
    const dv = _d.subVectors(ankle, _hip); let dist = dv.length();
    const maxD = (la + lb) * 0.995, minD = Math.abs(la - lb) + 0.01 * sc;
    if (dist > maxD) { dv.multiplyScalar(maxD / dist); dist = maxD; ankle.copy(_hip).add(dv); }
    if (dist < minD) { dv.multiplyScalar(minD / Math.max(dist, 1e-5)); dist = minD; ankle.copy(_hip).add(dv); }
    const u = dv.normalize();
    _pole.set(0, 0, L.front ? -1 : 1).applyQuaternion(rootQ);
    _pole.addScaledVector(u, -_pole.dot(u)).normalize();
    const cosA = THREE.MathUtils.clamp((la * la + dist * dist - lb * lb) / (2 * la * dist), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    _knee.copy(_hip).addScaledVector(u, la * cosA).addScaledVector(_pole, la * sinA);
    const lat = _n.set(1, 0, 0).applyQuaternion(rootQ);
    const w = cur.ik;
    this.aim(up, _e.subVectors(_knee, _hip), lat, fkQ[0], w);
    this.aim(lo, _e.subVectors(ankle, _knee), lat, fkQ[1], w);
    this.aim(ft, fdir, lat, fkQ[2], w);
  }

  aim(bone, dirW, latW, fkQ, w) {
    const ud = bone.userData, dn = dirW.normalize();
    const n = latW.clone().addScaledVector(dn, -latW.dot(dn)).normalize(), z1 = new THREE.Vector3().crossVectors(n, dn);
    _m0.makeBasis(ud.x0, ud.d0, ud.z0).transpose();
    _m1.makeBasis(n, dn, z1).multiply(_m0);
    const qw = _q.setFromRotationMatrix(_m1);
    bone.parent.getWorldQuaternion(_pq);
    bone.quaternion.copy(_pq.invert().multiply(qw));
    if (w < 0.999) bone.quaternion.slerp(fkQ, 1 - w);
    bone.updateMatrixWorld(true);
  }
}
