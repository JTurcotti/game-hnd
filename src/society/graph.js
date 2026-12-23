// src/society/graph.js -- OWNER D6. Trust (NPC -> player), directed NPC relations, respect, learned likes.
import { TRUST, RELATION } from '../core/types.js';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
/** Cosine of the angle between cat c's facing and the direction to point p (1 = straight ahead). */
export function facingCos(c, p) {
  const dx = p.x - c.pos.x, dz = p.z - c.pos.z, d = Math.hypot(dx, dz) || 1;
  return (Math.sin(c.heading) * dx + Math.cos(c.heading) * dz) / d;
}

export function createGraph(S) {
  const { ctx } = S;
  const trust = new Map(), rel = new Map(), learned = new Map(), respectBonus = new Map();
  const key = (a, b) => a + '>' + b;

  const graph = {
    trust: id => trust.get(id) ?? TRUST.START_DEFAULT,
    /** Set trust; emits social:trust on whole-point changes and social:befriend when crossing 60 upwards. */
    setTrust(id, v, quiet = false) {
      const from = graph.trust(id), to = clamp(v, TRUST.MIN, TRUST.MAX);
      trust.set(id, to);
      if (quiet) return;
      if (Math.floor(from) !== Math.floor(to)) ctx.events.emit('social:trust', { id, trust: Math.round(to * 10) / 10, from: Math.round(from * 10) / 10 });
      if (from < TRUST.BEFRIEND && to >= TRUST.BEFRIEND) S.onBefriend?.(id);
    },
    addTrust(id, d) { graph.setTrust(id, graph.trust(id) + d); return d; },
    hasTrust: id => trust.has(id),
    relation: (a, b) => rel.get(key(a, b)) ?? 0,
    setRelation(a, b, v, quiet = false) {
      const from = graph.relation(a, b), to = Math.round(clamp(v, RELATION.MIN, RELATION.MAX));
      rel.set(key(a, b), to);
      if (!quiet && from !== to) ctx.events.emit('social:relation', { a, b, relation: to, from });
    },
    addRelation(a, b, d) { graph.setRelation(a, b, graph.relation(a, b) + d); },
    edges: () => [...rel].map(([k, v]) => { const [from, to] = k.split('>'); return { from, to, relation: v }; }),
    friendsOf: id => graph.edges().filter(e => e.from === id && e.relation >= RELATION.FRIEND).map(e => e.to),
    isRivalPair: (a, b) => graph.relation(a, b) <= RELATION.RIVAL || graph.relation(b, a) <= RELATION.RIVAL,
    /** respect = sum of others' relation to id / 100 + 0.3 boldness + min(age, 30)/60 (+ graceful back-down bonus). */
    respect(id) {
      const c = ctx.cats.get(id); if (!c) return 0;
      let s = 0;
      for (const [k, v] of rel) if (k.endsWith('>' + id)) s += v;
      return s / 100 + 0.3 * (c.traits?.boldness ?? 0.5) + Math.min(Math.max(c.ageDays, 0), 30) / 60 + (respectBonus.get(id) ?? 0);
    },
    addRespect(id, d) { respectBonus.set(id, (respectBonus.get(id) ?? 0) + d); },
    befriended: id => graph.trust(id) >= TRUST.BEFRIEND,
    learned: id => learned.get(id) ?? [],
    /** Write a learned like once; returns true if new. */
    learn(id, fact) {
      const l = learned.get(id) ?? []; if (l.some(f => f.fact === fact)) return false;
      l.push({ fact, day: Math.floor(ctx.time.absDays) }); learned.set(id, l);
      ctx.events.emit('social:learn', { id, fact });
      return true;
    },
    removeCat(id) {
      trust.delete(id); learned.delete(id); respectBonus.delete(id);
      for (const k of [...rel.keys()]) { const [a, b] = k.split('>'); if (a === id || b === id) rel.delete(k); }
    },
    serialize: () => ({
      trust: Object.fromEntries(trust), relations: graph.edges(),
      learned: Object.fromEntries(learned), respectBonus: Object.fromEntries(respectBonus),
    }),
    deserialize(o) {
      if (!o) return;
      trust.clear(); rel.clear(); learned.clear(); respectBonus.clear();
      for (const [k, v] of Object.entries(o.trust ?? {})) trust.set(k, v);
      for (const e of o.relations ?? []) rel.set(key(e.from, e.to), e.relation);
      for (const [k, v] of Object.entries(o.learned ?? {})) learned.set(k, v);
      for (const [k, v] of Object.entries(o.respectBonus ?? {})) respectBonus.set(k, v);
    },
  };
  return graph;
}
