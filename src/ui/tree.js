// src/ui/tree.js -- OWNER D9. The family tree for the journal, as one SVG.
// Lines follow mothers (kittens follow their mother in the valley too): each kitten's <g data-cat-id> is nested
// inside its mother's <g data-cat-id>, and drawn below it. The father is named on the litter's bracket.
import { esc } from './style.js';

const NODE_W = 118, LEVEL_H = 86, PAD = 16;

function discSVG(coat, x, y, r) {
  const c = coat || {}, base = c.base || '#3b2a1e', or = c.orange || '#c8742c';
  const red = !c.tortie && /red|ginger|orange|cream/i.test(c.label || '');
  let s = `<circle cx="${x}" cy="${y}" r="${r}" fill="${red ? or : base}"/>`;
  if (c.tortie) s += `<path d="M${x} ${y - r} A${r} ${r} 0 0 1 ${x + r} ${y} L${x} ${y} Z" fill="${or}"/><circle cx="${x - r * 0.35}" cy="${y + r * 0.4}" r="${r * 0.3}" fill="${or}"/>`;
  if (c.point && c.point !== 'none') s = `<circle cx="${x}" cy="${y}" r="${r}" fill="${c.undercoat || '#e6dccb'}"/><circle cx="${x}" cy="${y - r * 0.35}" r="${r * 0.45}" fill="${red ? or : base}"/>`;
  if ((c.white || 0) > 0.05) s += `<path d="M${x - r * 0.75} ${y + r * 0.66} A${r} ${r} 0 0 0 ${x + r * 0.75} ${y + r * 0.66} Z" fill="#f3efe6"/>`;
  return s + `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="rgba(244,234,216,.55)"/>`;
}

/**
 * @param {Array} cats  live cat records (ctx.cats.all())
 * @param {Function} nameOf id -> display name (for parents no longer in the world)
 * @returns {{svg:string, families:number}}
 */
export function familyTreeSVG(cats, nameOf = id => id) {
  const byId = new Map(cats.map(c => [c.id, c]));
  const kids = new Map();
  const add = (m, c) => { if (!kids.has(m)) kids.set(m, []); kids.get(m).push(c.id); };
  for (const c of cats) if (c.motherId) add(c.motherId, c);
  if (!kids.size) return { svg: '', families: 0 };
  for (const list of kids.values()) list.sort((a, b) => (byId.get(a)?.bornDay ?? 0) - (byId.get(b)?.bornDay ?? 0) || (a < b ? -1 : 1));
  // roots: mothers that have no (known) mother themselves
  const roots = [...kids.keys()].filter(m => !byId.get(m)?.motherId);   // a ghost mother (gone) is a root too
  const width = id => { const k = kids.get(id); return k ? Math.max(NODE_W, k.reduce((s, c) => s + width(c), 0)) : NODE_W; };
  let depthMax = 0;

  function node(id, x0, depth, visited) {
    if (visited.has(id)) return '';
    visited.add(id);
    depthMax = Math.max(depthMax, depth);
    const w = width(id), cx = x0 + w / 2, cy = PAD + 18 + depth * LEVEL_H;
    const c = byId.get(id);
    const name = c?.name || nameOf(id) || '?';
    const sub = c ? (c.stage && c.stage !== 'adult' ? c.stage : c.coat?.label || '') : 'gone from the vale';
    let s = `<g data-cat-id="${esc(id)}" data-depth="${depth}">` +
      `<g class="nd" data-node="${esc(id)}" opacity="${c ? 1 : 0.55}">${discSVG(c?.coat, cx, cy, c?.stage === 'kitten' ? 10 : 13)}` +
      `<text x="${cx}" y="${cy + 28}" text-anchor="middle" class="wv-serif">${esc(name)}${c?.sex ? (c.sex === 'F' ? ' \u2640' : ' \u2642') : ''}</text>` +
      `<text x="${cx}" y="${cy + 40}" text-anchor="middle" class="sub">${esc(sub.length > 22 ? sub.slice(0, 21) + '\u2026' : sub)}</text></g>`;
    const k = kids.get(id);
    if (k) {
      // group the children into litters by father, each with a bracket labelled with the father's name
      let x = x0 + (w - k.reduce((a, c) => a + width(c), 0)) / 2;
      const by = cy + 50, ky = cy + LEVEL_H - 16;
      s += `<path d="M${cx} ${cy + 44} V${by}"/>`;
      const fathers = [];
      for (const cid of k) {
        const cw = width(cid), ccx = x + cw / 2;
        s += `<path d="M${cx} ${by} C${cx} ${by + 14} ${ccx} ${ky - 18} ${ccx} ${ky - 2}"/>`;
        const f = byId.get(cid)?.fatherId;
        if (f && !fathers.includes(f)) fathers.push(f);
        s += node(cid, x, depth + 1, visited);
        x += cw;
      }
      if (fathers.length) {
        const label = '\u00d7 ' + fathers.map(f => byId.get(f)?.name || nameOf(f) || '?').join(', ');
        s += `<text x="${cx + 10}" y="${by - 1}" class="sub" data-father="${esc(fathers.join(' '))}">${esc(label)}</text>`;
      }
    }
    return s + '</g>';
  }

  let x = PAD, body = '';
  const visited = new Set();
  for (const r of roots) { body += node(r, x, 0, visited); x += width(r) + 20; }
  const W = Math.max(x + PAD, 300), H = PAD * 2 + (depthMax + 1) * LEVEL_H;
  return {
    svg: `<svg class="wv-tree" data-family-tree width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`,
    families: roots.length,
  };
}
