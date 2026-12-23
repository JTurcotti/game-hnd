// src/core/events.js -- OWNER D1. Synchronous event bus. Event names and payloads: docs/SPEC.md "Events".
export function createEvents() {
  const handlers = new Map();
  const log = [];            // ring of recent events for __cat.events()
  let seq = 0;
  return {
    on(name, fn) { (handlers.get(name) || handlers.set(name, new Set()).get(name)).add(fn); return () => this.off(name, fn); },
    off(name, fn) { handlers.get(name)?.delete(fn); },
    emit(name, payload = {}) {
      seq++;
      if (!name.startsWith('chunk:')) { log.push({ seq, name, payload: summarize(payload) }); if (log.length > 500) log.shift(); }
      const set = handlers.get(name);
      if (set) for (const fn of [...set]) {
        try { fn(payload); } catch (e) { console.error(`[events] handler for ${name} threw`, e); }
      }
    },
    since(n = 0) { return log.filter(e => e.seq > n); },
    get seq() { return seq; },
  };
}

function summarize(p) {
  // Keep the log JSON-safe: drop THREE objects and cat records down to ids.
  const out = {};
  for (const [k, v] of Object.entries(p)) {
    if (v && typeof v === 'object' && v.id !== undefined && v.body !== undefined) out[k] = v.id;
    else if (v && typeof v === 'object' && v.isObject3D) continue;
    else out[k] = v;
  }
  return out;
}
