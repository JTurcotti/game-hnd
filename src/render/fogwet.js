// src/render/fogwet.js -- OWNER D8. (1) Height fog / ground mist for every material that uses three's fog
// chunks, and (2) the wet-surface patch for registered materials.
//
// Fog: scene.fog is a THREE.Fog whose near/far uniforms are repurposed (no extra uniforms reach built-in
// materials): fogNear = exp2 density; fogFar = floor(mistBaseY + 4096) + mistStrength (fract, 0..0.999).
// The patched fragment integrates an exponential height layer (scale MIST_H) analytically along the view ray.
import * as THREE from 'three';

const MIST_H = 1.6;
let patched = false;
export function patchFogChunks() {
  if (patched) return; patched = true;
  const SC = THREE.ShaderChunk;
  SC.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth;\n varying vec3 vFogRel;\n#endif\n';
  SC.fog_vertex = '#ifdef USE_FOG\n vFogDepth = - mvPosition.z;\n vFogRel = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;\n#endif\n';
  SC.fog_pars_fragment = `#ifdef USE_FOG
 uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogRel;
 #ifdef FOG_EXP2
  uniform float fogDensity;
 #else
  uniform float fogNear; uniform float fogFar;
 #endif
 float wvFog( vec3 rel ) {
  #ifdef FOG_EXP2
   return 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
   float d = length( rel );
   float od = fogNear * fogNear * d * d;
   float base = floor( fogFar ) - 4096.0; float m = fract( fogFar ) * 0.12;
   float hc = cameraPosition.y - base, hp = hc + rel.y;
   float ec = exp( - clamp( hc, -6.0, 40.0 ) / ${MIST_H.toFixed(2)} ), ep = exp( - clamp( hp, -6.0, 40.0 ) / ${MIST_H.toFixed(2)} );
   float dh = hp - hc;
   float lay = abs( dh ) > 0.01 ? ${MIST_H.toFixed(2)} * ( ec - ep ) / dh : ec;
   od += m * min( d, 400.0 ) * lay;
   return 1.0 - exp( - od );
  #endif
 }
#endif
`;
  // Warm phase toward a low key light (dawn mist and golden-hour haze glow on the sun side, C2-08). Built-in
  // materials get no extra uniforms, so lit ones read the key from three's own directionalLights[0]; unlit ones
  // keep the plain fog colour.
  SC.fog_fragment = `#ifdef USE_FOG
 vec3 wvFogCol = fogColor;
 #if defined( RE_Direct ) && NUM_DIR_LIGHTS > 0
 {
  vec3 kd = directionalLights[ 0 ].direction, kc = directionalLights[ 0 ].color;
  float ky = ( transpose( mat3( viewMatrix ) ) * kd ).y;
  float ph = pow( max( dot( normalize( - vViewPosition ), kd ), 0.0 ), 3.0 );
  float low = 1.0 - smoothstep( 0.08, 0.4, ky );
  vec3 hue = kc / max( max( kc.r, kc.g ), max( kc.b, 1e-4 ) );
  float lum = dot( fogColor, vec3( 0.2126, 0.7152, 0.0722 ) );
  wvFogCol = mix( fogColor, hue * lum * 1.25, ph * low * 0.7 * step( 1e-4, kc.r + kc.g ) );
 }
 #endif
 gl_FragColor.rgb = mix( gl_FragColor.rgb, wvFogCol, wvFog( vFogRel ) );
#endif
`;
}
export function encodeFog(fog, density, mistBaseY, mist) {
  fog.near = density;
  fog.far = Math.floor(mistBaseY + 4096) + Math.min(0.999, Math.max(0, mist));
}

// ---- wet surfaces ----
export const wetUniforms = { uWetness: { value: 0 }, uRainT: { value: 0 } };
const wetSet = new WeakSet();
/** Patch a MeshStandardMaterial: wetness darkens albedo (x0.8), lowers roughness (x0.45), and pools
 *  small puddles on up-facing surfaces (near-mirror roughness). Chains any existing onBeforeCompile. */
export function registerWet(mat) {
  if (!mat || wetSet.has(mat) || !(mat.isMeshStandardMaterial)) return;
  wetSet.add(mat);
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    sh.uniforms.uWetness = wetUniforms.uWetness;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWetW; varying vec3 vWetN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 ww = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            ww = instanceMatrix * ww;
          #endif
          ww = modelMatrix * ww; vWetW = ww.xyz;
          vWetN = normalize( mat3( modelMatrix ) * objectNormal ); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uWetness; varying vec3 vWetW; varying vec3 vWetN;
        float wetH( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        float wetN( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( wetH( i ), wetH( i + vec2( 1, 0 ) ), f.x ), mix( wetH( i + vec2( 0, 1 ) ), wetH( i + 1.0 ), f.x ), f.y ); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float wetUp = smoothstep( 0.82, 0.97, vWetN.y );
        float pud = smoothstep( 0.62, 0.7, wetN( vWetW.xz * 0.45 ) * 0.7 + wetN( vWetW.xz * 1.7 ) * 0.3 ) * wetUp * smoothstep( 0.5, 1.0, uWetness );
        roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.45, uWetness );
        roughnessFactor = mix( roughnessFactor, 0.04, pud );`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb *= mix( 1.0, 0.8, uWetness );`);
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|wet1';
  mat.needsUpdate = true;
}
