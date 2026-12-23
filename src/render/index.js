// src/render/index.js -- OWNER D8. Facade: createRender(ctx), createWeather(ctx). Interface: docs/SPEC-systems.md D8.
// Renderer (ACES, sRGB), lights per time of day and weather (lighting.js), sky (sky.js), height fog and mist and
// wet surfaces (fogwet.js), grass and flowers (grass.js), water (water.js), rain (rain.js), post (post.js).
import * as THREE from 'three';
import { lookAt, sunDir, moonDir, createLights } from './lighting.js';
import { patchFogChunks, encodeFog, registerWet, wetUniforms } from './fogwet.js';
import { createSky } from './sky.js';
import { createGrass, grassUniforms } from './grass.js';
import { createWater } from './water.js';
import { createRain } from './rain.js';
import { createPost } from './post.js';
export { createWeather } from './weather.js';

const REFLECT_CALL_LIMIT = 300;   // skip the planar reflection when the main pass already used this many calls

export function createRender(ctx) {
  patchFogChunks();                                   // before any material compiles
  let quality = ctx.params?.get?.('quality') === 'low' ? 'low' : 'high';
  const renderer = new THREE.WebGLRenderer({ antialias: quality === 'low', powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'low' ? 1 : 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // used directly on the low-quality path; post does its own ACES
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;                    // counts cover the whole frame; reset in render()
  document.body.appendChild(renderer.domElement);

  let last = { calls: 0, triangles: 0, points: 0, lines: 0, geometries: 0, textures: 0, programs: 0 };
  let lights, sky, grass, water, rain, post, started = false;
  let rt = 0, wetness = 0, focus = null, lastMainCalls = 0, look = null;
  const sun = new THREE.Vector3(), moon = new THREE.Vector3(), keyDir = new THREE.Vector3();
  const pushes = grassUniforms.uPush.value;
  const fog = new THREE.Fog('#bcd0dc', 0.0035, 4096);
  const wetMats = new Set();

  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    ctx.camera.aspect = innerWidth / innerHeight; ctx.camera.updateProjectionMatrix();
    post?.setSize(innerWidth, innerHeight);
  });

  const api = {
    renderer,
    get wetness() { return wetness; },
    set wetness(v) { wetness = Math.max(0, Math.min(1, v)); },
    get quality() { return quality; },
    start() {
      ctx.scene.fog = fog;
      ctx.scene.background = new THREE.Color('#0b1226');
      ctx.camera.layers.enable(1);                    // grass, rain and water live on layer 1 (not reflected)
      lights = createLights(ctx, quality);
      sky = createSky(ctx);
      grass = createGrass(ctx, ctx.scene); grass.start();
      water = createWater(ctx, ctx.scene); water.start();
      rain = createRain(ctx, ctx.scene, quality === 'low' ? 3000 : 7000);
      if (quality !== 'low') post = createPost(ctx, renderer, quality);
      started = true;
    },
    update(dt) {
      if (!started) return;
      try { step(dt); } catch (e) { console.error('[render.update]', e); }
    },
    render() {
      renderer.info.reset();
      try {
        const reflect = quality !== 'low' && lastMainCalls < REFLECT_CALL_LIMIT;
        if (reflect) water.renderReflection(renderer, ctx.camera, sky.mesh); else water.u.uHasRefl.value = 0;
        const before = renderer.info.render.calls;
        if (post) { post.st.focus = focus; post.render(); } else renderer.render(ctx.scene, ctx.camera);
        lastMainCalls = renderer.info.render.calls - before;
      } catch (e) { console.error('[render]', e); }
      const i = renderer.info;
      last = { calls: i.render.calls, triangles: i.render.triangles, points: i.render.points, lines: i.render.lines,
        geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length ?? 0 };
    },
    info: () => ({ ...last }),
    setFocus(pos) { focus = pos ? pos : null; },
    registerWetMaterial(mat) { if (mat && !wetMats.has(mat)) { wetMats.add(mat); registerWet(mat); } },
    setQuality(q) {
      if (q !== 'low' && q !== 'high') return;
      quality = q;
      if (post) { post.st.aoOn = q === 'high'; post.st.bloomOn = q === 'high'; }
    },
    /** Debug/test view of the current look and grass stats. */
    debugState: () => look && ({ el: look.el, kI: look.kI, ex: look.ex, fog: '#' + look.fog.getHexString(), mist: look.mist,
      night: look.night, wetness, grass: grass.stats(), reflect: water.u.uHasRefl.value, lastMainCalls,
      rain: { on: rain.mesh.visible, t: rain.mesh.material.uniforms.uTime.value, a: rain.mesh.material.uniforms.uRain.value, layers: rain.mesh.layers.mask, cam: ctx.camera.layers.mask } }),
  };

  function step(dt) {
    rt += dt;
    const w = ctx.weather.state, hour = ctx.time.hour;
    look = lookAt(hour, w);
    sunDir(hour, look.el, sun); moonDir(hour, moon);
    const flash = Math.min(1, w.lightning || 0);
    const p = ctx.cats?.player?.pos || { x: 0, y: 0, z: 0 };
    // Key light: sun by day, moon by night (the swap happens at the dimmest point of dusk).
    keyDir.copy(look.night ? moon : sun);
    if (keyDir.y < 0.06) keyDir.y = 0.06;             // keep shadows finite at the horizon
    keyDir.normalize();
    const L = lights;
    L.key.color.copy(look.key); L.key.intensity = look.kI;
    L.key.shadow.intensity = Math.max(0.25, look.shadow);
    L.place(p, keyDir);
    L.hemi.color.copy(look.sky); L.hemi.groundColor.copy(look.gnd);
    L.hemi.intensity = look.hI * (1 + flash * 3);
    // Fog and ground mist (mist sits just under the player's ground; thicker at dawn, in storms and overcast).
    fog.color.copy(look.fog);
    const ground = ctx.world?.heightAt ? ctx.world.heightAt(p.x, p.z) : 0;
    const mist = Math.min(0.999, look.mist + (w.storm || 0) * 0.45 + (w.overcast || 0) * 0.15);
    encodeFog(fog, look.fD * (1 + (w.fog || 0) * 0.15), ground - 0.7, mist);
    renderer.toneMappingExposure = look.ex;
    if (post) post.st.exposure = look.ex;
    ctx.scene.background.copy(look.fog);
    // Wetness: up over ~20 s in rain, dries over ~90 s; snaps on instant weather changes.
    const target = w.rain > 0.15 ? 1 : 0;
    if (ctx.weather.snap) { wetness = Math.min(1, w.rain * 1.5); ctx.weather.snap = false; }
    else if (dt > 0) wetness = target > wetness ? Math.min(1, wetness + dt / 20) : Math.max(0, wetness - dt / 90);
    wetUniforms.uWetness.value = wetness;
    // Grass
    const G = grassUniforms;
    G.uTime.value = rt; G.uWind.value.set(w.wind.x, w.wind.z, w.wind.speed);
    G.uSunDirW.value.copy(sun); G.uSunCol.value.copy(look.key);
    G.uGlow.value = look.night ? 0 : (1 - THREE.MathUtils.smoothstep(look.el, 8, 30)) * THREE.MathUtils.smoothstep(look.el, -2, 3) * look.kI;
    G.uFocus.value.set(p.x, p.y, p.z); G.uWet.value = wetness;
    const near = ctx.cats?.near ? ctx.cats.near(p, 12) : [];
    for (let k = 0; k < 4; k++) {
      const c = near[k];
      if (c && c.pos) pushes[k].set(c.pos.x, c.pos.y, c.pos.z, 0.22 * (c.scale || 1) + 0.08);
      else pushes[k].set(0, -999, 0, 0);
    }
    grass.update(p);
    sky.update(look, sun, moon, w, rt, flash);
    water.update(look, sun, w, rt, flash);
    rain.update(w, look, rt, flash);
  }
  return api;
}
