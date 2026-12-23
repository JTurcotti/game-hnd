// src/society/mood.js -- OWNER D6. Needs (light), mood dynamics and the body language (expr) they drive.
// Body language reference (what each cue means, so players can learn to read cats):
//   tail up = friendly greeting; question-mark = curious/playful; low = unsure or stalking; lashing = irritated;
//   puffed (+ arched back) = frightened-defensive; wrap = settled/resting.
//   ears forward = interested; side = unsure/irritated; back = uneasy; flat = afraid or about to fight.
//   half-closed eyes and slow blinks = trust; wide pupils = fear, excitement or the hunt; whiskers forward = focus.
import { DAY_LENGTH_SEC } from '../core/types.js';
import { clamp, lerp } from './graph.js';

export const dDaysOf = (ctx, dt) => dt * (ctx.time.scale ?? 1) / DAY_LENGTH_SEC;

/** Per-day rates. Light needs: a cat who eats, naps and has company never runs low. */
const DECAY = { hunger: 0.75, energy: 0.6, social: 0.5, comfort: 0.25 };

export function updateNeeds(S, cat, dt) {
  const n = cat.needs, dd = dDaysOf(S.ctx, dt), st = cat.state;
  const kitten = cat.stage === 'kitten';
  n.hunger -= DECAY.hunger * dd * (kitten ? 1.3 : 1);
  const resting = st === 'nap' || st === 'shelter' || (cat.isPlayer && S.player.stillFor > 6);
  n.energy += (resting ? 2.4 : -DECAY.energy * (cat.motion.gait === 'run' ? 2.5 : 1)) * dd;
  const company = S.companyOf(cat);
  n.social += (company > 0 ? 1.2 * Math.min(company, 2) : -DECAY.social) * dd;
  const storm = S.ctx.weather?.state?.kind === 'storm', rain = S.ctx.weather?.state?.rain ?? (storm ? 1 : 0);
  const covered = st === 'shelter' || (cat.isPlayer && S.player.sheltered);
  n.comfort += (covered ? 1.5 : rain > 0.3 ? -3 * rain : st === 'nap' ? 1.0 : -DECAY.comfort) * dd;
  for (const k of ['hunger', 'energy', 'social', 'comfort']) n[k] = clamp(n[k], 0, 1);
}

/** Mood drifts (tau ~40 s) toward a baseline from traits, needs and context; actions and events add pulses. */
export function updateMood(S, cat, dt) {
  const m = cat.mood, t = cat.traits, n = cat.needs, ai = cat.ai;
  const k = Math.min(1, dt / 40);
  const trust = S.graph.trust(cat.id) / 100;
  const pd = ai.playerDist ?? 99;
  const near = pd < 8;
  const threat = near ? (1 - trust) * (1 - t.boldness) * (S.player.gait === 'run' ? 0.9 : 0.25) * (1 - pd / 8) : 0;
  const base = {
    fear: clamp(threat + (ai.storm && cat.state !== 'shelter' ? 0.35 : 0) + (cat.state === 'treed' ? 0.5 : 0), 0, 1),
    interest: clamp(0.25 + 0.35 * t.playfulness * n.energy + (near ? 0.25 * t.sociability : 0), 0, 1),
    contentment: clamp(0.25 + 0.3 * n.hunger + 0.2 * n.comfort + 0.15 * n.social + (near ? 0.25 * trust : 0) - 0.2 * (1 - n.energy), 0, 1),
    irritation: clamp(0.06 + 0.25 * t.irritability * (1 - n.hunger) + 0.15 * t.irritability * (1 - n.comfort) + (ai.standoff ? 0.5 : 0), 0, 1),
  };
  for (const key of ['fear', 'interest', 'contentment', 'irritation']) m[key] = clamp(lerp(m[key], base[key], k * (key === 'fear' ? 2 : 1)), 0, 1);
}

export function pulse(cat, d) {
  for (const k in d) cat.mood[k] = clamp(cat.mood[k] + d[k], 0, 1);
}

/** Timed animations driven by D6: slow blink (eyelids 0->1->0 over 1.4 s) and mouth (meow/hiss). */
export function startBlink(cat) { cat.ai.blink = 1.4; }
export function startMouth(cat, kind, dur = 0.6) { cat.ai.mouth = { kind, t: dur }; }

/** Compose expr from state + mood. Writes cat.expr (D4 smooths). */
export function composeExpr(S, cat, dt) {
  if (cat.flags?.photoHold) return;
  const e = cat.expr, m = cat.mood, ai = cat.ai, st = cat.state;
  const fear = m.fear, irr = m.irritation, int = m.interest, con = m.contentment;
  let posture = 'stand', tail = 'neutral', ears = 'neutral', eyelids = 0, pupils = 0.35, whiskers = 'neutral', puff = 0, lookAt = null;

  // ears and whiskers from the dominant feeling
  if (fear > 0.75) { ears = 'flat'; whiskers = 'back'; pupils = 1; }
  else if (fear > 0.45) { ears = 'back'; whiskers = 'back'; pupils = 0.8; }
  else if (irr > 0.6) { ears = irr > 0.8 ? 'back' : 'side'; whiskers = 'forward'; pupils = 0.55; }
  else if (int > 0.55) { ears = 'forward'; whiskers = 'forward'; pupils = 0.6; }
  else if (con > 0.65) { ears = 'neutral'; eyelids = 0.35; pupils = 0.3; }
  // tail
  if (fear > 0.8 || (fear > 0.55 && irr > 0.55)) { tail = 'puffed'; puff = clamp((fear + irr) - 0.8, 0.35, 1); }
  else if (irr > 0.55) tail = 'lashing';
  else if (fear > 0.4) tail = 'low';
  else if (int > 0.6 && (cat.traits.playfulness > 0.5 || cat.stage === 'kitten')) tail = 'question';
  else if (con > 0.6 && (ai.greet > 0 || (ai.playerDist ?? 99) < 4 && S.graph.trust(cat.id) >= 45)) tail = 'up';
  if (fear > 0.6) posture = 'crouch';
  if (fear > 0.6 && irr > 0.5) { posture = 'arch'; whiskers = 'forward'; }

  switch (st) {
    case 'nap': posture = cat.needs.comfort < 0.5 || (S.ctx.time.hour < 7 || S.ctx.time.hour > 20) ? 'curl' : (ai.napPose ?? 'lie'); tail = 'wrap'; eyelids = 1; ears = 'neutral'; whiskers = 'neutral'; pupils = 0.3; break;
    case 'shelter': posture = fear > 0.5 ? 'crouch' : 'loaf'; tail = 'wrap'; eyelids = fear > 0.5 ? 0 : 0.5; break;
    case 'groom': posture = 'groom'; tail = 'wrap'; eyelids = 0.5; break;
    case 'sit': posture = con > 0.6 ? 'loaf' : 'sit'; if (tail === 'neutral') tail = 'wrap'; break;
    case 'watch': posture = fear > 0.5 ? 'crouch' : 'sit'; lookAt = ai.watchPt ?? null; if (ears === 'neutral') ears = ai.wary ? 'back' : 'forward'; break;
    case 'hunt': {
      const stalking = ai.huntPhase === 'stalk' || ai.huntPhase === 'wiggle';
      posture = stalking ? 'crouch' : 'stand'; ears = 'forward'; whiskers = 'forward'; pupils = 0.95; tail = stalking ? 'low' : 'neutral';
      lookAt = ai.preyPt ?? null; break;
    }
    case 'eat': posture = 'crouch'; ears = 'side'; tail = 'low'; eyelids = 0.3; break;
    case 'play': posture = ai.playPhase === 'crouch' ? 'crouch' : 'stand'; tail = 'question'; ears = 'forward'; pupils = 0.85; break;
    case 'standoff': lookAt = ai.standoffPt ?? null;
      if (ai.standoffRole === 'aggressor') { posture = 'arch'; tail = 'puffed'; puff = Math.max(puff, 0.85); ears = 'side'; whiskers = 'forward'; pupils = 0.5; }
      else { posture = 'crouch'; tail = ai.backingDown ? 'low' : 'lashing'; ears = 'flat'; pupils = 1; puff = Math.max(puff, 0.4); }
      break;
    case 'treed': posture = 'crouch'; ears = ai.coax >= 2 ? 'forward' : 'back'; tail = ai.coax >= 2 ? 'question' : 'low'; pupils = 0.95; puff = ai.coax >= 2 ? 0 : 0.3; lookAt = ai.watchPt ?? null; break;
    case 'flee': posture = 'stand'; ears = 'flat'; tail = fear > 0.7 ? 'puffed' : 'low'; pupils = 1; break;
    case 'follow': if (fear < 0.4 && irr < 0.5) tail = 'up'; break;
    case 'approach': if (fear < 0.4) { tail = S.graph.befriended(cat.id) ? 'up' : 'question'; ears = 'forward'; } break;
    case 'interact': lookAt = ai.lookPt ?? null; break;
    case 'nurse': posture = 'lie'; tail = 'wrap'; eyelids = 0.6; break;
    default: break;
  }
  if (!lookAt && (ai.playerDist ?? 99) < 7 && st !== 'nap' && !cat.isPlayer) lookAt = S.headOf(S.ctx.cats.player);
  // timed: slow blink and mouth
  if (ai.blink > 0) {
    ai.blink -= dt; const p = 1 - Math.max(0, ai.blink) / 1.4;
    eyelids = Math.max(eyelids, Math.sin(Math.PI * clamp(p, 0, 1)) * 0.95);
  }
  let mouth = 'closed';
  if (ai.mouth) { mouth = ai.mouth.kind; ai.mouth.t -= dt; if (ai.mouth.t <= 0) ai.mouth = null; }
  if (st === 'standoff' && ai.standoffRole === 'aggressor' && mouth === 'closed' && ai.hissing) mouth = 'hiss';
  if (cat.isPlayer) { lookAt = S.player.lookAt; if (S.player.sitting) posture = 'sit'; }
  if (cat.flags?.treed && st !== 'treed') cat.flags.treed = false;

  e.posture = posture; e.tail = tail; e.ears = ears; e.eyelids = clamp(eyelids, 0, 1); e.pupils = pupils;
  e.whiskers = whiskers; e.mouth = mouth; e.furPuff = clamp(puff, 0, 1); e.lookAt = lookAt;
  if (ai.greet > 0) ai.greet -= dt;
}

/** Plain-English word for the dominant mood (for learned likes). */
export function moodWord(cat) {
  const m = cat.mood;
  const opts = [['scared', m.fear * 1.15], ['irritated', m.irritation * 1.1], ['curious', m.interest * 0.95], ['content', m.contentment]];
  opts.sort((a, b) => b[1] - a[1]);
  return opts[0][1] < 0.35 ? 'calm' : opts[0][0];
}
