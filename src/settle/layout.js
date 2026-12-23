// src/settle/layout.js -- OWNER D3. Hamlet sites and layouts as pure data (no meshes): every part's position, size
// and variation, plus the reserved footprint shapes. Hamlet 0 sits 34-55 m from the spawn point with its south
// (gate) side towards it. Convention (D3, see notes): local +z of a hamlet points away from its gate; world south = -z.
import { WORLD } from '../core/types.js';

const NAMES_A = ['Hollin', 'Thorn', 'Moss', 'Ash', 'Bracken', 'Wren', 'Sedge', 'Rowan', 'Heron', 'Fern', 'Bramble',
  'Elder', 'Lark', 'Owl', 'Briar', 'Nettle', 'Holly', 'Sloe', 'Linnet', 'Teasel'];
const NAMES_B = [' End', ' Farm', 'gate', ' Fold', ' Garth', ' Steading', 'hope', ' Cross', 'ley', ' Hollow', ' Barns', 'combe'];

/** A placement frame: world point + yaw. Local +x -> (cos, -sin), local +z -> (sin, cos), as THREE's yaw. */
export function frame(x, z, yaw) { return { x, z, yaw, c: Math.cos(yaw), s: Math.sin(yaw) }; }
export function toWorld(f, lx, lz) { return { x: f.x + lx * f.c + lz * f.s, z: f.z - lx * f.s + lz * f.c }; }
export function toLocal(f, x, z) { const dx = x - f.x, dz = z - f.z; return { x: dx * f.c - dz * f.s, z: dx * f.s + dz * f.c }; }

/** Is the ground around (x,z) fit for a hamlet? Returns a badness score (0 = perfect, Infinity = no). */
function siteBadness(world, x, z, r, strict) {
  let hmin = Infinity, hmax = -Infinity;
  for (let k = 0; k < 13; k++) {
    const a = k * 2.399, rr = r * Math.sqrt(k / 12), px = x + Math.sin(a) * rr, pz = z + Math.cos(a) * rr;
    if (world.waterAt(px, pz)) return Infinity;
    const h = world.heightAt(px, pz); hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
  }
  const w = world.biomeAt(x, z).weights;
  const relief = hmax - hmin;
  if (strict && (relief > 6 || w.wetland > 0.6 || w.rocky > 0.7)) return Infinity;
  return relief + w.wetland * 4 + w.rocky * 3 + w.woodland * 1;
}

/** Choose hamlet frames: [hamlet0, ...others]. Pure function of the seed and the world. */
export function chooseSites(ctx) {
  const world = ctx.world, sp = world.spawnPoint(), out = [];
  // hamlet 0: around spawn, preferring due north of it, 34-55 m away
  let best = null;
  for (const d of [40, 34, 46, 52]) for (const a of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.4, -2.4, 3.14]) {
    const x = sp.x + Math.sin(a) * d, z = sp.z + Math.cos(a) * d;
    const b = siteBadness(world, x, z, 26, false) + Math.abs(a) * 0.8 + Math.abs(d - 40) * 0.05;
    if (!best || b < best.b) best = { x, z, a, b };
    if (b < 1.5) break;
  }
  out.push(frame(best.x, best.z, best.a));
  const rng = ctx.rngFor('settle', 'sites'), n = rng.int(3, 5);
  for (let tries = 0; tries < 400 && out.length < n + 1; tries++) {
    const strict = tries < 250, a = rng.range(0, Math.PI * 2), r = rng.range(170, WORLD.PLAY_RADIUS - 60);
    const x = Math.sin(a) * r, z = Math.cos(a) * r, yaw = rng.range(-Math.PI, Math.PI);
    if (out.some(f => Math.hypot(f.x - x, f.z - z) < 240)) continue;
    if (siteBadness(world, x, z, 26, strict) === Infinity) continue;
    out.push(frame(x, z, yaw));
  }
  return out;
}

/**
 * The full layout of hamlet i at frame f. Everything is in world coordinates (x,z) with world yaw.
 * Heights are not baked in: builders sample world.heightAt, so the layout stays a function of the seed alone.
 */
export function layoutHamlet(ctx, i, f, usedNames) {
  const rng = ctx.rngFor('settle', 'hamlet', i), P = (lx, lz) => toWorld(f, lx, lz), Y = ly => f.yaw + ly;
  let name;
  do { name = rng.pick(NAMES_A) + rng.pick(NAMES_B); } while (usedNames.has(name));
  usedNames.add(name);
  const X = rng.range(18, 22), S = -rng.range(19, 23), N = rng.range(25, 29);
  const h = { id: 'h' + i, index: i, name, frame: f, center: { x: f.x, z: f.z }, radius: Math.max(X, -S, N) + 4,
    walls: [], fences: [], houses: [], gardens: [], woodpiles: [], paths: [], shed: null, well: null, birdbath: null, oaks: [], naps: [] };
  h.yard = { ...P(0, 0), r: rng.range(6, 8) };

  // Barn with a lean-to on its +x side, door in its south gable facing the yard.
  const bx = rng.range(-3, 3), bz = 14, W = rng.range(7.5, 8.5), L = rng.range(11.5, 13);
  const barnF = frame(P(bx, bz).x, P(bx, bz).z, Y(rng.range(-0.06, 0.06)));
  h.barn = { ...barnF, W, L, eave: rng.range(4.2, 4.6), pitch: rng.range(0.56, 0.66), doorW: 3.2, doorH: 3.4,
    missing: [rng.int(0, 9), rng.int(10, 20)], leanTo: { width: 3, z0: -L / 2 + 0.8, z1: L / 2 - 2.5, lo: 2.3, hi: 3.5 },
    doorOpen: rng.range(1.5, 1.9), doorAjar: rng.range(0.25, 0.6) };
  const wp0 = toWorld(barnF, W / 2 + 3 + 0.42, -L / 2 + 2.3);
  h.woodpiles.push({ ...wp0, yaw: barnF.yaw, len: rng.range(2.3, 2.9), depth: 0.62, h: rng.range(1.05, 1.2), against: 'barn', front: 1 });

  // Houses (stone cottages, shells) and the old shed.
  const houseSlots = [{ lx: 13, lz: -6, door: -1 }, { lx: -13, lz: -8, door: 1 }];
  const nHouses = i === 0 ? rng.int(1, 2) : rng.int(1, 2);
  const hasShed = i === 0 || rng.chance(0.55);
  const doorCols = ['#4e5c58', '#6a3a2c', '#3f4a5a', '#5a5a3e'];
  for (let k = 0; k < nHouses; k++) {
    const s = houseSlots[k], hf = frame(P(s.lx, s.lz).x, P(s.lx, s.lz).z, Y(rng.range(-0.05, 0.05)));
    const house = { ...hf, W: rng.range(4.8, 5.4), L: rng.range(6.8, 7.6), eave: rng.range(2.6, 2.8), pitch: rng.range(0.68, 0.78),
      doorSide: s.door, doorColor: rng.pick(doorCols), chimneyEnd: rng.chance(0.5) ? 1 : -1, broken: rng.int(0, 3), roofHoles: rng.int(0, 2) };
    h.houses.push(house);
    // woodpile against the yard-facing wall, left of the door
    const wpl = toWorld(hf, s.door * (house.W / 2 + 0.36), -1.9);
    h.woodpiles.push({ ...wpl, yaw: hf.yaw, len: rng.range(1.6, 2.0), depth: 0.55, h: rng.range(1.0, 1.15), against: 'house' + k, front: s.door });
    // its garden: beds inside a low fence, gate towards the yard
    const gz = k === 0 ? 3.6 : 0.5, gw = k === 0 ? 7 : 6, gd = k === 0 ? 6 : 5;
    const gc = P(s.lx, gz), gf = frame(gc.x, gc.z, Y(0));
    const beds = [];
    const nb = rng.int(2, 3);
    for (let b = 0; b < nb; b++) beds.push({ lx: (b - (nb - 1) / 2) * (gw / nb), lz: rng.range(-0.3, 0.3), w: 1.1, d: gd - 2.2, seed: rng.uint32() });
    h.gardens.push({ ...gf, w: gw, d: gd, beds, seed: rng.uint32(), gateSide: s.door });
    const hw = gw / 2, hd = gd / 2, gs = s.door;     // fence: 3 sides plus the gate side with a gap
    const c = (a, b) => toWorld(gf, a, b);
    h.fences.push({ pts: [c(gs * -hw, -hd), c(gs * -hw, hd)], h: 0.85, low: true });
    h.fences.push({ pts: [c(gs * hw, hd), c(gs * -hw, hd)], h: 0.85, low: true });
    h.fences.push({ pts: [c(gs * hw, -hd), c(gs * -hw, -hd)], h: 0.85, low: true });
    h.fences.push({ pts: [c(gs * hw, -hd), c(gs * hw, -0.7)], h: 0.85, low: true });
    h.fences.push({ pts: [c(gs * hw, 0.7), c(gs * hw, hd)], h: 0.85, low: true });
  }
  if (hasShed) {
    const sf = frame(P(-13, 6).x, P(-13, 6).z, Y(rng.range(-0.1, 0.1)));
    h.shed = { ...sf, W: 3, L: 2.4, lo: 2.0, hi: 2.6, lean: rng.range(0.02, 0.045), doorAjar: rng.range(0.5, 1.1) };
  }

  // Boundary: south stone wall with a gateway, north stone wall (one collapsed stretch), east paddock fence,
  // west wall or fence. Long runs bend slightly at joints; hamlet 0's south runs stay straight.
  const runs = [];
  const run = (a, b, segs, wobble, kind) => {
    const pts = [];
    for (let k = 0; k <= segs; k++) {
      const t = k / segs, o = (k === 0 || k === segs) ? 0 : rng.range(-wobble, wobble);
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      pts.push([a[0] + dx * t - dz / L * o, a[1] + dz * t + dx / L * o]);
    }
    runs.push({ pts, kind });
  };
  const sw = i === 0 ? 0 : 0.35;
  run([-X, S], [-2.2, S], 2, sw, 'wall'); run([2.2, S], [X, S], 2, sw, 'wall');
  run([X, N], [-X, N], 4, 0.5, 'wall');
  const westWall = i === 0 || rng.chance(0.5);
  run([-X, N], [-X, 2], 3, westWall ? 0.4 : 0, westWall ? 'wall' : 'fence');
  run([-X, -2.5], [-X, S], 2, westWall ? 0.4 : 0, westWall ? 'wall' : 'fence');
  run([X, S], [X, N], 6, 0, 'fence');
  const collapseRun = 2, collapseSeg = rng.int(0, 3);
  runs.forEach((r, ri) => {
    const wp = r.pts.map(([a, b]) => P(a, b));
    if (r.kind === 'fence') { h.fences.push({ pts: wp, h: 1.05, low: false }); return; }
    for (let k = 0; k < wp.length - 1; k++) {
      const collapse = ri === collapseRun && k === collapseSeg ? [rng.range(0.15, 0.4), rng.range(0.6, 0.85)] : null;
      h.walls.push({ a: wp[k], b: wp[k + 1], h: rng.range(1.0, 1.2), collapse, gate: ri < 2 ? [ri === 1 && k === 0, ri === 0 && k === wp.length - 2] : [false, false],
        seed: rng.uint32(), outward: ri < 2 ? 'south' : ri === 2 ? 'north' : 'west' });
    }
  });

  // Water feature(s): hamlet 0 has both; others one of the two.
  const wellFirst = rng.chance(0.5);
  if (i === 0 || wellFirst) h.well = { ...P(-4, 2.5), seed: rng.uint32() };
  if (i === 0 || !wellFirst) {
    const g = h.gardens[0];
    h.birdbath = g ? { ...toWorld(g, 0, g.d / 2 - 0.55) } : { ...P(3.5, -3.5) };
    h.birdbath.seed = rng.uint32();
  }

  // Paths: gate to yard, yard to barn door, houses, shed.
  h.paths.push([P(0, S - 9), P(rng.range(-0.6, 0.6), S - 3), P(0, S), P(rng.range(-0.5, 0.5), -h.yard.r + 1)]);
  h.paths.push([P(0, h.yard.r - 1), toWorld(barnF, 0, -L / 2 - 1.2), toWorld(barnF, 0, -L / 2 + 1.5)]);
  h.houses.forEach(hs => { h.paths.push([P(hs.doorSide * -4, (toLocal(f, hs.x, hs.z).z) * 0.4), toWorld(hs, hs.doorSide * (hs.W / 2 + 0.8), 0)]); });
  if (h.shed) h.paths.push([P(-5, 3.5), toWorld(h.shed, h.shed.W / 2 + 0.7, 0)]);

  // Natural spots tied to the hamlet: oaks outside the boundary (data only; D2 grows them) and nap spots.
  const nOaks = rng.int(1, 2);
  for (let k = 0; k < nOaks; k++) {
    const side = k === 0 ? (rng.chance(0.5) ? 1 : -1) : -h.oaks[0].side;
    h.oaks.push({ ...P(side * (X + rng.range(8, 14)), rng.range(-6, 18)), side });
  }
  h.naps.push({ ...toWorld(barnF, W / 2 - 1.2, -L / 2 - 1.6), tags: ['barnLee'] });
  h.naps.push({ ...P(rng.range(-3, 3), rng.range(-3, 1)), tags: ['yard'] });
  return h;
}

/** Reserved shapes of a hamlet: [{type:'circle',x,z,r} | {type:'rect',x,z,hx,hz,yaw} | {type:'seg',a,b,hw}]. */
export function reservedShapes(h) {
  const out = [{ type: 'circle', x: h.yard.x, z: h.yard.z, r: h.yard.r * 0.9 }];
  const rect = (f, lx, lz, hx, hz) => { const p = toWorld(f, lx, lz); out.push({ type: 'rect', x: p.x, z: p.z, hx, hz, yaw: f.yaw }); };
  const b = h.barn;
  rect(b, 0, 0, b.W / 2 + 0.3, b.L / 2 + 0.3);
  rect(b, b.W / 2 + b.leanTo.width / 2, (b.leanTo.z0 + b.leanTo.z1) / 2, b.leanTo.width / 2 + 0.3, (b.leanTo.z1 - b.leanTo.z0) / 2 + 0.3);
  for (const hs of h.houses) rect(hs, 0, 0, hs.W / 2 + 0.4, hs.L / 2 + 0.4);
  if (h.shed) rect(h.shed, 0, 0, h.shed.W / 2 + 0.3, h.shed.L / 2 + 0.3);
  for (const w of h.woodpiles) out.push({ type: 'rect', x: w.x, z: w.z, hx: w.depth / 2 + 0.2, hz: w.len / 2 + 0.2, yaw: w.yaw });
  for (const g of h.gardens) for (const bd of g.beds) rect(g, bd.lx, bd.lz, bd.w / 2 + 0.1, bd.d / 2 + 0.1);
  for (const w of h.walls) out.push({ type: 'seg', a: w.a, b: w.b, hw: 0.55 });
  for (const p of h.paths) for (let k = 0; k < p.length - 1; k++) out.push({ type: 'seg', a: p[k], b: p[k + 1], hw: 0.6 });
  if (h.well) out.push({ type: 'circle', x: h.well.x, z: h.well.z, r: 1.1 });
  if (h.birdbath) out.push({ type: 'circle', x: h.birdbath.x, z: h.birdbath.z, r: 0.5 });
  return out;
}

export function insideShape(s, x, z) {
  if (s.type === 'circle') return (x - s.x) ** 2 + (z - s.z) ** 2 <= s.r * s.r;
  if (s.type === 'rect') {
    const c = Math.cos(s.yaw), sn = Math.sin(s.yaw), dx = x - s.x, dz = z - s.z;
    return Math.abs(dx * c - dz * sn) <= s.hx && Math.abs(dx * sn + dz * c) <= s.hz;
  }
  const ax = s.b.x - s.a.x, az = s.b.z - s.a.z, L2 = ax * ax + az * az || 1;
  const t = Math.max(0, Math.min(1, ((x - s.a.x) * ax + (z - s.a.z) * az) / L2));
  return (x - s.a.x - ax * t) ** 2 + (z - s.a.z - az * t) ** 2 <= s.hw * s.hw;
}
/** Bounding box of a shape, for the spatial hash. */
export function shapeBounds(s) {
  if (s.type === 'circle') return [s.x - s.r, s.z - s.r, s.x + s.r, s.z + s.r];
  if (s.type === 'rect') { const e = Math.hypot(s.hx, s.hz); return [s.x - e, s.z - e, s.x + e, s.z + e]; }
  return [Math.min(s.a.x, s.b.x) - s.hw, Math.min(s.a.z, s.b.z) - s.hw, Math.max(s.a.x, s.b.x) + s.hw, Math.max(s.a.z, s.b.z) + s.hw];
}
