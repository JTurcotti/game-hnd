// src/story/waryColony.js -- OWNER D7. The "Wary colony" arc. Stages: 0 notice, 1 keystone, 2 earn, 3 vouch,
// 4 accepted. Event-driven parts (greeting the keystone, introductions) arrive through onAction / onIntroduce.
import { waryColonyStages } from './text.js';
import { possessive } from './worldstate.js';

export const WC = { NOTICE_SEC: 1.5, EARN_TRUST: 60, VOUCH_R: 4.5, VOUCH_TRUST: 15, VOUCHES: 2,
  MEMBER_MIN_TRUST: 45, FLOOR: 40, REWARD: 25, NEAR_MEMBER_R: 25 };

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function planWaryColony(ctx, ws, rng, arc, colonyId) {
  const col = ws.colony(colonyId); if (!col) return false;
  const kid = ws.keystoneOf(colonyId); const ks = kid && ctx.cats.get(kid); if (!ks) return false;
  const h = ws.hamlet(col.hamletId);
  const hamletName = h?.name || `the ${possessive(col.name)} ground`;
  const others = ws.members(colonyId).filter(id => id !== kid).map(id => ctx.cats.get(id).name);
  Object.assign(arc, {
    state: 'offered', stage: 0,
    stages: waryColonyStages(rng, { colony: col.name, hamlet: hamletName, keystone: ks.name, ksex: ks.sex, members: others }),
    actors: { colonyId, keystoneId: kid },
    places: { homePoiId: ks.homePoiId ?? null, hamletId: col.hamletId ?? null,
      center: h ? { x: h.center.x, z: h.center.z } : null, radius: h?.radius ?? null },
    offeredDay: ctx.time.absDays, reward: { standing: WC.REWARD },
    vars: { colony: col.name, hamlet: hamletName, keystone: ks.name },
    greeted: false, vouched: [], noticeSec: 0, vouchesNeeded: Math.min(WC.VOUCHES, others.length),
  });
  return true;
}

/** Is the player among the colony: inside the hamlet radius, or (no hamlet) close to any member. */
function playerAmong(ctx, ws, arc) {
  const p = ctx.cats.player; if (!p) return false;
  const c = arc.places.center;
  if (c && arc.places.radius) return dist(p.pos, c) <= arc.places.radius;
  return ws.members(arc.actors.colonyId).some(id => { const m = ctx.cats.get(id); return m && dist(p.pos, m.pos) <= WC.NEAR_MEMBER_R; });
}

function flagMembers(ctx, ws, arc, on) {
  for (const id of ws.members(arc.actors.colonyId)) {
    const c = ctx.cats.get(id); if (!c) continue;
    if (on) c.flags.arc = { arcId: arc.id, role: id === arc.actors.keystoneId ? 'keystone' : 'member', watch: 'player' };
    else if (c.flags.arc?.arcId === arc.id) delete c.flags.arc;
  }
}

export function tickWaryColony(env, arc, dtSec) {
  const { ctx, ws } = env;
  if (!ctx.cats.get(arc.actors.keystoneId)) { env.fail(arc, 'gone'); return; }
  if (arc.state === 'offered') {
    if (playerAmong(ctx, ws, arc)) { env.begin(arc, { skipFirst: true }); flagMembers(ctx, ws, arc, true); arc.noticeSec = 0; }
    return;
  }
  const id = arc.stages[arc.stage]?.id;
  if (id === 'notice') {
    if (playerAmong(ctx, ws, arc)) arc.noticeSec += dtSec;
    if (arc.noticeSec >= WC.NOTICE_SEC) { env.note(arc, 'wcNotice'); env.stageDone(arc); }
  } else if (id === 'keystone' && arc.greeted) { env.note(arc, 'wcKeystone'); env.stageDone(arc); }
  else if (id === 'earn' && ws.trust(arc.actors.keystoneId) >= WC.EARN_TRUST) { env.note(arc, 'wcEarn'); env.stageDone(arc); }
  else if (id === 'vouch' && arc.vouched.length >= (arc.vouchesNeeded ?? WC.VOUCHES)) { env.stageDone(arc); env.stageDone(arc); finishWaryColony(env, arc); }
}

/** social:action from the player. Sniff or slow blink at the keystone counts as identifying it. */
export function onActionWary(env, arc, e) {
  if (arc.state !== 'active') return;
  if (e.target === arc.actors.keystoneId && (e.action === 'sniff' || e.action === 'slowBlink')) arc.greeted = true;
}

/** social:introduce. The keystone vouches for the player to another member it is close to. */
export function onIntroduceWary(env, arc, e) {
  const { ctx, ws } = env;
  if (arc.state !== 'active' || arc.stages[arc.stage]?.id !== 'vouch') return;
  const kid = arc.actors.keystoneId;
  if (e.a !== kid && e.b !== kid) return;
  const other = e.a === kid ? e.b : e.a;
  if (!other || other === kid || arc.vouched.includes(other)) return;
  if (!ws.members(arc.actors.colonyId).includes(other)) return;
  const ks = ctx.cats.get(kid), o = ctx.cats.get(other);
  if (!ks || !o || dist(ks.pos, o.pos) > WC.VOUCH_R) return;
  vouch(env, arc, other, e.outcome);
}

function vouch(env, arc, id, outcome) {
  const { ctx, ws } = env;
  ws.setTrust(id, ws.trust(id) + WC.VOUCH_TRUST);
  arc.vouched.push(id);
  const name = ctx.cats.get(id)?.name || id;
  env.note(arc, 'wcVouch', { member: name, outcome: outcome || 'neutral' });
}

export function finishWaryColony(env, arc) {
  const { ws, standing } = env, col = arc.actors.colonyId;
  for (const id of ws.members(col)) ws.setTrust(id, Math.max(ws.trust(id), WC.MEMBER_MIN_TRUST));
  ws.setDisposition(col, 'open');
  flagMembers(env.ctx, ws, arc, false);
  env.complete(arc, () => standing.floor(col, WC.FLOOR));
}

/** Test hook: complete the current stage after fulfilling its preconditions. */
export function advanceWaryColony(env, arc) {
  const { ctx, ws } = env;
  if (arc.state === 'offered') { env.begin(arc, { skipFirst: true }); flagMembers(ctx, ws, arc, true); return true; }
  const id = arc.stages[arc.stage]?.id, kid = arc.actors.keystoneId;
  if (id === 'notice') { env.note(arc, 'wcNotice'); env.stageDone(arc); }
  else if (id === 'keystone') { arc.greeted = true; env.note(arc, 'wcKeystone'); env.stageDone(arc); }
  else if (id === 'earn') { ws.setTrust(kid, Math.max(ws.trust(kid), WC.EARN_TRUST)); env.note(arc, 'wcEarn'); env.stageDone(arc); }
  else if (id === 'vouch') {
    const rest = ws.members(arc.actors.colonyId).filter(m => m !== kid && !arc.vouched.includes(m));
    while (arc.vouched.length < (arc.vouchesNeeded ?? WC.VOUCHES) && rest.length) vouch(env, arc, rest.shift());
    env.stageDone(arc); env.stageDone(arc); finishWaryColony(env, arc);
  } else return false;
  return true;
}
