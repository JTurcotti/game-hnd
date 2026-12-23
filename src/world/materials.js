// src/world/materials.js -- OWNER D2. MeshStandardMaterial patches: wind sway (trees, bushes, reeds, incl. their
// shadow depth materials), moss on rock tops, and fine albedo detail on terrain. One shared uniform set drives sway.
import * as THREE from 'three';
import { leafTexture, barkTexture, rockTexture } from './textures.js';

const NOISE_GLSL = /* glsl */`
float d2h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float d2n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(d2h(i), d2h(i+vec2(1,0)), f.x), mix(d2h(i+vec2(0,1)), d2h(i+vec2(1,1)), f.x), f.y); }`;

const SWAY_VERTEX = /* glsl */`
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#else
  vec3 ip = vec3(0.0);
#endif
mvPosition = modelMatrix * mvPosition;
{
  float hgt = max(mvPosition.y - ip.y, 0.0) / uSwayH;
  float wspd = uWind.z;
  vec2 wd = length(uWind.xy) > 1e-4 ? normalize(uWind.xy) : vec2(1.0, 0.0);
  float ph = dot(ip.xz, vec2(0.13, 0.17));
  float gust = 0.55 * sin(uTime * (0.7 + 0.04 * wspd) + ph) + 0.25 * sin(uTime * 1.9 + ph * 1.7) + 0.6 * min(wspd / 10.0, 1.0);
  float bend = hgt * hgt * uSwayAmp * (0.15 + 0.11 * wspd);
  mvPosition.xz += wd * bend * gust;
  float fl = uFlutter * hgt * (0.3 + 0.07 * wspd) * sin(uTime * (5.0 + 0.3 * wspd) + dot(position, vec3(3.1, 2.7, 1.9)) + ph);
  mvPosition.xyz += vec3(fl, fl * 0.6, -fl * 0.8);
}
mvPosition = viewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`;

/** Insert declarations after <common> (never before the #defines). */
const pre = (src, decl) => src.replace('#include <common>', '#include <common>\n' + decl);

/** Shared sway uniforms (one object for all materials). */
export const swayUniforms = { uTime: { value: 0 }, uWind: { value: new THREE.Vector3(1, 0, 2) } };

function swayPatch(shader) {
  const p = shader.userData || {};
  shader.uniforms.uTime = swayUniforms.uTime;
  shader.uniforms.uWind = swayUniforms.uWind;
  shader.uniforms.uSwayH = { value: this.userData.swayH };
  shader.uniforms.uSwayAmp = { value: this.userData.swayAmp };
  shader.uniforms.uFlutter = { value: this.userData.flutter };
  shader.vertexShader = pre(shader.vertexShader, 'uniform float uTime, uSwayH, uSwayAmp, uFlutter; uniform vec3 uWind;')
    .replace('#include <project_vertex>', SWAY_VERTEX);
  return p;
}
function swayed(mat, swayH, swayAmp, flutter) {
  mat.userData = { swayH, swayAmp, flutter };
  mat.onBeforeCompile = swayPatch;
  return mat;
}
function depthFor(src) {
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: src.map, alphaTest: src.alphaTest, side: src.side });
  return swayed(d, src.userData.swayH, src.userData.swayAmp, src.userData.flutter);
}

function mossPatch(shader) {
  shader.uniforms.uMoss = { value: new THREE.Color('#5d7a34') };
  shader.vertexShader = pre(shader.vertexShader, 'varying float vUp; varying vec3 vWP;')
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      #ifdef USE_INSTANCING
        vec3 wn = normalize(mat3(instanceMatrix) * objectNormal);
        vUp = wn.y + max(0.0, -wn.z) * 0.18;               // moss on up faces, and more on the north (-z) side
        vWP = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
      #else
        vUp = objectNormal.y; vWP = (modelMatrix * vec4(position, 1.0)).xyz;
      #endif`);
  shader.fragmentShader = pre(shader.fragmentShader, 'uniform vec3 uMoss; varying float vUp; varying vec3 vWP;\n' + NOISE_GLSL)
    .replace('#include <map_fragment>', `#include <map_fragment>
      float mn = d2n(vWP.xz * 2.3 + vWP.y) * 0.6 + d2n(vWP.xz * 7.1) * 0.4;
      float moss = smoothstep(0.78, 0.97, vUp + (mn - 0.5) * 0.45);
      diffuseColor.rgb = mix(diffuseColor.rgb * (0.85 + 0.3 * mn), uMoss, moss * 0.6);`);
}

function terrainPatch(shader) {
  shader.vertexShader = pre(shader.vertexShader, 'varying vec3 vWP;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.0)).xyz;');
  shader.fragmentShader = pre(shader.fragmentShader, 'varying vec3 vWP;\n' + NOISE_GLSL)
    .replace('#include <color_fragment>', `#include <color_fragment>
      float tn = d2n(vWP.xz * 0.9) * 0.5 + d2n(vWP.xz * 3.7) * 0.3 + d2n(vWP.xz * 13.0) * 0.2;
      diffuseColor.rgb *= 0.78 + 0.44 * tn;`);
}

/** All world materials. Each is registered as a wet material. */
export function makeMaterials(ctx) {
  const reg = m => { try { ctx.render?.registerWetMaterial?.(m); } catch (e) { console.error(e); } return m; };
  const leafMat = (kind, h, amp, fl) => {
    // Leaf cards inside a crown are mostly self-shadowed and back-lit; a little emissive from the
    // same map fakes translucency and sky fill so crowns read as green, not black.
    const map = leafTexture(kind);
    // alpha-to-coverage on the MSAA scene target softens the cut-out card edges instead of a hard 1-bit edge (C1-09)
    const m = swayed(new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide,
      roughness: 0.82, metalness: 0, vertexColors: true, emissiveMap: map,
      emissive: new THREE.Color(kind === 'pine' ? 0x101410 : 0x161a12) }), h, amp, fl);
    // Card normals point out of the crown centre. three.js flips normals on back faces of
    // double-sided materials, which turns half of every crown black; undo the flip for leaves.
    const sway = m.onBeforeCompile;
    m.onBeforeCompile = function (shader, r) {
      sway.call(this, shader, r);
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n normal *= faceDirection;\n#endif');
    };
    m.customProgramCacheKey = () => 'leaf';
    m.customDepth = depthFor(m);
    return reg(m);
  };
  const barkMat = (kind, h, amp) => {
    const m = swayed(new THREE.MeshStandardMaterial({ map: barkTexture(kind), roughness: 0.93, metalness: 0, vertexColors: true }), h, amp, 0);
    m.customDepth = depthFor(m);
    return reg(m);
  };
  const M = {
    terrain: reg(Object.assign(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 }), { onBeforeCompile: terrainPatch })),
    bark: { oak: barkMat('oak', 9.5, 0.35), birch: barkMat('birch', 11, 0.6), pine: barkMat('pine', 14, 0.4) },
    leaves: { oak: leafMat('oak', 9.5, 0.35, 0.05), birch: leafMat('birch', 11, 0.6, 0.08), pine: leafMat('pine', 14, 0.4, 0.03) },
    bush: leafMat('bush', 1.4, 0.12, 0.04),
    reeds: (() => { const m = swayed(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75 }), 1.8, 0.35, 0.05); m.customDepth = depthFor(m); return reg(m); })(),
    rock: reg(Object.assign(new THREE.MeshStandardMaterial({ map: rockTexture(), roughness: 0.9, metalness: 0 }), { onBeforeCompile: mossPatch })),
    log: barkMat('log', 50, 0),
  };
  M.list = [M.terrain, M.bush, M.reeds, M.rock, M.log, ...Object.values(M.bark), ...Object.values(M.leaves)];
  return M;
}

/** Advance sway time and copy the wind (dt = 0 renders without advancing). */
export function updateSway(ctx, dt) {
  swayUniforms.uTime.value += dt;
  const w = ctx.weather?.state?.wind;
  if (w) swayUniforms.uWind.value.set(w.x ?? 1, w.z ?? 0, w.speed ?? 2);
}
