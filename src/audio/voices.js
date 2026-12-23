// src/audio/voices.js -- OWNER D9. Synthesised cat vocals: meow, mew, purr, hiss, yowl, chirp, trill.
// Every voice is built from oscillators and noise at play time; nothing is sampled or downloaded.
// A cat's voice is stable: its pitch and timbre come from a hash of its id and its life stage.

/** Small deterministic hash -> 0..1 (cosmetic only). */
export function hashUnit(str, salt = 0) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** The voice profile of a cat: base pitch (Hz), formant shift, breathiness and roughness. */
export function voiceOf(cat) {
  const id = cat?.id || 'x';
  const stage = cat?.stage || 'adult';
  const u = hashUnit(id, 7), v = hashUnit(id, 13), w = hashUnit(id, 29);
  let pitch = 430 + u * 260;                       // adults 430-690 Hz
  if (stage === 'kitten') pitch = 900 + u * 350;
  else if (stage === 'juvenile') pitch = 640 + u * 260;
  if (cat?.sex === 'M') pitch *= 0.9;
  return { pitch, formant: 0.85 + v * 0.35, breath: 0.15 + w * 0.3, rough: hashUnit(id, 41) };
}

/** Builds and schedules one vocal on the given output node. Returns its duration in seconds. */
export function playVocal(ac, out, noise, kind, intensity, voice) {
  const t = ac.currentTime + 0.01;
  const k = Math.max(0.2, Math.min(1, intensity ?? 0.7));
  switch (kind) {
    case 'purr': return purr(ac, out, noise, t, k, voice);
    case 'hiss': return hiss(ac, out, noise, t, k);
    case 'yowl': return tonal(ac, out, noise, t, k, voice, YOWL);
    case 'chirp': return tonal(ac, out, noise, t, k, voice, CHIRP);
    case 'trill': return trill(ac, out, noise, t, k, voice);
    case 'mew': return tonal(ac, out, noise, t, k, { ...voice, pitch: Math.max(voice.pitch, 950) }, MEW);
    default: return tonal(ac, out, noise, t, k, voice, MEOW);
  }
}

// Pitch contours [time fraction, pitch multiple] and formant (vowel) contours [time fraction, F1, F2].
// A meow is "m-i-a-o-w": the mouth opens (F1 up), then closes (F1, F2 down) while the pitch rises and falls.
const MEOW = { dur: [0.55, 0.85], pitch: [[0, 0.8], [0.25, 1.15], [0.55, 1.05], [1, 0.72]],
  vowel: [[0, 600, 1700], [0.2, 900, 2300], [0.55, 1100, 1900], [1, 500, 900]], vib: 5, vibDepth: 0.012, att: 0.05 };
const MEW = { dur: [0.28, 0.42], pitch: [[0, 0.95], [0.35, 1.2], [1, 0.9]],
  vowel: [[0, 800, 2400], [0.4, 1100, 2700], [1, 700, 1800]], vib: 8, vibDepth: 0.02, att: 0.02 };
const YOWL = { dur: [1.6, 2.4], pitch: [[0, 0.55], [0.2, 0.75], [0.45, 0.62], [0.7, 0.82], [1, 0.5]],
  vowel: [[0, 500, 1000], [0.3, 750, 1300], [0.6, 600, 1100], [1, 420, 800]], vib: 6.5, vibDepth: 0.05, att: 0.25 };
const CHIRP = { dur: [0.12, 0.18], pitch: [[0, 0.9], [1, 1.45]],
  vowel: [[0, 900, 2500], [1, 1200, 3000]], vib: 0, vibDepth: 0, att: 0.01 };

function envelope(g, t, dur, peak, att) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + att);
  g.gain.setValueAtTime(peak, t + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}

function contour(param, t, dur, points, scale) {
  param.setValueAtTime(points[0][1] * scale, t);
  for (const [f, v] of points.slice(1)) param.linearRampToValueAtTime(v * scale, t + f * dur);
}

function stopAll(nodes, at) { for (const n of nodes) { try { n.stop(at); } catch (_) { /* already stopped */ } } }

/** A voiced cry: a glottal-like sawtooth pair through two moving formant filters, plus breath noise. */
function tonal(ac, out, noise, t, k, voice, shape) {
  const dur = shape.dur[0] + (shape.dur[1] - shape.dur[0]) * (0.3 + 0.7 * k) * (0.8 + voice.rough * 0.4);
  const src = ac.createOscillator(); src.type = 'sawtooth';
  const sub = ac.createOscillator(); sub.type = 'triangle';
  contour(src.frequency, t, dur, shape.pitch, voice.pitch);
  contour(sub.frequency, t, dur, shape.pitch, voice.pitch * 0.5);
  const vib = ac.createOscillator(); vib.frequency.value = shape.vib || 0.01;
  const vibG = ac.createGain(); vibG.gain.value = voice.pitch * shape.vibDepth;
  vib.connect(vibG); vibG.connect(src.frequency);

  const mix = ac.createGain(); mix.gain.value = 1;
  const subG = ac.createGain(); subG.gain.value = 0.35;
  src.connect(mix); sub.connect(subG); subG.connect(mix);

  // Breath: band-limited noise following the voice.
  const br = ac.createBufferSource(); br.buffer = noise; br.loop = true;
  br.playbackRate.value = 1; const brF = ac.createBiquadFilter(); brF.type = 'bandpass';
  brF.frequency.value = voice.pitch * 3; brF.Q.value = 0.8;
  const brG = ac.createGain(); brG.gain.value = voice.breath * 0.6;
  br.connect(brF); brF.connect(brG);

  const f1 = ac.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 5;
  const f2 = ac.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 7;
  const s = voice.formant * (voice.pitch > 850 ? 1.25 : 1);
  contour(f1.frequency, t, dur, shape.vowel.map(p => [p[0], p[1]]), s);
  contour(f2.frequency, t, dur, shape.vowel.map(p => [p[0], p[2]]), s);
  const g1 = ac.createGain(); g1.gain.value = 1.0;
  const g2 = ac.createGain(); g2.gain.value = 0.55;
  mix.connect(f1); mix.connect(f2); brG.connect(f1); brG.connect(f2);
  f1.connect(g1); f2.connect(g2);

  const env = ac.createGain(); envelope(env, t, dur, 0.55 * k, shape.att);
  g1.connect(env); g2.connect(env); env.connect(out);
  const srcs = [src, sub, vib, br];
  for (const n of srcs) n.start(t);
  stopAll(srcs, t + dur + 0.05);
  return dur;
}

/** A purr: noise pulsed at ~25 Hz through a low resonant filter, in slow inhale/exhale breaths. */
function purr(ac, out, noise, t, k, voice) {
  const dur = 3.2 + k * 1.8;
  const rate = 22 + voice.rough * 8;
  const n = ac.createBufferSource(); n.buffer = noise; n.loop = true;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; lp.Q.value = 2;
  const body = ac.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 140; body.gain.value = 9;
  const pulse = ac.createGain(); pulse.gain.value = 0;
  const lfo = ac.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = rate;
  const lfoG = ac.createGain(); lfoG.gain.value = 0.5;
  lfo.connect(lfoG); lfoG.connect(pulse.gain);
  const hum = ac.createOscillator(); hum.type = 'triangle'; hum.frequency.value = rate * 2;
  const humG = ac.createGain(); humG.gain.value = 0.12;
  hum.connect(humG); humG.connect(pulse);
  n.connect(lp); lp.connect(body); body.connect(pulse);
  const breath = ac.createGain(); breath.gain.setValueAtTime(0.0001, t);
  // Inhale is quieter and slightly faster than exhale: ~1.1 s per cycle.
  const cyc = 1.1; let tt = t;
  while (tt < t + dur - 0.2) {
    breath.gain.linearRampToValueAtTime(0.5 * k, tt + 0.15);
    breath.gain.linearRampToValueAtTime(0.32 * k, tt + cyc * 0.55);
    breath.gain.linearRampToValueAtTime(0.18 * k, tt + cyc * 0.62);
    breath.gain.linearRampToValueAtTime(0.28 * k, tt + cyc * 0.9);
    lfo.frequency.setValueAtTime(rate, tt); lfo.frequency.setValueAtTime(rate * 1.12, tt + cyc * 0.6);
    tt += cyc;
  }
  breath.gain.linearRampToValueAtTime(0.0001, t + dur);
  pulse.connect(breath); breath.connect(out);
  const srcs = [n, lfo, hum];
  for (const s of srcs) s.start(t);
  stopAll(srcs, t + dur + 0.05);
  return dur;
}

/** A hiss: a sharp onset of high noise, a slight spit, then a falling sustained breath. */
function hiss(ac, out, noise, t, k) {
  const dur = 0.6 + k * 0.7;
  const n = ac.createBufferSource(); n.buffer = noise; n.loop = true;
  const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2200;
  const pk = ac.createBiquadFilter(); pk.type = 'peaking'; pk.Q.value = 1.5; pk.gain.value = 8;
  pk.frequency.setValueAtTime(5200, t); pk.frequency.exponentialRampToValueAtTime(3400, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.7 * k, t + 0.012);           // spit
  g.gain.exponentialRampToValueAtTime(0.35 * k, t + 0.09);
  g.gain.linearRampToValueAtTime(0.3 * k, t + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(hp); hp.connect(pk); pk.connect(g); g.connect(out);
  n.start(t); n.stop(t + dur + 0.05);
  return dur;
}

/** A trill (brrrp?): a rolled, rising chirp, amplitude-modulated at ~30 Hz. */
function trill(ac, out, noise, t, k, voice) {
  const dur = 0.32 + k * 0.12;
  const o = ac.createOscillator(); o.type = 'triangle';
  o.frequency.setValueAtTime(voice.pitch * 0.7, t);
  o.frequency.linearRampToValueAtTime(voice.pitch * 1.25, t + dur);
  const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2; f.frequency.value = voice.pitch * 2;
  const am = ac.createGain(); am.gain.value = 0.5;
  const lfo = ac.createOscillator(); lfo.frequency.value = 28 + voice.rough * 6;
  const lfoG = ac.createGain(); lfoG.gain.value = 0.5; lfo.connect(lfoG); lfoG.connect(am.gain);
  const env = ac.createGain(); envelope(env, t, dur, 0.5 * k, 0.03);
  o.connect(f); f.connect(am); am.connect(env); env.connect(out);
  o.start(t); lfo.start(t); stopAll([o, lfo], t + dur + 0.05);
  return dur;
}
