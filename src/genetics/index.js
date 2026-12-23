// src/genetics/index.js -- OWNER D5 (Genetics + lifecycle). Facade: createGenetics(ctx). Contract: docs/SPEC-systems.md D5.
import { LIFE } from '../core/types.js';
import { coatOf, explain, phenotype } from './coat.js';
import { randomGenome, genomeFor, randomTraits, breed, PRESETS } from './breed.js';

/** Life stage name for an age in days (LIFE.STAGES). */
export function stageOf(ageDays) {
  for (const [name, a, b] of LIFE.STAGES) if (ageDays >= a && ageDays < b) return name;
  return ageDays < 0 ? 'kitten' : 'elder';
}

/** Body scale for an age: 0.42 at birth rising smoothly (ease-out, zero slope at the end) to 1.0 at day 5. */
export function scaleForAge(ageDays) {
  const t = Math.max(0, Math.min(1, ageDays / 5));
  const e = 1 - (1 - t) * (1 - t);                       // ease-out: fast kitten growth, gentle finish
  return LIFE.KITTEN_SCALE + (1 - LIFE.KITTEN_SCALE) * e;
}

const BREEDING_STAGES = new Set(['adult', 'elder']);
const ORDER = LIFE.STAGES.map(x => x[0]);

export function createGenetics(ctx) {
  /** pregnancy records: {motherId, fatherId, dueDay, litter?, seedKey?, fatherGenome, fatherTraits} */
  let pregs = [];
  const lastStage = new Map();          // cat id -> stage last seen (for cat:grow)
  const offs = [];

  /** Why a pair cannot conceive, or null. */
  function refusal(m, f, immediate) {
    if (!m || !f) return 'unknown cat';
    if (m.id === f.id) return 'same cat';
    if (m.sex !== 'F' || f.sex !== 'M') return 'needs a female mother and a male father';
    if (f.genome.xxy || f.genome.O.length !== 1) return 'XXY males are sterile';
    if (!BREEDING_STAGES.has(m.stage) || !BREEDING_STAGES.has(f.stage)) return 'both parents must be adults';
    if (!immediate && pregs.some(p => p.motherId === m.id)) return 'mother already pregnant';
    return null;
  }

  /** Spawn a litter next to the mother; returns the kitten ids. */
  function birth(m, f, o = {}) {
    const key = o.seedKey ?? 'h' + Math.floor(ctx.time.absDays * 24);
    const rng = ctx.rngFor('genetics', 'litter', m.id, key);
    const kits = breed(m, f, rng, { litter: o.litter, xxyRate: o.xxyRate ?? 0 });
    const now = Math.min(o.bornDay ?? ctx.time.absDays, ctx.time.absDays), ids = [];
    kits.forEach((k, i) => {
      const a = (i / kits.length) * Math.PI * 2 + rng.range(-0.3, 0.3), r = 0.45 + 0.25 * rng.next();
      const x = m.pos.x + Math.sin(a) * r, z = m.pos.z + Math.cos(a) * r;
      const cat = ctx.cats.spawn({
        sex: k.sex, genome: k.genome, traits: k.traits, bornDay: now,
        motherId: m.id, fatherId: f.id, colonyId: m.colonyId, homePoiId: m.homePoiId,
        pos: { x, z }, heading: Math.atan2(m.pos.x - x, m.pos.z - z),
      });
      lastStage.set(cat.id, cat.stage);
      ids.push(cat.id);
      ctx.events.emit('cat:born', { id: cat.id, motherId: m.id, fatherId: f.id });
    });
    return ids;
  }

  /** Emit cat:grow for every stage crossed since the last check (in order, so long jumps report each step). */
  function checkStages() {
    for (const c of ctx.cats.all()) {
      const s = c.stage, prev = lastStage.get(c.id);
      lastStage.set(c.id, s);
      if (prev === undefined || s === prev) continue;
      let i = ORDER.indexOf(prev);
      const j = ORDER.indexOf(s);
      if (i < 0 || j < i) continue;                      // bornDay edited backwards: no event
      for (; i < j; i++) ctx.events.emit('cat:grow', { id: c.id, stage: ORDER[i + 1], from: ORDER[i] });
    }
  }

  function checkBirths() {
    if (!pregs.length) return;
    const now = ctx.time.absDays;
    const due = pregs.filter(p => p.dueDay <= now);
    if (!due.length) return;
    pregs = pregs.filter(p => p.dueDay > now);
    for (const p of due) {
      const m = ctx.cats.get(p.motherId);
      if (!m) continue;                                  // mother gone: the pregnancy ends silently
      // The father may have left the world since; his genome is kept on the pregnancy record.
      const f = ctx.cats.get(p.fatherId) ?? { id: p.fatherId, genome: p.fatherGenome, traits: p.fatherTraits };
      try { birth(m, f, { litter: p.litter, bornDay: p.dueDay, seedKey: p.seedKey ?? 'due' + Math.floor(p.dueDay * 24) }); }
      catch (e) { console.error('genetics birth', e); }
    }
  }

  return {
    PRESETS,
    start() {
      for (const c of ctx.cats.all()) lastStage.set(c.id, c.stage);
      offs.push(ctx.events.on('cat:spawn', ({ id, cat }) => { const c = cat ?? ctx.cats.get(id); if (c) lastStage.set(id, c.stage); }));
      offs.push(ctx.events.on('cat:remove', ({ id }) => lastStage.delete(id)));
      offs.push(ctx.events.on('time:hour', () => { try { checkStages(); checkBirths(); } catch (e) { console.error('genetics hour', e); } }));
    },
    update(dt) { try { checkBirths(); } catch (e) { console.error('genetics update', e); } },

    randomGenome: (rng, sex, opts) => randomGenome(rng, sex, opts),
    genomeFor: (preset, sex, rng) => genomeFor(preset, sex, rng ?? ctx.rngFor('preset', preset, sex ?? '')),
    randomTraits: rng => randomTraits(rng),
    coatOf: g => coatOf(g),
    explain: g => explain(g),
    phenotype: g => phenotype(g),
    breed: (mother, father, rng, opts) => breed(mother, father, rng, opts),

    /** Start a pregnancy (or, with immediate, give birth now and return the kitten ids). */
    conceive(motherId, fatherId, o = {}) {
      const m = ctx.cats.get(motherId), f = ctx.cats.get(fatherId);
      const why = refusal(m, f, !!o.immediate);
      if (why) { console.warn(`genetics.conceive(${motherId}, ${fatherId}): ${why}`); return []; }
      if (o.immediate) return birth(m, f, o);
      const dueDay = ctx.time.absDays + LIFE.GESTATION_DAYS;
      pregs.push({ motherId, fatherId, dueDay, litter: o.litter, seedKey: o.seedKey,
        fatherGenome: structuredClone(f.genome), fatherTraits: { ...f.traits } });
      ctx.events.emit('cat:pregnant', { motherId, fatherId, dueDay });
      return [];
    },
    pregnancies: () => pregs.map(p => ({ motherId: p.motherId, fatherId: p.fatherId, dueDay: p.dueDay })),
    isPregnant: id => pregs.some(p => p.motherId === id),
    scaleForAge,
    stageOf,
    /** Body scale of a cat now (convenience for D4/D9). */
    scaleOf: id => { const c = ctx.cats.get(id); return c ? scaleForAge(c.ageDays) : 1; },

    serialize: () => ({ pregnancies: pregs.map(p => ({ ...p })) }),
    deserialize(o) {
      pregs = Array.isArray(o?.pregnancies)
        ? o.pregnancies.filter(p => p && p.motherId && typeof p.dueDay === 'number').map(p => ({ ...p })) : [];
      for (const c of ctx.cats.all()) lastStage.set(c.id, c.stage);
    },
    dispose() { offs.forEach(f => f()); offs.length = 0; },
  };
}
