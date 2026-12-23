// src/cat/materials.js -- OWNER D4. Skin, fur-shell and eye materials (MeshStandardMaterial + onBeforeCompile).
// One program each, shared by every cat (uniform values differ per cat). Fur adds a Kajiya-Kay strand highlight
// inside three's own light loop (so it follows every light and its shadows), and a back-lit rim after the loop
// from the unshadowed key light (C2-03).
import * as THREE from 'three';
import { COAT_GLSL } from './coat.js';
import { KEY_UNIFORMS } from '../render/lighting.js';

const VERT_DECL = /* glsl */`
attribute vec4 aSurf; attribute vec3 aStrand; attribute float aFur;
varying vec3 vBind; varying vec4 vSurf; varying vec3 vBindN;
`;
const FRAG_DECL = /* glsl */`
varying vec3 vBind; varying vec4 vSurf; varying vec3 vBindN;
`;

/** Skin under the fur. uRootDark: 1 under shells (dark undercoat roots), 0 at LOD2 (the skin is the whole coat). */
export function makeSkinMaterial(u) {
  // Double-sided: the tubes are open where limbs meet the trunk and at the muzzle, and since the trunk is wound
  // outward (C1-02) those openings would show straight through the cat.
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  m.userData.uniforms = u;
  m.customProgramCacheKey = () => 'cat-skin';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = VERT_DECL + 'varying float vSkinFur;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvBind = position; vSurf = aSurf; vBindN = normal; vSkinFur = aFur;');
    sh.fragmentShader = FRAG_DECL + 'uniform float uRootDark; varying float vSkinFur;\n' + COAT_GLSL + sh.fragmentShader.replace('#include <color_fragment>', /* glsl */`
#include <color_fragment>
{ vec4 cc = coatColor(vBind, vSurf, normalize(vBindN), 0.0);
  vec3 root = mix(cc.rgb, uUnder * (0.55 + 0.45 * cc.w), 0.25) * 0.8;
  diffuseColor.rgb = mix(cc.rgb * 0.92, root, uRootDark * smoothstep(0.15, 0.9, vSkinFur)); }`);
  };
  return m;
}

/** Fur shells. Extra uniforms in `f`: uFurLen, uPuff, uTailPuff, uSway (vec3, cat-local), uTime, uFar (0..1). */
export function makeFurMaterial(u, f) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
  m.customProgramCacheKey = () => 'cat-fur';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u, f, KEY_UNIFORMS);
    sh.vertexShader = VERT_DECL + /* glsl */`
attribute float aShell;
uniform float uFurLen, uPuff, uTailPuff, uTime; uniform vec3 uSway;
varying float vH; varying vec3 vStrandV; varying float vFurAmt;
` + sh.vertexShader
      .replace('#include <begin_vertex>', /* glsl */`
#include <begin_vertex>
vBind = position; vSurf = aSurf; vBindN = normal; vH = aShell; vFurAmt = aFur;
{ float tail = step(2.5, aSurf.x) * step(aSurf.x, 3.5);
  float len = uFurLen * aFur * (1.0 + uPuff * 1.5 + tail * uTailPuff * 2.5);
  vec3 lean = aStrand * (0.75 * (1.0 - min(1.0, uPuff + tail * uTailPuff)));
  float wob = sin(uTime * 2.3 + position.z * 40.0 + position.y * 23.0) * 0.25;
  transformed += normalize(normal + lean) * len * aShell + (uSway * (1.0 + wob) + vec3(0.0, -0.35, 0.0)) * len * aShell * aShell; }`)
      .replace('#include <skinnormal_vertex>', /* glsl */`
#include <skinnormal_vertex>
{ vec3 objStrand = aStrand;
  #ifdef USE_SKINNING
  objStrand = (skinMatrix * vec4(aStrand, 0.0)).xyz;
  #endif
  vStrandV = normalize(normalMatrix * objStrand); }`);
    const kkLoop = THREE.ShaderChunk.lights_fragment_begin.replaceAll(
      'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );',
      'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n\t\treflectedLight.directSpecular += furKK( directLight.direction, directLight.color, geometryNormal, geometryViewDir );');
    sh.fragmentShader = FRAG_DECL + /* glsl */`
varying float vH; varying vec3 vStrandV; varying float vFurAmt;
uniform float uFar, uTime;
vec3 gFurCol; float gH;
` + COAT_GLSL + /* glsl */`
float strandSpec(vec3 T, vec3 H, float e) {
  float d = dot(T, H); return smoothstep(-1.0, 0.0, d) * pow(sqrt(max(0.0, 1.0 - d * d)), e);
}
vec3 furKK(vec3 Ld, vec3 Lc, vec3 N, vec3 V) {
  vec3 T = vStrandV - N * dot(vStrandV, N); T = length(T) > 1e-4 ? normalize(T) : vec3(0.0, 1.0, 0.0);
  vec3 H = normalize(Ld + V);
  float sp = -0.06 + 0.16 * gH;
  float s1 = strandSpec(normalize(T + N * sp), H, 110.0);
  float s2 = strandSpec(normalize(T + N * (sp - 0.22)), H, 28.0);
  float ndl = clamp(dot(N, Ld) * 0.6 + 0.4, 0.0, 1.0);
  vec3 spec = (vec3(0.16) * s1 + gFurCol * 0.55 * s2) * ndl;
  return Lc * spec * (0.4 + 0.6 * gH);
}
// Back-lit rim from the unshadowed key: the near side of a backlit cat lies in its own shadow, where three's
// shadowed light colour is zero (C2-03). Light scatters through the translucent strand tips at grazing view, so the
// rim grows toward the shell tips and the silhouette (fresnel), and is capped so only the edge blooms.
uniform vec3 uKeyDirW, uKeyCol;
vec3 furRim(vec3 N, vec3 V) {
  vec3 Ld = normalize((viewMatrix * vec4(uKeyDirW, 0.0)).xyz);
  float back = pow(clamp(dot(-V, Ld), 0.0, 1.0), 1.5);
  float fres = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.0);
  float wrap = clamp(dot(N, Ld) * 0.5 + 0.6, 0.0, 1.0);          // the edge facing away from the key stays dark
  vec3 tint = mix(gFurCol, vec3(1.0, 0.92, 0.8), 0.45);
  float k = fres * (0.08 + 1.8 * back) * wrap * smoothstep(0.1, 0.9, gH);
  return min(uKeyCol * tint * k * 0.9, vec3(2.0));
}
` + sh.fragmentShader
      .replace('#include <color_fragment>', /* glsl */`
#include <color_fragment>
{ // strands: one per 2.6 mm cell of the bind-space surface (dense, ~150k/m2), thinning towards the tip
  if (vFurAmt < 0.02) discard;
  vec3 q = vBind / 0.0026; vec3 ci = floor(q); vec3 fq = fract(q) - 0.5;
  vec3 o = (vec3(c_h31(ci), c_h31(ci + 11.0), c_h31(ci + 23.0)) - 0.5) * 0.55;
  float Hs = 0.45 + 0.55 * c_h31(ci + 5.0);
  float d = length(fq - o);
  float fw = length(fwidth(vBind)) / 0.0026;              // cells per pixel
  float far = clamp(max(uFar, (fw - 0.6) / 0.9), 0.0, 1.0);
  float keepNear = step(vH, Hs) * step(d, 0.62 * (1.0 - vH / Hs) + 0.06);
  float cover = (1.0 - vH) * (1.0 - vH) * 0.85;
  float keepFar = step(c_h31(vec3(gl_FragCoord.xy, vH * 61.0)), cover);
  if (mix(keepNear, keepFar, step(0.5, far)) < 0.5) discard;
  if (uMouth > 0.05 && vSurf.x > 3.5 && vSurf.x < 4.5 && vBind.z > 0.27 && vBind.y < 0.292) discard;
  vec4 cc = coatColor(vBind, vSurf, normalize(vBindN), far * 0.6);
  // Root-to-tip: an undercoat tint and a little self-occlusion at the roots. Most visible fragments come from the
  // low shells (they cover the most), so the darkening must stay gentle or the coat reads far darker than its
  // descriptor (C1-02: x0.5 at the root made ginger brown and white grey).
  vec3 root = mix(cc.rgb, uUnder * (0.6 + 0.4 * cc.w), 0.3);
  vec3 col = mix(root, cc.rgb, smoothstep(0.0, 0.4, vH)) * mix(0.8, 1.0, smoothstep(0.0, 0.5, vH));
  gFurCol = cc.rgb; gH = vH;
  diffuseColor.rgb = col; }`)
      .replace('#include <lights_fragment_begin>', kkLoop)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular += furRim( geometryNormal, geometryViewDir );');
  };
  return m;
}

const EYE_OUT = '0.008';
/** Eyes: iris, slit/round pupil, eyelids, limbal ring, catchlight. */
export function makeEyeMaterial(e) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0 });
  m.customProgramCacheKey = () => 'cat-eye';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, e);
    // The head surface passes ~4 mm in front of the eyeball, so the eyes sat hidden in the head (C1-03). Move each
    // eyeball out along its gaze (rig.js eyeGeometry: Euler(-0.12, 0.42 * side, 0) applied to +z).
    sh.vertexShader = 'attribute vec4 aEye; varying vec4 vEye;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvEye = aEye; transformed += vec3(0.4078 * aEye.w, 0.1093, 0.9066) * ' + EYE_OUT + ';');
    sh.fragmentShader = /* glsl */`
varying vec4 vEye; uniform vec3 uIrisL, uIrisR, uLid; uniform float uLids, uPupil, uCatch;
float gLid;
float e_h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
` + sh.fragmentShader
      .replace('#include <color_fragment>', /* glsl */`
#include <color_fragment>
{ vec3 p = vEye.xyz;
  float up = mix(1.1, -0.12, uLids) - 0.32 * p.x * p.x + 0.08 * p.x;
  float lo = mix(-0.8, -0.16, uLids) + 0.22 * p.x * p.x;
  gLid = (p.y > up || p.y < lo || p.z < 0.2) ? 1.0 : 0.0;
  vec3 iris = vEye.w > 0.0 ? uIrisL : uIrisR;
  float r = length(p.xy), ang = atan(p.y, p.x);
  float stri = 0.8 + 0.4 * e_h(vec2(floor(ang * 24.0), 1.0));
  vec3 col = mix(iris * 1.25, iris * 0.55, smoothstep(0.15, 0.85, r)) * stri;
  col = mix(col, iris * 0.25, smoothstep(0.74, 0.9, r));
  float w = mix(0.07, 0.62, uPupil);
  float pupil = smoothstep(1.05, 0.95, length(vec2(p.x / w, p.y / 0.8)));
  col = mix(col, vec3(0.012), pupil);
  float edge = min(abs(p.y - up), abs(p.y - lo));
  col *= mix(0.35, 1.0, smoothstep(0.0, 0.12, edge));
  diffuseColor.rgb = mix(col, uLid, gLid); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, gLid);')
      .replace('#include <emissivemap_fragment>', /* glsl */`
#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(1.0, 0.98, 0.94) * uCatch * (1.0 - gLid) *
  smoothstep(0.13, 0.07, length(vEye.xy - vec2(0.28 * vEye.w, 0.36)));`);
  };
  return m;
}
