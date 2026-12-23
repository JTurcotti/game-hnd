// src/core/shots.js -- OWNER D1. The FIXED shot list (docs/ART.md "Shot list"). Run one with
//   index.html?seed=<seed>&nosave=1&shot=<id>   (main.js runs it after ready and sets window.__catShotDone = true)
// or `await __cat.shot(id)` on a page loaded with that seed. Offsets are metres relative to the anchor (player)
// or to the player position (cats.at, cam.from/at, focus: [dx, dy, dz]). heading 0 faces +z.
// Changing an entry invalidates earlier critique screenshots: only D1/D10 edit this file.
const SEED = '4417';
export const SHOTS = [
  { id: 'S1', title: 'Meadow noon, budget reference', seed: SEED, hour: 12, weather: 'clear', anchor: { type: 'spawn' },
    heading: 0.6, cats: [{ preset: 'ginger', at: [2.5, 3], heading: 3.6 }, { preset: 'tuxedo', at: [-3, 5], heading: 2.4 }, { preset: 'grey', at: [6, 12], heading: 4 }],
    cam: { from: [-1.6, 1.3, -3.2], at: [0.5, 0.4, 3] } },
  { id: 'S2', title: 'Golden hour fur close-up (strand highlights)', seed: SEED, hour: 17.7, weather: 'clear', anchor: { type: 'spawn' },
    heading: 1.57, playerPreset: 'tabby', playerExpr: { posture: 'sit', ears: 'forward', tail: 'wrap', eyelids: 0.2 },
    cam: { from: [-0.2, 0.45, 1.25], at: [0, 0.3, 0], fov: 35 }, focus: [0, 0.3, 0] },
  { id: 'S3', title: 'Dawn woodland mist', seed: SEED, hour: 6.1, weather: 'clear', anchor: { type: 'biome', biome: 'woodland' },
    heading: 0, cam: { from: [-1, 1.1, -3.5], at: [0, 1.2, 8] } },
  { id: 'S4', title: 'Hamlet overview: barn, walls, fences, gardens', seed: SEED, hour: 15, weather: 'clear', anchor: { type: 'hamlet', index: 0 },
    player: [0, -14], heading: 0, cam: { from: [-6, 11, -14], at: [0, 0, 10] } },
  { id: 'S5', title: 'Dusk, cat on a stone wall', seed: SEED, hour: 19.2, weather: 'clear', anchor: { type: 'poi', kind: 'wall', index: 0 },
    heading: 1.2, cats: [{ preset: 'black', at: [2, 1.5], heading: 4.2, onWall: true, expr: { posture: 'loaf' } }],
    cam: { from: [-2.5, 1.2, -2.5], at: [0, 0.6, 0] } },
  { id: 'S6', title: 'Night: moon, stars, pond', seed: SEED, hour: 23, weather: 'clear', anchor: { type: 'water', kind: 'pond' },
    player: [0, -4], heading: 0, playerExpr: { posture: 'sit' }, cam: { from: [-0.8, 0.6, -2.2], at: [0, 3.5, 10], fov: 60 } },
  { id: 'S7', title: 'Storm over the hamlet, wet stone', seed: SEED, hour: 14, weather: 'storm', anchor: { type: 'poi', kind: 'barn', index: 0 },
    player: [0, -10], heading: 0, settle: 120, cam: { from: [-2, 1.6, -4], at: [0, 1.5, 8] } },
  { id: 'S8', title: 'Wetland stream, overcast reflections', seed: SEED, hour: 10, weather: 'overcast', anchor: { type: 'water', kind: 'stream' },
    player: [0, -3], heading: 0, cats: [{ preset: 'colourpoint', at: [1.5, 1.5], heading: 3.4 }], cam: { from: [-1.5, 1.0, -3], at: [0, 0, 3] } },
  { id: 'S9', title: 'Slow blink close-up with depth of field', seed: SEED, hour: 11, weather: 'clear', anchor: { type: 'spawn' },
    heading: 0, playerPreset: 'grey', playerExpr: { eyelids: 0.6, ears: 'forward' },
    cats: [{ preset: 'calico', sex: 'F', at: [0, 0.9], heading: Math.PI, expr: { posture: 'sit', eyelids: 0.7, ears: 'forward', tail: 'question', whiskers: 'forward' } }],
    cam: { from: [1.1, 0.45, 0.2], at: [0, 0.3, 0.75], fov: 40 }, focus: [0, 0.3, 0.9] },
  { id: 'S10', title: 'Territorial stand-off', seed: SEED, hour: 16, weather: 'clear', anchor: { type: 'biome', biome: 'meadow' },
    player: [0, -3], heading: 0, cats: [
      { preset: 'black', at: [-0.7, 6], heading: 1.57, expr: { posture: 'arch', tail: 'puffed', ears: 'flat', mouth: 'hiss', furPuff: 1, pupils: 1 } },
      { preset: 'ginger', at: [0.7, 6], heading: -1.57, expr: { posture: 'crouch', tail: 'lashing', ears: 'back', whiskers: 'back', pupils: 0.9 } }],
    cam: { from: [-0.5, 0.7, 3.2], at: [0, 0.3, 6] } },
  { id: 'S11', title: 'Mother and kittens (genetics on view)', seed: SEED, hour: 13, weather: 'clear', anchor: { type: 'spawn' },
    player: [0, -2.5], heading: 0, cats: [{ preset: 'calico', sex: 'F', at: [0, 5.5], heading: 3.14, expr: { posture: 'lie' } },
      { preset: 'tortie', sex: 'F', ageDays: 0.6, at: [0.4, 4.9], heading: 2.5 }, { preset: 'ginger', sex: 'M', ageDays: 0.6, at: [-0.4, 4.8], heading: 3.6 },
      { preset: 'black', sex: 'M', ageDays: 0.6, at: [0.1, 4.5], heading: 3.0, expr: { posture: 'sit' } }],
    cam: { from: [-0.6, 0.9, 2.9], at: [0, 0.15, 5.1], fov: 45 } },
  { id: 'S12', title: 'Rocky upland vista (LOD, fog, horizon)', seed: SEED, hour: 9, weather: 'clear', anchor: { type: 'biome', biome: 'rocky', min: 0.92 },
    player: [0, -4], heading: 0, cam: { from: [-1, 2.6, 1.5], at: [0, 0.5, 44], fov: 60 } },
];
