// src/core/types.js -- OWNER D1. Shared constants and JSDoc data shapes (see docs/SPEC.md).
// Builders never edit this file; request changes in .hnd/<node>-spec-requests.md (D10 resolves).

export const SAVE_VERSION = 1;
export const DEFAULT_SEED = '4417';
export const PLAYER_ID = 'player';
export const NPC_COUNT = 12;

export const WORLD = Object.freeze({
  CHUNK_SIZE: 64,          // metres
  LOAD_RADIUS: 3,          // chunks around the player's chunk (7x7)
  UNLOAD_RADIUS: 4,        // unload beyond this
  PLAY_RADIUS: 900,        // colonies, hamlets and arcs live inside this radius of the origin
});

export const DAY_LENGTH_SEC = 360;   // one in-game day = 6 real minutes
export const START_HOUR = 9;

// Time-of-day phases by hour [start, end) (night wraps). docs/ART.md has lighting per phase.
export const PHASES = Object.freeze([
  ['night', 0, 5], ['dawn', 5, 7], ['noon', 7, 16.5], ['golden', 16.5, 18.5], ['dusk', 18.5, 20], ['night', 20, 24],
]);

export const BIOMES = Object.freeze(['meadow', 'woodland', 'rocky', 'wetland']);
export const WEATHER = Object.freeze(['clear', 'overcast', 'storm']);

// Lifecycle: age in in-game days -> stage. scale is body size relative to adult.
export const LIFE = Object.freeze({
  STAGES: [['kitten', 0, 2], ['juvenile', 2, 5], ['adult', 5, 60], ['elder', 60, Infinity]],
  GESTATION_DAYS: 1.5,
  LITTER_MIN: 1, LITTER_MAX: 4,
  KITTEN_SCALE: 0.42,      // scale at age 0, rises smoothly to 1.0 at age 5
});

export const TRUST = Object.freeze({ MIN: 0, MAX: 100, BEFRIEND: 60, START_DEFAULT: 20 });
export const RELATION = Object.freeze({ MIN: -100, MAX: 100, FRIEND: 40, RIVAL: -30 });

// Player social actions (ids are the contract between D6, D9 and __cat.act).
export const ACTIONS = Object.freeze([
  'sniff', 'slowBlink', 'headBump', 'groom', 'playPounce', 'meow', 'sit',
  'hiss', 'backOff', 'lead', 'stopLead', 'sharePrey', 'introduce',
]);

export const NPC_STATES = Object.freeze([
  'wander', 'nap', 'groom', 'watch', 'approach', 'flee', 'sit', 'follow', 'hunt', 'eat',
  'shelter', 'standoff', 'treed', 'climb', 'play', 'interact', 'nurse',
]);

export const HAPPENINGS = Object.freeze(['standoff', 'storm', 'treed']);
export const ARC_TYPES = Object.freeze(['lostKitten', 'waryColony']);
export const STANDING_LEVELS = Object.freeze([['hostile', -100], ['wary', -20], ['neutral', 10], ['friendly', 40], ['trusted', 70]]);

// Render budget for a full frame (all passes, shadows included) at shot S1; enforced by D11.
export const BUDGET = Object.freeze({ DRAW_CALLS: 450, TRIANGLES: 2_500_000, PROGRAMS: 60, TEXTURES_MB: 256 });

/** Default coat used by stubs and by D4 tests (a brown mackerel tabby with white). @type {CoatDescriptor} */
export const DEFAULT_COAT = Object.freeze({
  label: 'brown mackerel tabby with white',
  base: '#3b2a1e', orange: '#c8742c', agoutiBand: '#a88660', undercoat: '#d8c3a0',
  pattern: 'mackerel', patternContrast: 0.8, patternScale: 1.0,
  tortie: false, tortieScale: 1.0, white: 0.25, whiteLayout: 'mitted',
  point: 'none', pointStrength: 0,
  eye: '#b8a038', nose: '#c87a78', pads: '#3a2a2a',
  furLength: 'short', furLengthM: 0.012, seed: 12345,
});

/**
 * @typedef {{x:number,y:number,z:number}} V3
 * @typedef {{x:number,z:number}} V2
 *
 * @typedef {Object} CoatDescriptor   produced by D5 genetics.coatOf, consumed by D4
 * @property {string} label            human text, e.g. "blue classic tabby"
 * @property {string} base             eumelanin colour hex (black/chocolate/cinnamon or diluted blue/lilac/fawn)
 * @property {string} orange           phaeomelanin colour hex (red, or cream if dilute)
 * @property {string} agoutiBand       ticked band colour between stripes (agouti areas)
 * @property {string} undercoat        hex, root/undercoat tint
 * @property {'solid'|'mackerel'|'classic'|'spotted'|'ticked'} pattern  ('solid' = non-agouti; orange areas still show tabby)
 * @property {number} patternContrast  0..1
 * @property {number} patternScale     0.7..1.4
 * @property {boolean} tortie          true for X(O)X(o) females: patches of base vs orange
 * @property {number} tortieScale      patch size multiplier
 * @property {number} white            0..1 fraction of white spotting
 * @property {'none'|'locket'|'mitted'|'bicolor'|'harlequin'|'van'} whiteLayout
 * @property {'none'|'siamese'|'burmese'|'tonkinese'} point
 * @property {number} pointStrength    0..1 body-to-point contrast
 * @property {string} eye  @property {string} nose  @property {string} pads
 * @property {'short'|'long'} furLength  @property {number} furLengthM
 * @property {number} seed             uint32 for patch/stripe noise (stable per cat)
 * @property {boolean} [orangeAll]    D5: whole coat orange (O/O or O/-); then base = dark orange stripe, agoutiBand = pale ground
 * @property {string|null} [oddEye]   D5: second (right) iris colour for odd-eyed whites
 * @property {string|null} [pointBody] D5: pale body colour for pointed coats
 * @property {Object} [phenotype]      D5: decoded phenotype facts
 *
 * @typedef {Object} Genome  (D5; alleles as strings, two per autosomal locus)
 * @property {'F'|'M'} sex
 * @property {string[]} O   X-linked orange: female ['O'|'o','O'|'o'], male one entry
 * @property {string[]} B   ['B'|'b'|'bl', x2]  black / chocolate / cinnamon
 * @property {string[]} D   ['D'|'d', x2]       dense / dilute
 * @property {string[]} A   ['A'|'a', x2]       agouti / non-agouti
 * @property {string[]} T   ['Mc'|'mc'|'Sp'|'Ta', x2] tabby type (Ta dominant ticked, Sp spotted over Mc over mc classic)
 * @property {string[]} S   ['S'|'s', x2]       white spotting (SS high grade, Ss low-mid)
 * @property {string[]} C   ['C'|'cb'|'cs', x2] full colour / burmese / siamese (cb/cs = tonkinese)
 * @property {string[]} L   ['L'|'l', x2]       short / long fur
 * @property {{white:number, rufous:number, patch:number, eye:number}} poly  polygenic modifiers 0..1
 *
 * @typedef {Object} Traits      0..1 each; inherited (mean of parents + noise)
 * @property {number} boldness @property {number} sociability @property {number} playfulness @property {number} irritability
 *
 * @typedef {Object} Mood        0..1 each (D6 writes)
 * @property {number} fear @property {number} interest @property {number} contentment @property {number} irritation
 *
 * @typedef {Object} Needs       0..1, 1 = fully satisfied (D6 writes)
 * @property {number} hunger @property {number} energy @property {number} social @property {number} comfort
 *
 * @typedef {Object} Expr        body-language targets (D6 writes, D4 renders; D4 smooths transitions)
 * @property {'stand'|'sit'|'loaf'|'lie'|'curl'|'crouch'|'arch'|'groom'|'stretch'} posture
 * @property {'up'|'question'|'neutral'|'low'|'puffed'|'lashing'|'wrap'} tail
 * @property {'forward'|'neutral'|'side'|'back'|'flat'} ears
 * @property {number} eyelids   0 open .. 1 closed (a slow blink is a timed 0->1->0 by D6)
 * @property {number} pupils    0 slit .. 1 fully dilated
 * @property {'forward'|'neutral'|'back'} whiskers
 * @property {'closed'|'open'|'meow'|'hiss'} mouth
 * @property {number} furPuff   0..1
 * @property {V3|null} lookAt   world point to look at, or null
 *
 * @typedef {Object} Intent      what a cat wants to do this frame (player controller or D6 AI writes; D4 locomotion reads)
 * @property {V2} move           world-space direction, length 0..1
 * @property {'walk'|'trot'|'run'|'sneak'} gait
 * @property {V2|null} face      desired facing (else from move)
 * @property {boolean} jump      edge-triggered; near a climbable uses the climb graph
 * @property {string|null} climbTo  climb-graph node id to traverse to (AI/pathing), null = none
 * @property {V3|null} pounce    pounce target point, or null
 *
 * @typedef {Object} Motion      locomotion output (D4 writes; anyone reads)
 * @property {number} speed @property {'idle'|'walk'|'trot'|'run'|'sneak'} gait
 * @property {boolean} grounded @property {boolean} airborne @property {string|null} climbNode
 * @property {boolean} onClimbable  standing on a climbable (wall top, roof, branch)
 */
