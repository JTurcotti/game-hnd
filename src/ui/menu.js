// src/ui/menu.js -- OWNER D9. The Esc menu: resume, journal, save/export/import, share link, sound, quality.
import { esc } from './style.js';

export function createMenu(ctx, root, ui) {
  const p = document.createElement('div'); p.id = 'wv-menu'; p.className = 'wv-panel wv-glass wv-fade';
  root.appendChild(p);
  let copied = '';

  const items = () => [
    ['resume', 'Return to the vale'],
    ['journal', 'Journal'],
    ['save', 'Save now'],
    ['export', 'Export save (JSON file)'],
    ['import', 'Import save\u2026'],
    ['share', copied || 'Copy share link'],
    ['mute', ctx.audio?.muted ? 'Sound: off' : 'Sound: on'],
    ['quality', `Quality: ${ctx.render?.quality === 'low' ? 'low' : 'high'}`],
    ['restart', 'Start this valley over'],
  ];

  function render() {
    const saved = ctx.save?.lastSaved ? new Date(ctx.save.lastSaved).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
    p.innerHTML = `<h2 class="wv-serif">Whisker Vale</h2>` +
      `<div class="seed">valley seed ${esc(ctx.seed)}${saved ? ' &middot; saved ' + esc(saved) : ''}${ctx.save?.nosave ? ' &middot; autosave off' : ''}</div>` +
      items().map(([k, l]) => `<button data-menu="${k}">${esc(l)}</button>`).join('') +
      `<div class="keys">WASD move &middot; Shift run &middot; Alt sneak &middot; Space jump, climb, pounce<br>` +
      `E interact &middot; 1-9 choose &middot; M meow &middot; C sit &middot; Tab next cat<br>J journal &middot; P photo mode &middot; Esc menu</div>`;
  }

  async function copyShare() {
    const url = ctx.save.shareUrl();
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch (_) { /* clipboard blocked */ }
    if (!ok) {   // fallback: a hidden textarea and execCommand
      try {
        const t = document.createElement('textarea'); t.value = url; t.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); t.remove();
      } catch (_) { ok = false; }
    }
    copied = ok ? 'Link copied' : url;
    ui.lastShareUrl = url;
    render();
    ui.toast(ok ? 'Share link copied: anyone opening it walks the same valley.' : 'Share link: ' + url);
    setTimeout(() => { copied = ''; if (api.isOpen) render(); }, 2500);
  }

  function run(k) {
    switch (k) {
      case 'resume': ui.closePanels(); break;
      case 'journal': ui.openPanel('journal'); break;
      case 'save': ui.toast(ctx.save.save() ? 'Saved.' : 'Could not save.'); render(); break;
      case 'export': ctx.save.download(); break;
      case 'import': ctx.save.pickFile(); break;
      case 'share': copyShare(); break;
      case 'mute': ctx.audio.setMuted(!ctx.audio.muted); render(); break;
      case 'quality': ctx.render?.setQuality?.(ctx.render.quality === 'low' ? 'high' : 'low'); render(); break;
      case 'restart':
        if (confirm('Forget everything in this valley and start again?')) {
          ctx.save.clear();
          location.reload();
        }
        break;
    }
  }
  p.addEventListener('click', e => { const b = e.target.closest('[data-menu]'); if (b) run(b.dataset.menu); });

  const api = {
    get isOpen() { return p.classList.contains('on'); },
    open() { render(); p.classList.add('on'); },
    close() { p.classList.remove('on'); },
    run, copyShare,
  };
  return api;
}
