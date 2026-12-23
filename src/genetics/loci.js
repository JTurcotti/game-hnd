// src/genetics/loci.js -- OWNER D5. Loci, dominance, allele frequencies and pigment colours (docs/SPEC-data.md "Genetics").

/** Autosomal loci in genome order. O (X-linked) is handled separately. */
export const AUTOSOMAL = ['B', 'D', 'A', 'T', 'S', 'C', 'L'];

/** Allele dominance order, most dominant first (C is special: cb/cs are co-dominant with each other). */
export const DOMINANCE = {
  B: ['B', 'b', 'bl'],
  D: ['D', 'd'],
  A: ['A', 'a'],
  T: ['Ta', 'Sp', 'Mc', 'mc'],
  S: ['S', 's'],
  C: ['C', 'cb', 'cs'],
  L: ['L', 'l'],
};

/**
 * Base allele frequencies for randomGenome (SPEC-data). Each entry lists the non-default alleles; the first
 * allele of DOMINANCE takes the remainder (except T, where 'Mc' takes it). O is the frequency of X^O.
 */
export const FREQ = {
  O: 0.25,
  B: { b: 0.1, bl: 0.03 },
  D: { d: 0.2 },
  A: { a: 0.45 },
  T: { Ta: 0.05, Sp: 0.1, mc: 0.4 },
  S: { S: 0.3 },
  C: { cs: 0.06, cb: 0.04 },
  L: { l: 0.2 },
};
const DEFAULT_ALLELE = { B: 'B', D: 'D', A: 'A', T: 'Mc', S: 's', C: 'C', L: 'L' };

/** Draw one allele at a locus from frequency table f (defaults to FREQ). */
export function drawAllele(rng, locus, f = FREQ) {
  if (locus === 'O') return rng.chance(f.O) ? 'O' : 'o';
  let u = rng.next();
  for (const [allele, p] of Object.entries(f[locus])) { if (u < p) return allele; u -= p; }
  return DEFAULT_ALLELE[locus];
}

/** The expressed (most dominant) allele of a pair. */
export function dominant(locus, pair) {
  const order = DOMINANCE[locus];
  let best = pair[0];
  for (const a of pair) if (order.indexOf(a) < order.indexOf(best)) best = a;
  return best;
}

/** Pigment colours (SPEC-data hex list). */
export const PIGMENT = {
  black: '#1e1a19', chocolate: '#4a2e22', cinnamon: '#7a4a2c',
  blue: '#6d7178', lilac: '#a49a9a', fawn: '#b59c86',
  redLow: '#d98a3a', redHigh: '#c46a2a', cream: '#e3c08e',
};
/** Eumelanin name by B allele and dilution. */
export const EUMELANIN = {
  B: ['black', 'blue'], b: ['chocolate', 'lilac'], bl: ['cinnamon', 'fawn'],
};
/** Tortoiseshell names by eumelanin colour. */
export const TORTIE_NAME = {
  black: 'tortoiseshell', blue: 'blue-cream', chocolate: 'chocolate tortie', lilac: 'lilac-cream',
  cinnamon: 'cinnamon tortie', fawn: 'fawn-cream',
};
/** Tabby (agouti) names by eumelanin colour: a black-based tabby is "brown". */
export const TABBY_COLOUR = {
  black: 'brown', blue: 'blue', chocolate: 'chocolate', lilac: 'lilac', cinnamon: 'cinnamon', fawn: 'fawn',
};
/** Pointed names (siamese colour names) by eumelanin colour. */
export const POINT_NAME = {
  black: 'seal', blue: 'blue', chocolate: 'chocolate', lilac: 'lilac', cinnamon: 'cinnamon', fawn: 'fawn',
};
/** Burmese/sepia names by eumelanin colour. */
export const SEPIA_NAME = {
  black: 'sable', blue: 'blue', chocolate: 'champagne', lilac: 'platinum', cinnamon: 'cinnamon', fawn: 'fawn',
};
/** Nose leather and pads by eumelanin colour (solid coats); tabbies get a brick-red nose rim. */
export const LEATHER = {
  black: ['#2b2424', '#241e1e'], blue: ['#5f636b', '#5a5d66'], chocolate: ['#6a4a3e', '#5a3c32'],
  lilac: ['#b08a8a', '#a88484'], cinnamon: ['#a0644c', '#8f5a46'], fawn: ['#c4968a', '#bb8e84'],
  red: ['#d08a7a', '#c98a7a'], cream: ['#e0a898', '#dba496'], pink: ['#e3a6a2', '#e0a4a4'],
  tabby: ['#b86a5a', null],
};
/** Eye colours: copper, gold, green (by poly.eye), plus point blue, tonkinese aqua and odd-eye blue. */
export const EYES = { copper: '#b8662a', gold: '#c9a02e', hazel: '#a8a040', green: '#6f9a3a', blue: '#5a8fd0', aqua: '#5aa8a0' };

// --- small colour helpers (hex <-> rgb) ---
export function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export function rgbToHex([r, g, b]) {
  const c = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}
/** Linear blend of two hex colours, t in 0..1. */
export function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(A.map((v, i) => v + (B[i] - v) * t));
}
export const clamp01 = v => Math.max(0, Math.min(1, v));
