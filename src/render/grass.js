// src/render/grass.js -- OWNER D8. GPU-instanced grass blades in wind, plus flowers.
// Two layers, both instanced tufts of tapered blades with vertex-shader wind:
//  - near field: a dense, world-anchored field of 4 m cells around the player (1 draw + 1 for flowers),
//    rebuilt from cached cells as the player moves, fading out at ~16 m;
//  - chunk layer: one sparse mesh per chunk at chunk LOD 0 (built on chunk:load / chunk:lod), fading in
//    beyond the near field and out with distance (1 draw per chunk + 1 for its flowers).
// Density comes from world.grassDensityAt / flowerDensityAt, ground height from world.heightAt.
import * as THREE from 'three';
import { hash01 } from '../core/rng.js';

const CELL = 4, NEAR_CELLS = 9, NEAR_DENS = 8, MID_DENS = 0.9, NEAR_FADE = [13, 17], MID_FADE = [11, 15, 60, 95];
const FLOWER_COLS = ['#e8d24a', '#f2efe6', '#9b6bc2', '#d8573a'].map(c => new THREE.Color(c));

/** Tuft geometry: n tapered blades of `seg` segments, leaning outwards. Attribute bh = height fraction. */
function tuftGeometry(n, seg, seed, wide = 1, tall = 1) {
  const pos = [], bh = [], nrm = [], idx = [];
  for (let b = 0; b < n; b++) {
    const a = (b / n) * Math.PI * 2 + hash01(seed, b, 1) * 1.3, r = 0.03 + hash01(seed, b, 2) * 0.09;
    const ox = Math.cos(a) * r * wide, oz = Math.sin(a) * r * wide, h = (0.55 + hash01(seed, b, 3) * 0.45) * tall;
    const lean = 0.08 + hash01(seed, b, 4) * 0.22, fa = a + (hash01(seed, b, 5) - 0.5) * 1.2;
    const fx = -Math.sin(fa), fz = Math.cos(fa);                       // blade face tangent
    const w = (0.011 + hash01(seed, b, 6) * 0.006) * wide, base = pos.length / 3;
    for (let s = 0; s <= seg; s++) {
      const t = s / seg, y = t * h, bend = lean * t * t, ww = w * (1 - t * 0.85);
      const cx = ox + Math.cos(a) * bend, cz = oz + Math.sin(a) * bend;
      if (s < seg) {
        pos.push(cx - fx * ww, y, cz - fz * ww, cx + fx * ww, y, cz + fz * ww);
        bh.push(t, t); nrm.push(Math.cos(a), 0.6, Math.sin(a), Math.cos(a), 0.6, Math.sin(a));
      } else { pos.push(cx, y, cz); bh.push(1); nrm.push(Math.cos(a), 0.6, Math.sin(a)); }
    }
    for (let s = 0; s < seg - 1; s++) { const i = base + s * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    const i = base + (seg - 1) * 2; idx.push(i, i + 1, i + 2);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('bh', new THREE.Float32BufferAttribute(bh, 1));
  g.setIndex(idx);
  return g;
}
/** Flower: a thin stem and a 5-petal head facing up. */
function flowerGeometry() {
  const pos = [], bh = [], nrm = [], idx = [];
  const H = 0.3;
  pos.push(-0.004, 0, 0, 0.004, 0, 0, 0, H, 0); bh.push(0, 0, 0.5); nrm.push(0, 0.5, 1, 0, 0.5, 1, 0, 0.5, 1); idx.push(0, 1, 2);
  const c = pos.length / 3; pos.push(0, H + 0.01, 0); bh.push(2); nrm.push(0, 1, 0);
  for (let p = 0; p < 10; p++) {
    const a = (p / 10) * Math.PI * 2, r = p % 2 ? 0.018 : 0.04;
    pos.push(Math.cos(a) * r, H + (p % 2 ? 0.004 : -0.004), Math.sin(a) * r); bh.push(p % 2 ? 1.6 : 1.0); nrm.push(0, 1, 0);
  }
  for (let p = 0; p < 10; p++) idx.push(c, c + 1 + p, c + 1 + ((p + 1) % 10));
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('bh', new THREE.Float32BufferAttribute(bh, 1));
  g.setIndex(idx);
  return g;
}

export const grassUniforms = {
  uTime: { value: 0 }, uWind: { value: new THREE.Vector3(1, 0, 2) }, uPush: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -999, 0, 0)) },
  uSunDirW: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uGlow: { value: 0 },
  uFocus: { value: new THREE.Vector3() }, uFade: { value: new THREE.Vector4() }, uWet: { value: 0 },
};

function grassMaterial(kind, fade) {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, grassUniforms, { uFade: { value: new THREE.Vector4(...fade) } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float bh; attribute vec4 iOff; attribute vec4 iRnd;
      uniform float uTime; uniform vec3 uWind; uniform vec4 uPush[4]; uniform vec3 uFocus; uniform vec4 uFade;
      uniform vec3 uSunDirW;
      varying float vBh; varying vec3 vTint; varying float vBack;
      float gN( vec2 p ) { return sin( p.x ) * sin( p.y * 1.3 + p.x * 0.4 ) * 0.5 + 0.5; }
      vec3 gRot( vec3 p, float a ) { float c = cos( a ), s = sin( a ); return vec3( c * p.x - s * p.z, p.y, s * p.x + c * p.z ); }`)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normalize( mix( gRot( normal, iRnd.x ), vec3( 0, 1, 0 ), 0.45 ) );
      #ifdef USE_TANGENT
        vec3 objectTangent = vec3( 1, 0, 0 );
      #endif`)
      .replace('#include <begin_vertex>', `
      float dist = length( iOff.xz - uFocus.xz );
      float fade = uFade.y > 0.0 ? smoothstep( uFade.x, uFade.y, dist ) : 1.0;
      fade *= 1.0 - smoothstep( uFade.z, uFade.w, dist );
      float hs = iOff.w * fade;
      vec3 transformed = gRot( position, iRnd.x ) * vec3( mix( 1.0, 0.7 + 0.6 * fade, 0.5 ), hs, mix( 1.0, 0.7 + 0.6 * fade, 0.5 ) );
      float k = ${kind === 'flower' ? 'min( bh, 1.0 ) * 0.6' : 'bh * bh'};
      vec2 wd = uWind.xy; float ws = uWind.z;
      float gust = gN( iOff.xz * 0.11 - wd * uTime * ( 0.6 + ws * 0.18 ) ) ;
      float sway = sin( uTime * ( 1.6 + ws * 0.25 ) + iOff.x * 0.7 + iOff.z * 0.5 + iRnd.y * 6.0 ) * 0.05;
      float bendAmt = ( 0.06 + ws * 0.028 ) * ( 0.35 + gust * 1.3 ) + sway * ( 0.3 + ws * 0.08 );
      transformed.xz += wd * bendAmt * k * hs * 2.2;
      transformed.y -= abs( bendAmt ) * k * hs * 0.45;
      for ( int i = 0; i < 4; i++ ) {                   // cats part the grass
        vec3 d = iOff.xyz + transformed - uPush[i].xyz; float r = uPush[i].w;
        float f = ( 1.0 - smoothstep( r * 0.4, r * 1.6, length( d.xz ) ) ) * k * step( abs( d.y ), 0.8 );
        transformed.xz += normalize( d.xz + 1e-4 ) * f * hs * 0.55; transformed.y -= f * hs * 0.35;
      }
      transformed += iOff.xyz;
      vBh = bh; vTint = vec3( iRnd.y, iRnd.z, iRnd.w );
      vBack = pow( max( dot( normalize( transformed - cameraPosition ), uSunDirW ), 0.0 ), 5.0 );`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;')
      .replace('#include <common>', `#include <common>
      varying float vBh; varying vec3 vTint; varying float vBack; uniform vec3 uSunCol; uniform float uGlow; uniform float uWet;`)
      .replace('#include <color_fragment>', kind === 'flower' ? `
        vec3 petal = vTint;
        diffuseColor.rgb = vBh < 0.9 ? vec3( 0.12, 0.2, 0.06 ) : ( vBh > 1.5 ? vec3( 0.75, 0.6, 0.1 ) : petal );` : `
        vec3 gBase = vec3( 0.0782, 0.1470, 0.0232 ), gTip = vec3( 0.2705, 0.3813, 0.0685 ), gDry = vec3( 0.4851, 0.3663, 0.1095 );
        vec3 tip = mix( gTip, gDry, vTint.y ) * ( 0.82 + vTint.x * 0.36 );
        diffuseColor.rgb = mix( gBase * ( 0.8 + vTint.x * 0.3 ), tip, smoothstep( 0.0, 0.9, vBh ) );
        diffuseColor.rgb *= mix( 1.0, 0.82, uWet );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix( roughnessFactor, 0.3, uWet * vBh );`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uSunCol * uGlow * vBack * vBh * vBh * ${kind === 'flower' ? '0.12' : '0.3'} * diffuseColor.rgb * 3.0;`);
  };
  m.customProgramCacheKey = () => 'd8-grass-' + kind + fade.join(',');
  return m;
}

export function createGrass(ctx, scene) {
  const tuftNear = tuftGeometry(7, 3, 11), tuftMid = tuftGeometry(5, 2, 23, 1.8, 1.15), flowerG = flowerGeometry();
  const matNear = grassMaterial('grass', [0, 0, NEAR_FADE[0], NEAR_FADE[1]]);
  const matMid = grassMaterial('grass', MID_FADE);
  const matFlNear = grassMaterial('flower', [0, 0, NEAR_FADE[0], NEAR_FADE[1]]);
  const matFlMid = grassMaterial('flower', MID_FADE);
  const seedNum = ctx.seedNum >>> 0;
  const W = () => ctx.world;

  /** Sample the ground on a grid and scatter instances over [x0,x0+size]^2. Returns {grass, flowers} Float32 pairs. */
  function scatter(x0, z0, size, dens, step, key) {
    const n = Math.round(size / step) + 1, H = new Float32Array(n * n), D = new Float32Array(n * n), F = new Float32Array(n * n);
    const w = W();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = x0 + i * step, z = z0 + j * step, k = j * n + i;
      H[k] = w.heightAt(x, z); D[k] = w.grassDensityAt(x, z); F[k] = w.flowerDensityAt ? w.flowerDensityAt(x, z) : 0;
    }
    const bio = w.biomeAt(x0 + size / 2, z0 + size / 2)?.weights || {};
    const dryBase = (bio.rocky || 0) * 0.7 + (bio.wetland || 0) * 0.2;
    const bil = (A, fx, fz) => {
      const gx = Math.min(n - 1.001, fx / step), gz = Math.min(n - 1.001, fz / step), i = gx | 0, j = gz | 0, tx = gx - i, tz = gz - j;
      const a = A[j * n + i], b = A[j * n + i + 1], c = A[(j + 1) * n + i], d = A[(j + 1) * n + i + 1];
      return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
    };
    const total = Math.round(size * size * dens), go = [], gr = [], fo = [], fr = [];
    for (let t = 0; t < total; t++) {
      const fx = hash01(seedNum, key, t, 1) * size, fz = hash01(seedNum, key, t, 2) * size;
      const d = bil(D, fx, fz);
      if (d <= 0.02 || hash01(seedNum, key, t, 3) > d) continue;
      const y = bil(H, fx, fz), x = x0 + fx, z = z0 + fz;
      const r4 = hash01(seedNum, key, t, 4), r5 = hash01(seedNum, key, t, 5);
      const dry = Math.min(1, dryBase + (r5 > 0.86 ? 0.55 : 0) + (1 - d) * 0.25);
      go.push(x, y - 0.02, z, (0.22 + 0.24 * r4) * (0.55 + 0.45 * d) * (1 - dryBase * 0.35));
      gr.push(r4 * 6.283, hash01(seedNum, key, t, 6), dry, 0);
      const fd = bil(F, fx, fz);
      if (fd > 0 && hash01(seedNum, key, t, 7) < fd * 0.06) {
        const col = FLOWER_COLS[Math.floor(hash01(seedNum, key, t, 8) * 4)];
        fo.push(x, y, z, 0.7 + 0.6 * r5); fr.push(r4 * 6.283, col.r, col.g, col.b);
      }
    }
    return { go: new Float32Array(go), gr: new Float32Array(gr), fo: new Float32Array(fo), fr: new Float32Array(fr) };
  }

  function makeMesh(geo, mat, off, rnd, cx, cz, rad) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
    g.setAttribute('iOff', new THREE.InstancedBufferAttribute(off, 4));
    g.setAttribute('iRnd', new THREE.InstancedBufferAttribute(rnd, 4));
    g.instanceCount = off.length / 4;
    const midY = off.length ? off[1] : 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, midY, cz), rad);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(cx - rad, midY - 40, cz - rad), new THREE.Vector3(cx + rad, midY + 40, cz + rad));
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true; m.castShadow = false; m.matrixAutoUpdate = false; m.layers.set(1);
    m.name = 'd8-grass';
    return m;
  }

  // ---- chunk layer ----
  const chunks = new Map();          // key -> {grass, flowers}
  function buildChunk(cx, cz, key) {
    if (chunks.has(key)) return;
    const S = 64, d = scatter(cx * S, cz * S, S, MID_DENS, 2, 1000003 * cx + cz * 7919 + 17);
    const c = { grass: makeMesh(tuftMid, matMid, d.go, d.gr, cx * S + 32, cz * S + 32, 48), flowers: null };
    scene.add(c.grass);
    if (d.fo.length) { c.flowers = makeMesh(flowerG, matFlMid, d.fo, d.fr, cx * S + 32, cz * S + 32, 48); scene.add(c.flowers); }
    chunks.set(key, c);
  }
  function dropChunk(key) {
    const c = chunks.get(key); if (!c) return;
    for (const m of [c.grass, c.flowers]) if (m) { scene.remove(m); m.geometry.dispose(); }
    chunks.delete(key);
  }
  const onLod = e => { const key = e.key ?? `${e.cx},${e.cz}`; if (e.lod === 0) buildChunk(e.cx, e.cz, key); else dropChunk(key); };

  // ---- near field ----
  const cells = new Map(); let nearKey = '', nearG = null, nearF = null;
  function cell(i, j) {
    const k = i + ',' + j; let c = cells.get(k);
    if (!c) { c = scatter(i * CELL, j * CELL, CELL, NEAR_DENS, 1, (i * 73856093) ^ (j * 19349663) ^ 0x5bd1); cells.set(k, c); }
    else { cells.delete(k); cells.set(k, c); }                       // LRU order
    if (cells.size > 400) cells.delete(cells.keys().next().value);
    return c;
  }
  function rebuildNear(px, pz) {
    const ci = Math.floor(px / CELL), cj = Math.floor(pz / CELL), key = ci + ',' + cj;
    if (key === nearKey) return; nearKey = key;
    const h = (NEAR_CELLS - 1) / 2, parts = [];
    for (let j = cj - h; j <= cj + h; j++) for (let i = ci - h; i <= ci + h; i++) parts.push(cell(i, j));
    const cat = f => { let n = 0; for (const p of parts) n += p[f].length; const a = new Float32Array(n); n = 0; for (const p of parts) { a.set(p[f], n); n += p[f].length; } return a; };
    for (const m of [nearG, nearF]) if (m) { scene.remove(m); m.geometry.dispose(); }
    const cx = (ci + 0.5) * CELL, cz = (cj + 0.5) * CELL, rad = NEAR_CELLS * CELL * 0.72;
    nearG = makeMesh(tuftNear, matNear, cat('go'), cat('gr'), cx, cz, rad); scene.add(nearG);
    const fo = cat('fo');
    nearF = fo.length ? makeMesh(flowerG, matFlNear, fo, cat('fr'), cx, cz, rad) : null; if (nearF) scene.add(nearF);
  }

  return {
    start() {
      ctx.events.on('chunk:load', onLod);
      ctx.events.on('chunk:lod', onLod);
      ctx.events.on('chunk:unload', e => dropChunk(e.key ?? `${e.cx},${e.cz}`));
      for (const c of ctx.world.loadedChunks?.() || []) onLod({ ...c, key: `${c.cx},${c.cz}` });
    },
    update(focus) { if (focus) rebuildNear(focus.x, focus.z); },
    /** Clear caches (e.g. when settlements reserve new ground) */
    invalidate() { cells.clear(); nearKey = ''; },
    stats: () => ({ chunks: chunks.size, nearTufts: nearG ? nearG.geometry.instanceCount : 0 }),
  };
}
