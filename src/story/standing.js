// src/story/standing.js -- OWNER D7. Colony standing: score -100..100 and its level (STANDING_LEVELS).
// score = map(mean member trust) + arc rewards (+25 per completed arc) + penalties (-10 per hiss at a member).
// The trust map is piecewise linear and anchored so a stranger colony reads neutral-ish:
//   trust 0 -> -100, trust TRUST.START_DEFAULT (20) -> 0, trust 100 -> +100.
import { STANDING_LEVELS, TRUST } from '../core/types.js';

export function trustToScore(t) {
  const s = TRUST.START_DEFAULT;
  return t <= s ? -100 + (t / s) * 100 : ((t - s) / (100 - s)) * 100;
}

export function levelOf(score) {
  let lvl = STANDING_LEVELS[0][0];
  for (const [name, min] of STANDING_LEVELS) if (score >= min) lvl = name;
  return lvl;
}
export const levelRank = name => STANDING_LEVELS.findIndex(([n]) => n === name);

export function createStanding(ctx, ws) {
  const bonus = new Map();                 // colonyId -> accumulated rewards and penalties
  const last = new Map();                  // colonyId -> last whole score emitted

  function compute(colonyId) {
    // Kittens do not count: a frightened lost kitten must not drag its own colony's standing below the gate.
    const all = ws.members(colonyId), grown = all.filter(id => ws.stageOf(id) !== 'kitten');
    const ms = grown.length ? grown : all;
    const base = ms.length ? trustToScore(ms.reduce((a, id) => a + ws.trust(id), 0) / ms.length) : 0;
    const score = Math.max(-100, Math.min(100, base + (bonus.get(colonyId) || 0)));
    return { score: Math.round(score * 10) / 10, level: levelOf(score), raw: score };
  }

  function check(colonyId) {
    const now = compute(colonyId), w = Math.round(now.score), from = last.get(colonyId);
    if (from === undefined) { last.set(colonyId, w); return now; }
    if (w !== from) {
      last.set(colonyId, w);
      ctx.events.emit('standing:change', { colonyId, score: now.score, level: now.level, from });
    }
    return now;
  }

  return {
    get(colonyId) { if (colonyId == null) return { score: 0, level: levelOf(0) }; const { score, level } = compute(colonyId); return { score, level }; },
    add(colonyId, d) { bonus.set(colonyId, (bonus.get(colonyId) || 0) + d); return check(colonyId); },
    /** Raise the score to at least `min` (Wary colony completion). */
    floor(colonyId, min) { const s = compute(colonyId).raw; if (s < min) bonus.set(colonyId, (bonus.get(colonyId) || 0) + (min - s) + 1e-6); return check(colonyId); },
    checkAll() { for (const c of ws.colonies()) check(c.id); },
    serialize: () => Object.fromEntries(bonus),
    deserialize(o) { bonus.clear(); last.clear(); for (const [k, v] of Object.entries(o || {})) bonus.set(k, +v || 0); },
  };
}
