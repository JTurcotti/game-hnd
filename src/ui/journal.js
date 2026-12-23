// src/ui/journal.js -- OWNER D9. The journal (J): cats met, the family tree, and the story so far.
import { esc, swatchSVG } from './style.js';
import { familyTreeSVG } from './tree.js';

const TRAIT_WORDS = {
  boldness: ['timid', 'bold'], sociability: ['aloof', 'sociable'],
  playfulness: ['serious', 'playful'], irritability: ['easy-going', 'touchy'],
};
const TABS = [['cats', 'Cats met'], ['family', 'Family'], ['story', 'The story so far']];

/** Traits you have come to know: the most marked one at trust 30, all four at 60. */
export function knownTraits(traits, trust) {
  if (!traits || trust < 30) return [];
  const list = Object.entries(TRAIT_WORDS).map(([k, [lo, hi]]) => {
    const v = traits[k] ?? 0.5; return { k, word: v >= 0.5 ? hi : lo, strength: Math.abs(v - 0.5) };
  }).filter(t => t.strength > 0.12).sort((a, b) => b.strength - a.strength);
  return (trust >= 60 ? list : list.slice(0, 1)).map(t => (t.strength > 0.32 ? 'very ' : '') + t.word);
}

export function createJournal(ctx, root, ui) {
  const p = document.createElement('div'); p.id = 'wv-journal'; p.className = 'wv-panel wv-glass wv-fade';
  root.appendChild(p);
  let tab = 'cats';
  p.addEventListener('click', e => {
    const t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; render(); }
    if (e.target.closest('[data-close]')) ui.closePanels();
  });

  const trustOf = id => { try { return ctx.society.graph?.trust?.(id) ?? 0; } catch (_) { return 0; } };
  const learnedOf = id => { try { return ctx.society.learned?.(id) || []; } catch (_) { return []; } };

  function catsTab() {
    const met = ui.metIds().map(id => ctx.cats.get(id)).filter(Boolean);
    if (!met.length) return `<div class="wv-empty">You have not met anyone yet. Walk slowly up to a cat, from the front.</div>`;
    met.sort((a, b) => trustOf(b.id) - trustOf(a.id));
    return `<div class="wv-cards">` + met.map(c => {
      const t = trustOf(c.id), fr = t >= 60;
      const traits = knownTraits(c.traits, t);
      const learned = learnedOf(c.id);
      const colony = c.colonyId ? safeColony(c.colonyId)?.name : null;
      const age = c.stage && c.stage !== 'adult' ? ` &middot; ${esc(c.stage)}` : '';
      return `<div class="wv-card" data-cat-id="${esc(c.id)}"><div class="hd">${swatchSVG(c.coat, 30)}<div>` +
        `<div class="nm wv-serif">${esc(c.name || c.id)}${fr ? ' <span style="opacity:.7">&#9825;</span>' : ''}</div>` +
        `<div class="co">${esc(c.coat?.label || '')}${age}${colony ? ' &middot; ' + esc(colony) : ''}</div></div></div>` +
        `<div class="tr" title="trust ${Math.round(t)}"><i style="width:${Math.max(0, Math.min(100, t))}%"></i><b></b></div>` +
        (traits.length ? `<div class="ln">${esc(traits.join(', '))}</div>` : `<div class="ln" style="opacity:.5">still a mystery</div>`) +
        learned.map(l => `<div class="ln ${/dislike/i.test(l.fact) ? 'dislike' : 'like'}">${esc(l.fact)}</div>`).join('') +
        `</div>`;
    }).join('') + `</div>`;
  }

  function safeColony(id) { try { return ctx.society.colony?.(id); } catch (_) { return null; } }

  function familyTab() {
    const { svg } = familyTreeSVG(ctx.cats.all(), id => ui.nameOf(id));
    if (!svg) return `<div class="wv-empty">No kittens have been born in the vale yet.</div><svg data-family-tree width="0" height="0"></svg>`;
    return `<div style="overflow:auto">${svg}</div>`;
  }

  function storyTab() {
    let entries = [], cols = [];
    try { entries = ctx.story.journalEntries?.() || []; } catch (_) { /* none */ }
    try { cols = ctx.society.colonies?.() || []; } catch (_) { /* none */ }
    let h = '';
    if (cols.length) {
      h += `<div class="wv-serif" style="font-size:15px;margin-bottom:4px">Colonies</div>`;
      for (const c of cols) {
        let st = { score: 0, level: 'neutral' };
        try { st = ctx.story.standing(c.id) || st; } catch (_) { /* default */ }
        const pct = (st.score + 100) / 2;
        h += `<div class="wv-standing" data-colony="${esc(c.id)}"><div style="width:160px">${esc(c.name || c.id)}` +
          `${c.disposition === 'wary' ? ' <span style="opacity:.6">(wary)</span>' : ''}</div>` +
          `<div class="bar"><i style="left:${Math.min(50, pct)}%;width:${Math.abs(pct - 50)}%"></i></div>` +
          `<div style="opacity:.7;font-size:11px">${esc(st.level)}</div></div>`;
      }
      h += `<div style="height:14px"></div>`;
    }
    if (!entries.length) h += `<div class="wv-empty">Nothing has happened yet. The vale is waiting.</div>`;
    else h += [...entries].reverse().map(e =>
      `<div class="wv-entry" data-arc-id="${esc(e.arcId ?? '')}"><span class="d">Day ${(e.day ?? 0) + 1}${e.hour != null ? ', ' + String(Math.floor(e.hour)).padStart(2, '0') + ':00' : ''}</span>` +
      `<span class="wv-serif">${esc(e.text)}</span></div>`).join('');
    return h;
  }

  function render() {
    // All three pages are built (the hidden ones stay in the DOM, so the family tree is always queryable).
    const pages = { cats: catsTab, family: familyTab, story: storyTab };
    const body = Object.entries(pages).map(([k, f]) =>
      `<div data-page="${k}" style="display:${k === tab ? 'block' : 'none'}">${f()}</div>`).join('');
    p.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:baseline">` +
      `<h2 class="wv-serif">Journal</h2><span data-close style="cursor:pointer;opacity:.6">J or Esc to close</span></div>` +
      `<div class="tabs">${TABS.map(([k, l]) => `<div class="tab${k === tab ? ' on' : ''}" data-tab="${k}">${l}</div>`).join('')}</div>` +
      `<div class="body" data-tab-body="${tab}">${body}</div>`;
  }

  const api = {
    get isOpen() { return p.classList.contains('on'); },
    get tab() { return tab; },
    setTab(t) { tab = t; if (api.isOpen) render(); },
    open(t) { if (t) tab = t; render(); p.classList.add('on'); },
    close() { p.classList.remove('on'); },
    render,
  };
  return api;
}
