// src/story/index.js -- OWNER D7 (Story arcs + colony standing). Facade: createStory(ctx).
// Arcs are generated from world state on start() and on every time:day: colonies and their dispositions, mothers and
// kittens, territories, POIs and landmarks, and the terrain between them. Gates: Lost kitten needs the colony at
// `neutral` or better; Wary colony is offered for each `wary` colony below `friendly`. One active arc per type.
// Arc stage numbering: arc.stage is the index of the stage now in progress; arc:stage {stage} carries the index of
// the stage just completed. All text is templated (text.js).
import { PLAYER_ID } from '../core/types.js';
import { createWorldState } from './worldstate.js';
import { createStanding, levelRank } from './standing.js';
import { line } from './text.js';
import { LK, planLostKitten, tickLostKitten, advanceLostKitten, withdrawLostKitten } from './lostKitten.js';
import { WC, planWaryColony, tickWaryColony, advanceWaryColony, onActionWary, onIntroduceWary } from './waryColony.js';
import { buildMarkers } from './markers.js';

const TICK = 0.25;                         // seconds of sim time between stage checks
const COOLDOWN_DAYS = 2;                   // a colony waits this long for a new Lost kitten after one ends
const FINAL = new Set(['complete', 'failed']);
const LK_STAGE_NOTE = { hear: 'lkStart', find: 'lkFind', calm: 'lkCalm', lead: 'lkLead' };
const HISS_PENALTY = -10;

export function createStory(ctx) {
  const ws = createWorldState(ctx);
  const standing = createStanding(ctx, ws);
  let arcs = [], journal = [], nextN = 1, cooldown = {}, acc = 0, standAcc = 0, lastGenDay = -1, started = false;
  const unsub = [];

  const num = arc => +arc.id.slice(3);
  const textRng = arc => ctx.rngFor('story', 'text', num(arc), journal.length);
  const live = type => arcs.filter(a => a.type === type && !FINAL.has(a.state));
  const activeOf = type => arcs.find(a => a.type === type && a.state === 'active');

  function addJournal(arc, text) {
    if (!text) return;
    journal.push({ day: ctx.time.day, hour: +ctx.time.hour.toFixed(2), arcId: arc ? arc.id : null, text });
  }
  const clearFlags = arc => { for (const c of ctx.cats.all()) if (c.flags?.arc?.arcId === arc.id) { delete c.flags.arc; delete c.flags.lost; } };

  const env = {
    ctx, ws, standing,
    note(arc, kind, extra = {}) { addJournal(arc, line(textRng(arc), kind, { ...arc.vars, ...extra })); },
    begin(arc, o = {}) {
      arc.state = 'active'; arc.startedDay = ctx.time.absDays;
      ctx.events.emit('arc:start', { arcId: arc.id, type: arc.type, stage: arc.stage, text: arc.stages[0]?.text });
      if (!o.skipFirst) env.stageDone(arc);
    },
    stageDone(arc) {
      const done = arc.stage, id = arc.stages[done]?.id;
      if (arc.type === 'lostKitten' && LK_STAGE_NOTE[id]) env.note(arc, LK_STAGE_NOTE[id]);
      arc.stage = Math.min(done + 1, arc.stages.length);
      const next = arc.stages[arc.stage];
      ctx.events.emit('arc:stage', { arcId: arc.id, type: arc.type, stage: done, text: next ? next.text : arc.stages[done]?.text });
    },
    complete(arc, after) {
      if (FINAL.has(arc.state)) return;
      arc.state = 'complete'; arc.completedDay = ctx.time.absDays; arc.stage = arc.stages.length;
      const col = arc.actors.colonyId, before = standing.get(col).level;
      standing.add(col, arc.reward?.standing ?? 0);
      if (after) after();
      env.note(arc, arc.type === 'lostKitten' ? 'lkHome' : 'wcAccepted');
      const t = journal[journal.length - 1]?.text;
      ctx.events.emit('arc:complete', { arcId: arc.id, type: arc.type, stage: arc.stage, text: t });
      const now = standing.get(col).level;
      if (now !== before) env.note(arc, 'standing', { level: now });
      if (arc.type === 'lostKitten') cooldown[col] = ctx.time.absDays + COOLDOWN_DAYS;
    },
    fail(arc, why) {
      if (FINAL.has(arc.state)) return;
      arc.state = 'failed'; arc.completedDay = ctx.time.absDays; arc.outcome = why;
      clearFlags(arc);
      if (why === 'alone') env.note(arc, 'lkFail');
      const t = why === 'alone' ? journal[journal.length - 1]?.text : undefined;
      ctx.events.emit('arc:fail', { arcId: arc.id, type: arc.type, stage: arc.stage, text: t });
      if (arc.type === 'lostKitten') cooldown[arc.actors.colonyId] = ctx.time.absDays + COOLDOWN_DAYS;
    },
  };

  function newArc(type, colonyId) {
    const n = nextN++;
    const arc = { id: 'arc' + n, type, state: 'candidate', stage: 0, stages: [], actors: { colonyId }, places: {},
      offeredDay: null, completedDay: null, reward: { standing: type === 'lostKitten' ? LK.REWARD : WC.REWARD } };
    arcs.push(arc);
    return arc;
  }
  const plan = (arc, colonyId, opts) => (arc.type === 'lostKitten'
    ? planLostKitten(ctx, ws, ctx.rngFor('story', 'arc', num(arc)), arc, colonyId, opts)
    : planWaryColony(ctx, ws, ctx.rngFor('story', 'arc', num(arc)), arc, colonyId));

  function offer(arc, colonyId, opts = {}) {
    if (!plan(arc, colonyId, opts)) return false;
    ctx.events.emit('arc:offer', { arcId: arc.id, type: arc.type, stage: 0, text: arc.stages[0]?.text });
    env.note(arc, arc.type === 'lostKitten' ? 'lkOffer' : 'wcOffer');
    return true;
  }

  /** An offered arc whose gate no longer holds goes back to candidate; an active one replaced by forceArc fails quietly. */
  function withdraw(arc) {
    if (arc.state === 'offered' || arc.state === 'active') {
      if (arc.type === 'lostKitten') withdrawLostKitten(ctx, ws, arc);
      clearFlags(arc);
    }
    if (arc.state === 'active') { arc.state = 'failed'; arc.outcome = 'replaced'; arc.completedDay = ctx.time.absDays; return; }
    Object.assign(arc, { state: 'candidate', stage: 0, stages: [], places: {}, offeredDay: null, vars: undefined,
      actors: { colonyId: arc.actors.colonyId } });
  }

  const lkGate = colId => levelRank(standing.get(colId).level) >= levelRank('neutral');
  const wcGate = col => col.disposition === 'wary' && levelRank(standing.get(col.id).level) < levelRank('friendly');
  const hasAdult = colId => ws.members(colId).some(id => ['adult', 'elder'].includes(ctx.cats.get(id)?.stage));

  /** Candidate generation and offers from world state (start and each new day). */
  function generate() {
    const day = ctx.time.day; lastGenDay = day;
    const rng = ctx.rngFor('story', 'gen', day);
    for (const col of ws.colonies()) {
      if (hasAdult(col.id) && !live('lostKitten').some(a => a.actors.colonyId === col.id) && !(cooldown[col.id] > ctx.time.absDays)) newArc('lostKitten', col.id);
      const wc = live('waryColony').some(a => a.actors.colonyId === col.id);
      const done = arcs.some(a => a.type === 'waryColony' && a.state === 'complete' && a.actors.colonyId === col.id);
      if (col.disposition === 'wary' && !wc && !done) newArc('waryColony', col.id);
    }
    for (const a of live('waryColony')) {                              // every wary colony below friendly is offered
      const col = ws.colony(a.actors.colonyId);
      if (a.state === 'candidate' && col && wcGate(col)) offer(a, col.id);
    }
    if (!live('lostKitten').some(a => a.state === 'offered' || a.state === 'active')) {   // one Lost kitten at a time
      const ok = rng.shuffle(live('lostKitten').filter(a => a.state === 'candidate' && lkGate(a.actors.colonyId)));
      for (const a of ok) if (offer(a, a.actors.colonyId)) break;
    }
  }

  /** Withdraw offered arcs whose gates no longer hold (checked every tick; offers only happen in generate()). */
  function regate() {
    for (const a of arcs) {
      if (a.state !== 'offered' || a.forced) continue;
      if (a.type === 'lostKitten' && !lkGate(a.actors.colonyId)) withdraw(a);
      else if (a.type === 'waryColony') { const col = ws.colony(a.actors.colonyId); if (!col || !wcGate(col)) withdraw(a); }
    }
  }

  function tick(dtSec) {
    regate();
    for (const a of arcs) {
      if (a.state !== 'offered' && a.state !== 'active') continue;
      if (a.state === 'offered' && activeOf(a.type)) continue;          // one active arc per type
      try { a.type === 'lostKitten' ? tickLostKitten(env, a) : tickWaryColony(env, a, dtSec); }
      catch (e) { console.warn('story: tick', a.id, e); }
    }
  }

  function onAction(e) {
    if (!e || e.actor !== PLAYER_ID) return;
    const t = e.target && ctx.cats.get(e.target);
    if (e.action === 'hiss' && t?.colonyId && e.outcome !== 'na') standing.add(t.colonyId, HISS_PENALTY);
    for (const a of arcs) if (a.type === 'waryColony') onActionWary(env, a, e);
  }
  function onIntroduce(e) { for (const a of arcs) if (a.type === 'waryColony') onIntroduceWary(env, a, e); }
  function onRemove(e) {
    for (const a of arcs) if ((a.state === 'active' || a.state === 'offered') &&
      (a.actors.kittenId === e.id || a.actors.motherId === e.id || a.actors.keystoneId === e.id)) env.fail(a, 'gone');
  }

  const pub = a => JSON.parse(JSON.stringify(a));
  const find = id => arcs.find(a => a.id === id) || null;

  function forceArc(type, opts = {}) {
    if (type !== 'lostKitten' && type !== 'waryColony') { console.warn('story: unknown arc type', type); return null; }
    const cols = ws.colonies(); if (!cols.length) { console.warn('story: forceArc with no colonies'); return null; }
    let colId = opts.colonyId;
    if (!colId) {
      let pool = type === 'waryColony' ? cols.filter(c => wcGate(c)) : cols.filter(c => hasAdult(c.id));
      if (!pool.length) pool = cols;
      colId = ctx.rngFor('story', 'force', nextN).pick(pool).id;
    }
    for (const a of live(type)) if (a.state === 'active' || a.state === 'offered' || a.actors.colonyId === colId) withdraw(a);
    const arc = newArc(type, colId); arc.forced = true;
    if (!offer(arc, colId, opts)) { arcs = arcs.filter(a => a !== arc); return null; }
    return arc.id;
  }

  function advance(arcId) {
    const a = find(arcId); if (!a || FINAL.has(a.state) || a.state === 'candidate') return false;
    try { return a.type === 'lostKitten' ? advanceLostKitten(env, a) : advanceWaryColony(env, a); }
    catch (e) { console.warn('story: advance', e); return false; }
  }

  const on = (name, fn) => unsub.push(ctx.events.on(name, e => { try { fn(e); } catch (er) { console.warn('story:', name, er); } }));

  return {
    start() {
      if (started) return; started = true;
      on('time:day', generate); on('social:action', onAction); on('social:introduce', onIntroduce); on('cat:remove', onRemove);
      try { generate(); standing.checkAll(); } catch (e) { console.warn('story: start', e); }
    },
    update(dt) {
      if (!started) return;
      acc += dt; standAcc += dt;
      if (acc >= TICK) { const d = acc; acc = 0; tick(d); }
      if (standAcc >= 1) { standAcc = 0; try { standing.checkAll(); } catch (e) { console.warn('story: standing', e); } }
    },
    arcs: () => arcs.map(pub),
    arc: id => { const a = find(id); return a ? pub(a) : null; },
    forceArc, advance,
    standing: colonyId => standing.get(colonyId),
    journalEntries: () => journal.map(j => ({ ...j })),
    markers: () => buildMarkers(ctx, ws, arcs),
    serialize: () => ({ arcs: arcs.map(pub), standing: standing.serialize(), journal: journal.map(j => ({ ...j })),
      nextN, cooldown: { ...cooldown }, lastGenDay, dispositions: Object.fromEntries(ws.dispOverride) }),
    deserialize(o) {
      if (!o) return;
      arcs = (o.arcs || []).map(pub); journal = (o.journal || []).map(j => ({ ...j }));
      nextN = o.nextN || (arcs.reduce((m, a) => Math.max(m, num(a)), 0) + 1);
      cooldown = { ...(o.cooldown || {}) }; lastGenDay = o.lastGenDay ?? -1;
      standing.deserialize(o.standing);
      for (const [k, v] of Object.entries(o.dispositions || {})) ws.setDisposition(k, v);
    },
  };
}
