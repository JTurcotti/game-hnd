// src/audio/ambience.js -- OWNER D9. The valley's soundscape: wind, rain, thunder, birdsong, crickets, stream.
// Continuous beds are noise sources whose gains and filters follow the world each update; birds, crickets'
// chirp groups, raindrop ticks and thunder are scheduled one-shots. Cosmetic randomness only (Math.random).

const smooth = (p, v, t, tc = 0.4) => p.setTargetAtTime(v, t, tc);
const clamp01 = v => Math.max(0, Math.min(1, v));

export function makeNoise(ac, kind = 'white', seconds = 4) {
  const len = Math.floor(ac.sampleRate * seconds);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'pink') {
      b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
    } else if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    else d[i] = w;
  }
  return buf;
}

function loopSource(ac, buf, rate = 1) {
  const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
  s.loopStart = Math.random() * 2; s.start(0, Math.random() * buf.duration); return s;
}

export function createAmbience(ac, out, noise) {
  const now = () => ac.currentTime;
  const bus = ac.createGain(); bus.gain.value = 1; bus.connect(out);

  // --- wind: a low rumble and an airy whistle, both swelling with gusts ---
  const windLow = loopSource(ac, noise.brown, 0.8);
  const wlF = ac.createBiquadFilter(); wlF.type = 'lowpass'; wlF.frequency.value = 300;
  const wlG = ac.createGain(); wlG.gain.value = 0;
  windLow.connect(wlF); wlF.connect(wlG); wlG.connect(bus);
  const windHi = loopSource(ac, noise.pink, 1);
  const whF = ac.createBiquadFilter(); whF.type = 'bandpass'; whF.frequency.value = 900; whF.Q.value = 3;
  const whG = ac.createGain(); whG.gain.value = 0;
  const whPan = ac.createStereoPanner(); windHi.connect(whF); whF.connect(whG); whG.connect(whPan); whPan.connect(bus);
  // leaves rustle: higher filtered noise, mostly when trees are around (always lightly)
  const leaves = loopSource(ac, noise.white, 1);
  const lvF = ac.createBiquadFilter(); lvF.type = 'bandpass'; lvF.frequency.value = 4200; lvF.Q.value = 0.7;
  const lvG = ac.createGain(); lvG.gain.value = 0;
  leaves.connect(lvF); lvF.connect(lvG); lvG.connect(bus);

  // --- rain: a hiss bed plus individual drop ticks ---
  const rain = loopSource(ac, noise.white, 1);
  const rF = ac.createBiquadFilter(); rF.type = 'highpass'; rF.frequency.value = 900;
  const rPk = ac.createBiquadFilter(); rPk.type = 'peaking'; rPk.frequency.value = 3000; rPk.gain.value = -4;
  const rG = ac.createGain(); rG.gain.value = 0;
  rain.connect(rF); rF.connect(rPk); rPk.connect(rG); rG.connect(bus);
  const rainLow = loopSource(ac, noise.pink, 0.6);
  const rlF = ac.createBiquadFilter(); rlF.type = 'lowpass'; rlF.frequency.value = 500;
  const rlG = ac.createGain(); rlG.gain.value = 0;
  rainLow.connect(rlF); rlF.connect(rlG); rlG.connect(bus);

  // --- stream: several narrow bands of pink noise with wandering centres (the burble) ---
  const streamG = ac.createGain(); streamG.gain.value = 0; streamG.connect(bus);
  const bands = [];
  for (let i = 0; i < 4; i++) {
    const s = loopSource(ac, noise.pink, 1);
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 6 + i * 2; f.frequency.value = 500 + i * 400;
    const g = ac.createGain(); g.gain.value = 0.9;
    s.connect(f); f.connect(g); g.connect(streamG);
    bands.push({ f, g, base: 420 + i * 380 });
  }
  const streamBed = loopSource(ac, noise.pink, 1);
  const sbF = ac.createBiquadFilter(); sbF.type = 'lowpass'; sbF.frequency.value = 1200;
  const sbG = ac.createGain(); sbG.gain.value = 0.25; streamBed.connect(sbF); sbF.connect(sbG); sbG.connect(streamG);

  // --- crickets: steady carriers whose gain is pulsed in chirp groups by the scheduler ---
  const crickets = [];
  const crG = ac.createGain(); crG.gain.value = 0; crG.connect(bus);
  for (let i = 0; i < 3; i++) {
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = 4300 + i * 370 + Math.random() * 120;
    const g = ac.createGain(); g.gain.value = 0;
    const p = ac.createStereoPanner(); p.pan.value = (i - 1) * 0.7;
    o.connect(g); g.connect(p); p.connect(crG); o.start();
    crickets.push({ g, next: 0, rate: 0.5 + Math.random() * 0.5, pulses: 3 + i });
  }

  let gust = 0, gustTarget = 0, nextBird = 0, nextDrop = 0;

  /** One bird phrase at a random place around the listener. Three song shapes. */
  function bird(level) {
    const t = now() + 0.02;
    const pan = ac.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8;
    const g = ac.createGain(); g.gain.value = (0.05 + Math.random() * 0.07) * level;
    pan.connect(g); g.connect(bus);
    const kind = Math.random();
    const notes = [];
    if (kind < 0.45) {                    // a warbler: a quick run of falling-rising notes
      const base = 3000 + Math.random() * 1800; let tt = t;
      for (let i = 0, n = 5 + Math.floor(Math.random() * 7); i < n; i++) {
        const f0 = base * (1 + Math.sin(i * 1.7) * 0.15), d = 0.05 + Math.random() * 0.04;
        notes.push([tt, d, f0, f0 * (0.85 + Math.random() * 0.4)]); tt += d + 0.02;
      }
    } else if (kind < 0.8) {              // a blackbird-like fluting phrase: fewer, longer, lower notes
      const base = 1700 + Math.random() * 900; let tt = t;
      for (let i = 0, n = 3 + Math.floor(Math.random() * 3); i < n; i++) {
        const d = 0.12 + Math.random() * 0.18, f0 = base * (0.8 + Math.random() * 0.5);
        notes.push([tt, d, f0, f0 * (1 + (Math.random() - 0.5) * 0.3)]); tt += d + 0.05 + Math.random() * 0.08;
      }
    } else {                              // a wood pigeon: low soft coos, "coo-COO-coo"
      const base = 430 + Math.random() * 60; let tt = t;
      for (const [d, m] of [[0.35, 1], [0.55, 1.08], [0.3, 0.97]]) { notes.push([tt, d, base * m, base * m * 0.92, true]); tt += d + 0.12; }
      g.gain.value *= 1.8;
    }
    for (const [tt, d, f0, f1, soft] of notes) {
      const o = ac.createOscillator(); o.type = soft ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(f0, tt); o.frequency.exponentialRampToValueAtTime(f1, tt + d);
      const e = ac.createGain(); e.gain.setValueAtTime(0.0001, tt);
      e.gain.linearRampToValueAtTime(1, tt + Math.min(0.02, d * 0.3)); e.gain.exponentialRampToValueAtTime(0.0001, tt + d);
      o.connect(e); e.connect(pan); o.start(tt); o.stop(tt + d + 0.02);
    }
  }

  function drop(level) {
    const t = now() + Math.random() * 0.05;
    const s = ac.createBufferSource(); s.buffer = noise.white;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800 + Math.random() * 3500; f.Q.value = 8;
    const g = ac.createGain(); g.gain.setValueAtTime(0.25 * level, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    const p = ac.createStereoPanner(); p.pan.value = Math.random() * 2 - 1;
    s.connect(f); f.connect(g); g.connect(p); p.connect(bus); s.start(t, Math.random() * 3); s.stop(t + 0.05);
  }

  /** Thunder: a crack (for close strikes), then a long low roll that grumbles. */
  function thunder(intensity = 1) {
    const close = Math.random() < 0.35 * intensity;
    const delay = close ? 0.15 + Math.random() * 0.4 : 0.8 + Math.random() * 2.5;
    const t = now() + delay, dur = 3 + Math.random() * 3.5;
    const s = ac.createBufferSource(); s.buffer = noise.brown; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(close ? 1800 : 500, t); f.frequency.exponentialRampToValueAtTime(90, t + dur);
    const g = ac.createGain(); const peak = (close ? 1.1 : 0.7) * Math.max(0.4, intensity);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + (close ? 0.03 : 0.4));
    for (let i = 1; i < 6; i++) g.gain.linearRampToValueAtTime(peak * (0.35 + Math.random() * 0.6) * (1 - i / 7), t + dur * i / 6);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 3); s.stop(t + dur + 0.1);
  }

  /**
   * @param {object} env {wind:0..1, rain:0..1, day:0..1 (birds), night:0..1 (crickets), stream:0..1, dt}
   */
  function update(env) {
    const t = now();
    // gusts: a slow random walk towards a new target every few seconds
    if (Math.random() < env.dt * 0.4) gustTarget = Math.random();
    gust += (gustTarget - gust) * Math.min(1, env.dt * 0.8);
    const w = clamp01(env.wind), wg = w * (0.6 + 0.6 * gust);
    smooth(wlG.gain, 0.05 + 0.45 * wg, t, 0.6);
    smooth(wlF.frequency, 180 + 420 * wg, t, 0.6);
    smooth(whG.gain, 0.012 + 0.12 * wg * wg, t, 0.5);
    smooth(whF.frequency, 500 + 900 * wg + 300 * Math.sin(t * 0.37), t, 0.5);
    smooth(whPan.pan, Math.sin(t * 0.11) * 0.6, t, 1);
    smooth(lvG.gain, 0.01 + 0.06 * wg, t, 0.4);
    const r = clamp01(env.rain);
    smooth(rG.gain, 0.28 * r, t, 1); smooth(rlG.gain, 0.35 * r, t, 1);
    if (r > 0.05 && t > nextDrop) { drop(r); nextDrop = t + 0.04 + (1 - r) * 0.4 * Math.random(); }
    // stream: wandering band centres make the water "talk"
    smooth(streamG.gain, 0.22 * clamp01(env.stream), t, 0.8);
    for (const b of bands) {
      if (Math.random() < env.dt * 9) smooth(b.f.frequency, b.base * (0.7 + Math.random() * 0.9), t, 0.03);
    }
    // birds: dawn chorus loudest, quiet in rain and at night
    const birdLevel = clamp01(env.day) * (1 - r * 0.85);
    if (birdLevel > 0.05 && t > nextBird) {
      bird(birdLevel);
      nextBird = t + (0.8 + Math.random() * 4.5) / (0.4 + birdLevel * (env.dawn ? 2 : 1));
    }
    // crickets: chirp groups at each cricket's own rate
    const cl = clamp01(env.night) * (1 - r * 0.7);
    smooth(crG.gain, 0.03 * cl, t, 1.5);
    if (cl > 0.02) for (const c of crickets) {
      if (t < c.next) continue;
      for (let i = 0; i < c.pulses; i++) {
        const tt = t + 0.02 + i * 0.045;
        c.g.gain.setValueAtTime(0, tt); c.g.gain.linearRampToValueAtTime(1, tt + 0.008);
        c.g.gain.linearRampToValueAtTime(0, tt + 0.03);
      }
      c.next = t + c.rate * (0.85 + Math.random() * 0.3);
    }
  }

  return { update, thunder, bird, bus };
}
