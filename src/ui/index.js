// src/ui/index.js -- OWNER D9 (HUD, action wheel, journal + family tree, menus, action key dispatch).
// Contract: ui = {start(), update(dt), setVisible(v), toast(text), openPanel('journal'|'menu'|'wheel'),
//                 closePanels(), openPanelName()}. Extras: serialize/deserialize (SaveFile.ui), metIds, nameOf,
//                 photo state, act(id, target).
// D9 reads every action key except movement (E, 1-9, M, C, J, Tab, Esc, P) and calls society.playerAction.
import { injectStyle } from './style.js';
import { createHUD } from './hud.js';
import { createWheel, actionLabel } from './wheel.js';
import { createJournal } from './journal.js';
import { createMenu } from './menu.js';

const MEET_RADIUS = 7;

export function createUI(ctx) {
  let root = null, hud = null, wheel = null, journal = null, menu = null;
  let visible = true, meetClock = 0, autoMenuAt = 0;
  const met = new Map();               // id -> first absDays seen (kept in SaveFile.ui.journalSeen, in order)
  const names = new Map();             // id -> name, so the family tree can name cats no longer in the world
  const photo = { on: false, yaw: 0, pitch: 0.25, dist: 2.4, wasPaused: false };

  const safe = (what, fn) => { try { return fn(); } catch (e) { console.error(`[ui] ${what}`, e); return null; } };
  const focus = () => safe('focus', () => ctx.society.focusTarget?.()) ?? null;
  const meet = id => { if (id && id !== 'player' && !met.has(id)) met.set(id, ctx.time?.absDays ?? 0); };

  function act(id, target) {
    const res = safe('playerAction', () => ctx.society.playerAction(id, target ?? null));
    if (target) meet(target);
    if (res?.text) ui.toast(res.text);
    return res;
  }

  function releasePointer() { try { if (document.pointerLockElement) document.exitPointerLock?.(); } catch (_) { /* none */ } }

  function enterPhoto() {
    ui.closePanels();
    const cr = ctx.cameraRig || {};
    photo.on = true; photo.wasPaused = ctx.paused; ctx.paused = true;
    photo.yaw = (ctx.cats.player?.heading ?? 0) + Math.PI + (cr.yaw != null ? 0 : 0); photo.pitch = 0.2; photo.dist = 2.4;
    root.style.display = 'none';
  }
  function exitPhoto() {
    photo.on = false; ctx.paused = photo.wasPaused;
    safe('camera', () => ctx.cameraRig?.setOverride?.(null));
    root.style.display = visible ? '' : 'none';
  }
  function updatePhoto() {
    const inp = ctx.input, l = inp.look?.() || { x: 0, y: 0 };
    photo.yaw -= l.x * 0.005; photo.pitch = Math.max(-0.15, Math.min(1.35, photo.pitch + l.y * 0.004));
    const z = inp.zoom?.() || 0;
    if (z !== photo.lastZoom) { photo.dist = Math.max(0.6, Math.min(9, photo.dist * (z > (photo.lastZoom ?? z) ? 1.1 : 0.91))); photo.lastZoom = z; }
    if (inp.held('fwd')) photo.dist = Math.max(0.6, photo.dist - 0.03);
    if (inp.held('back')) photo.dist = Math.min(9, photo.dist + 0.03);
    const p = ctx.cats.player?.pos; if (!p) return;
    const t = [p.x, p.y + 0.28, p.z];
    const cp = Math.cos(photo.pitch);
    let pos = [t[0] + Math.sin(photo.yaw) * cp * photo.dist, t[1] + Math.sin(photo.pitch) * photo.dist, t[2] + Math.cos(photo.yaw) * cp * photo.dist];
    const ground = safe('height', () => ctx.world?.heightAt?.(pos[0], pos[2]));
    if (typeof ground === 'number' && pos[1] < ground + 0.12) pos[1] = ground + 0.12;
    safe('camera', () => ctx.cameraRig?.setOverride?.({ pos, target: t, fov: 45 }));
  }

  function dispatchKeys() {
    const inp = ctx.input, pr = a => inp.pressed(a);
    if (photo.on) {
      if (pr('photo') || pr('menu')) exitPhoto(); else updatePhoto();
      return;
    }
    if (pr('menu')) {
      if (performance.now() - autoMenuAt < 400) { /* the Esc that already opened it via pointer unlock */ }
      else if (ui.openPanelName()) ui.closePanels(); else ui.openPanel('menu');
    }
    if (pr('photo')) { enterPhoto(); return; }
    if (pr('journal')) { if (journal.isOpen) ui.closePanels(); else ui.openPanel('journal'); }
    if (journal.isOpen || menu.isOpen) return;
    if (pr('target')) { safe('cycle', () => ctx.society.cycleTarget?.()); if (wheel.isOpen) wheel.open(focus() ?? wheel.target); }
    if (pr('interact')) {
      if (wheel.isOpen) wheel.close();
      else { const t = focus(); if (t) { meet(t); ui.openPanel('wheel'); } else ui.toast('No cat is close enough. Walk up slowly, from the front.'); }
    }
    for (let i = 1; i <= 9; i++) {
      if (!pr('action' + i)) continue;
      if (wheel.isOpen) wheel.pick(i - 1);
      else {                         // quick pick without opening the wheel, in the wheel's order
        const t = focus(); if (!t) continue;
        const list = safe('actions', () => ctx.society.availableActions(t)) || [];
        const ord = [...list.filter(a => a.enabled), ...list.filter(a => !a.enabled)];
        const a = ord[i - 1];
        if (a?.enabled) act(a.id, t); else if (a) ui.toast(a.reason || `${actionLabel(a)} is not possible now.`);
      }
    }
    if (pr('meow')) act('meow', focus());
    if (pr('sit')) act('sit', focus());
  }

  function prompts(target) {
    const out = [];
    const pl = ctx.cats.player;
    if (wheel.isOpen) return [['1-9', 'choose'], ['E', 'close']];
    const cat = target && ctx.cats.get(target);
    if (cat) {
      const tr = ctx.society.graph?.trust?.(target) ?? 0;
      if (pl?.carrying) out.push(['E', `share with ${cat.name}`]);
      else out.push(['E', `${tr >= 60 ? 'be with' : met.has(target) ? 'greet' : 'meet'} ${cat.name}`]);
    }
    const nodes = safe('climb', () => pl && ctx.climb?.nodesNear?.(pl.pos, 1.3)) || [];
    const fwd = pl ? [Math.sin(pl.heading), Math.cos(pl.heading)] : [0, 1];
    if (pl && nodes.some(n => { const p = n.pos || n; const dy = (p.y ?? 0) - pl.pos.y, dx = p.x - pl.pos.x, dz = p.z - pl.pos.z;
      return dy > 0.25 && dx * fwd[0] + dz * fwd[1] > 0; })) out.push(['Space', 'climb']);
    if (pl && ctx.input.held('sneak')) {
      const prey = safe('prey', () => ctx.society.prey?.list?.()) || [];
      if (prey.some(q => q.pos && Math.hypot(q.pos.x - pl.pos.x, q.pos.z - pl.pos.z) < 3 && q.state !== 'caught')) out.push(['Space', 'pounce']);
    }
    return out;
  }

  function trackMeetings() {
    meetClock -= 1 / 60; if (meetClock > 0) return; meetClock = 0.5;
    const pl = ctx.cats.player; if (!pl) return;
    for (const c of ctx.cats.near?.(pl.pos, MEET_RADIUS) || []) if (!c.isPlayer && c.id !== 'player') meet(c.id);
  }

  function hookEvents() {
    const on = (n, f) => ctx.events.on(n, p => safe(n, () => f(p || {})));
    on('ui:toast', p => ui.toast(p.text));
    on('cat:spawn', p => { if (p.cat?.name) names.set(p.id, p.cat.name); });
    on('social:befriend', p => { meet(p.id); ui.toast(`${nameOf(p.id)} trusts you now.`); });
    on('social:learn', p => ui.toast(`Journal: ${p.fact}`));
    on('social:action', p => { if (p.actor === 'player' && p.target) meet(p.target); });
    on('social:introduce', p => {
      const o = p.outcome === 'friends' ? 'took to each other' : p.outcome === 'rivals' ? 'did not get on' : 'were polite';
      ui.toast(`${nameOf(p.a)} and ${nameOf(p.b)} ${o}.`);
    });
    on('cat:born', p => ui.toast(`A kitten was born to ${nameOf(p.motherId)}.`));
    on('cat:grow', p => { if (met.has(p.id)) ui.toast(`${nameOf(p.id)} is ${p.stage === 'adult' ? 'all grown up' : 'growing up'}.`); });
    for (const n of ['arc:offer', 'arc:start', 'arc:stage', 'arc:complete', 'arc:fail']) on(n, p => { if (p.text) ui.toast(p.text); });
    on('standing:change', p => {
      if (p.level && p.from && p.level !== p.from) ui.toast(`${safe('colony', () => ctx.society.colony(p.colonyId)?.name) || 'The colony'} now sees you as ${p.level}.`);
    });
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && !photo.on && !ui.openPanelName() && ctx.started && visible) {
        autoMenuAt = performance.now(); ui.openPanel('menu');
      }
    });
  }

  const nameOf = id => ctx.cats.get(id)?.name || names.get(id) || (id === 'player' ? 'you' : 'a cat');

  const ui = {
    start() {
      injectStyle();
      const host = document.getElementById('ui-root');
      host.innerHTML = '';
      root = document.createElement('div'); root.id = 'wv-hud'; root.style.cssText = 'position:absolute;inset:0';
      host.appendChild(root);
      hud = createHUD(ctx, root);
      wheel = createWheel(ctx, root, (id, t) => act(id, t));
      journal = createJournal(ctx, root, ui);
      menu = createMenu(ctx, root, ui);
      for (const c of ctx.cats.all()) if (c.name) names.set(c.id, c.name);
      hookEvents();
    },
    update(dt) {
      if (!root) return;
      try {
        dispatchKeys();
        if (photo.on) return;
        trackMeetings();
        const target = wheel.isOpen ? wheel.target : focus();
        wheel.update();
        hud.setPrompt(ui.openPanelName() && !wheel.isOpen ? [] : prompts(target));
        hud.update({ target, wheelOpen: wheel.isOpen, panelOpen: journal.isOpen || menu.isOpen });
      } catch (e) { console.error('[ui]', e); }
    },
    setVisible(v) {
      visible = !!v;
      const host = document.getElementById('ui-root'); if (host) host.style.display = visible ? '' : 'none';
    },
    toast(text) { hud?.toast(text); },
    openPanel(name) {
      if (name !== 'wheel') wheel?.close();
      if (name !== 'journal') journal?.close();
      if (name !== 'menu') menu?.close();
      if (name === 'journal') { journal.open(); releasePointer(); }
      else if (name === 'menu') { menu.open(); releasePointer(); }
      else if (name === 'wheel') { const t = focus(); if (t) wheel.open(t); }
    },
    closePanels() { wheel?.close(); journal?.close(); menu?.close(); },
    openPanelName: () => (journal?.isOpen ? 'journal' : menu?.isOpen ? 'menu' : wheel?.isOpen ? 'wheel' : null),
    serialize: () => ({ journalSeen: [...met.keys()] }),
    deserialize(o) {
      met.clear();
      for (const id of o?.journalSeen || []) met.set(id, 0);
      if (journal?.isOpen) journal.render();
    },
    metIds: () => [...met.keys()],
    nameOf,
    act,
    get photo() { return photo.on; },
    get journal() { return journal; },
    get menu() { return menu; },
    get wheel() { return wheel; },
    lastShareUrl: null,
  };
  return ui;
}
