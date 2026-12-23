// src/audio/index.js -- OWNER D9 (Audio). All sound is synthesised with WebAudio at run time.
// Contract: audio = {start(), update(dt), setMuted(v), running}. Extras: muted, stats, env, unlock (tests).
// The AudioContext is created and resumed on the first user gesture (browsers require one).
import { playVocal, voiceOf } from './voices.js';
import { createAmbience, makeNoise } from './ambience.js';

const MAX_VOICES = 8;
const HEAD_Y = 0.3;
const LEVEL = 0.8;

export function createAudio(ctx) {
  let ac = null, master = null, voicesBus = null, amb = null, noise = null;
  let muted = false, active = 0, streamLevel = 0, streamClock = 0, lastT = 0;
  const stats = { vocals: 0, thunder: 0, dropped: 0, byKind: {} };
  const env = { wind: 0, rain: 0, day: 0, dawn: false, night: 0, stream: 0, dt: 0 };

  function build() {
    if (ac) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ac = new AC(); } catch (e) { console.warn('[audio] no AudioContext', e); return; }
    noise = { white: makeNoise(ac, 'white'), pink: makeNoise(ac, 'pink'), brown: makeNoise(ac, 'brown') };
    master = ac.createGain(); master.gain.value = muted ? 0 : LEVEL;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp); comp.connect(ac.destination);
    // A short procedural impulse: open-air early reflections off trees and walls.
    const verb = ac.createConvolver(); verb.buffer = impulse(1.4);
    const wet = ac.createGain(); wet.gain.value = 0.18;
    verb.connect(wet); wet.connect(master);
    voicesBus = ac.createGain(); voicesBus.connect(master); voicesBus.connect(verb);
    const ambBus = ac.createGain(); ambBus.gain.value = 0.9; ambBus.connect(master);
    amb = createAmbience(ac, ambBus, noise);
    const ambVerb = ac.createGain(); ambVerb.gain.value = 0.25; amb.bus.connect(ambVerb); ambVerb.connect(verb);
  }

  function impulse(sec) {
    const len = Math.floor(ac.sampleRate * sec), b = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 300 ? i / 300 : 1);
    }
    return b;
  }

  function gesture() {
    build();
    if (ac && ac.state !== 'running') ac.resume().catch(() => {});
  }

  function setPos(node, x, y, z) {
    if (node.positionX) { node.positionX.value = x; node.positionY.value = y; node.positionZ.value = z; }
    else node.setPosition(x, y, z);
  }

  function vocal({ id, kind, intensity } = {}) {
    if (!ac || ac.state !== 'running' || muted || active >= MAX_VOICES) { stats.dropped++; return; }
    try {
      const cat = ctx.cats?.get?.(id);
      const p = ac.createPanner();
      p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 1.5; p.rolloffFactor = 1.1; p.maxDistance = 80;
      if (cat?.pos) setPos(p, cat.pos.x, cat.pos.y + HEAD_Y, cat.pos.z);
      p.connect(voicesBus);
      const dur = playVocal(ac, p, noise.white, kind, intensity, voiceOf(cat));
      active++; stats.vocals++; stats.byKind[kind] = (stats.byKind[kind] || 0) + 1;
      setTimeout(() => { active--; try { p.disconnect(); } catch (_) { /* gone */ } }, (dur + 0.6) * 1000);
    } catch (e) { console.error('[audio] vocal', e); }
  }

  /** The listener follows the camera: position plus forward and up vectors. */
  function placeListener() {
    const cam = ctx.camera; if (!cam) return;
    const L = ac.listener, e = cam.matrixWorld.elements;
    const v = [e[12], e[13], e[14], -e[8], -e[9], -e[10], e[4], e[5], e[6]];
    if (L.positionX) {
      const ps = [L.positionX, L.positionY, L.positionZ, L.forwardX, L.forwardY, L.forwardZ, L.upX, L.upY, L.upZ];
      ps.forEach((p, i) => { p.value = v[i]; });
    } else { L.setPosition(v[0], v[1], v[2]); L.setOrientation(v[3], v[4], v[5], v[6], v[7], v[8]); }
  }

  /** Nearness to running water, sampled on rings around the player every half second. */
  function sampleStream(pos) {
    const w = ctx.world; if (!w?.waterAt) return 0;
    let best = 0;
    try {
      const here = w.waterAt(pos.x, pos.z);
      if (here) return here.kind === 'stream' ? 1 : 0.4;
      for (const r of [6, 14, 24]) for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + r * 0.1;
        const h = w.waterAt(pos.x + Math.sin(a) * r, pos.z + Math.cos(a) * r);
        if (h) best = Math.max(best, (h.kind === 'stream' ? 1 : 0.35) * (1 - r / 30));
      }
    } catch (e) { return 0; }
    return best;
  }

  function computeEnv(dt) {
    const ws = ctx.weather?.state || {};
    env.wind = Math.min(1, (ws.wind?.speed ?? 2) / 12);
    env.rain = ws.rain ?? 0;
    const h = ctx.time?.hour ?? 12;
    // Birds from 5 to 20.5 h with a dawn chorus 5-8 h; crickets from 20 to 5.5 h.
    const dayRamp = h < 5 || h > 20.5 ? 0 : Math.min(1, (h - 5) / 0.8, (20.5 - h) / 1.5);
    env.dawn = h >= 5 && h < 8;
    env.day = dayRamp * (env.dawn ? 1 : 0.55);
    env.night = h >= 20 ? Math.min(1, h - 20) : h < 5.5 ? Math.min(1, (5.5 - h) / 0.8) : 0;
    env.dt = dt;
  }

  return {
    start() {
      for (const ev of ['pointerdown', 'keydown', 'mousedown']) addEventListener(ev, gesture, { capture: true });
      ctx.events.on('cat:vocal', vocal);
      ctx.events.on('lightning', p => {
        if (ac && ac.state === 'running' && !muted) { amb.thunder(p?.intensity ?? 1); stats.thunder++; }
      });
    },
    /** Runs in real time (the frame dt is 0 while paused); while paused no new birds or crickets start. */
    update(dt) {
      if (!ac || ac.state !== 'running') return;
      try {
        const t = ac.currentTime, real = Math.min(0.1, Math.max(0, t - lastT)); lastT = t;
        placeListener();
        streamClock -= real;
        const pl = ctx.cats?.player;
        if (pl && streamClock <= 0) { streamLevel = sampleStream(pl.pos); streamClock = 0.5; }
        computeEnv(real);
        env.stream = streamLevel;
        if (ctx.paused) { env.day = 0; env.night = 0; }
        amb.update(env);
      } catch (e) { console.error('[audio]', e); }
    },
    setMuted(v) {
      muted = !!v;
      if (master) master.gain.setTargetAtTime(muted ? 0 : LEVEL, ac.currentTime, 0.05);
    },
    get muted() { return muted; },
    get running() { return !!ac && ac.state === 'running'; },
    unlock: gesture,
    stats, env,
  };
}
