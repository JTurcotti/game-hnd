// src/render/post.js -- OWNER D8. Post pipeline on EffectComposer, all passes reading one scene depth texture
// (no extra scene renders): scene (MSAA HDR + depth) -> SAO from depth (half res + bilateral blur, 3 draws)
// -> interaction depth of field (1 draw, only while render.setFocus is set) -> bloom (threshold + 4 down +
// 4 up, 9 draws) -> final: bloom add, exposure, ACES, grade per ART.md, sRGB, dither (1 draw). <= 14 draws.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const mk = (fs, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms,
  defines, depthTest: false, depthWrite: false });
const DEPTH = /* glsl */`
#include <packing>
uniform sampler2D tDepth; uniform float cNear, cFar; uniform mat4 invProj;
float vz( vec2 uv ) { return perspectiveDepthToViewZ( texture2D( tDepth, uv ).x, cNear, cFar ); }
vec3 vpos( vec2 uv ) { float d = texture2D( tDepth, uv ).x; vec4 p = invProj * vec4( uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 ); return p.xyz / p.w; }`;

const AO_FS = DEPTH + /* glsl */`
uniform vec2 texel; uniform float radius, strength, projY; varying vec2 vUv;
float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
void main() {
  float d0 = texture2D( tDepth, vUv ).x;
  if ( d0 >= 0.99999 ) { gl_FragColor = vec4( 1.0 ); return; }
  vec3 P = vpos( vUv );
  vec3 pr = vpos( vUv + vec2( texel.x, 0 ) ), pl = vpos( vUv - vec2( texel.x, 0 ) );
  vec3 pu = vpos( vUv + vec2( 0, texel.y ) ), pd = vpos( vUv - vec2( 0, texel.y ) );
  vec3 dx = abs( pr.z - P.z ) < abs( P.z - pl.z ) ? pr - P : P - pl;
  vec3 dy = abs( pu.z - P.z ) < abs( P.z - pd.z ) ? pu - P : P - pd;
  vec3 N = normalize( cross( dx, dy ) );
  float rpx = min( radius * projY / max( -P.z, 0.1 ) * 0.5, 0.08 );   // radius in uv units
  float ang = h( gl_FragCoord.xy ) * 6.2831, occ = 0.0;
  for ( int i = 0; i < 14; i++ ) {
    float fi = ( float( i ) + 0.5 ) / 14.0;
    float a = ang + float( i ) * 2.39996;
    vec2 o = vec2( cos( a ), sin( a ) ) * fi * fi * rpx;
    vec3 S = vpos( vUv + o ) - P;
    float l2 = dot( S, S );
    occ += max( 0.0, dot( N, S ) * inversesqrt( l2 + 1e-6 ) - 0.1 ) * max( 0.0, 1.0 - l2 / ( radius * radius * 4.0 ) );
  }
  float ao = clamp( 1.0 - strength * occ / 14.0, 0.3, 1.0 );
  ao = mix( ao, 1.0, smoothstep( 40.0, 90.0, -P.z ) );
  gl_FragColor = vec4( ao, -P.z, 0.0, 1.0 );
}`;
const BLUR_FS = /* glsl */`
uniform sampler2D tAO; uniform vec2 texel; varying vec2 vUv;
void main() {
  vec2 c = texture2D( tAO, vUv ).xy; float s = 0.0, w = 0.0;
  for ( int j = -2; j <= 2; j++ ) for ( int i = -2; i <= 2; i++ ) {
    vec2 t = texture2D( tAO, vUv + vec2( i, j ) * texel * 1.5 ).xy;
    float k = exp( -abs( t.y - c.y ) / ( 0.05 * c.y + 0.02 ) * 2.0 ) * ( 1.0 - 0.12 * float( abs( i ) + abs( j ) ) );
    s += t.x * k; w += k;
  }
  gl_FragColor = vec4( s / max( w, 1e-4 ), c.y, 0.0, 1.0 );
}`;
const AO_APPLY_FS = /* glsl */`
uniform sampler2D tDiffuse, tAO; uniform float aoMix; varying vec2 vUv;
void main() { vec4 c = texture2D( tDiffuse, vUv ); float ao = texture2D( tAO, vUv ).x; gl_FragColor = vec4( c.rgb * mix( 1.0, ao, aoMix ), c.a ); }`;

const DOF_FS = DEPTH + /* glsl */`
uniform sampler2D tDiffuse; uniform vec2 texel; uniform float focusZ, aperture, maxBlur; varying vec2 vUv;
float coc( float z ) { return clamp( abs( z - focusZ ) / z * aperture, 0.0, maxBlur ); }
void main() {
  float z0 = -vz( vUv ); float c0 = coc( z0 );
  vec3 acc = texture2D( tDiffuse, vUv ).rgb; float w = 1.0;
  for ( int i = 0; i < 40; i++ ) {
    float fi = ( float( i ) + 0.5 ) / 40.0; float a = float( i ) * 2.39996;
    vec2 o = vec2( cos( a ), sin( a ) ) * sqrt( fi ) * maxBlur;
    vec2 uv = vUv + o * texel;
    float zs = -vz( uv ); float cs = coc( zs );
    float r = sqrt( fi ) * maxBlur;
    // a sample contributes if its own blur reaches us; in-focus foreground does not bleed back.
    float k = smoothstep( r - 1.0, r + 0.5, min( cs, zs < z0 ? cs : c0 ) * 1.0 + ( zs < z0 ? 0.0 : 0.0 ) );
    vec3 s = texture2D( tDiffuse, uv ).rgb;
    acc += s * k; w += k;
  }
  gl_FragColor = vec4( acc / w, 1.0 );
}`;

const BRIGHT_FS = /* glsl */`
uniform sampler2D tDiffuse; uniform vec2 texel; uniform float threshold; varying vec2 vUv;
void main() {
  vec3 c = ( texture2D( tDiffuse, vUv + texel * vec2( -0.5, -0.5 ) ).rgb + texture2D( tDiffuse, vUv + texel * vec2( 0.5, -0.5 ) ).rgb
           + texture2D( tDiffuse, vUv + texel * vec2( -0.5, 0.5 ) ).rgb + texture2D( tDiffuse, vUv + texel * vec2( 0.5, 0.5 ) ).rgb ) * 0.25;
  float l = max( c.r, max( c.g, c.b ) );
  float k = smoothstep( threshold, threshold * 1.6, l );
  gl_FragColor = vec4( min( c * k, vec3( 60.0 ) ), 1.0 );
}`;
const DOWN_FS = /* glsl */`
uniform sampler2D tSrc; uniform vec2 texel; varying vec2 vUv;
void main() {
  vec3 c = texture2D( tSrc, vUv ).rgb * 0.5;
  c += ( texture2D( tSrc, vUv + texel * vec2( -1, -1 ) ).rgb + texture2D( tSrc, vUv + texel * vec2( 1, -1 ) ).rgb
       + texture2D( tSrc, vUv + texel * vec2( -1, 1 ) ).rgb + texture2D( tSrc, vUv + texel * vec2( 1, 1 ) ).rgb ) * 0.125;
  gl_FragColor = vec4( c, 1.0 );
}`;
const UP_FS = /* glsl */`
uniform sampler2D tSrc, tBase; uniform vec2 texel; uniform float k; varying vec2 vUv;
void main() {
  vec3 c = vec3( 0.0 );
  c += texture2D( tSrc, vUv + texel * vec2( -1, -1 ) ).rgb + texture2D( tSrc, vUv + texel * vec2( 1, -1 ) ).rgb;
  c += texture2D( tSrc, vUv + texel * vec2( -1, 1 ) ).rgb + texture2D( tSrc, vUv + texel * vec2( 1, 1 ) ).rgb;
  c += ( texture2D( tSrc, vUv + texel * vec2( -1, 0 ) ).rgb + texture2D( tSrc, vUv + texel * vec2( 1, 0 ) ).rgb
       + texture2D( tSrc, vUv + texel * vec2( 0, -1 ) ).rgb + texture2D( tSrc, vUv + texel * vec2( 0, 1 ) ).rgb ) * 2.0;
  c += texture2D( tSrc, vUv ).rgb * 4.0;
  gl_FragColor = vec4( texture2D( tBase, vUv ).rgb + c / 16.0 * k, 1.0 );
}`;
const FINAL_FS = /* glsl */`
uniform sampler2D tDiffuse, tBloom; uniform float exposure, toe, bloomK, sat, vignette, flash; uniform vec3 warm, cool; uniform vec2 res;
varying vec2 vUv;
vec3 wvRRTFit( vec3 v ) { vec3 a = v * ( v + 0.0245786 ) - 0.000090537; vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081; return a / b; }
vec3 aces( vec3 color ) {
  const mat3 IN = mat3( vec3( 0.59719, 0.07600, 0.02840 ), vec3( 0.35458, 0.90834, 0.13383 ), vec3( 0.04823, 0.01566, 0.83777 ) );
  const mat3 OUT = mat3( vec3( 1.60475, -0.10208, -0.00327 ), vec3( -0.53108, 1.10813, -0.07276 ), vec3( -0.07367, -0.00605, 1.07602 ) );
  color *= 1.0 / 0.6; color = IN * color; color = wvRRTFit( color ); color = OUT * color; return clamp( color, 0.0, 1.0 );
}
vec3 toSRGB( vec3 c ) { return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) ); }
void main() {
  vec3 c = texture2D( tDiffuse, vUv ).rgb + texture2D( tBloom, vUv ).rgb * bloomK;
  // ACES has a hard toe: below ~0.004 it clips to black and up to ~0.03 it keeps only 10-35% of the value, which
  // turned dusk shade and moonlit ground pitch black (C2-01). A linear floor of slope toe lifts only the deep
  // shadows; above ~0.04 the ACES curve is unchanged.
  vec3 x = c * exposure;
  c = max( aces( x ), x * toe );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( vec3( l ), c, sat );
  c *= mix( cool, vec3( 1.0 ), smoothstep( 0.0, 0.35, l ) );           // slightly cool shadows
  c *= mix( vec3( 1.0 ), warm, smoothstep( 0.45, 1.0, l ) );           // warm lift in the highlights
  vec2 q = vUv - 0.5; q.x *= res.x / res.y;
  c *= 1.0 - vignette * smoothstep( 0.35, 1.05, length( q ) * 1.25 );
  c = toSRGB( clamp( c, 0.0, 1.0 ) );
  c += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 255.0;
  gl_FragColor = vec4( c, 1.0 );
}`;

export function createPost(ctx, renderer, quality) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality === 'low' ? 0 : 4 });
  rt.depthTexture = new THREE.DepthTexture(size.x, size.y); rt.depthTexture.type = THREE.UnsignedIntType;
  const composer = new EffectComposer(renderer, rt);
  const st = { depth: rt.depthTexture, focus: null, exposure: 1, aoOn: quality !== 'low', flash: 0 };
  const cam = () => ctx.camera;
  const depthU = () => ({ tDepth: { value: null }, cNear: { value: 0.05 }, cFar: { value: 2000 }, invProj: { value: new THREE.Matrix4() } });
  const syncDepth = m => { const c = cam(); m.uniforms.tDepth.value = st.depth; m.uniforms.cNear.value = c.near; m.uniforms.cFar.value = c.far; m.uniforms.invProj.value.copy(c.projectionMatrixInverse); };
  const half = { type: THREE.HalfFloatType, depthBuffer: false };

  class ScenePass extends Pass {
    constructor() { super(); this.needsSwap = false; }
    render(r, w, read) { r.setRenderTarget(read); r.clear(); r.render(ctx.scene, cam()); st.depth = read.depthTexture; }
  }
  class AOPass extends Pass {
    constructor() {
      super();
      this.a = new THREE.WebGLRenderTarget(8, 8, half); this.b = this.a.clone();
      this.mAO = mk(AO_FS, { ...depthU(), texel: { value: new THREE.Vector2() }, radius: { value: 0.3 }, strength: { value: 1.5 }, projY: { value: 2 } });
      this.mBlur = mk(BLUR_FS, { tAO: { value: null }, texel: { value: new THREE.Vector2() } });
      this.mApply = mk(AO_APPLY_FS, { tDiffuse: { value: null }, tAO: { value: null }, aoMix: { value: 0.85 } });
      this.q = new FullScreenQuad();
    }
    setSize(w, h) { this.a.setSize(w >> 1, h >> 1); this.b.setSize(w >> 1, h >> 1); }
    render(r, write, read) {
      syncDepth(this.mAO); this.mAO.uniforms.projY.value = cam().projectionMatrix.elements[5]; this.mAO.uniforms.texel.value.set(2 / read.width, 2 / read.height);
      this.q.material = this.mAO; r.setRenderTarget(this.a); this.q.render(r);
      this.mBlur.uniforms.tAO.value = this.a.texture; this.mBlur.uniforms.texel.value.set(2 / read.width, 2 / read.height);
      this.q.material = this.mBlur; r.setRenderTarget(this.b); this.q.render(r);
      this.mApply.uniforms.tDiffuse.value = read.texture; this.mApply.uniforms.tAO.value = this.b.texture;
      this.q.material = this.mApply; r.setRenderTarget(write); this.q.render(r);
    }
  }
  class DoFPass extends Pass {
    constructor() { super(); this.m = mk(DOF_FS, { ...depthU(), tDiffuse: { value: null }, texel: { value: new THREE.Vector2() },
      focusZ: { value: 2 }, aperture: { value: 14 }, maxBlur: { value: 9 } }); this.q = new FullScreenQuad(this.m); }
    render(r, write, read) {
      syncDepth(this.m); const u = this.m.uniforms;
      u.tDiffuse.value = read.texture; u.texel.value.set(1 / read.width, 1 / read.height);
      const c = cam(), f = st.focus;
      const v = new THREE.Vector3(f.x, f.y, f.z).applyMatrix4(c.matrixWorldInverse);
      u.focusZ.value = Math.max(0.1, -v.z);
      u.aperture.value = 10 * (read.height / 720); u.maxBlur.value = 8 * (read.height / 720);
      r.setRenderTarget(write); this.q.render(r);
    }
  }
  class BloomFinal extends Pass {
    constructor() {
      super();
      this.mips = [0, 1, 2, 3, 4].map(() => new THREE.WebGLRenderTarget(8, 8, half));
      this.ups = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(8, 8, half));
      this.mB = mk(BRIGHT_FS, { tDiffuse: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 1.6 } });
      this.mD = mk(DOWN_FS, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } });
      this.mU = mk(UP_FS, { tSrc: { value: null }, tBase: { value: null }, texel: { value: new THREE.Vector2() }, k: { value: 1 } });
      this.mF = mk(FINAL_FS, { tDiffuse: { value: null }, tBloom: { value: null }, exposure: { value: 1 }, toe: { value: 0.45 }, bloomK: { value: 0.22 },
        sat: { value: 0.95 }, vignette: { value: 0.15 }, flash: { value: 0 }, res: { value: new THREE.Vector2(1, 1) },
        warm: { value: new THREE.Vector3(1.035, 1.0, 0.95) }, cool: { value: new THREE.Vector3(0.95, 0.985, 1.05) } });
      this.q = new FullScreenQuad();
    }
    setSize(w, h) {
      this.mips.forEach((t, i) => t.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
      this.ups.forEach((t, i) => t.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
    }
    render(r, write, read) {
      const q = this.q, M = this.mips;
      if (st.bloomOn !== false) {
        this.mB.uniforms.tDiffuse.value = read.texture; this.mB.uniforms.texel.value.set(1 / read.width, 1 / read.height);
        q.material = this.mB; r.setRenderTarget(M[0]); q.render(r);
        for (let i = 1; i < 5; i++) {
          this.mD.uniforms.tSrc.value = M[i - 1].texture; this.mD.uniforms.texel.value.set(1 / M[i - 1].width, 1 / M[i - 1].height);
          q.material = this.mD; r.setRenderTarget(M[i]); q.render(r);
        }
        let src = M[4];
        for (let i = 3; i >= 0; i--) {
          const u = this.mU.uniforms; u.tSrc.value = src.texture; u.tBase.value = M[i].texture; u.texel.value.set(1 / src.width, 1 / src.height);
          u.k.value = 1.0;
          q.material = this.mU; r.setRenderTarget(this.ups[i]); q.render(r); src = this.ups[i];
        }
      }
      const f = this.mF.uniforms;
      f.tDiffuse.value = read.texture; f.tBloom.value = this.ups[0].texture; f.exposure.value = st.exposure;
      f.bloomK.value = st.bloomOn === false ? 0 : 0.2; f.res.value.set(read.width, read.height);
      q.material = this.mF; r.setRenderTarget(this.renderToScreen ? null : write); q.render(r);
    }
  }
  const scenePass = new ScenePass(), ao = new AOPass(), dof = new DoFPass(), fin = new BloomFinal();
  fin.renderToScreen = true;
  composer.addPass(scenePass); composer.addPass(ao); composer.addPass(dof); composer.addPass(fin);
  composer.setSize(innerWidth, innerHeight);
  return {
    composer, st, fin,
    render() { ao.enabled = st.aoOn; dof.enabled = !!st.focus; composer.render(0); },
    setSize(w, h) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); },
    dispose() { composer.dispose(); },
  };
}
