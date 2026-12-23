// src/save/index.js -- OWNER D9 (Save/load, JSON export/import, shareable seed URL).
// localStorage['whisker-vale/v1/' + seed] holds a SaveFile (docs/SPEC-data.md "Save file").
// Autosave: every 60 s of sim time and on time:day, unless ?nosave=1. A manual save() always works.
import { SAVE_VERSION } from '../core/types.js';

const PREFIX = 'whisker-vale/v1/';
const AUTOSAVE_SEC = 60;

/** Version migrations: from version n to n+1. None yet; unknown versions are refused with a toast. */
const MIGRATIONS = {};

export function createSave(ctx) {
  const key = PREFIX + ctx.seed;
  const nosave = ctx.params?.get('nosave') === '1';
  let since = 0, lastSaved = null, lastError = null;

  const safe = (name, fn, fallback = null) => {
    try { return fn(); } catch (e) { console.warn(`[save] ${name}`, e); return fallback; }
  };
  const toast = text => ctx.events.emit('ui:toast', { text });

  function snapshot() {
    return {
      version: SAVE_VERSION, game: 'whisker-vale', seed: ctx.seed, savedAt: new Date().toISOString(),
      time: safe('time', () => ctx.time.serialize()),
      weather: safe('weather', () => ctx.weather.serialize()),
      cats: safe('cats', () => ctx.cats.serialize(), []),
      genetics: safe('genetics', () => ctx.genetics.serialize()),
      society: safe('society', () => ctx.society.serialize()),
      story: safe('story', () => ctx.story.serialize()),
      ui: safe('ui', () => ctx.ui.serialize?.() ?? { journalSeen: [] }, { journalSeen: [] }),
      settings: { muted: !!ctx.audio?.muted, quality: ctx.render?.quality ?? 'high' },
    };
  }

  /** Checks shape and version; returns a SaveFile at the current version, or null (with a reason). */
  function validate(o) {
    if (!o || typeof o !== 'object' || o.game !== 'whisker-vale') return [null, 'not a Whisker Vale save'];
    let v = o.version;
    while (v !== SAVE_VERSION && MIGRATIONS[v]) { o = MIGRATIONS[v](o); v = o.version; }
    if (v !== SAVE_VERSION) return [null, `save version ${o.version} is not supported`];
    if (!Array.isArray(o.cats) || !o.cats.some(c => c && c.id === 'player')) return [null, 'save has no player'];
    return [o, null];
  }

  /** Applies a validated SaveFile in the binding order: time, weather, cats, genetics, society, story, ui. */
  function apply(o) {
    safe('time', () => ctx.time.deserialize(o.time));
    safe('weather', () => ctx.weather.deserialize(o.weather));
    safe('cats', () => ctx.cats.deserialize(o.cats));
    safe('genetics', () => ctx.genetics.deserialize(o.genetics));
    safe('society', () => ctx.society.deserialize(o.society));
    safe('story', () => ctx.story.deserialize(o.story));
    safe('ui', () => ctx.ui.deserialize?.(o.ui));
    const s = o.settings || {};
    safe('settings', () => {
      ctx.audio?.setMuted?.(!!s.muted);
      if (s.quality && ctx.render?.setQuality && ctx.render.quality !== s.quality) ctx.render.setQuality(s.quality);
    });
    // Load the ground under the restored player at once, and place the camera exactly.
    const p = ctx.cats.player?.pos;
    if (p) safe('chunks', () => {
      ctx.world.update?.(0, p, { sync: true });
      ctx.settlements.update?.(0, p, { sync: true });
      ctx.cameraRig?.update?.(0);
    });
    since = 0;
  }

  function read() {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : null; }
    catch (e) { lastError = String(e); return null; }
  }

  const api = {
    start() {
      ctx.events.on('time:day', () => { if (!nosave) api.save(); });
      if (!nosave && api.hasSave()) {
        if (api.load()) toast('Welcome back to the vale.');
      }
    },
    update(dt) {
      if (nosave || !(dt > 0)) return;
      since += dt;
      if (since >= AUTOSAVE_SEC) api.save();
    },
    snapshot,
    save() {
      since = 0;
      try {
        const snap = snapshot();
        localStorage.setItem(key, JSON.stringify(snap));
        lastSaved = snap.savedAt; lastError = null;
        ctx.events.emit('save:saved', { key });
        return true;
      } catch (e) {
        lastError = String(e); console.warn('[save] failed', e);
        toast('The game could not be saved (storage is full or blocked).');
        return false;
      }
    },
    load() {
      const raw = read(); if (!raw) return false;
      const [o, why] = validate(raw);
      if (!o) { toast(`Saved game not loaded: ${why}.`); return false; }
      apply(o);
      ctx.events.emit('save:loaded', { key });
      return true;
    },
    hasSave: () => { try { return localStorage.getItem(key) != null; } catch (_) { return false; } },
    exportJSON: () => JSON.stringify(snapshot(), null, 1),
    /** Downloads the current state as a .json file (menu "Export save"). */
    download() {
      const blob = new Blob([api.exportJSON()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `whisker-vale-${ctx.seed}-day${Math.floor(ctx.time.absDays)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
    /** Opens a file picker and imports the chosen save. */
    pickFile() {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = () => { const f = inp.files?.[0]; if (f) f.text().then(t => api.importJSON(t)); };
      inp.click();
    },
    importJSON(str) {
      let raw;
      try { raw = typeof str === 'string' ? JSON.parse(str) : str; } catch (_) { toast('That file is not a save.'); return false; }
      const [o, why] = validate(raw);
      if (!o) { toast(`Import refused: ${why}.`); return false; }
      if (String(o.seed) !== String(ctx.seed)) {
        const ok = typeof confirm === 'function' && confirm(`This save is from the valley "${o.seed}". Travel there?`);
        if (!ok) { toast(`Import refused: the save belongs to seed ${o.seed}.`); return false; }
        try { localStorage.setItem(PREFIX + o.seed, JSON.stringify(o)); } catch (e) { toast('Import failed: storage blocked.'); return false; }
        const u = new URL(location.href); u.searchParams.set('seed', o.seed); u.searchParams.delete('nosave');
        location.href = u.toString();
        return true;
      }
      apply(o);
      ctx.events.emit('save:loaded', { key });
      toast('Save imported.');
      return true;
    },
    clear() { try { localStorage.removeItem(key); } catch (_) { /* blocked */ } },
    shareUrl: () => location.origin + location.pathname + '?seed=' + encodeURIComponent(ctx.seed),
    get key() { return key; },
    get lastSaved() { return lastSaved; },
    get lastError() { return lastError; },
    get nosave() { return nosave; },
  };
  return api;
}
