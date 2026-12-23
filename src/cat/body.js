// src/cat/body.js -- OWNER D4. CatBody: skinned skin + fur shells + eyes + whiskers, LOD, expr smoothing.
// Draw calls per cat: LOD0 4 (skin, shells, eyes, whiskers) + 1 shadow; LOD1 2 + 1 shadow; LOD2 1; LOD3 none.
import * as THREE from 'three';
import { sharedGeometry, makeSkeleton, eyeGeometry, ABS } from './rig.js';
import { coatUniforms, applyCoat, isOrangeAll } from './coat.js';
import { makeSkinMaterial, makeFurMaterial, makeEyeMaterial } from './materials.js';
import { Poser } from './pose.js';

const LOD_DIST = [12, 40, 90];
const BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 0.2, -0.12), 0.8);
let eyeGeo = null;
const WHISK = { forward: 0.55, neutral: 0, back: -0.7 };

function whiskerGeometry() {
  const n = 6, seg = 3, pos = new Float32Array(2 * n * seg * 2 * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return g;
}
function writeWhiskers(g, angle) {
  const pos = g.attributes.position.array; let o = 0;
  const hx = ABS.head;
  for (const side of [1, -1]) for (let i = 0; i < 6; i++) {
    const row = i % 3, len = 0.068 - row * 0.008 + (i >= 3 ? -0.006 : 0);
    const rx = side * (0.012 + (i >= 3 ? 0.004 : 0)), ry = 0.2985 - row * 0.0028, rz = 0.287 - (i >= 3 ? 0.004 : 0);
    const spread = (row - 1) * 0.16, a = angle + (i >= 3 ? -0.15 : 0);
    // direction: outward (side x), swept by `a` towards +z (forward) or -z (back), with a slight droop and curve
    let px = rx, py = ry, pz = rz;
    for (let sgi = 0; sgi < 3; sgi++) {
      const t = (sgi + 1) / 3, droop = -0.04 - spread * 0.5 - t * t * 0.22, sweep = a - 0.35 + t * 0.15 * -Math.sign(a || 1);
      const dx = side * Math.cos(sweep) * Math.cos(droop), dz = Math.sin(sweep) * Math.cos(droop) + 0.0, dy = Math.sin(droop);
      const l = len / 3, nx = px + dx * l, ny = py + dy * l, nz = pz + dz * l;
      pos.set([px - hx.x, py - hx.y, pz - hx.z, nx - hx.x, ny - hx.y, nz - hx.z], o); o += 6;
      px = nx; py = ny; pz = nz;
    }
  }
  g.attributes.position.needsUpdate = true;
  g.computeBoundingSphere();
}

export function createCatBodies(ctx) {
  const geo = sharedGeometry();
  eyeGeo ??= eyeGeometry();
  // whiskers: a soft 0.75 grey, faded with camera distance per cat (one shared program, so no new programs)
  const whiskBase = new THREE.LineBasicMaterial({ color: '#bfbfbb', transparent: true, opacity: 0.6, depthWrite: false });
  return {
    create(cat) {
      const group = new THREE.Group(); group.name = 'cat:' + cat.id;
      const sk = makeSkeleton();
      const u = coatUniforms(); u.uRootDark = { value: 1 };
      const f = { uFurLen: { value: 0.012 }, uPuff: { value: 0 }, uTailPuff: { value: 0 }, uSway: { value: new THREE.Vector3() },
        uTime: { value: 0 }, uFar: { value: 0 } };
      const eu = { uIrisL: { value: new THREE.Color() }, uIrisR: { value: new THREE.Color() }, uLid: { value: new THREE.Color() },
        uLids: { value: 0 }, uPupil: { value: 0.4 }, uCatch: { value: 0.9 } };
      const skinMat = makeSkinMaterial(u), furMat = makeFurMaterial(u, f), eyeMat = makeEyeMaterial(eu);
      const skin = new THREE.SkinnedMesh(geo.base, skinMat);
      skin.add(sk.byName.root); skin.bind(sk.skeleton);
      const shell = new THREE.SkinnedMesh(geo.shells16, furMat);
      shell.bind(sk.skeleton, skin.bindMatrix);
      for (const mm of [skin, shell]) { mm.boundingSphere = BOUNDS.clone(); mm.receiveShadow = true; }
      skin.castShadow = true;
      shell.renderOrder = 1;
      const eyes = new THREE.Mesh(eyeGeo, eyeMat); eyes.castShadow = false;
      sk.byName.head.add(eyes);
      const whiskMat = whiskBase.clone();
      const wg = whiskerGeometry(); const whiskers = new THREE.LineSegments(wg, whiskMat);
      sk.byName.head.add(whiskers);
      group.add(skin, shell);
      const poser = new Poser(ctx, cat, sk.byName);
      const st = { lod: 0, forced: null, whisk: 0, whiskWritten: NaN, lids: 0, puff: 0, tailPuff: 0, mouth: 0, sway: new THREE.Vector3(),
        lastVel: new THREE.Vector3(), lastPos: cat.pos.clone() };
      const tmp = new THREE.Vector3();

      function setCoat(c) {
        c = c || {};
        applyCoat(u, c);
        f.uFurLen.value = c.furLengthM ?? (c.furLength === 'long' ? 0.038 : 0.012);
        eu.uIrisL.value.set(c.eye || '#b8a038'); eu.uIrisR.value.set(c.oddEye || c.eyeR || c.eye2 || c.eye || '#b8a038');
        const lid = isOrangeAll(c) ? c.orange : (c.point && c.point !== 'none' ? c.base : (c.whiteLayout === 'van' ? '#d8d4cc' : c.base));
        eu.uLid.value.set(lid || '#3b2a1e').multiplyScalar(0.8);
      }
      setCoat(cat.coat);

      function applyLod(l) {
        if (l === st.lod) return;
        st.lod = l;
        group.visible = l < 3;
        shell.visible = l <= 1;
        shell.geometry = l === 0 ? geo.shells16 : geo.shells6;
        eyes.visible = whiskers.visible = l === 0;
        u.uRootDark.value = l <= 1 ? 1 : 0;
        f.uFar.value = l === 1 ? 1 : 0;
        skin.castShadow = l <= 1;
      }

      const body = {
        object3d: group, radius: 0.18, height: 0.3, scale: 1, poser,
        get lod() { return st.lod; },
        setCoat,
        setLod(level) { st.forced = (level === null || level === undefined) ? null : level; if (st.forced !== null) applyLod(st.forced); },
        update(dt) {
          const s = ctx.genetics?.scaleForAge ? ctx.genetics.scaleForAge(cat.ageDays) : 1;
          body.scale = s; body.radius = 0.18 * s; body.height = 0.3 * s;
          const jv = THREE.MathUtils.clamp((1 - s) / 0.58, 0, 1);
          poser.juv = 1 - (1 - jv) * (1 - jv);   // kitten proportions hold through the kitten months, then fade (C2-07)
          group.position.copy(cat.pos); group.rotation.set(0, cat.heading, 0); group.scale.setScalar(s);
          const d = ctx.camera ? ctx.camera.position.distanceTo(cat.pos) : 0;
          whiskMat.opacity = 0.6 * (1 - THREE.MathUtils.smoothstep(d, 0.8, 4.5)) + 0.05;
          if (st.forced === null) {
            applyLod(d < LOD_DIST[0] ? 0 : d < LOD_DIST[1] ? 1 : d < LOD_DIST[2] ? 2 : 3);
          }
          if (st.lod >= 3) return;
          const e = cat.expr, snap = dt <= 0, k = snap ? 1 : 1 - Math.exp(-dt * 15);
          poser.update(dt, st.lod);
          // eyes: lids (+ natural blinks), pupils narrowed in bright light
          if (!snap) {
            poser.nextBlink -= dt;
            if (poser.nextBlink < 0) { poser.blink = 1; poser.nextBlink = 2.5 + Math.random() * 5; }
            poser.blink = Math.max(0, poser.blink - dt * 7);
          }
          const blink = Math.sin(Math.min(1, poser.blink) * Math.PI);
          st.lids += ((e.eyelids ?? 0) - st.lids) * k;
          eu.uLids.value = Math.max(st.lids, blink * 0.95);
          const sun = ctx.time?.sunHeight ?? 0.5, wk = ctx.weather?.state?.kind;
          const bright = THREE.MathUtils.smoothstep(sun, 0.05, 0.6) * (wk === 'clear' ? 1 : wk === 'overcast' ? 0.55 : 0.35);
          const pupT = THREE.MathUtils.clamp((e.pupils ?? 0.4) - bright * 0.4 * (1 - (e.pupils ?? 0.4) * 0.6), 0, 1);
          eu.uPupil.value += (pupT - eu.uPupil.value) * k;
          eu.uCatch.value = 0.55 + 0.45 * bright;
          // mouth, fur puff, whiskers
          const mt = { closed: 0, open: 0.55, meow: 0.9, hiss: 1.2 }[e.mouth] ?? 0;
          st.mouth += (mt - st.mouth) * k; u.uMouth.value = st.mouth; u.uHiss.value = e.mouth === 'hiss' ? 1 : 0;
          st.puff += ((e.furPuff ?? 0) - st.puff) * k; f.uPuff.value = st.puff;
          st.tailPuff += ((e.tail === 'puffed' ? 1 : 0) - st.tailPuff) * k; f.uTailPuff.value = Math.max(st.tailPuff, st.puff);
          st.whisk += ((WHISK[e.whiskers] ?? 0) - st.whisk) * k;
          if (st.lod === 0 && !(Math.abs(st.whisk - st.whiskWritten) < 0.01)) { writeWhiskers(wg, st.whisk); st.whiskWritten = st.whisk; }
          // fur sway: wind in cat space + inertia from acceleration
          if (!snap) {
            f.uTime.value += dt;
            const vel = tmp.subVectors(cat.pos, st.lastPos).divideScalar(dt);
            const acc = vel.clone().sub(st.lastVel).divideScalar(Math.max(dt, 1e-3)); st.lastVel.copy(vel); st.lastPos.copy(cat.pos);
            const w = ctx.weather?.state?.wind || { x: 1, z: 0, speed: 1 }, ws = Math.min(1, (w.speed ?? 1) / 8);
            const gust = 0.6 + 0.4 * Math.sin(f.uTime.value * 1.7 + cat.pos.x) * Math.sin(f.uTime.value * 0.63);
            const sn = Math.sin(-cat.heading), cs = Math.cos(-cat.heading);
            const wx = (w.x * cs + w.z * sn) * ws * gust - acc.x * 0.01, wz = (-w.x * sn + w.z * cs) * ws * gust - acc.z * 0.01;
            st.sway.lerp(tmp.set(THREE.MathUtils.clamp(wx, -0.8, 0.8), 0, THREE.MathUtils.clamp(wz, -0.8, 0.8)), 1 - Math.exp(-dt * 4));
            f.uSway.value.copy(st.sway);
          } else st.lastPos.copy(cat.pos);
        },
        headPosition(out = new THREE.Vector3()) { sk.byName.head.updateWorldMatrix(true, false); return sk.byName.head.getWorldPosition(out); },
        dispose() { whiskMat.dispose(); skinMat.dispose(); furMat.dispose(); eyeMat.dispose(); wg.dispose(); sk.skeleton.dispose(); },
      };
      return body;
    },
  };
}
