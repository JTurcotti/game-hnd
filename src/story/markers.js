// src/story/markers.js -- OWNER D7. HUD hints for D9: one marker per thing the player should go to next.

export function buildMarkers(ctx, ws, arcs) {
  const out = [], P = c => ({ x: c.pos.x, y: c.pos.y + 0.6, z: c.pos.z });
  const cat = id => (id ? ctx.cats.get(id) : null);
  for (const a of arcs) {
    if (a.state !== 'offered' && a.state !== 'active') continue;
    const v = a.vars || {}, id = a.stages[a.stage]?.id;
    if (a.type === 'lostKitten') {
      const k = cat(a.actors.kittenId), m = cat(a.actors.motherId), lp = a.places.lostPos;
      if (a.state === 'offered') { if (m) out.push({ arcId: a.id, pos: P(m), label: `${v.mother} is restless` }); }
      else if (id === 'find' && lp) out.push({ arcId: a.id, pos: { x: lp.x, y: ws.heightAt(lp.x, lp.z) + 0.6, z: lp.z }, label: `Mewing near ${v.landmark}` });
      else if (id === 'calm' && k) out.push({ arcId: a.id, pos: P(k), label: `${v.kitten}, frightened` });
      else if ((id === 'lead' || id === 'home') && m) out.push({ arcId: a.id, pos: P(m), label: v.mother });
    } else {
      const c = a.places.center, ks = cat(a.actors.keystoneId);
      if ((a.state === 'offered' || id === 'notice') && c) out.push({ arcId: a.id, pos: { x: c.x, y: ws.heightAt(c.x, c.z) + 1, z: c.z }, label: colonyLabel(v.hamlet, v.colony) });
      else if (id === 'earn' && ks) out.push({ arcId: a.id, pos: P(ks), label: v.keystone });
      else if (id === 'vouch') for (const mid of ws.members(a.actors.colonyId)) {
        const m = cat(mid);
        if (m && mid !== a.actors.keystoneId && !a.vouched.includes(mid)) out.push({ arcId: a.id, pos: P(m), label: m.name });
      }
    }
  }
  // a cat stuck up a tree (C1-15): point at it, as the toast alone doesn't say where it is
  for (const h of ctx.society?.happenings?.() ?? []) {
    if (h.kind !== 'treed' || h.state !== 'active') continue;
    const c = cat(h.actors[0]);
    if (c) out.push({ arcId: 'happ:' + h.id, pos: P(c), label: `${c.name}, stuck up a tree` });
  }
  return out;
}

/** "Hamlet: the Colony", or just the hamlet when the colony is named after it ("Briar Fold", not "Briar Fold: the Briar Fold"). */
function colonyLabel(hamlet, colony) {
  const norm = s => String(s ?? '').trim().toLowerCase().replace(/^the\s+/, '');
  if (!colony || norm(colony) === norm(hamlet)) return String(hamlet ?? colony ?? '');
  if (!hamlet) return String(colony);
  return `${hamlet}: ${/^the\s/i.test(colony) ? colony : 'the ' + colony}`;
}
