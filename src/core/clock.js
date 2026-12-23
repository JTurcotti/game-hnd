// src/core/clock.js -- OWNER D1. In-game time. One day = DAY_LENGTH_SEC real seconds.
import { DAY_LENGTH_SEC, START_HOUR, PHASES } from './types.js';

export function phaseOf(hour) {
  for (const [name, a, b] of PHASES) if (hour >= a && hour < b) return name;
  return 'night';
}

export function createClock(events) {
  const c = {
    absDays: START_HOUR / 24,   // days since world start (float); the single source of truth
    scale: 1,                    // time multiplier (debug)
    get day() { return Math.floor(this.absDays); },
    get hour() { return (this.absDays - Math.floor(this.absDays)) * 24; },
    get phase() { return phaseOf(this.hour); },
    /** 0..1 sun height proxy: 1 at noon, 0 at 6/18, negative at night */
    get sunHeight() { return Math.sin(((this.hour - 6) / 24) * Math.PI * 2); },
    update(dt) { this.advanceDays((dt * this.scale) / DAY_LENGTH_SEC); },
    /** Advance and emit time:hour / time:day / time:phase for every boundary crossed (in order). */
    advanceDays(d) {
      const before = this.absDays, after = before + d;
      const prevPhase = this.phase;
      let h = Math.floor(before * 24) + 1;
      const hEnd = Math.floor(after * 24);
      this.absDays = after;
      for (; h <= hEnd; h++) {
        const day = Math.floor(h / 24), hour = h % 24;
        if (hour === 0) events.emit('time:day', { day });
        events.emit('time:hour', { day, hour });
      }
      const ph = this.phase;
      if (ph !== prevPhase) events.emit('time:phase', { phase: ph, from: prevPhase });
    },
    /** Jump to an hour (0-24) on a given day (default: today). Moving backwards emits nothing. */
    set(hour, day = this.day) {
      const target = day + hour / 24;
      if (target >= this.absDays) this.advanceDays(target - this.absDays);
      else { const prev = this.phase; this.absDays = target; if (this.phase !== prev) events.emit('time:phase', { phase: this.phase, from: prev }); }
    },
    serialize() { return { absDays: this.absDays }; },
    deserialize(o) { if (o && typeof o.absDays === 'number') this.absDays = o.absDays; },
  };
  return c;
}
