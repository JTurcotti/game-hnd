// src/story/text.js -- OWNER D7. Templated story text: every sentence is assembled from world state (cat, colony,
// hamlet and landmark names, compass bearings, distances, the terrain between places). No AI-written prose.

const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** Compass word for the bearing from a to b. +z is south on the map (heading 0 faces +z); -z is north. */
export function compass(a, b) {
  const ang = Math.atan2(b.x - a.x, -(b.z - a.z));            // 0 = north (-z), clockwise
  const i = Math.round(((ang / (Math.PI * 2)) * 8 + 8)) % 8;
  return DIRS[i];
}

/** Rounded, cat-scale distance words. */
export function distWords(d) {
  if (d < 60) return 'a short way';
  if (d < 140) return `about ${Math.round(d / 10) * 10} metres`;
  return `a long way, some ${Math.round(d / 10) * 10} metres,`;
}

const BIOME_WORD = { meadow: 'the meadow grass', woodland: 'the woods', rocky: 'the rocky uplands', wetland: 'the wet reeds' };

/**
 * Describe the ground between two points from world state: biomes crossed, the height gained or lost, and water.
 * Returns {phrase, biomes, climb, wet} where phrase reads like "across the meadow grass and up into the woods".
 */
export function terrainBetween(world, a, b, samples = 12) {
  const seen = []; let wet = false, y0 = null, maxRise = 0, minFall = 0;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    let biome = 'meadow';
    try { biome = world.biomeAt(x, z)?.biome ?? 'meadow'; } catch { /* stub-safe */ }
    if (seen[seen.length - 1] !== biome) seen.push(biome);
    try { if (world.waterAt && world.waterAt(x, z)) wet = true; } catch { /* stub-safe */ }
    let y = 0; try { y = world.heightAt(x, z); } catch { y = 0; }
    if (y0 === null) y0 = y;
    maxRise = Math.max(maxRise, y - y0); minFall = Math.min(minFall, y - y0);
  }
  const uniq = [...new Set(seen)].slice(0, 3);
  const parts = uniq.map((bm, i) => (i === 0 ? 'across ' : 'into ') + (BIOME_WORD[bm] || 'the open ground'));
  let phrase = parts.join(', then ');
  if (maxRise > 12) phrase += ' and up a long slope';
  else if (minFall < -12) phrase += ' and down into low ground';
  if (wet) phrase += ', past running water';
  return { phrase, biomes: uniq, climb: maxRise, wet };
}

const LM_ADJ = {
  meadow: ['Sunlit', 'Clover', 'Lark', 'Thistle', 'Buttercup', 'Long-grass'],
  woodland: ['Mossy', 'Owl', 'Fern', 'Hazel', 'Shadow', 'Acorn'],
  rocky: ['Split', 'Grey', 'Lichen', 'Windy', 'Flint', 'High'],
  wetland: ['Reed', 'Heron', 'Misty', 'Willow', 'Frog', 'Sedge'],
};
const LM_NOUN = {
  log: ['Log', 'Fallen Trunk'], boulder: ['Stone', 'Boulder'], stump: ['Stump', 'Old Stump'],
  oak: ['Oak', 'Great Oak'], rocks: ['Rocks', 'Tor'], pond: ['Pond', 'Pool'], napSpot: ['Bank', 'Sun-patch'],
  hollow: ['Hollow', 'Dell'], rise: ['Knoll', 'Rise'], reeds: ['Reed-bed', 'Shallows'],
};

/** A landmark name from its kind and the biome it sits in, e.g. "the Mossy Log". Seeded by rng. */
export function landmarkName(rng, kind, biome) {
  const adj = rng.pick(LM_ADJ[biome] || LM_ADJ.meadow);
  const noun = rng.pick(LM_NOUN[kind] || LM_NOUN.hollow);
  return `the ${adj} ${noun}`;
}

/** Preposition that fits a landmark kind: 'huddled in' a hollow, 'pressed against' a log. */
export function lmAt(kind) {
  if (['hollow', 'reeds', 'pond'].includes(kind)) return 'huddled in';
  if (['rise', 'napSpot', 'rocks'].includes(kind)) return 'crouched on';
  return 'pressed against';
}

const pick = (rng, arr) => arr[Math.floor(rng.next() * arr.length)];
const fill = (t, v) => t.replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? `{${k}}`));
const pro = sex => (sex === 'M' ? { he: 'he', his: 'his', him: 'him' } : { he: 'she', his: 'her', him: 'her' });

/** Stage list for a Lost kitten arc. v: {kitten, mother, msex, ksex, colony, home, landmark, dir, dist, terrain} */
export function lostKittenStages(rng, v) {
  const p = pro(v.msex), k = pro(v.ksex);
  const w = { ...v, she: p.he, her: p.his, kshe: k.he, kher: k.his, khim: k.him };
  const T = {
    hear: [
      'A thin mewing carries from {landmark}, {dist} {dir} of {home}. {kitten} of the {colony} has strayed {terrain}.',
      '{mother} of the {colony} keeps calling for {kitten}. Faint mews answer from {landmark}, {dir} of {home}.',
      'Somewhere {dir} of {home}, {terrain}, a kitten is crying. {mother} cannot find {kitten}.',
    ],
    find: ['Find {kitten} near {landmark}.', 'Follow the mewing to {landmark} and find {kitten}.'],
    calm: [
      '{kitten} is frightened, fur on end. Sit quietly and slow blink until {kshe} trusts you.',
      '{kitten} backs away, ears flat. Be still and gentle: sit, and slow blink.',
    ],
    lead: ['Lead {kitten} home to {mother}, back {terrainBack}.', '{kitten} will follow you now. Bring {khim} home to {mother}.'],
    home: ['Bring {kitten} within reach of {mother}.', 'Walk {kitten} the last stretch to {mother}.'],
  };
  w.terrainBack = v.terrainBack || 'the way you came';
  return ['hear', 'find', 'calm', 'lead', 'home'].map(id => ({ id, text: fill(pick(rng, T[id]), w) }));
}

/** Stage list for a Wary colony arc. v: {colony, hamlet, keystone, ksex, members:[names]} */
export function waryColonyStages(rng, v) {
  const p = pro(v.ksex);
  const w = { ...v, she: p.he, her: p.his, him: p.him };
  const T = {
    notice: [
      'The {colony} keep to {hamlet} and trust no newcomer. Walk in among them and let them see you.',
      'Every cat at {hamlet} watches strangers. Go to {hamlet} and be seen by the {colony}.',
    ],
    keystone: [
      'One cat the others glance at before they move. Find the {colony}\'s keystone and greet {him} with a sniff or a slow blink.',
      'The {colony} follow one cat\'s lead. Find who it is and greet {him} gently.',
    ],
    earn: ['Earn {keystone}\'s trust: the right gesture in the right mood.', 'Win over {keystone}. Watch {her} ears and tail before you act.'],
    vouch: ['Walk with {keystone} to two of the {colony} and introduce them, so {she} can vouch for you.',
      'Let {keystone} vouch for you: lead {him} to two colony mates and introduce them.'],
    accepted: ['The {colony} accept you.', 'You are welcome at {hamlet} now.'],
  };
  return ['notice', 'keystone', 'earn', 'vouch', 'accepted'].map(id => ({ id, text: fill(pick(rng, T[id]), w) }));
}

/** Journal and toast lines. kind selects a template set; v carries the names. */
export function line(rng, kind, v) {
  const T = {
    lkOffer: ['{mother} of the {colony} is restless, pacing and calling for {kitten}.'],
    lkAsk: ['{mother} comes straight to you and yowls: {kitten} is missing.'],
    lkStart: ['You hear it: a kitten mewing near {landmark}, {dir} of {home}.'],
    lkFind: ['You find {kitten} {lmAt} {landmark}, trembling.', 'There is {kitten}, {lmAt} {landmark}, mewing at nothing.'],
    lkCalm: ['{kitten} stops shaking and sniffs your nose.'],
    lkLead: ['{kitten} trots after you, tail up.'],
    lkHome: ['{kitten} tumbles into {mother}\'s side. {mother} purrs and washes {kitten}\'s ears. The {colony} saw it all.'],
    lkFail: ['{mother} found {kitten} alone and carried {kitten} home by the scruff. The {colony} remember who walked away.'],
    wcOffer: ['The {colony} at {hamlet} keep strangers at a distance.'],
    wcNotice: ['At {hamlet} the {colony} go still and watch you, ears turned back.'],
    wcKeystone: ['{keystone} is the keystone of the {colony}: the others watch {keystone} before they move.'],
    wcEarn: ['{keystone} blinks back at you, slow and long. {keystone} trusts you.'],
    wcVouch: ['{keystone} touches noses with {member}, and {member} lets you come close.'],
    wcAccepted: ['The {colony} accept you. {hamlet} is open to you now.'],
    standing: ['Your standing with the {colony} is now {level}.'],
  };
  return fill(pick(rng, T[kind] || ['']), v);
}
