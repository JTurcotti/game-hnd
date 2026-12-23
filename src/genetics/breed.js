// src/genetics/breed.js -- OWNER D5. Random genomes, presets, traits and meiosis (docs/SPEC-data.md "Genetics").
import { AUTOSOMAL, FREQ, drawAllele, clamp01 } from './loci.js';

export const TRAIT_KEYS = ['boldness', 'sociability', 'playfulness', 'irritability'];
export const POLY_KEYS = ['white', 'rufous', 'patch', 'eye'];
export const PRESETS = ['tabby', 'tuxedo', 'calico', 'tortie', 'ginger', 'grey', 'black', 'colourpoint', 'white', 'blueTabby'];
const FEMALE_ONLY = new Set(['calico', 'tortie']);

/** Merge an optional per-region frequency override into FREQ. */
function freqFor(opts) {
  if (!opts || !opts.freq) return FREQ;
  const f = { ...FREQ };
  for (const [k, v] of Object.entries(opts.freq)) f[k] = typeof v === 'number' ? v : { ...FREQ[k], ...v };
  return f;
}

/** A random genome at Hardy-Weinberg frequencies. opts: {region?, freq?} (region is reserved; freq overrides). */
export function randomGenome(rng, sex, opts = {}) {
  const f = freqFor(opts);
  const g = { sex, O: sex === 'F' ? [drawAllele(rng, 'O', f), drawAllele(rng, 'O', f)] : [drawAllele(rng, 'O', f)] };
  for (const L of AUTOSOMAL) g[L] = [drawAllele(rng, L, f), drawAllele(rng, L, f)];
  g.poly = { white: rng.next(), rufous: rng.next(), patch: rng.next(), eye: rng.next() };
  return g;
}

/** Default sex for a preset (female-only coats are female). */
export function presetSex(preset) { return FEMALE_ONLY.has(preset) ? 'F' : 'M'; }

/**
 * A genome showing the named preset coat. The key loci are fixed; hidden loci and poly modifiers vary with rng.
 * A male asked for a female-only coat (tortie, calico) becomes a rare XXY male: two X alleles, sterile.
 */
export function genomeFor(preset, sex, rng) {
  sex = sex ?? presetSex(preset);
  const g = randomGenome(rng, sex);
  const nonOrange = () => (sex === 'F' ? ['o', 'o'] : ['o']);
  const set = o => Object.assign(g, o);
  // Neutral defaults for every preset: dense, black-based, full colour, short, no white, not orange.
  set({ O: nonOrange(), B: ['B', 'B'], D: ['D', rng.chance(0.3) ? 'd' : 'D'], C: ['C', 'C'], S: ['s', 's'] });
  g.L = rng.chance(0.12) ? ['l', 'l'] : ['L', rng.chance(0.3) ? 'l' : 'L'];
  switch (preset) {
    case 'tabby': set({ A: ['A', 'A'], T: ['Mc', rng.chance(0.4) ? 'mc' : 'Mc'] }); break;
    case 'tuxedo': set({ A: ['a', 'a'], S: ['S', 's'] }); g.poly.white = 0.7 + 0.25 * rng.next(); break;
    case 'calico': set({ O: ['O', 'o'], A: ['a', 'a'], S: ['S', 's'] }); g.poly.white = 0.85 + 0.15 * rng.next(); break;
    case 'tortie': set({ O: ['O', 'o'], A: ['a', 'a'] }); break;
    case 'ginger': set({ O: sex === 'F' ? ['O', 'O'] : ['O'], A: ['A', rng.chance(0.5) ? 'a' : 'A'], T: ['Mc', 'Mc'] }); break;
    case 'grey': set({ D: ['d', 'd'], A: ['a', 'a'] }); break;
    case 'black': set({ A: ['a', 'a'] }); break;
    case 'colourpoint': set({ A: ['a', 'a'], C: ['cs', 'cs'] }); break;
    case 'white': set({ S: ['S', 'S'] }); g.poly.white = 1; break;
    case 'blueTabby': set({ D: ['d', 'd'], A: ['A', 'A'], T: ['Mc', 'Mc'] }); break;
    default: break;                                   // unknown preset: a plain random genome
  }
  if (sex === 'M' && g.O.length === 2) g.xxy = true;
  return g;
}

const clampT = v => clamp01(v);
/** Random temperament, centred on 0.5 with real spread. */
export function randomTraits(rng) {
  const t = {};
  for (const k of TRAIT_KEYS) t[k] = +clampT(0.5 + 0.22 * rng.normal()).toFixed(3);
  return t;
}

/** One gamete allele from a pair, uniformly. */
const gamete = (rng, pair) => pair[rng.next() < 0.5 ? 0 : 1];

/**
 * Meiosis: one kitten genome from two parent genomes. Autosomal loci take one allele from each parent uniformly.
 * X-linked O: a daughter gets the father's X and one of the mother's; a son gets one of the mother's (and the
 * father's Y). With probability opts.xxyRate (default 0) a son is XXY (mother's X + father's X), as rare
 * nondisjunction does in real cats; such males are sterile.
 */
export function kittenGenome(mg, fg, sex, rng, opts = {}) {
  const g = { sex };
  const mx = gamete(rng, mg.O);
  if (sex === 'F') g.O = [mx, fg.O[0]];
  else if (opts.xxyRate && rng.next() < opts.xxyRate) { g.O = [mx, fg.O[0]]; g.xxy = true; }
  else g.O = [mx];
  for (const L of AUTOSOMAL) g[L] = [gamete(rng, mg[L]), gamete(rng, fg[L])];
  g.poly = {};
  for (const k of POLY_KEYS) g.poly[k] = +clamp01((mg.poly[k] + fg.poly[k]) / 2 + 0.12 * rng.normal()).toFixed(4);
  return g;
}

/** Inherited traits: parents' mean plus N(0, 0.15), clamped. */
export function kittenTraits(mt, ft, rng) {
  const t = {};
  for (const k of TRAIT_KEYS) t[k] = +clamp01(((mt?.[k] ?? 0.5) + (ft?.[k] ?? 0.5)) / 2 + 0.15 * rng.normal()).toFixed(3);
  return t;
}

/** Litter size 1-4, weighted to 2-3 like real litters of young queens. */
export function litterSize(rng) { const u = rng.next(); return u < 0.15 ? 1 : u < 0.5 ? 2 : u < 0.85 ? 3 : 4; }

/**
 * breed(mother, father, rng, opts) -> [{sex, genome, traits}]. mother/father are cat records ({genome, traits})
 * or bare genomes. opts: {litter?, xxyRate?}.
 */
export function breed(mother, father, rng, opts = {}) {
  const mg = mother.genome ?? mother, fg = father.genome ?? father;
  const n = opts.litter ?? litterSize(rng);
  const out = [];
  for (let i = 0; i < n; i++) {
    const sex = rng.next() < 0.5 ? 'F' : 'M';
    out.push({ sex, genome: kittenGenome(mg, fg, sex, rng, opts), traits: kittenTraits(mother.traits, father.traits, rng) });
  }
  return out;
}
