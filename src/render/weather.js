// src/render/weather.js -- OWNER D8. Seeded weather state machine: each day's schedule comes from
// ctx.rngFor('weather', day) as segments of 3-8 h with Markov transitions (day 0 starts clear until 13:00).
// State values ease towards per-kind targets (rain reaches 1 in ~20 s); a manual set() holds until the next
// scheduled segment starts. Storms fire lightning every 8-25 s ('lightning' event, state.lightning decays).
import { WEATHER } from '../core/types.js';

const TARGET = {
  clear:    { cloud: 0.2,  rain: 0, fog: 0,   wind: 2.2, overcast: 0, storm: 0 },
  overcast: { cloud: 0.88, rain: 0, fog: 0.5, wind: 4.2, overcast: 1, storm: 0 },
  storm:    { cloud: 1,    rain: 1, fog: 1,   wind: 10,  overcast: 0, storm: 1 },
};
const NEXT = { clear: [['clear', 0.5], ['overcast', 0.38], ['storm', 0.12]],
  overcast: [['clear', 0.4], ['overcast', 0.3], ['storm', 0.3]], storm: [['overcast', 0.6], ['clear', 0.4]] };
const pickW = (rng, list) => { let r = rng.next(), a = 0; for (const [k, p] of list) { a += p; if (r < a) return k; } return list[0][0]; };

export function scheduleFor(ctx, day) {
  const rng = ctx.rngFor('weather', day);
  const segs = []; let h = 0;
  let kind = day === 0 ? 'clear' : pickW(rng, [['clear', 0.6], ['overcast', 0.3], ['storm', 0.1]]);
  if (day === 0) { segs.push([0, 'clear']); h = 13; kind = pickW(rng, NEXT.clear); }
  while (h < 24) { segs.push([h, kind]); h += 3 + rng.next() * 5; kind = pickW(rng, NEXT[kind]); }
  return segs;
}

export function createWeather(ctx) {
  const sched = new Map();
  let slot = null, lightT = 12, lrng = null, t = 0, lastAbs = null;
  const approach = (v, to, rate, dt) => v + Math.max(-rate * dt, Math.min(rate * dt, to - v));
  const w = {
    state: { kind: 'clear', rain: 0, wind: { x: 1, z: 0, speed: 2.2 }, fog: 0, cloud: 0.2, lightning: 0, overcast: 0, storm: 0 },
    /** true for one render frame after an instant change (render snaps wetness) */
    snap: true,
    set(kind, opts = {}) {
      if (!WEATHER.includes(kind)) throw new Error('unknown weather ' + kind);
      const from = w.state.kind; w.state.kind = kind;
      w.hold = !!opts.hold;               // tests: {hold: true} pins this weather against the schedule
      if (opts.instant) {
        const T = TARGET[kind], s = w.state;
        s.cloud = T.cloud; s.rain = T.rain; s.fog = T.fog; s.overcast = T.overcast; s.storm = T.storm; s.wind.speed = T.wind;
        w.snap = true;
      }
      if (from !== kind) ctx.events.emit('weather:change', { from, to: kind });
    },
    scheduled() { const d = ctx.time.day, h = ctx.time.hour; if (!sched.has(d)) { sched.set(d, scheduleFor(ctx, d)); if (sched.size > 8) sched.delete(sched.keys().next().value); }
      const segs = sched.get(d); let i = 0; while (i + 1 < segs.length && segs[i + 1][0] <= h) i++; return { key: d + ':' + i, kind: segs[i][1] }; },
    update(dt) {
      if (!(dt > 0)) return;
      t += dt;
      const sc = w.scheduled();
      // A clock jump (setTime, advanceDays, load) adopts the new slot silently, so a manual or loaded weather
      // holds; only natural time flow into a new segment changes the weather.
      const abs = ctx.time.absDays, jumped = lastAbs === null || Math.abs(abs - lastAbs) > 0.01; lastAbs = abs;
      if (slot !== sc.key) { slot = sc.key; if (!jumped && !w.hold) w.set(sc.kind); }
      const s = w.state, T = TARGET[s.kind];
      s.cloud = approach(s.cloud, T.cloud, 0.03, dt); s.rain = approach(s.rain, T.rain, 0.05, dt);
      s.fog = approach(s.fog, T.fog, 0.03, dt); s.overcast = approach(s.overcast, T.overcast, 0.03, dt);
      s.storm = approach(s.storm, T.storm, 0.04, dt);
      const gust = s.kind === 'storm' ? Math.sin(t * 0.37) * 1.6 + Math.sin(t * 1.13) * 0.8 : Math.sin(t * 0.21) * 0.5;
      s.wind.speed = approach(s.wind.speed, T.wind + gust, 0.8, dt);
      const a = 0.6 + Math.sin(t * 0.013) * 0.5 + Math.sin(t * 0.0041 + 1.3) * 0.7;
      s.wind.x = Math.cos(a); s.wind.z = Math.sin(a);
      // Lightning
      s.lightning = Math.max(0, s.lightning - dt * 4);
      if (s.storm > 0.6 && s.rain > 0.5) {
        lightT -= dt;
        if (lightT <= 0) {
          lrng = lrng || ctx.rngFor('weather', 'lightning', ctx.time.day);
          const intensity = 0.6 + lrng.next() * 0.4;
          s.lightning = 1 + intensity * 0.4; lightT = 8 + lrng.next() * 17;
          ctx.events.emit('lightning', { intensity });
        }
      } else lightT = Math.max(lightT, 3);
    },
    serialize: () => ({ kind: w.state.kind, slot, cloud: w.state.cloud, rain: w.state.rain, fog: w.state.fog,
      overcast: w.state.overcast, storm: w.state.storm }),
    deserialize(o) {
      if (!o?.kind) return;
      w.set(o.kind, { instant: true });
      for (const k of ['cloud', 'rain', 'fog', 'overcast', 'storm']) if (typeof o[k] === 'number') w.state[k] = o[k];
      if (o.slot) slot = o.slot;
    },
  };
  return w;
}
