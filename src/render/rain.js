// src/render/rain.js -- OWNER D8. Camera-relative rain streaks: one instanced draw, world-stable drops that wrap
// in a box around the camera, slanted by the wind, lit by the fill and lightning.
import * as THREE from 'three';
import { hash01 } from '../core/rng.js';

const vert = /* glsl */`
attribute vec4 aSeed; attribute vec2 corner;
uniform float uTime, uRain; uniform vec3 uVel; uniform vec3 uBox;
varying float vA; varying float vV;
void main() {
  vec3 base = aSeed.xyz * uBox - uVel * uTime * ( 0.85 + aSeed.w * 0.3 ) - cameraPosition;
  vec3 rel = ( fract( base / uBox ) - 0.5 ) * uBox;          // relative to the camera, wraps
  vec3 wp = cameraPosition + rel;
  vec3 dir = normalize( uVel );
  vec3 side = normalize( cross( dir, normalize( wp - cameraPosition ) ) );
  float len = 0.45 + aSeed.w * 0.35, wid = 0.005 + 0.0009 * length( rel );
  wp += dir * corner.y * len + side * corner.x * wid;
  float on = step( aSeed.w, uRain );                          // fewer drops in light rain
  vA = on * ( 1.0 - smoothstep( 0.35, 0.5, length( rel.xz ) / uBox.x ) ) * smoothstep( 1.0, 3.5, length( rel ) );
  vV = corner.y;
  gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`;
const frag = /* glsl */`
uniform vec3 uCol; uniform float uFlash;
varying float vA; varying float vV;
void main() {
  float a = vA * ( 0.5 - abs( vV ) ) * 0.6;
  gl_FragColor = vec4( uCol * ( 1.0 + uFlash * 4.0 ), a );
}`;

export function createRain(ctx, scene, count = 7000) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
  g.setAttribute('corner', new THREE.Float32BufferAttribute([-1, -0.5, 1, -0.5, 1, 0.5, -1, 0.5], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) seeds[i] = hash01(977, i);
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = count;
  const u = { uTime: { value: 0 }, uRain: { value: 0 }, uVel: { value: new THREE.Vector3(0, -9, 0) },
    uBox: { value: new THREE.Vector3(26, 16, 26) }, uCol: { value: new THREE.Color(0.5, 0.55, 0.6) }, uFlash: { value: 0 } };
  const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: vert, fragmentShader: frag, transparent: true,
    depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.layers.set(1); mesh.renderOrder = 20; mesh.name = 'd8-rain'; mesh.visible = false;
  scene.add(mesh);
  return {
    mesh,
    update(w, look, t, flash) {
      mesh.visible = w.rain > 0.01;
      u.uRain.value = w.rain; u.uTime.value = t; u.uFlash.value = flash;
      const ws = w.wind.speed;
      u.uVel.value.set(w.wind.x * ws * 0.55, -9, w.wind.z * ws * 0.55);
      u.uCol.value.copy(look.sky).multiplyScalar(0.5 + look.hI * 0.6).lerp(look.fog, 0.3).multiplyScalar(1.3);
    },
  };
}
