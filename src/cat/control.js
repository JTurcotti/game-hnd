// src/cat/control.js -- OWNER D4. Player controller (movement keys only) and the third-person camera rig.
import * as THREE from 'three';

export function createPlayerController(ctx) {
  return {
    enabled: true,
    update(dt) {
      const p = ctx.cats?.player; if (!p) return;
      const it = p.intent;
      if (p.flags?.photoHold) { it.move.x = 0; it.move.z = 0; it.jump = false; return; }
      if (!this.enabled) return;                                 // scripted driver (__cat.walkTo/climbTo) owns the intent
      const a = ctx.input.axis(), yaw = ctx.cameraRig.yaw;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);              // camera looks along (sin yaw, cos yaw)
      let mx = a.y * fx - a.x * fz, mz = a.y * fz + a.x * fx;
      const len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; }
      it.move.x = mx; it.move.z = mz; it.face = null;
      const sneak = ctx.input.held('sneak');
      it.gait = ctx.input.held('run') ? 'run' : sneak ? 'sneak' : (len > 0 && len < 0.5 ? 'walk' : 'trot');
      if (ctx.input.pressed('jump')) {
        const prey = sneak ? nearestPrey(ctx, p.pos, 2.5) : null;
        if (prey) it.pounce = { x: prey.pos.x, y: prey.pos.y ?? p.pos.y, z: prey.pos.z };
        else it.jump = true;
      }
    },
  };
}

function nearestPrey(ctx, pos, r) {
  let list = [];
  try { list = ctx.society?.prey?.list?.() || []; } catch { list = []; }
  let best = null, bd = r;
  for (const q of list) {
    if (q.state && q.state !== 'alive' && q.state !== 'idle' && q.state !== 'flee' && q.state !== 'wander') continue;
    const d = Math.hypot(q.pos.x - pos.x, q.pos.z - pos.z);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

export function createCameraRig(ctx) {
  let override = null;
  const target = new THREE.Vector3(), smoothT = new THREE.Vector3(), want = new THREE.Vector3(), tmp = new THREE.Vector3();
  let curDist = 3.2, init = false;
  let bushes = [];
  // d = distance along the ray: the probe grows to 0.3 m near the camera, so a trunk just beside the lens (which
  // would fill a quarter of the frame) also pulls the camera in, while a wall the cat leans on does not.
  const blocked = (x, y, z, d) => {
    const h = ctx.world?.heightAt ? ctx.world.heightAt(x, z) : 0;
    if (y < h + 0.12) return true;
    const t = ctx.colliders?.topAt ? ctx.colliders.topAt(x, z, y + 0.05, 0.1) : -Infinity;
    if (t > -Infinity && t > y - 0.1 && t < y + 0.2) return true;
    const r = ctx.colliders?.resolve ? ctx.colliders.resolve(x, z, Math.min(0.3, 0.1 + 0.1 * d), y) : null;
    if (r && r.hit) return true;
    for (const b of bushes) if (y < b.top - 0.1 && (x - b.x) ** 2 + (z - b.z) ** 2 < (b.r * 0.9) ** 2) return true;
    return false;
  };
  const look = new THREE.Vector3();
  // C1-15: near a cat stuck up a tree, tilt the view up toward it so the player can see what they're rescuing
  function lookTarget(t) {
    const h = (ctx.society?.happenings?.() || []).find(x => x.kind === 'treed' && x.state === 'active');
    const c = h && ctx.cats?.get?.(h.actors[0]);
    if (!c || c.pos.y < t.y + 1) return t;
    const d = Math.hypot(c.pos.x - t.x, c.pos.z - t.z), w = 0.5 * THREE.MathUtils.clamp(1 - (d - 3) / 9, 0, 1);
    return w > 0 ? look.copy(t).lerp(c.pos, w) : t;
  }
  const rig = {
    yaw: 0, pitch: 0.32, distance: 3.2,
    setOverride(pose) { override = pose; },          // {pos:[x,y,z], target:[x,y,z], fov?} or null
    get override() { return override; },
    update(dt) {
      const cam = ctx.camera;
      if (override) {
        cam.position.fromArray(override.pos); cam.lookAt(tmp.fromArray(override.target));
        if (override.fov && cam.fov !== override.fov) { cam.fov = override.fov; cam.updateProjectionMatrix(); }
        init = false; return;
      }
      if (cam.fov !== 55) { cam.fov = 55; cam.updateProjectionMatrix(); }
      const l = ctx.input.look();
      rig.yaw -= l.x * 0.0035; rig.pitch = THREE.MathUtils.clamp(rig.pitch + l.y * 0.003, -0.25, 1.25);
      rig.distance = THREE.MathUtils.clamp(rig.distance + ctx.input.zoom() * 0.3, 1.5, 8);
      const p = ctx.cats?.player; if (!p) return;
      const s = p.body?.scale ?? 1;
      target.copy(p.pos); target.y += 0.32 * s + 0.05;
      const snap = !(dt > 0) || !init;
      if (snap) smoothT.copy(target); else smoothT.lerp(target, 1 - Math.exp(-dt * 10));
      init = true;
      const dx = -Math.sin(rig.yaw) * Math.cos(rig.pitch), dy = Math.sin(rig.pitch), dz = -Math.cos(rig.yaw) * Math.cos(rig.pitch);
      // pull in when terrain or colliders block the ray from the cat to the camera
      let free = rig.distance;
      const N = 12;
      // bushes (soft, no colliders) also block, except one the cat itself is standing in
      bushes = (ctx.world?.bushesNear?.(smoothT, rig.distance + 2) || [])
        .filter(b => (smoothT.x - b.x) ** 2 + (smoothT.z - b.z) ** 2 > (b.r * 0.9) ** 2 || smoothT.y > b.top);
      for (let i = 1; i <= N; i++) {
        const d = rig.distance * i / N;
        if (blocked(smoothT.x + dx * d, smoothT.y + dy * d, smoothT.z + dz * d, d)) { free = Math.max(0.45, rig.distance * (i - 1) / N); break; }
      }
      curDist = snap ? free : (free < curDist ? free + (curDist - free) * Math.exp(-dt * 20) : curDist + (free - curDist) * (1 - Math.exp(-dt * 2.5)));
      want.set(smoothT.x + dx * curDist, smoothT.y + dy * curDist, smoothT.z + dz * curDist);
      const hg = ctx.world?.heightAt ? ctx.world.heightAt(want.x, want.z) : 0;
      want.y = Math.max(want.y, hg + 0.18);
      cam.position.copy(want);
      cam.lookAt(lookTarget(smoothT));
    },
  };
  return rig;
}
