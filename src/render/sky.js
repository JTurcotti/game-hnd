// src/render/sky.js -- OWNER D8. One-draw sky dome: atmospheric gradient, sun disc and glow, moon with phase,
// stars, two drifting cloud layers (cumulus + cirrus) driven by weather, lightning glow. Linear HDR output.
import * as THREE from 'three';

const vert = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  gl_Position = p.xyww;                       // on the far plane
}`;
const frag = /* glsl */`
uniform vec3 uZen, uHor, uFog, uSunCol, uSunDir, uMoonDir;
uniform float uSunI, uStars, uCloud, uRain, uTime, uFlash, uFogAmt, uMoonPhase, uDim;
uniform vec2 uWind;
varying vec3 vDir;
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float n2( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + 1.0 ), f.x ), f.y ); }
float fbm( vec2 p ) { float a = 0.5, s = 0.0; mat2 r = mat2( 0.8, 0.6, -0.6, 0.8 );
  for ( int i = 0; i < 5; i++ ) { s += a * n2( p ); p = r * p * 2.03 + 3.1; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize( vDir );
  float up = max( d.y, 0.0 );
  float sd = max( dot( d, uSunDir ), 0.0 );
  float sunUp = smoothstep( -0.12, 0.05, uSunDir.y );
  float low = 1.0 - smoothstep( 0.0, 0.45, uSunDir.y );
  // Low sun (dawn, dusk): the warm horizon colour gathers around the sun's azimuth and the zenith blue comes down
  // sooner, so the sky is a gradient, not one flat band (C2-08). By day (low = 0) this is the plain gradient.
  vec2 dh = normalize( d.xz + vec2( 1e-5 ) ), sh2 = normalize( uSunDir.xz + vec2( 1e-5 ) );
  float az = pow( dot( dh, sh2 ) * 0.5 + 0.5, 2.5 );
  float dusk = low * smoothstep( -0.3, -0.02, uSunDir.y );        // fades out once the sun is well down (night)
  vec3 hor = mix( uHor, mix( uZen, uHor, 0.35 ), dusk * ( 1.0 - az ) );
  vec3 col = mix( hor, uZen, pow( up, mix( 0.45, 0.28, dusk ) ) );
  // Warm haze on the sun side at low sun (the same phase as the scene fog, fogwet.js).
  vec3 sunHue = uSunCol / max( max( uSunCol.r, uSunCol.g ), max( uSunCol.b, 1e-4 ) );
  float lumF = dot( uFog, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 fogW = mix( uFog, sunHue * lumF * 1.25, pow( sd, 3.0 ) * dusk * 0.7 );
  // Horizon glow towards the sun at low elevation (dawn/dusk), plus Mie forward scatter.
  col += uSunCol * ( pow( sd, 6.0 ) * 0.35 * low + pow( sd, 64.0 ) * 0.6 ) * sunUp * uSunI * 0.18 * exp( -up * 3.0 );
  // Stars (fade near horizon and under cloud).
  vec3 sc = d * 260.0; vec3 cell = floor( sc ); vec3 fr = fract( sc ) - 0.5;
  float sh = h21( cell.xy + cell.z * 17.13 );
  float star = step( 0.985, sh ) * smoothstep( 0.18, 0.0, length( fr ) ) * ( 0.5 + 0.5 * sin( uTime * ( 1.5 + sh * 4.0 ) + sh * 40.0 ) );
  star *= ( 0.6 + 2.4 * h21( cell.zx ) ) * smoothstep( 0.02, 0.25, d.y );
  // Milky-way band
  float band = exp( -pow( dot( d, normalize( vec3( 0.35, 0.25, -0.9 ) ) ) * 3.5, 2.0 ) ) * fbm( d.xz * 6.0 + d.y * 3.0 );
  col += ( vec3( star ) * 1.6 + vec3( 0.16, 0.18, 0.26 ) * band * band * 0.25 * smoothstep( 0.1, 0.5, d.y ) ) * uStars;
  // Moon: lit disc with phase and maria, plus halo.
  float md = dot( d, uMoonDir ); float mr = 0.0145;
  if ( md > cos( mr * 1.2 ) ) {
    vec3 mt = normalize( cross( uMoonDir, vec3( 0, 1, 0 ) ) ); vec3 mb = cross( mt, uMoonDir );
    vec2 mp = vec2( dot( d - uMoonDir, mt ), dot( d - uMoonDir, mb ) ) / mr;
    float r2 = dot( mp, mp );
    if ( r2 < 1.0 ) {
      vec3 n = vec3( mp, sqrt( 1.0 - r2 ) );
      float lit = smoothstep( -0.05, 0.12, dot( n, normalize( vec3( cos( uMoonPhase ), 0.15, sin( uMoonPhase ) ) ) ) );
      float maria = 0.75 + 0.25 * fbm( mp * 2.5 + 7.0 );
      col = mix( col, vec3( 0.9, 0.93, 1.0 ) * ( 0.05 + 2.2 * lit * maria ) * ( 0.4 + 0.6 * uStars ), smoothstep( 1.0, 0.94, r2 ) );
    }
  }
  col += vec3( 0.55, 0.62, 0.8 ) * pow( max( md, 0.0 ), 900.0 ) * 0.35 * uStars;
  // Sun disc.
  col += uSunCol * smoothstep( 0.99985, 0.99993, sd ) * 28.0 * sunUp * ( 1.0 - uCloud * 0.85 );
  // Clouds: cumulus on a curved plane, cirrus above.
  if ( d.y > -0.02 ) {
    vec2 uv = d.xz / ( d.y + 0.12 );
    vec2 w = uWind * uTime * 0.004;
    float cov = mix( 0.72, 0.2, uCloud );
    float c = fbm( uv * 1.1 + w ) * 0.75 + fbm( uv * 3.7 + w * 1.6 ) * 0.25;
    float dens = smoothstep( cov, cov + 0.22 + uCloud * 0.2, c );
    float thick = smoothstep( cov, cov + 0.5, c );
    vec3 sunLit = uSunCol * uSunI * 0.16 * sunUp + uZen * 0.4;
    vec3 base = mix( uHor * 1.05, uFog * 0.9, 0.4 ) * uDim;
    float toSun = pow( sd, 4.0 );
    vec3 cc = mix( base + sunLit * ( 0.55 + 1.2 * toSun ), base * 0.55, thick * ( 0.6 + 0.35 * uCloud ) );
    cc = mix( cc, cc * vec3( 0.62, 0.66, 0.7 ), uRain );
    cc += vec3( 0.7, 0.75, 0.9 ) * uFlash * thick * 3.0;
    float horizonFade = smoothstep( -0.02, 0.12, d.y );
    col = mix( col, cc, dens * horizonFade );
    float ci = fbm( vec2( uv.x * 0.4, uv.y * 2.2 ) * 1.6 + w * 2.5 + 11.0 );
    col = mix( col, sunLit * 1.1 + uHor * 0.7, smoothstep( 0.58, 0.85, ci ) * 0.35 * ( 1.0 - uCloud ) * horizonFade );
  }
  col += vec3( 0.6, 0.65, 0.8 ) * uFlash * 0.5;
  // Haze: blend to fog colour at and below the horizon.
  float haze = exp( -max( d.y + 0.015, 0.0 ) * ( 9.0 - 6.0 * uFogAmt ) );
  col = mix( col, fogW, clamp( haze * ( 0.65 + 0.35 * uFogAmt ), 0.0, 1.0 ) );
  if ( d.y < 0.0 ) col = fogW;
  gl_FragColor = vec4( col, 1.0 );
}`;

export function createSky(ctx) {
  const u = {
    uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uFog: { value: new THREE.Color() },
    uSunCol: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunI: { value: 3 }, uStars: { value: 0 }, uCloud: { value: 0.2 }, uRain: { value: 0 }, uTime: { value: 0 },
    uFlash: { value: 0 }, uFogAmt: { value: 0 }, uMoonPhase: { value: 1.2 }, uDim: { value: 1 }, uWind: { value: new THREE.Vector2(1, 0) },
  };
  const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide,
    depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), mat);
  mesh.frustumCulled = false; mesh.renderOrder = 1000; mesh.name = 'd8-sky';
  ctx.scene.add(mesh);
  return {
    mesh, u,
    update(look, sun, moon, w, t, flash) {
      u.uZen.value.copy(look.zen); u.uHor.value.copy(look.hor); u.uFog.value.copy(look.fog);
      u.uSunCol.value.copy(look.night ? look.key : look.key); u.uSunDir.value.copy(sun); u.uMoonDir.value.copy(moon);
      u.uSunI.value = look.night ? 0 : Math.max(look.kI, 1.2);
      u.uStars.value = THREE.MathUtils.smoothstep(-look.el, 1.5, 10) * (1 - w.cloud * 0.9);
      u.uCloud.value = w.cloud; u.uRain.value = w.rain; u.uTime.value = t; u.uFlash.value = flash;
      u.uFogAmt.value = Math.min(1, w.fog); u.uDim.value = Math.min(1, 0.12 + look.kI / 3 + look.hI * 0.22);   // hI was raised ~1.8x in C2-01
      u.uWind.value.set(w.wind.x * w.wind.speed, w.wind.z * w.wind.speed);
      u.uMoonPhase.value = 1.2 + (ctx.time?.absDays ?? 0) * 0.21;
      mesh.position.copy(ctx.camera.position);
    },
  };
}
