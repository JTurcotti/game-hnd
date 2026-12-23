// src/society/actions.js -- OWNER D6. The player's social actions, their outcome table, learned likes, introductions.
// Outcome table: each action has a "fit" in -1..1 from the cat's traits, mood, trust and life stage.
//   fit >= 0.30 -> liked     (+4..+10 trust, scaled by sociability and by repetition)
//   fit >= -0.10 -> neutral  (0)
//   otherwise    -> disliked (-5..-12); a scared timid cat flees, an irritated or irritable cat hisses.
// What works where (the thing players learn):
//   slowBlink  safe almost always; best when content, also soothes a scared cat; useless on an irritated cat.
//   sit        the right move with timid or scared cats; bores a playful, curious one.
//   sniff      fine for sociable, curious cats; rude to scared or irritated ones.
//   headBump   needs a sociable, content cat and some trust; with an irritated cat it earns a hiss.
//   groom      the most intimate: needs real trust, otherwise neutral or worse.
//   playPounce playful cats and kittens love it when they have energy; elders and grumpy cats do not.
//   meow       sociable cats and kittens answer; a mild greeting for the rest.
//   hiss       always disliked.  backOff: liked when the cat is scared or irritated (you gave it space).
//   Touch actions (sniff, headBump, groom, playPounce) lose fit when repeated quickly (over-handling).
import { ACTIONS, TRUST, RELATION, PLAYER_ID } from '../core/types.js';
import { hash01, hashString } from '../core/rng.js';
import { clamp, dist2d, facingCos } from './graph.js';
import { pulse, startBlink, startMouth, moodWord } from './mood.js';

const LABEL = { sniff: 'Sniff', slowBlink: 'Slow blink', headBump: 'Head-bump', groom: 'Groom', playPounce: 'Play-pounce',
  meow: 'Meow', sit: 'Sit', hiss: 'Hiss', backOff: 'Back off', lead: 'Lead', stopLead: 'Stop leading', sharePrey: 'Share prey', introduce: 'Introduce' };
const KEY = { sniff: '1', slowBlink: '2', headBump: '3', groom: '4', playPounce: '5', hiss: '6', backOff: '7', lead: '8', stopLead: '8',
  sharePrey: '9', introduce: 'E', meow: 'M', sit: 'C' };
const RANGE = { sniff: 2.0, slowBlink: 6, headBump: 2.0, groom: 2.0, playPounce: 2.8, hiss: 4.5, backOff: 6, lead: 6, sharePrey: 2.6, introduce: 4.5, meow: 9, sit: 6 };
const PHRASE = { sniff: 'sniffing', slowBlink: 'slow blinks', headBump: 'head-bumps', groom: 'grooming', playPounce: 'play-pounces',
  meow: 'meows', sit: 'you sitting quietly nearby', backOff: 'space', sharePrey: 'shared prey' };
const TOUCH = new Set(['sniff', 'headBump', 'groom', 'playPounce']);
const NO_TARGET = new Set(['meow', 'sit', 'sharePrey', 'stopLead']);

export function fitOf(action, c, S) {
  const t = c.traits, m = c.mood, tt = S.graph.trust(c.id) / 100, kit = c.stage === 'kitten' ? 1 : 0, eld = c.stage === 'elder' ? 1 : 0;
  const { fear, irritation: irr, interest: int, contentment: con } = m;
  switch (action) {
    case 'sniff': return 0.15 + 0.35 * t.sociability + 0.3 * int + 0.3 * tt - 0.9 * fear - 0.7 * irr;
    case 'slowBlink': return 0.45 + 0.35 * con + 0.2 * fear - 0.55 * irr;
    case 'headBump': return -0.35 + 0.6 * t.sociability + 0.4 * con + 0.7 * tt - 1.1 * irr - 1.0 * fear;
    case 'groom': return -0.55 + 0.55 * t.sociability + 0.45 * con + 1.0 * tt - 1.2 * irr - 0.9 * fear;
    case 'playPounce': return -0.45 + 1.0 * t.playfulness + 0.35 * int + 0.25 * c.needs.energy + 0.4 * kit - 0.9 * irr - 0.8 * fear - 0.4 * eld;
    case 'meow': return 0.1 + 0.3 * t.sociability + 0.3 * int + 0.3 * kit - 0.4 * irr - 0.2 * fear;
    case 'sit': return 0.35 + 0.45 * fear + 0.25 * (1 - t.boldness) - 0.3 * int * t.playfulness - 0.3 * irr;
    case 'backOff': return fear + irr > 0.7 ? 0.45 : 0.1;
    case 'hiss': return -0.6 - 0.4 * (1 - t.boldness);
    default: return 0;
  }
}

export function createActions(S) {
  const { ctx } = S;
  let manual = null, manualUntil = 0;

  const P = () => ctx.cats.player;
  const d3 = (a, b) => Math.hypot(a.pos.x - b.pos.x, (a.pos.y - b.pos.y) * 0.7, a.pos.z - b.pos.z);

  function focusTarget() {
    const p = P(); if (!p) return null;
    if (manual && S.t < manualUntil) { const c = ctx.cats.get(manual); if (c && d3(c, p) <= 6) return manual; }
    let best = null, bs = Infinity;
    for (const c of ctx.cats.npcs()) {
      const d = d3(c, p); if (d > 4) continue;
      const f = facingCos(p, c.pos);
      const s = d * (f > 0.25 ? 1 : 2.5) - (c.state === 'treed' ? 1 : 0);
      if ((f > 0.25 || d < 1.6) && s < bs) { bs = s; best = c.id; }
    }
    return best;
  }
  function cycleTarget() {
    const p = P(); const list = ctx.cats.near(p.pos, 6, c => !c.isPlayer).map(c => c.id);
    if (!list.length) { manual = null; return null; }
    const cur = focusTarget(), i = list.indexOf(cur);
    manual = list[(i + 1) % list.length]; manualUntil = S.t + 8; return manual;
  }

  function followerNear(target) {
    const p = P();
    return S.followers(PLAYER_ID).map(id => ctx.cats.get(id)).filter(f => f && f.id !== target.id && dist2d(f.pos, target.pos) <= 4.5 && dist2d(f.pos, p.pos) < 12)
      .sort((a, b) => dist2d(a.pos, target.pos) - dist2d(b.pos, target.pos))[0] ?? null;
  }

  function check(id, c) {
    const p = P();
    if (id === 'sharePrey' && !p.carrying) return 'carry prey first';
    if (id === 'stopLead') return S.followers(PLAYER_ID).length ? null : 'nobody is following you';
    if (!c) return NO_TARGET.has(id) ? null : 'no cat in front of you';
    const d = d3(c, p);
    if (RANGE[id] && d > RANGE[id] && !NO_TARGET.has(id)) return 'too far away';
    if ((c.ai.cool?.[id] ?? 0) > S.t) return 'give it a moment';
    if (c.state === 'treed' && !['slowBlink', 'meow', 'sit', 'lead', 'backOff'].includes(id)) return 'it is up a tree';
    if (c.state === 'flee' && id !== 'backOff' && id !== 'sit' && id !== 'meow') return 'it is running away';
    if (id === 'lead') {
      if (S.leaderOf(c.id) === PLAYER_ID) return 'already following you';
      if (c.state === 'treed') return (c.ai.coax ?? 0) >= 2 ? null : 'coax it first (meow, slow blink)';
      const need = c.stage === 'kitten' ? 40 : TRUST.BEFRIEND;
      return S.graph.trust(c.id) >= need ? null : `needs trust ${need}`;
    }
    if (id === 'introduce') return followerNear(c) ? null : 'bring a following friend close';
    return null;
  }

  function availableActions(targetId) {
    const c = targetId ? ctx.cats.get(targetId) : (focusTarget() ? ctx.cats.get(focusTarget()) : null);
    return ACTIONS.map(id => { const r = check(id, c); return { id, label: LABEL[id], enabled: !r, reason: r ?? '', key: KEY[id] }; });
  }

  function textFor(id, c, outcome) {
    const n = c.name, her = c.sex === 'F' ? 'her' : 'his';
    const T = {
      liked: { sniff: `${n} touches noses with you.`, slowBlink: `${n} slow-blinks back.`, headBump: `${n} leans into the head-bump and purrs.`,
        groom: `${n} closes ${her} eyes while you groom ${her} ears.`, playPounce: `${n} bounces into a game!`, meow: `${n} chirps back at you.`,
        sit: `${n} relaxes a little as you sit.`, backOff: `${n} settles once you give ${her} space.`, sharePrey: `${n} accepts your gift happily.` },
      neutral: { sniff: `${n} sniffs back, unimpressed.`, slowBlink: `${n} watches you without blinking.`, headBump: `${n} tolerates the bump.`,
        groom: `${n} shifts away from your tongue.`, playPounce: `${n} is not in the mood to play.`, meow: `${n} flicks an ear at you.`,
        sit: `${n} glances at you.`, backOff: `${n} barely notices.`, sharePrey: `${n} sniffs the gift.` },
      disliked: { sniff: `${n} pulls back from your nose.`, headBump: `${n} stiffens at the bump.`, groom: `${n} squirms away.`,
        playPounce: `${n} swats you off.`, meow: `${n} turns ${her} back.`, sit: `${n} eyes you warily.`, hiss: `${n} shrinks from your hiss.`, slowBlink: `${n} stares hard.` },
    };
    if (outcome === 'hissed') return `${n} flattens ${her} ears and hisses!`;
    if (outcome === 'fled') return `${n} bolts away!`;
    return T[outcome]?.[id] ?? `${n} reacts.`;
  }

  function interacted(c) {
    c.ai.interactUntil = S.t + 8; c.ai.lookPt = S.headOf(P());
    S.setFocusFor(c, 2.5);
  }

  /** NPC visible response to an outcome (body language, vocal, state). */
  function respond(c, id, outcome) {
    const g = S.graph;
    if (outcome === 'liked') {
      pulse(c, { contentment: 0.1, interest: 0.05, fear: -0.12, irritation: -0.06 });
      if (id === 'slowBlink') setTimeout0(c, 0.4, () => startBlink(c));
      if ((id === 'headBump' || id === 'groom' || id === 'sharePrey') && g.trust(c.id) >= 35) S.vocal(c, 'purr', c.mood.contentment);
      if (id === 'meow') S.vocal(c, c.stage === 'kitten' ? 'mew' : g.befriended(c.id) ? 'trill' : 'chirp', 0.6);
      if (id === 'playPounce') { c.ai.playUntil = S.t + 7; c.ai.playWith = PLAYER_ID; }
    } else if (outcome === 'neutral') {
      pulse(c, { interest: -0.03 });
    } else {
      pulse(c, { irritation: 0.22, fear: c.traits.boldness < 0.5 ? 0.25 : 0.1, contentment: -0.12 });
      if (outcome === 'hissed') { S.vocal(c, 'hiss', 0.8); startMouth(c, 'hiss', 0.9); }
      if (outcome === 'fled') S.startFlee(c, S.ctx.cats.player.pos, 4 + 3 * (1 - c.traits.boldness));
    }
  }
  function setTimeout0(c, d, fn) { (c.ai.timers ??= []).push({ t: S.t + d, fn }); }

  function playerAction(actionId, targetId) {
    const p = P();
    if (!ACTIONS.includes(actionId)) return { ok: false, outcome: 'na', trustDelta: 0, text: 'unknown action' };
    if (targetId === undefined || targetId === null) targetId = NO_TARGET.has(actionId) && actionId !== 'sharePrey' ? null : focusTarget();
    let c = targetId ? ctx.cats.get(targetId) : null;
    if (!c && (actionId === 'meow' || actionId === 'sit')) {
      const f = focusTarget() ?? ctx.cats.near(p.pos, RANGE[actionId], x => !x.isPlayer)[0]?.id; c = f ? ctx.cats.get(f) : null;
    }
    if (actionId === 'sharePrey' && !c) { const f = focusTarget(); c = f ? ctx.cats.get(f) : null; }
    const why = check(actionId, c);
    if (why) return { ok: false, outcome: 'na', trustDelta: 0, text: why };
    S.player.lastAction = { id: actionId, t: S.t };
    // player's own body language
    if (actionId === 'slowBlink') startBlink(p);
    if (actionId === 'meow') { startMouth(p, 'meow', 0.6); S.vocal(p, 'meow', 0.7); S.hearMeow(p); }
    if (actionId === 'hiss') { startMouth(p, 'hiss', 0.9); S.vocal(p, 'hiss', 0.9); }
    if (actionId === 'sit') S.player.sitting = true;

    let res;
    if (actionId === 'stopLead') {
      const ids = c && S.leaderOf(c.id) === PLAYER_ID ? [c.id] : S.followers(PLAYER_ID);
      for (const id of ids) S.setFollow(id, null);
      res = { ok: true, outcome: 'neutral', trustDelta: 0, text: ids.length === 1 ? `${ctx.cats.get(ids[0]).name} stops following.` : 'Your friends stop following.' };
    } else if (actionId === 'lead') {
      const treed = c.state === 'treed';
      S.setFollow(c.id, PLAYER_ID);
      if (treed) S.happen.startDescent(c);
      interacted(c);
      res = { ok: true, outcome: 'liked', trustDelta: 0, text: treed ? `${c.name} starts to edge down the tree.` : `${c.name} falls in beside you.` };
    } else if (actionId === 'sharePrey') {
      res = sharePrey(c);
    } else if (actionId === 'introduce') {
      res = introduce(followerNear(c), c);
    } else if (!c) {
      res = { ok: true, outcome: 'na', trustDelta: 0, text: actionId === 'sit' ? 'You sit and watch the world.' : 'You meow into the air.' };
    } else {
      res = judge(actionId, c);
    }
    if (c && actionId !== 'stopLead') {
      ctx.events.emit('social:action', { actor: PLAYER_ID, target: c.id, action: actionId, outcome: res.outcome, trustDelta: res.trustDelta });
      S.happen.onPlayerAction(actionId, c, res);
    }
    if (actionId === 'sit') for (const o of ctx.cats.near(p.pos, 6, x => !x.isPlayer && x !== c)) pulse(o, { fear: -0.08 });
    return res;
  }

  function judge(id, c) {
    const g = S.graph, ai = c.ai;
    ai.recent ??= {};
    const word = moodWord(c);
    const rep = decayed(ai, id);
    let fit = fitOf(id, c, S) + (hash01(hashString(c.id), S.actionNo++ & 1023, 77) - 0.5) * 0.1;
    if (TOUCH.has(id)) fit -= 0.18 * rep;
    let outcome, delta;
    if (fit >= 0.3) {
      outcome = 'liked';
      const mul = clamp(0.6 + 0.6 * c.traits.sociability, 0.6, 1.2) * Math.max(0.6, 1 - 0.07 * rep);
      delta = clamp(Math.round((4 + 6 * Math.min(1, (fit - 0.3) / 0.55)) * mul), 4, 10);
    } else if (fit >= -0.1) { outcome = 'neutral'; delta = 0; }
    else {
      delta = -clamp(Math.round(5 + 7 * Math.min(1, (-0.1 - fit) / 0.6)), 5, 12);
      outcome = c.mood.fear > 0.55 && c.traits.boldness < 0.5 ? 'fled'
        : (c.mood.irritation > 0.5 || c.traits.irritability > 0.6 || id === 'hiss' && c.traits.boldness > 0.6) ? 'hissed' : 'disliked';
    }
    ai.recent[id] = rep + 1; ai.recentT = S.t;
    (ai.cool ??= {})[id] = S.t + 2;
    if (delta) g.addTrust(c.id, delta);
    if (PHRASE[id] && outcome !== 'neutral') {
      const f = `${c.name} ${outcome === 'liked' ? 'likes' : 'dislikes'} ${PHRASE[id]} when ${word}`;
      g.learn(c.id, f);   // D9 toasts social:learn (D10 dedupe)
    }
    respond(c, id, outcome);
    if (outcome !== 'fled') interacted(c);
    return { ok: true, outcome, trustDelta: delta, text: textFor(id, c, outcome) };
  }
  function decayed(ai, id) {
    const r = ai.recent[id] ?? 0, age = S.t - (ai.recentT ?? S.t);
    return Math.max(0, r - age / 12);
  }

  function sharePrey(c) {
    const p = P(), preyId = p.carrying;
    if (!c) {   // eat it yourself
      S.prey.consume(preyId, p); p.needs.hunger = clamp(p.needs.hunger + 0.5, 0, 1);
      return { ok: true, outcome: 'na', trustDelta: 0, text: 'You eat your catch.' };
    }
    const hungry = 1 - c.needs.hunger;   // before eating
    S.prey.consume(preyId, p); c.needs.hunger = clamp(c.needs.hunger + 0.45, 0, 1);
    const tt = S.graph.trust(c.id);
    let outcome = 'liked', delta = clamp(Math.round(6 + 3 * hungry + (c.traits.sociability - 0.5) * 2), 4, 10);
    if (tt < 15 && c.mood.fear > 0.6) { outcome = 'neutral'; delta = 0; }
    S.graph.addTrust(c.id, delta);
    if (outcome === 'liked') S.graph.learn(c.id, `${c.name} likes ${PHRASE.sharePrey} when ${moodWord(c)}`);
    respond(c, 'sharePrey', outcome);
    c.ai.eatUntil = S.t + 6; interacted(c);
    return { ok: true, outcome, trustDelta: delta, text: textFor('sharePrey', c, outcome) };
  }

  /** Introduce follower a to cat b. Outcome from both cats' traits and their existing relation. */
  function introduce(a, b) {
    const g = S.graph;
    const relAvg = (g.relation(a.id, b.id) + g.relation(b.id, a.id)) / 200;
    const soc = (a.traits.sociability + b.traits.sociability) / 2, irr = (a.traits.irritability + b.traits.irritability) / 2;
    const fear = Math.max(a.mood.fear, b.mood.fear), irrM = Math.max(a.mood.irritation, b.mood.irritation);
    const compat = 0.5 * relAvg + 0.8 * soc - 0.9 * irr - 0.35 * irrM - 0.25 * fear - 0.2
      + (hash01(hashString(a.id + b.id), Math.floor(ctx.time.absDays), 31) - 0.5) * 0.1;
    const before = g.relation(a.id, b.id);
    let outcome, trustD;
    if (compat >= 0.2) {
      outcome = 'friends';
      const v = Math.round(clamp(42 + 40 * compat, 40, 85));
      g.setRelation(a.id, b.id, Math.max(g.relation(a.id, b.id), v)); g.setRelation(b.id, a.id, Math.max(g.relation(b.id, a.id), v - 2));
      trustD = 8 + (g.befriended(a.id) ? 5 : 0);      // friend-of-friend: b warms to you through a
    } else if (compat >= -0.4) {
      outcome = 'neutral';
      const d = Math.round(compat * 15) || -1;
      g.setRelation(a.id, b.id, Math.min(10, g.relation(a.id, b.id) + d)); g.setRelation(b.id, a.id, Math.min(10, g.relation(b.id, a.id) + d));
      trustD = 2;
    } else {
      outcome = 'rivals';
      g.setRelation(a.id, b.id, Math.min(g.relation(a.id, b.id), RELATION.RIVAL - 8)); g.setRelation(b.id, a.id, Math.min(g.relation(b.id, a.id), RELATION.RIVAL - 5));
      trustD = -4;
      pulse(a, { irritation: 0.3 }); pulse(b, { irritation: 0.35, fear: 0.1 });
      S.vocal(b, 'hiss', 0.6); startMouth(b, 'hiss', 0.8);
    }
    g.addTrust(b.id, trustD);
    ctx.events.emit('social:introduce', { a: a.id, b: b.id, via: 'player', outcome, delta: g.relation(a.id, b.id) - before });
    if (outcome === 'friends') {
      g.learn(b.id, `${b.name} is friends with ${a.name}`);
      startBlink(a); startBlink(b); S.vocal(b, 'trill', 0.5);
    }
    a.ai.interactUntil = S.t + 5; a.ai.lookPt = S.headOf(b); b.ai.interactUntil = S.t + 6; b.ai.lookPt = S.headOf(a);
    S.setFocusFor(b, 2.5);
    const text = outcome === 'friends' ? `${a.name} and ${b.name} touch noses: friends!` : outcome === 'neutral' ? `${a.name} and ${b.name} sniff and look away.` : `${a.name} and ${b.name} bristle at each other.`;
    return { ok: true, outcome: outcome === 'friends' ? 'liked' : outcome === 'neutral' ? 'neutral' : 'disliked', trustDelta: trustD, text, introduce: outcome };
  }

  return { focusTarget, cycleTarget, availableActions, playerAction, fitOf: (a, c) => fitOf(a, c, S) };
}
