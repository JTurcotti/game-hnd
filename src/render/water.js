// src/render/water.js -- OWNER D8. Streams and ponds from world.chunkWater, merged into one mesh (1 draw),
// with a planar reflection (half-res, oblique clip, layer 0 only: no grass, rain or water) when water is near
// and the frame has call budget to spare; otherwise an analytic sky reflection. Flow normals for streams,
// rain ripples in storms, sun glints, depth-tinted body colour (ART.md water deep/shallow).
import * as THREE from 'three';
import { moonDir } from './lighting.js';

const vert = /* glsl */`
attribute vec2 aFlow; attribute float aDepth;
uniform mat4 uTexMat;
varying vec3 vW; varying vec2 vFlow; varying float vDepth; varying vec4 vRUv;
#include <fog_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz; vFlow = aFlow; vDepth = aDepth;
  vRUv = uTexMat * w;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const frag = /* glsl */`
uniform sampler2D uRefl; uniform float uHasRefl, uTime, uRain, uSunI, uLight, uFlash, uMoonI;
uniform vec3 uMoonDir, uSunDir, uSunCol, uZen, uHor, uDeep, uShallow, uBank;
varying vec3 vW; varying vec2 vFlow; varying float vDepth; varying vec4 vRUv;
#include <fog_pars_fragment>
float hh( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 45758.5453 ); }
vec2 waves( vec2 p, float t ) {
  vec2 g = vec2( 0.0 );
  g += vec2( cos( dot( p, vec2( 0.8, 0.6 ) ) * 3.1 + t * 1.3 ), 0.0 ) * 0.6 * vec2( 0.8, 0.6 );
  g += cos( dot( p, vec2( -0.5, 0.86 ) ) * 4.7 + t * 1.7 ) * 0.45 * vec2( -0.5, 0.86 );
  g += cos( dot( p, vec2( 0.95, -0.3 ) ) * 7.3 + t * 2.3 ) * 0.3 * vec2( 0.95, -0.3 );
  g += cos( dot( p, vec2( -0.2, -0.98 ) ) * 11.9 + t * 2.9 ) * 0.2 * vec2( -0.2, -0.98 );
  return g;
}
vec2 ripples( vec2 p, float t ) {
  vec2 g = vec2( 0.0 );
  for ( int k = 0; k < 2; k++ ) {
    vec2 q = p * ( 2.2 + float( k ) * 1.3 ) + float( k ) * 7.7; vec2 c = floor( q ); vec2 f = fract( q ) - 0.5;
    float ph = fract( t * 0.9 + hh( c ) ); vec2 o = vec2( hh( c + 3.1 ), hh( c + 5.7 ) ) - 0.5;
    vec2 d = f - o * 0.6; float r = length( d );
    float ring = sin( ( r - ph * 0.5 ) * 60.0 ) * smoothstep( 0.08, 0.0, abs( r - ph * 0.5 ) ) * ( 1.0 - ph );
    g += ( d / max( r, 1e-3 ) ) * ring;
  }
  return g;
}
void main() {
  float speed = length( vFlow );
  vec2 fdir = speed > 0.001 ? vFlow / speed : vec2( 0.0 );
  // Flow-map with two phases to avoid stretching.
  float t = uTime; float p0 = fract( t * 0.25 ), p1 = fract( t * 0.25 + 0.5 ); float wgt = abs( 0.5 - p0 ) * 2.0;
  vec2 g = mix( waves( vW.xz * 1.4 - fdir * p0 * speed * 3.0, t ), waves( vW.xz * 1.4 - fdir * p1 * speed * 3.0 + 3.7, t ), wgt );
  // Normal strength: enough for flow streaks at grazing cat-eye angles, faded with distance against shimmer.
  float camD = length( cameraPosition.xz - vW.xz ), nearF = 1.0 - 0.75 * smoothstep( 5.0, 35.0, camD );
  g *= ( 0.2 + min( speed, 1.5 ) * 0.28 ) * nearF;
  g += waves( vW.xz * 0.35, t * 0.5 ) * 0.06 * nearF;
  g += ripples( vW.xz, t ) * 0.12 * uRain;
  vec3 N = normalize( vec3( -g.x, 1.0, -g.y ) );
  vec3 V = normalize( cameraPosition - vW );
  float ndv = max( dot( N, V ), 0.0 );
  float fres = 0.02 + 0.98 * pow( 1.0 - ndv, 5.0 );
  vec3 R = reflect( -V, N );
  vec3 sky = mix( uHor, uZen, pow( max( R.y, 0.0 ), 0.5 ) );
  vec3 refl = sky;
  if ( uHasRefl > 0.5 ) {
    vec2 uv = vRUv.xy / vRUv.w + N.xz * 0.035;
    refl = texture2D( uRefl, uv ).rgb;
  }
  // Banks are not in the reflection (grass is not reflected): darken towards the edges like reflected banks.
  // Night: lift the sky in the reflection so the pond reads as a dark mirror, not a hole.
  refl *= 0.88 + 0.9 * uMoonI;
  refl = mix( refl, uBank, ( 1.0 - smoothstep( 0.0, 0.7, vDepth ) ) * 0.75 );
  vec3 body = mix( uShallow, uDeep, smoothstep( 0.3, 1.0, vDepth ) ) * uLight;
  // Shallows show more of their body colour (the bed through clear water), the middle more reflection.
  float rw = clamp( fres + 0.1, 0.0, 0.85 ) * mix( 0.55, 1.0, smoothstep( 0.0, 0.6, vDepth ) );
  vec3 col = mix( body, refl, rw );
  float sp = pow( max( dot( R, uSunDir ), 0.0 ), 600.0 ) * 18.0 + pow( max( dot( R, uSunDir ), 0.0 ), 60.0 ) * 0.4;
  col += uSunCol * sp * uSunI * smoothstep( -0.05, 0.05, uSunDir.y );
  float mr = max( dot( R, uMoonDir ), 0.0 );
  col += vec3( 0.85, 0.9, 1.0 ) * ( pow( mr, 400.0 ) * 6.0 + pow( mr, 30.0 ) * 0.15 + pow( mr, 6.0 ) * 0.1 ) * uMoonI * smoothstep( 0.0, 0.1, uMoonDir.y );
  col += vec3( 0.6, 0.65, 0.8 ) * uFlash * fres * 2.0;
  float a = mix( 0.55, 0.96, smoothstep( 0.0, 0.45, vDepth ) );
  a = max( a, fres );
  gl_FragColor = vec4( col, a * smoothstep( 0.0, 0.3, vDepth ) );   // a soft shore over the outer edge band
  #include <fog_fragment>
}`;

export function createWater(ctx, scene) {
  const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uRefl: { value: null }, uHasRefl: { value: 0 }, uTime: { value: 0 }, uRain: { value: 0 }, uSunI: { value: 1 },
    uLight: { value: 1 }, uFlash: { value: 0 }, uMoonI: { value: 0 }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uTexMat: { value: new THREE.Matrix4() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
    uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
    uDeep: { value: new THREE.Color('#2c4a4e') }, uBank: { value: new THREE.Color() }, uShallow: { value: new THREE.Color('#5e7d6e') },
  }]);
  const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: vert, fragmentShader: frag, transparent: true,
    depthWrite: true, fog: true });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  mesh.layers.set(1); mesh.name = 'd8-water'; mesh.renderOrder = 10; mesh.visible = false;
  scene.add(mesh);
  let dirty = true, levels = [];

  function rebuild() {
    dirty = false;
    const P = [], F = [], D = [], I = []; levels = [];
    const push = (x, y, z, fx, fz, d) => { P.push(x, y, z); F.push(fx, fz); D.push(d); return P.length / 3 - 1; };
    for (const c of ctx.world.loadedChunks?.() || []) {
      const wd = ctx.world.chunkWater(c.cx, c.cz); if (!wd) continue;
      for (const s of wd.streams || []) {
        const pts = s.points || []; if (pts.length < 2) continue;
        let prev = null;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], p = pts[i];
          let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
          const hw = (p.w || 1) * 0.5 + 0.15, sp = 0.4 + Math.min(1, Math.abs(b.y - a.y) / (l * 0.05 + 1e-3)) * 0.8;
          const L = push(p.x - tz * hw, p.y, p.z + tx * hw, tx * sp, tz * sp, 0);
          const C = push(p.x, p.y, p.z, tx * sp, tz * sp, 1);
          const Rr = push(p.x + tz * hw, p.y, p.z - tx * hw, tx * sp, tz * sp, 0);
          if (prev) I.push(prev[0], L, prev[1], prev[1], L, C, prev[1], C, prev[2], prev[2], C, Rr);
          prev = [L, C, Rr];
          if (i % 4 === 0) levels.push({ x: p.x, y: p.y, z: p.z });
        }
      }
      for (const o of wd.ponds || []) {
        const N = 40, c0 = push(o.x, o.level, o.z, 0, 0, 1), ring1 = [], ring2 = [];
        for (let k = 0; k < N; k++) {
          const a = (k / N) * Math.PI * 2, wob = 1 + 0.04 * Math.sin(a * 3 + o.x) + 0.03 * Math.sin(a * 5 + o.z);
          ring1.push(push(o.x + Math.cos(a) * o.r * 0.6 * wob, o.level, o.z + Math.sin(a) * o.r * 0.6 * wob, 0, 0, 0.75));
          ring2.push(push(o.x + Math.cos(a) * o.r * 1.04 * wob, o.level, o.z + Math.sin(a) * o.r * 1.04 * wob, 0, 0, 0));
        }
        for (let k = 0; k < N; k++) {
          const k2 = (k + 1) % N;
          I.push(c0, ring1[k2], ring1[k], ring1[k], ring1[k2], ring2[k], ring2[k], ring1[k2], ring2[k2]);
        }
        levels.push({ x: o.x, y: o.level, z: o.z });
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aFlow', new THREE.Float32BufferAttribute(F, 2));
    g.setAttribute('aDepth', new THREE.Float32BufferAttribute(D, 1));
    g.setIndex(I); g.computeBoundingSphere();
    mesh.geometry.dispose(); mesh.geometry = g; mesh.visible = I.length > 0;
  }

  // ---- planar reflection ----
  const rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType });
  rt.texture.name = 'd8-water-refl';
  u.uRefl.value = rt.texture;
  const vcam = new THREE.PerspectiveCamera();
  vcam.layers.set(0);
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
  const tmp = new THREE.Vector3(), look = new THREE.Vector3(), rot = new THREE.Matrix4(), tgt = new THREE.Vector3();
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4();

  /** Choose the water level nearest the camera; returns it or null when no water is near and in view. */
  function nearLevel(cam) {
    if (!mesh.visible) return null;
    pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frustum.setFromProjectionMatrix(pv);
    if (!frustum.intersectsSphere(mesh.geometry.boundingSphere)) return null;
    let best = null, bd = 120 * 120;
    for (const l of levels) { const d = (l.x - cam.position.x) ** 2 + (l.z - cam.position.z) ** 2; if (d < bd) { bd = d; best = l; } }
    return best && cam.position.y > best.y ? best : null;
  }
  function renderReflection(renderer, cam, sky) {
    const lv = nearLevel(cam);
    u.uHasRefl.value = 0;
    if (!lv) return false;
    const s = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(16, s.x >> 1), h = Math.max(16, s.y >> 1);
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    const lvlY = lv.y;
    plane.set(new THREE.Vector3(0, 1, 0), -lvlY);
    vcam.position.copy(cam.position); vcam.position.y = 2 * lvlY - cam.position.y;
    rot.extractRotation(cam.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rot).add(cam.position);
    tgt.copy(look); tgt.y = 2 * lvlY - look.y;
    tmp.set(0, 1, 0).applyMatrix4(rot); tmp.y = -tmp.y;
    vcam.up.copy(tmp); vcam.lookAt(tgt);
    vcam.fov = cam.fov; vcam.aspect = cam.aspect; vcam.near = cam.near; vcam.far = Math.min(cam.far, 400);
    vcam.updateMatrixWorld(); vcam.updateProjectionMatrix();
    u.uTexMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse);
    const pl = plane.clone().applyMatrix4(vcam.matrixWorldInverse);
    clip.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant);
    const e = vcam.projectionMatrix.elements;
    q.x = (Math.sign(clip.x) + e[8]) / e[0]; q.y = (Math.sign(clip.y) + e[9]) / e[5]; q.z = -1; q.w = (1 + e[10]) / e[14];
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1 - 0.003; e[14] = clip.w;
    const skyPos = sky.position.clone(); sky.position.copy(vcam.position); sky.updateMatrixWorld();
    const au = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    const prevT = renderer.getRenderTarget();
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(ctx.scene, vcam);
    renderer.setRenderTarget(prevT); renderer.shadowMap.autoUpdate = au;
    sky.position.copy(skyPos); sky.updateMatrixWorld();
    u.uHasRefl.value = 1;
    return true;
  }

  return {
    mesh, u,
    start() { const mark = () => { dirty = true; }; ctx.events.on('chunk:load', mark); ctx.events.on('chunk:unload', mark); },
    update(look, sun, w, t, flash) {
      if (dirty) rebuild();
      u.uTime.value = t; u.uRain.value = w.rain; u.uFlash.value = flash;
      u.uSunDir.value.copy(sun); u.uSunCol.value.copy(look.key); u.uSunI.value = look.night ? 0.25 : look.kI / 3;
      u.uMoonI.value = look.night ? 1 : 0; moonDir(ctx.time?.hour ?? 12, u.uMoonDir.value);
      u.uZen.value.copy(look.zen); u.uHor.value.copy(look.hor);
      u.uLight.value = Math.min(1.3, 0.25 + look.kI * 0.22 + look.hI * 0.6);
      u.uBank.value.setRGB(0.06, 0.09, 0.03).multiplyScalar(u.uLight.value * 1.4).lerp(look.fog, 0.15);
    },
    renderReflection,
    markDirty() { dirty = true; },
  };
}
