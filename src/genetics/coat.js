// src/genetics/coat.js -- OWNER D5. Genome -> phenotype -> CoatDescriptor, and the plain-English explanation.
// Pure and deterministic: depends only on the genome (never on a cat id or any RNG).
import {
  dominant, PIGMENT, EUMELANIN, TORTIE_NAME, TABBY_COLOUR, POINT_NAME, SEPIA_NAME, LEATHER, EYES, mix, clamp01,
} from './loci.js';

const frac = x => x - Math.floor(x);
const TABBY = { Ta: 'ticked', Sp: 'spotted', Mc: 'mackerel', mc: 'classic' };
const ALLELE_NAME = {
  B: 'black', b: 'chocolate', bl: 'cinnamon', D: 'dense', d: 'dilute', A: 'agouti', a: 'non-agouti',
  Ta: 'ticked', Sp: 'spotted', Mc: 'mackerel', mc: 'classic', S: 'white spotting', s: 'no white',
  C: 'full colour', cb: 'burmese', cs: 'siamese', L: 'short fur', l: 'long fur',
};

/** White fraction from the S class and poly.white (SPEC-data). */
export function whiteOf(g) {
  const n = g.S.filter(a => a === 'S').length, w = clamp01(g.poly.white);
  return n === 0 ? 0 : n === 1 ? 0.1 + 0.4 * w : 0.5 + 0.45 * w;
}
function layoutOf(n, white) {
  if (n === 0) return 'none';
  if (n === 1) return white < 0.2 ? 'locket' : white < 0.34 ? 'mitted' : 'bicolor';
  return white < 0.72 ? 'bicolor' : white < 0.85 ? 'harlequin' : 'van';
}

/** Decode the genome into named phenotype facts (shared by coatOf and explain). */
export function phenotype(g) {
  const nO = g.O.filter(a => a === 'O').length;
  const orange = nO === g.O.length ? 'full' : nO > 0 ? 'tortie' : 'none';
  const dilute = g.D[0] === 'd' && g.D[1] === 'd';
  const bAllele = dominant('B', g.B);
  const eu = EUMELANIN[bAllele][dilute ? 1 : 0];
  const agouti = dominant('A', g.A) === 'A';
  const tabby = TABBY[dominant('T', g.T)];
  const nS = g.S.filter(a => a === 'S').length;
  const white = whiteOf(g);
  const layout = layoutOf(nS, white);
  const c = [...g.C].sort().join('/');          // 'C/..', 'cb/cb', 'cb/cs', 'cs/cs'
  const point = g.C.includes('C') ? 'none' : c === 'cs/cs' ? 'siamese' : c === 'cb/cb' ? 'burmese' : 'tonkinese';
  const long = g.L[0] === 'l' && g.L[1] === 'l';
  return { orange, dilute, eu, agouti, tabby, nS, white, layout, point, long, xxy: g.sex === 'M' && g.O.length === 2 };
}

/** Colour word for the coat (without white, fur length or the "calico" rule applied for white). */
function colourWords(p) {
  const orangeName = p.dilute ? 'cream' : (p.point === 'none' ? 'ginger' : 'red');
  const tabbyWords = `${p.tabby} tabby`;
  if (p.point !== 'none') {
    const table = p.point === 'burmese' ? SEPIA_NAME : POINT_NAME;
    let name = p.orange === 'full' ? orangeName : table[p.eu];
    if (p.orange === 'tortie') name += ' tortie';
    if (p.agouti && p.orange !== 'full') name += ' lynx';
    if (p.point === 'siamese') return `${name} point`;
    if (p.point === 'burmese') return `${name} burmese`;
    return `${p.eu === 'black' && p.orange === 'none' ? 'natural' : name} mink tonkinese`;
  }
  if (p.orange === 'full') return `${orangeName} ${tabbyWords}`;
  if (p.orange === 'tortie') {
    if (p.white >= 0.4) {
      const cal = p.eu === 'black' ? 'calico' : p.eu === 'blue' ? 'dilute calico' : `${p.eu} calico`;
      return p.agouti ? `${cal} tabby` : cal;
    }
    return p.agouti ? `${TORTIE_NAME[p.eu]} tabby` : TORTIE_NAME[p.eu];
  }
  if (p.agouti) return `${TABBY_COLOUR[p.eu]} ${tabbyWords}`;
  return p.eu;
}

/** Plain-English coat label, e.g. "long-haired blue classic tabby with white mittens". */
export function labelOf(p) {
  const prefix = p.long ? 'long-haired ' : '';
  if (p.white >= 0.93) return `${prefix}white`;
  const col = colourWords(p);
  const calico = p.orange === 'tortie' && p.white >= 0.4 && p.point === 'none';
  let s;
  switch (p.layout) {
    case 'none': s = col; break;
    case 'locket': s = `${col} with a white locket`; break;
    case 'mitted': s = `${col} with white mittens`; break;
    case 'bicolor':
      if (calico) s = col;
      else if (p.eu === 'black' && !p.agouti && p.orange === 'none' && p.point === 'none') s = 'black-and-white tuxedo';
      else s = `${col} and white`;
      break;
    case 'harlequin': s = calico ? `${col} harlequin` : `${col} and white harlequin`; break;
    case 'van': s = `${col} van`; break;
  }
  return prefix + s;
}

/** CoatDescriptor (types.js) from a genome. Extra fields: orangeAll, oddEye, pointBody, phenotype. */
export function coatOf(g) {
  const p = phenotype(g);
  const poly = g.poly, rufous = clamp01(poly.rufous), patch = clamp01(poly.patch);
  const euHex = PIGMENT[p.eu];
  const red = p.dilute ? mix(PIGMENT.cream, '#d4a670', rufous * 0.6) : mix(PIGMENT.redLow, PIGMENT.redHigh, rufous);

  // Eumelanin as shown: siamese "seal" and burmese "sable" are warmer, browner versions of black.
  let base = euHex;
  if (p.eu !== 'black') { /* only black shifts warmer under the C-locus alleles */ }
  else if (p.point === 'siamese') base = mix(euHex, '#4a3426', 0.4);
  else if (p.point === 'burmese') base = mix(euHex, '#6a4a32', 0.45);
  else if (p.point === 'tonkinese') base = mix(euHex, '#5a3e2c', 0.35);

  let agoutiBand, undercoat, patternContrast;
  if (p.orange === 'full') {
    // Orange coats always show tabby: base is the stripe colour, agoutiBand the paler ground.
    base = p.dilute ? mix(red, '#a87a4c', 0.45) : mix(red, '#7a3a14', 0.45);
    agoutiBand = mix(red, '#f2c88a', 0.35);
    undercoat = mix(red, '#f4e2c4', 0.55);
    patternContrast = (p.agouti ? 0.72 : 0.58) * (p.dilute ? 0.8 : 1);
  } else if (p.agouti) {
    const band = p.dilute ? '#d6c6b2' : mix('#c49a66', '#c8803e', rufous * 0.5);
    agoutiBand = mix(euHex, band, 0.72);
    undercoat = mix(agoutiBand, '#efe2c8', 0.5);
    patternContrast = (p.tabby === 'ticked' ? 0.38 : 0.8) * (p.dilute ? 0.8 : 1);
  } else {
    agoutiBand = mix(euHex, '#ffffff', 0.08);
    undercoat = mix(euHex, '#8a8078', 0.35);
    patternContrast = 0;
  }
  const pattern = p.agouti || p.orange === 'full' ? p.tabby : 'solid';
  const pointStrength = { none: 0, siamese: 0.9, tonkinese: 0.6, burmese: 0.3 }[p.point];
  let pointBody = null;
  if (p.point !== 'none') {
    const pt = p.orange === 'full' ? red : base;
    pointBody = mix(pt, '#f1e8d8', pointStrength * 0.92);
    undercoat = mix(pointBody, '#f6efe4', 0.5);
    patternContrast *= 1 - 0.5 * pointStrength;
  }

  // Tortie patches get larger with more white (calico rule).
  const tortieScale = Math.min(2.2, 0.7 + 0.8 * patch + (p.white >= 0.4 ? p.white * 1.2 : 0));
  const patternScale = 0.75 + 0.6 * frac(patch * 7.13 + 0.31);

  // Eyes.
  let eye;
  if (p.point === 'siamese') eye = EYES.blue;
  else if (p.point === 'tonkinese') eye = EYES.aqua;
  else if (p.point === 'burmese') eye = EYES.gold;
  else { const e = clamp01(poly.eye); eye = e < 0.3 ? EYES.copper : e < 0.55 ? EYES.gold : e < 0.75 ? EYES.hazel : EYES.green; }
  const oddEye = p.point === 'none' && p.white >= 0.8 && frac(patch * 97.31 + poly.eye * 13.7) < 0.05 ? EYES.blue : null;

  // Leather (nose, pads).
  let nose, pads;
  if (p.white >= 0.9) [nose, pads] = LEATHER.pink;
  else if (p.orange === 'full') [nose, pads] = p.dilute ? LEATHER.cream : LEATHER.red;
  else { [nose, pads] = LEATHER[p.eu]; if (p.agouti) nose = LEATHER.tabby[0]; }
  if (p.layout === 'bicolor' || p.layout === 'harlequin' || p.layout === 'van') pads = mix(pads, LEATHER.pink[1], 0.5);

  const furFrac = frac(patch * 3.7 + 0.11);
  return {
    label: labelOf(p),
    base, orange: red, agoutiBand, undercoat,
    pattern, patternContrast: +patternContrast.toFixed(3), patternScale: +patternScale.toFixed(3),
    orangeAll: p.orange === 'full',
    tortie: p.orange === 'tortie', tortieScale: +tortieScale.toFixed(3),
    white: +p.white.toFixed(3), whiteLayout: p.layout,
    point: p.point, pointStrength, pointBody,
    eye, oddEye, nose, pads,
    furLength: p.long ? 'long' : 'short',
    furLengthM: +(p.long ? 0.03 + 0.015 * furFrac : 0.01 + 0.004 * furFrac).toFixed(4),
    seed: (Math.floor(patch * 4294967295) ^ 0x5bd1e995) >>> 0,
    phenotype: { ...p },
  };
}

function carries(locus, pair) {
  const d = dominant(locus, pair);
  const hidden = pair.filter(a => a !== d);
  return hidden.length ? ` (carries ${ALLELE_NAME[hidden[0]]})` : '';
}

/** Plain-English, locus-by-locus explanation, e.g. "XO/Xo: tortoiseshell; d/d: dilute -> blue-cream; S/s: low white". */
export function explain(g) {
  const p = phenotype(g), parts = [];
  const x = g.O.map(a => 'X' + a).join('/') + (g.sex === 'M' ? '/Y' : '');
  parts.push(`${x}: ${p.orange === 'full' ? 'orange' : p.orange === 'tortie' ? 'tortoiseshell (X-inactivation patches)' : 'non-orange'}`
    + (p.xxy ? ', a rare XXY male (sterile)' : ''));
  parts.push(`${g.B.join('/')}: ${ALLELE_NAME[dominant('B', g.B)]}${carries('B', g.B)}`
    + (p.orange === 'full' ? ' (hidden under orange)' : ''));
  const final = p.orange === 'tortie' ? TORTIE_NAME[p.eu] : p.orange === 'full' ? (p.dilute ? 'cream' : 'red') : p.eu;
  parts.push(`${g.D.join('/')}: ${p.dilute ? `dilute -> ${final}` : 'dense' + carries('D', g.D)}`);
  parts.push(`${g.A.join('/')}: ${p.agouti ? 'agouti, tabby shows' : 'solid (non-agouti)'}${carries('A', g.A)}`
    + (!p.agouti && p.orange !== 'none' ? '; orange areas show tabby anyway' : ''));
  parts.push(`${g.T.join('/')}: ${p.tabby} tabby${!p.agouti && p.orange === 'none' ? ' (hidden by solid)' : ''}`);
  const sw = { 0: 'no white', 1: 'low white', 2: 'high white' }[p.nS];
  parts.push(`${g.S.join('/')}: ${sw}${p.layout !== 'none' ? ` (${p.layout}, ${Math.round(p.white * 100)}%)` : ''}`);
  const pt = { none: 'full colour', siamese: 'siamese points', burmese: 'burmese sepia', tonkinese: 'tonkinese mink' }[p.point];
  parts.push(`${g.C.join('/')}: ${pt}${p.point === 'none' ? carries('C', g.C) : ''}`);
  parts.push(`${g.L.join('/')}: ${p.long ? 'long fur' : 'short fur' + carries('L', g.L)}`);
  if (p.orange === 'tortie' && p.white >= 0.4 && p.point === 'none') parts.push('tortie with 40%+ white: calico');
  return parts.join('; ');
}
