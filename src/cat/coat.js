// src/cat/coat.js -- OWNER D4. Procedural coat: GLSL evaluated in bind space (no UVs, no seams) from the
// CoatDescriptor. Shared by the skin, the fur shells and LOD meshes. Uniforms are per cat; the code is shared.
import * as THREE from 'three';

const PATTERNS = { solid: 0, mackerel: 1, classic: 2, spotted: 3, ticked: 4 };
const LAYOUTS = { none: 0, locket: 1, mitted: 2, bicolor: 3, harlequin: 4, van: 5 };
const POINTS = { none: 0, siamese: 1, burmese: 2, tonkinese: 3 };

export function coatUniforms() {
  return {
    uBase: { value: new THREE.Color() }, uOrange: { value: new THREE.Color() }, uBand: { value: new THREE.Color() },
    uUnder: { value: new THREE.Color() }, uNose: { value: new THREE.Color() }, uPads: { value: new THREE.Color() },
    uPattern: { value: 1 }, uContrast: { value: 0.8 }, uPScale: { value: 1 },
    uPointBody: { value: new THREE.Color() }, uHasPointBody: { value: 0 }, uTortie: { value: 0 }, uTortieScale: { value: 1 }, uOrangeAll: { value: 0 },
    uWhite: { value: 0 }, uLayout: { value: 0 }, uPoint: { value: 0 }, uPointStr: { value: 0 },
    uSeedOff: { value: new THREE.Vector3() }, uMouth: { value: 0 }, uHiss: { value: 0 },
  };
}

/** Is the cat orange all over? D5 may say so explicitly (orangeAll / orangeFraction), by base === orange, or by label. */
export function isOrangeAll(c) {
  if (c.tortie) return false;
  if (typeof c.orangeAll === 'boolean') return c.orangeAll;
  if (typeof c.orangeFraction === 'number') return c.orangeFraction > 0.5;
  if (c.base && c.orange && c.base.toLowerCase() === c.orange.toLowerCase()) return true;
  return /\b(red|orange|ginger|cream|marmalade|flame)\b/i.test(c.label || '') && !/tortie|tortoise|calico|torbie/i.test(c.label || '');
}

export function applyCoat(u, c) {
  u.uBase.value.set(c.base); u.uOrange.value.set(c.orange || '#c8742c');
  u.uBand.value.set(c.agoutiBand || c.base); u.uUnder.value.set(c.undercoat || '#d8c3a0');
  u.uNose.value.set(c.nose || '#c87a78'); u.uPads.value.set(c.pads || '#3a2a2a');
  u.uPattern.value = PATTERNS[c.pattern] ?? 0; u.uContrast.value = c.patternContrast ?? 0.7;
  u.uPScale.value = c.patternScale ?? 1; u.uTortie.value = c.tortie ? 1 : 0; u.uTortieScale.value = c.tortieScale ?? 1;
  u.uOrangeAll.value = isOrangeAll(c) ? 1 : 0;
  u.uWhite.value = c.white ?? 0; u.uLayout.value = LAYOUTS[c.whiteLayout] ?? 0;
  u.uHasPointBody.value = c.pointBody ? 1 : 0; if (c.pointBody) u.uPointBody.value.set(c.pointBody);
  u.uPoint.value = POINTS[c.point] ?? 0; u.uPointStr.value = c.pointStrength ?? 0;
  const s = (c.seed ?? 1) >>> 0;
  u.uSeedOff.value.set((s % 997) * 0.731, ((s >>> 10) % 991) * 0.577, ((s >>> 20) % 983) * 0.419);
}

// GLSL: needs varyings vBind (bind position), vSurf (part, s, sin, cos), vBindN (bind normal).
export const COAT_GLSL = /* glsl */`
uniform vec3 uPointBody;
uniform float uHasPointBody;
uniform vec3 uBase, uOrange, uBand, uUnder, uNose, uPads, uSeedOff;
uniform float uPattern, uContrast, uPScale, uTortie, uTortieScale, uOrangeAll, uWhite, uLayout, uPoint, uPointStr, uMouth, uHiss;
float c_h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float c_n3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(c_h31(i), c_h31(i + vec3(1,0,0)), f.x), mix(c_h31(i + vec3(0,1,0)), c_h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(c_h31(i + vec3(0,0,1)), c_h31(i + vec3(1,0,1)), f.x), mix(c_h31(i + vec3(0,1,1)), c_h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float c_fbm(vec3 p) { return 0.55 * c_n3(p) + 0.3 * c_n3(p * 2.03 + 7.1) + 0.15 * c_n3(p * 4.1 + 3.3); }
float c_vor(vec3 p) { // F1 cellular distance
  vec3 i = floor(p), f = fract(p); float d = 9.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(x, y, z), o = vec3(c_h31(i + g), c_h31(i + g + 17.0), c_h31(i + g + 43.0));
    d = min(d, length(g + o * 0.8 - f));
  }
  return d;
}
float c_band(float ph, float width) { float s = 0.5 + 0.5 * sin(ph); return smoothstep(1.0 - width - 0.12, 1.0 - width + 0.12, s); }

// tabby darkness 0..1
float c_tabby(vec3 p, vec4 sf, float kind, float aa) {
  float part = sf.x, ps = uPScale, nz = c_fbm(p * 22.0 + uSeedOff) - 0.5, st = 0.0;
  float K = 6.2831 / (0.05 * ps);
  if (part < 0.5) { // trunk
    float dorsal = smoothstep(0.82, 0.97, sf.z) * step(-0.2, p.z);
    if (kind < 1.5 || kind > 2.5 && kind < 3.5) {          // mackerel or spotted
      st = c_band((p.z + (0.25 - p.y) * 0.45) * K + nz * 3.0, 0.42) * smoothstep(-0.75, -0.1, sf.z);
      if (kind > 2.5) st *= smoothstep(0.42, 0.25, c_vor(p * 55.0 / ps + uSeedOff)) * 1.2;
    } else if (kind < 2.5) {                                // classic: bullseye on the flank, butterfly on the shoulders
      float r = length(vec2(p.z + 0.08, (p.y - 0.225) * 1.4));
      st = c_band(r * K * 0.85 + nz * 2.0, 0.5) * smoothstep(-0.7, 0.0, sf.z);
      st = max(st, c_band(p.x * 120.0 + nz * 2.0, 0.55) * smoothstep(0.55, 0.85, sf.z));
    } else {                                                // ticked: barely any body marks
      st = 0.15 * c_band(p.z * K + nz * 3.0, 0.4) * smoothstep(0.4, 0.9, sf.z);
    }
    st = max(st, dorsal * (kind > 3.5 ? 0.3 : 1.0));
    st *= 1.0 - smoothstep(0.0, -0.6, sf.z) * 0.85;         // belly is pale
  } else if (part < 2.5) {                                  // legs: bars
    st = c_band(p.y * K * 1.25 + nz * 1.5, 0.45) * smoothstep(0.95, 0.15, sf.y) * (kind > 3.5 ? 0.45 : 1.0);
  } else if (part < 3.5) {                                  // tail rings and a dark tip
    st = max(c_band(p.z * K * 0.95 + nz * 1.2, 0.5), smoothstep(0.85, 0.95, sf.y));
  } else if (part < 4.5) {                                  // head: forehead "M", cheek lines
    float fore = c_band(p.x * 540.0 / ps + nz * 2.0, 0.45) * smoothstep(0.03, 0.012, abs(p.x)) * smoothstep(0.322, 0.335, p.y) * step(p.z, 0.262);
    float cheek = c_band((p.y - 0.305 + abs(p.x) * 0.25) * 520.0 / ps + nz * 2.0, 0.5) * smoothstep(0.03, 0.045, abs(p.x)) * step(0.22, p.z);
    float crown = c_band(p.x * 300.0 / ps + nz, 0.5) * smoothstep(0.33, 0.345, p.y) * step(p.z, 0.235);
    st = max(max(fore, cheek), crown) * smoothstep(0.0, 0.3, sf.z + 0.3);
  } else { st = 0.25; }
  return clamp(st, 0.0, 1.0) * (1.0 - aa);
}

// 0 = white first ... 1 = white last
float c_whiteRank(vec3 p, vec4 sf, float lay) {
  float part = sf.x, r;
  if (part > 0.5 && part < 2.5) r = 1.0 - sf.y * 0.95;                                   // legs: paws first
  else if (part < 0.5) r = 0.5 + 0.5 * sf.z - (p.z > 0.05 ? 0.15 : 0.0);                // belly, then chest, then back
  else if (part < 3.5) r = 0.98;                                                         // tail last
  else if (part < 4.5) {                                                                 // head: chin, muzzle, blaze
    float blaze = abs(p.x) * 14.0 + (0.335 - p.y) * -2.0;
    r = p.y < 0.3 ? 0.22 : (p.z > 0.27 ? 0.4 + abs(p.x) * 10.0 : 0.85 - (p.z - 0.2) * 2.0 + blaze * 0.2);
  } else r = 0.99;                                                                       // ears
  if (lay > 0.5 && lay < 1.5) {                       // locket: a single throat/chest spot
    return (part < 0.5 && p.z > 0.06 && sf.z < -0.5) ? 0.0 : 1.0;
  }
  if (lay > 1.5 && lay < 2.5) {                       // mitted: paws, chin, belly line only
    if (part > 0.5 && part < 2.5) return sf.y > 0.72 ? 0.0 : 1.0;
    if (part < 0.5) return sf.z < -0.75 ? 0.05 : 1.0;
    if (part > 3.5 && part < 4.5) return p.y < 0.298 ? 0.0 : 1.0;
    return 1.0;
  }
  if (lay > 4.5) {                                    // van: colour only on the crown and tail
    if (part > 2.5 && part < 3.5) return 1.0;
    if (part > 4.5 || (part > 3.5 && p.y > 0.33 && p.z < 0.25)) return 1.0;
    return 0.0;
  }
  return r;
}

// extremities for colourpoint (face mask, ears, feet, tail)
float c_extremity(vec3 p, vec4 sf) {
  float part = sf.x;
  if (part > 4.5) return 1.0;
  if (part > 2.5 && part < 3.5) return smoothstep(0.0, 0.5, sf.y);
  if (part > 0.5 && part < 2.5) return smoothstep(0.35, 0.95, sf.y);
  if (part > 3.5) return smoothstep(0.06, 0.02, length((p - vec3(0.0, 0.305, 0.29)) * vec3(1.0, 1.2, 1.0)));
  return 0.0;
}

// The coat colour at a bind-space point; white is returned in w (0..1) for roughness and fur tweaks.
vec4 coatColor(vec3 p, vec4 sf, vec3 bn, float aa) {
  float part = sf.x;
  float speck = c_n3(p * 900.0 + uSeedOff);
  vec3 agouti = mix(uBand, uBase, 0.35 + 0.4 * speck);           // ticked hairs between stripes
  float tab = c_tabby(p, sf, uPattern < 0.5 ? 1.0 : uPattern, aa);
  vec3 eu = uPattern < 0.5 ? uBase * (0.9 + 0.2 * speck) : mix(agouti, uBase, tab * uContrast);
  // Orange ground and stripes. Mixing is in linear light, where even a little cream washes ginger out to peach,
  // so the ground keeps the descriptor's orange and the stripes go to the darker base red (orange-all cats) or a
  // deeper orange (tortie patches), enough for tabby stripes to read at 3 m (ART.md).
  vec3 orL = mix(uOrange, vec3(0.95, 0.82, 0.62), 0.1);
  vec3 orS = uOrangeAll > 0.5 ? uBase : uOrange * 0.6;
  vec3 orC = mix(orL, orS, c_tabby(p, sf, uPattern < 0.5 || uPattern > 3.5 ? 1.0 : uPattern, aa) * 0.85);
  float om = uOrangeAll;
  if (uTortie > 0.5) {
    float sc = 13.0 / uTortieScale * (uWhite > 0.4 ? 0.6 : 1.0);
    om = smoothstep(0.47, 0.53, c_fbm(p * sc + uSeedOff * 1.3) + (c_n3(p * 70.0 + uSeedOff) - 0.5) * (uWhite > 0.4 ? 0.05 : 0.25));
  }
  vec3 col = mix(eu, orC, om);
  if (uPoint > 0.5) {
    float e = c_extremity(p, sf);
    float body = uPoint < 1.5 ? 0.88 : (uPoint < 2.5 ? 0.35 : 0.6);
    vec3 pale = uHasPointBody > 0.5 ? uPointBody : mix(vec3(0.92, 0.86, 0.76), uBase, 0.08);
    col = mix(col, pale, body * uPointStr * (1.0 - e) + 0.15 * (1.0 - e));
  }
  if (part < 0.5 || part > 3.5) col = mix(col, uUnder, smoothstep(-0.3, -0.95, sf.z) * 0.45); // paler underside
  float w = 0.0;
  if (uWhite > 0.001 && uLayout > 0.5) {
    float rk = c_whiteRank(p, sf, uLayout) + (c_fbm(p * 18.0 + uSeedOff * 0.7) - 0.5) * 0.16;
    w = smoothstep(rk - 0.03, rk + 0.03, uWhite * 1.1);
    if (uLayout > 3.5 && uLayout < 4.5) w *= smoothstep(0.42, 0.5, c_fbm(p * 9.0 + uSeedOff.yzx)); // harlequin patches
  }
  col = mix(col, vec3(0.86, 0.84, 0.8), w);
  // facial details
  if (part > 3.5 && part < 4.5) {
    float nose = smoothstep(0.004, 0.0015, max(abs(p.x) - (p.y - 0.288) * 0.9, 0.0)) * step(0.286, p.z) * step(0.289, p.y) * step(p.y, 0.302);
    col = mix(col, uNose, nose);
    vec2 m = vec2(p.x / 0.013, (p.y - 0.2845) / 0.0055);
    float mouthLine = smoothstep(0.0012, 0.0004, abs(p.y - 0.2885 + abs(p.x) * 0.25)) * step(abs(p.x), 0.011) * step(0.284, p.z);
    float open = step(length(m), uMouth) * step(0.276, p.z);
    vec3 mouthCol = vec3(0.32, 0.08, 0.08);
    float fang = uHiss * step(open, 1.5) * smoothstep(0.0015, 0.0005, abs(abs(p.x) - 0.006)) * step(0.287, p.y) * step(p.y, 0.29) * open;
    col = mix(col, vec3(0.06, 0.04, 0.04), mouthLine * 0.7);
    col = mix(col, mix(mouthCol, vec3(0.9, 0.88, 0.82), fang), open);
  }
  if (part > 4.5) col = mix(col, vec3(0.78, 0.56, 0.54), smoothstep(0.1, 0.6, bn.z) * 0.6);    // inner ear
  if (part > 0.5 && part < 2.5 && bn.y < -0.6 && sf.y > 0.9) col = uPads;                          // pads
  return vec4(col, w);
}
`;
