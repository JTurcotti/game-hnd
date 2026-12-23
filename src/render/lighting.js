// src/render/lighting.js -- OWNER D8. Time-of-day keyframes (ART.md "Lighting targets"), sun/moon paths,
// weather modifiers, and the light rig (sun/moon key with a stabilised shadow map, hemisphere fill).
import * as THREE from 'three';

const DEG = Math.PI / 180;
// Keys by hour. el = sun elevation (deg). key = key-light colour/intensity (sun by day, moon by night).
// sky/gnd/hI = hemisphere fill; fog/fD = exp2 fog; ex = exposure; mist = ground-mist strength 0..1.
// zen/hor = sky dome zenith and horizon colours.
const K = [
  { h: 0,    el: -40, key: '#9fb4d8', kI: 0.6, sky: '#34446a', gnd: '#1c2030', hI: 0.7, fog: '#1a2236', fD: 0.006,  ex: 2.1,  mist: 0.2,  zen: '#090f20', hor: '#18223a' },
  { h: 4.6,  el: -8,  key: '#9fb4d8', kI: 0.5,  sky: '#36466c', gnd: '#1c2030', hI: 0.72, fog: '#1e2638', fD: 0.007,  ex: 2.0, mist: 0.4,  zen: '#0e162c', hor: '#2a3050' },
  { h: 5.0,  el: -1,  key: '#ff9a72', kI: 0.25, sky: '#6a7898', gnd: '#2e2a28', hI: 0.8, fog: '#8a8a98', fD: 0.011,  ex: 1.3,  mist: 0.8,  zen: '#2a3a68', hor: '#d89a84' },
  { h: 6.0,  el: 6,   key: '#ffb38a', kI: 1.2,  sky: '#9fb0cc', gnd: '#4a4036', hI: 0.9, fog: '#c9c4c8', fD: 0.012,  ex: 1.1,  mist: 1.0,  zen: '#4f78b0', hor: '#f0c4a8' },
  { h: 7.0,  el: 14,  key: '#ffd8b0', kI: 2.0,  sky: '#acc4da', gnd: '#524834', hI: 1.05, fog: '#c4ccd2', fD: 0.0065, ex: 1.05, mist: 0.45, zen: '#5888c0', hor: '#d8d8d8' },
  { h: 9.0,  el: 38,  key: '#fff4e0', kI: 3.0,  sky: '#bcd6e6', gnd: '#5a5030', hI: 1.35, fog: '#bcd0dc', fD: 0.0035, ex: 1.0,  mist: 0.04, zen: '#5f93c8', hor: '#bcd6e6' },
  { h: 12.5, el: 58,  key: '#fff4e0', kI: 3.0,  sky: '#bcd6e6', gnd: '#5a5030', hI: 1.35, fog: '#bcd0dc', fD: 0.0035, ex: 1.0,  mist: 0.0,  zen: '#5f93c8', hor: '#bcd6e6' },
  { h: 16.0, el: 28,  key: '#fff0d8', kI: 2.9,  sky: '#b8d0e2', gnd: '#5a5030', hI: 1.3, fog: '#c2d0d8', fD: 0.0038, ex: 1.0,  mist: 0.0,  zen: '#5f90c4', hor: '#c4d6e0' },
  { h: 16.6, el: 20,  key: '#ffd9a0', kI: 2.6,  sky: '#acbcd2', gnd: '#5a4a30', hI: 1.1, fog: '#dccaa8', fD: 0.0045, ex: 1.03, mist: 0.0,  zen: '#5a86ba', hor: '#e6d0b0' },
  { h: 17.6, el: 11,  key: '#ffc27a', kI: 2.4,  sky: '#a8b8d0', gnd: '#5a4630', hI: 1.0, fog: '#e6c49a', fD: 0.005,  ex: 1.05, mist: 0.0,  zen: '#5478ac', hor: '#f0c48c' },
  { h: 18.5, el: 5,   key: '#ffa868', kI: 1.5,  sky: '#8a94b8', gnd: '#4a3a30', hI: 0.95, fog: '#c8a08c', fD: 0.006,  ex: 1.22, mist: 0.05, zen: '#46609a', hor: '#f0a070' },
  { h: 19.2, el: 0,   key: '#ff8a5a', kI: 0.6,  sky: '#5a6a98', gnd: '#3a3030', hI: 1.15, fog: '#8a7a8a', fD: 0.007,  ex: 1.5,  mist: 0.12, zen: '#3a4a78', hor: '#e88a5a' },
  { h: 20.0, el: -6,  key: '#b88a90', kI: 0.15, sky: '#3a4670', gnd: '#24222a', hI: 0.95, fog: '#4a4a62', fD: 0.0065, ex: 1.75, mist: 0.15, zen: '#1a2448', hor: '#7a5a6a' },
  { h: 20.4, el: -9,  key: '#9fb4d8', kI: 0.35, sky: '#36466a', gnd: '#1e2030', hI: 0.72, fog: '#262c44', fD: 0.006,  ex: 1.95, mist: 0.18, zen: '#111a34', hor: '#363a58' },
  { h: 21.0, el: -16, key: '#9fb4d8', kI: 0.55,  sky: '#34446a', gnd: '#1c2030', hI: 0.7, fog: '#1a2236', fD: 0.006,  ex: 2.1,  mist: 0.2,  zen: '#090f20', hor: '#18223a' },
  { h: 24,   el: -40, key: '#9fb4d8', kI: 0.6, sky: '#34446a', gnd: '#1c2030', hI: 0.7, fog: '#1a2236', fD: 0.006,  ex: 2.1,  mist: 0.2,  zen: '#090f20', hor: '#18223a' },
];
const COLS = ['key', 'sky', 'gnd', 'fog', 'zen', 'hor'];
const NUMS = ['el', 'kI', 'hI', 'fD', 'ex', 'mist'];
for (const k of K) for (const c of COLS) k[c] = new THREE.Color(k[c]);   // linear working space

/** Unshadowed key light for the fur rim (C2-03), updated by place(): world direction towards the light, and its
 *  colour times intensity. Fur reads these after three's light loop, where the shadowed colour would zero the rim
 *  on a backlit cat's own shadow side. */
export const KEY_UNIFORMS = { uKeyDirW: { value: new THREE.Vector3(0, 1, 0) }, uKeyCol: { value: new THREE.Color(0, 0, 0) } };

const STORM = new THREE.Color('#4a525a');
const GREY = new THREE.Color('#9aa2aa');
const _c = new THREE.Color();

/** Interpolated look for an hour (0-24), with weather {cloud, rain, kind} modifiers. Fresh object. */
export function lookAt(hour, w = { cloud: 0.2, rain: 0, overcast: 0, storm: 0 }) {
  const h = ((hour % 24) + 24) % 24;
  let i = 0; while (i < K.length - 2 && K[i + 1].h <= h) i++;
  const a = K[i], b = K[i + 1], t = (h - a.h) / Math.max(1e-6, b.h - a.h);
  const s = t * t * (3 - 2 * t) * 0.35 + t * 0.65;           // eased, no pops
  const o = {};
  for (const n of NUMS) o[n] = a[n] + (b[n] - a[n]) * s;
  for (const c of COLS) o[c] = a[c].clone().lerp(b[c], s);
  o.night = o.el < -7;                                         // key light is the moon
  // Weather (ART.md modifiers), blended by overcast/storm weights 0..1.
  const oc = w.overcast || 0, st = w.storm || 0;
  const sunMul = 1 - oc * 0.65 - st * 0.85 + 0 * w.cloud;
  o.kI *= Math.max(0.12, sunMul);
  o.hI *= 1 + oc * 0.3 - st * 0.1;
  o.fD *= 1 + oc * 1.0 + st * 2.5;
  o.shadow = 1 - oc * 0.6 - st * 0.7;
  const desat = oc * 0.55 + st * 0.75;
  for (const c of ['sky', 'fog', 'zen', 'hor', 'key']) {
    const l = o[c].r * 0.3 + o[c].g * 0.55 + o[c].b * 0.15;
    o[c].lerp(_c.setRGB(l, l, l), desat * (c === 'key' ? 0.5 : 1));
  }
  const dim = Math.min(1, Math.max(0.15, o.kI / 3 + 0.25));    // storm deck brightness follows the day
  if (st > 0) for (const c of ['sky', 'fog', 'zen', 'hor']) o[c].lerp(_c.copy(STORM).multiplyScalar(dim * 1.1), st * 0.75);
  if (oc > 0) for (const c of ['fog', 'hor']) o[c].lerp(_c.copy(GREY).multiplyScalar(dim), oc * 0.35);
  o.ex *= 1 + oc * 0.08 + st * 0.15;
  return o;
}

/** Sun direction (unit, towards the sun). The arc is turned so dawn backlights +z and golden hour sits at -z. */
export function sunDir(hour, el, out = new THREE.Vector3()) {
  const az = 0.22 - ((hour - 6) / 12) * Math.PI;
  const e = el * DEG;
  return out.set(Math.cos(e) * Math.sin(az), Math.sin(e), Math.cos(e) * Math.cos(az));
}
/** Moon direction: rises at dusk, about 27 deg at 23:00 towards +z, 32 deg at 01:00. */
export function moonDir(hour, out = new THREE.Vector3()) {
  let h = hour < 12 ? hour + 24 : hour;                         // 12..36
  const e = 32 * Math.sin(Math.PI * (h - 19.5) / 11) * DEG;
  const az = 0.25 - ((h - 23) / 12) * Math.PI * 0.8;
  return out.set(Math.cos(e) * Math.sin(az), Math.sin(e), Math.cos(e) * Math.cos(az));
}

export function createLights(ctx, quality) {
  const key = new THREE.DirectionalLight('#ffffff', 3);
  key.castShadow = true;
  const sh = key.shadow;
  sh.mapSize.set(quality === 'low' ? 1024 : 2048, quality === 'low' ? 1024 : 2048);
  const R = 30;                                                 // 60 m frustum around the player
  Object.assign(sh.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 160 });
  sh.camera.updateProjectionMatrix();
  sh.bias = -0.00035; sh.normalBias = 0.035; sh.radius = 2;
  const hemi = new THREE.HemisphereLight('#bcd6e6', '#5a5030', 0.8);
  ctx.scene.add(key, key.target, hemi);

  const lp = new THREE.Vector3(), q = new THREE.Quaternion(), inv = new THREE.Quaternion();
  const texel = (2 * R) / sh.mapSize.x;
  /** Place the key light at dir from focus; snap to shadow texels in light space (no shimmer). */
  function place(focus, dir) {
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir); inv.copy(q).invert();
    lp.copy(focus).applyQuaternion(inv);
    lp.x = Math.round(lp.x / texel) * texel; lp.y = Math.round(lp.y / texel) * texel;
    lp.applyQuaternion(q);
    key.target.position.copy(lp);
    key.position.copy(lp).addScaledVector(dir, 80);
    key.target.updateMatrixWorld();
    KEY_UNIFORMS.uKeyDirW.value.copy(dir);
    KEY_UNIFORMS.uKeyCol.value.copy(key.color).multiplyScalar(key.intensity);
  }
  return { key, hemi, place };
}
