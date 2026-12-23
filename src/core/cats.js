// src/core/cats.js -- OWNER D1. The cat registry: the one list of cat records (player + NPCs + kittens).
// Record shape: docs/SPEC.md "Cat record". D6 owns behaviour, D4 owns bodies/motion, D5 owns genome/age.
import * as THREE from 'three';
import { PLAYER_ID, LIFE } from './types.js';

const NAMES = ['Mabel', 'Juniper', 'Moss', 'Pip', 'Bramble', 'Clover', 'Sorrel', 'Tansy', 'Rook', 'Wren', 'Hazel', 'Nettle',
  'Fennel', 'Burdock', 'Thistle', 'Marigold', 'Ash', 'Briar', 'Pebble', 'Sedge', 'Tilly', 'Oat', 'Quill', 'Rowan', 'Saffron',
  'Teasel', 'Umber', 'Vetch', 'Willow', 'Yarrow', 'Basil', 'Cress', 'Dill', 'Ember', 'Flint', 'Gorse', 'Heath', 'Ivy', 'Kestrel', 'Linden'];

export function ageStage(ageDays) {
  for (const [name, a, b] of LIFE.STAGES) if (ageDays >= a && ageDays < b) return name;
  return 'elder';
}

export function createCats(ctx) {
  const list = new Map();
  let nextId = 1;
  const usedNames = new Set();

  function pickName(rng) {
    for (let i = 0; i < 50; i++) { const n = rng.pick(NAMES); if (!usedNames.has(n)) return n; }
    return rng.pick(NAMES) + ' ' + (usedNames.size + 1);
  }

  /** The player is the cat on screen most, so a new game rolls its genome until the coat reads in every light:
   *  some orange, a good deal of white, or a colourpoint (C1-19). Deterministic per seed; at most 40 rolls. */
  function playerGenome(rng, sex) {
    let g = null;
    for (let i = 0; i < 40; i++) {
      g = ctx.genetics.randomGenome(rng, sex);
      const c = ctx.genetics.coatOf(g);
      if (c.orangeAll || c.tortie || c.white >= 0.3 || (c.point && c.point !== 'none')) break;
    }
    return g;
  }

  /** @returns the cat record */
  function spawn(o = {}) {
    const id = o.id ?? `c${nextId++}`;
    const m = /^c(\d+)$/.exec(id); if (m) nextId = Math.max(nextId, +m[1] + 1);
    const rng = ctx.rngFor('cats', id);
    const sex = o.sex ?? (o.genome?.sex) ?? (rng.chance(0.5) ? 'F' : 'M');
    const genome = o.genome ?? (id === PLAYER_ID ? playerGenome(rng, sex) : ctx.genetics.randomGenome(rng, sex));
    const name = o.name ?? (id === PLAYER_ID ? 'You' : pickName(rng));
    usedNames.add(name);
    const x = o.pos?.x ?? 0, z = o.pos?.z ?? 0;
    const cat = {
      id, name, sex, isPlayer: id === PLAYER_ID,
      genome, coat: ctx.genetics.coatOf(genome),
      traits: o.traits ?? ctx.genetics.randomTraits(rng),
      bornDay: o.bornDay ?? (ctx.time.absDays - (o.ageDays ?? 8)),
      motherId: o.motherId ?? null, fatherId: o.fatherId ?? null,
      colonyId: o.colonyId ?? null, homePoiId: o.homePoiId ?? null,
      pos: new THREE.Vector3(x, o.pos?.y ?? ctx.world.heightAt(x, z), z),
      heading: o.heading ?? 0,                 // radians, 0 = facing +z
      intent: { move: { x: 0, z: 0 }, gait: 'walk', face: null, jump: false, climbTo: null, pounce: null },
      motion: { speed: 0, gait: 'idle', grounded: true, airborne: false, climbNode: null, onClimbable: false },
      expr: { posture: 'stand', tail: 'neutral', ears: 'neutral', eyelids: 0, pupils: 0.4, whiskers: 'neutral', mouth: 'closed', furPuff: 0, lookAt: null },
      mood: { fear: 0, interest: 0.3, contentment: 0.5, irritation: 0 },
      needs: o.needs ?? { hunger: 0.8, energy: 0.8, social: 0.6, comfort: 0.8 },
      state: 'wander', carrying: null, flags: o.flags ?? {},
      ai: {}, loco: {},                       // private scratch: ai = D6, loco = D4
      body: null,
      get ageDays() { return ctx.time.absDays - this.bornDay; },
      get stage() { return ageStage(this.ageDays); },
    };
    cat.body = ctx.catBody.create(cat);
    ctx.scene.add(cat.body.object3d);
    list.set(id, cat);
    ctx.society.initCat(cat, o);
    ctx.events.emit('cat:spawn', { id, cat });
    return cat;
  }

  function remove(id) {
    const c = list.get(id); if (!c) return;
    ctx.scene.remove(c.body.object3d); c.body.dispose();
    list.delete(id); usedNames.delete(c.name);
    ctx.events.emit('cat:remove', { id });
  }

  const PERSIST = ['id', 'name', 'sex', 'genome', 'traits', 'bornDay', 'motherId', 'fatherId', 'colonyId', 'homePoiId', 'heading', 'needs', 'flags'];
  return {
    spawn, remove,
    get: id => list.get(id),
    get player() { return list.get(PLAYER_ID); },
    all: () => [...list.values()],
    npcs: () => [...list.values()].filter(c => !c.isPlayer),
    near(pos, r, filter) {
      const out = [];
      for (const c of list.values()) { const d = c.pos.distanceTo(pos); if (d <= r && (!filter || filter(c))) out.push(c); }
      return out.sort((a, b) => a.pos.distanceTo(pos) - b.pos.distanceTo(pos));
    },
    serialize: () => [...list.values()].map(c => {
      const o = {}; for (const k of PERSIST) o[k] = c[k];
      o.pos = { x: c.pos.x, y: c.pos.y, z: c.pos.z }; return o;
    }),
    /** Replace all cats with saved records (bodies rebuilt). */
    deserialize(arr) {
      for (const id of [...list.keys()]) remove(id);
      for (const o of arr || []) { const c = spawn(o); c.pos.set(o.pos.x, o.pos.y, o.pos.z); }
    },
  };
}
