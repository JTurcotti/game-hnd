// src/ui/style.js -- OWNER D9. The UI's stylesheet: warm parchment ink on smoky glass (docs/ART.md).
export const INK = '#f4ead8';
export const PAPER = 'rgba(28,24,20,0.55)';
export const ACCENT = '#e3b866';      // golden-hour amber for the 60 mark and highlights
export const COOL = '#9fb4d8';        // moonlight, for night glyphs

export const CSS = `
#ui-root { color: ${INK}; font: 13px/1.35 "Avenir Next", "Segoe UI", system-ui, sans-serif; letter-spacing: .01em;
  user-select: none; -webkit-user-select: none; }
#ui-root .wv-glass { background: ${PAPER}; backdrop-filter: blur(9px) saturate(1.1); -webkit-backdrop-filter: blur(9px);
  border: 1px solid rgba(244,234,216,.10); border-radius: 14px; box-shadow: 0 6px 28px rgba(0,0,0,.25); }
#ui-root .wv-serif { font-family: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif; }
#ui-root .wv-key { display: inline-block; min-width: 1.45em; padding: 0 .35em; margin-right: .45em; border-radius: 5px;
  border: 1px solid rgba(244,234,216,.45); font-size: 11px; line-height: 1.5em; text-align: center; opacity: .9; }
.wv-fade { transition: opacity .45s ease, transform .45s ease; }

/* corners */
#wv-clock { position: absolute; left: 18px; top: 16px; display: flex; gap: 10px; align-items: center; padding: 7px 12px 7px 8px; opacity: .85; }
#wv-clock .t { font-size: 13px; } #wv-clock .s { font-size: 11px; opacity: .7; }
#wv-needs { position: absolute; left: 18px; bottom: 16px; display: flex; gap: 10px; padding: 8px 12px; opacity: .8; }
#wv-needs .need { display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 10px; opacity: .9; }
#wv-needs .need.low { animation: wv-pulse 1.8s ease-in-out infinite; }
@keyframes wv-pulse { 50% { opacity: .45; } }
#wv-prompt { position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); padding: 6px 14px; display: flex; gap: 16px; opacity: 0; }
#wv-prompt.on { opacity: .9; }
#wv-hint { position: absolute; right: 18px; bottom: 16px; font-size: 11px; opacity: .45; text-align: right; }

/* the trust ring that floats over the focused cat */
#wv-trust { position: absolute; left: 0; top: 0; pointer-events: none; opacity: 0; display: flex; flex-direction: column; align-items: center; }
#wv-trust.on { opacity: 1; }
#wv-trust .name { font-size: 12px; margin-top: 2px; text-shadow: 0 1px 4px rgba(0,0,0,.6); }
#wv-trust .sub { font-size: 10px; opacity: .7; text-shadow: 0 1px 4px rgba(0,0,0,.6); }

/* arc markers */
.wv-marker { position: absolute; left: 0; top: 0; width: 80px; display: flex; flex-direction: column; align-items: center; font-size: 11px;
  opacity: .8; text-shadow: 0 1px 4px rgba(0,0,0,.7); pointer-events: none; }
.wv-marker .l { white-space: nowrap; }
.wv-marker .dot { width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid ${ACCENT}; box-shadow: 0 0 8px ${ACCENT}; }

/* toasts */
#wv-toasts { position: absolute; top: 18px; left: 50%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 6px; }
.wv-toast { padding: 6px 16px; font-size: 13px; opacity: 0; transform: translateY(-6px); max-width: 520px; text-align: center; }
.wv-toast.on { opacity: .95; transform: none; }

/* action wheel */
#wv-wheel { position: absolute; left: 50%; top: 50%; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
#wv-wheel.on { opacity: 1; pointer-events: auto; }
#wv-wheel { transition: opacity .15s ease; }
#wv-wheel .hub { position: absolute; left: -150px; top: 150px; width: 300px; text-align: center; text-shadow: 0 1px 5px rgba(0,0,0,.7); }
#wv-wheel .hub .n { font-size: 17px; } #wv-wheel .hub .c { font-size: 11px; opacity: .75; }
#wv-wheel .opt { position: absolute; width: 124px; margin-left: -62px; margin-top: -17px; padding: 7px 9px; border-radius: 18px; background: rgba(28,24,20,.68);
  font-size: 12px; text-align: left; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#wv-wheel .opt:hover { border-color: rgba(227,184,102,.6); }
#wv-wheel .opt.off { opacity: .38; cursor: default; }
#wv-wheel .why { position: absolute; left: -160px; width: 320px; top: 200px; text-align: center; font-size: 11px; opacity: .7; }

/* panels: journal and menu */
.wv-panel { position: absolute; left: 50%; top: 50%; transform: translate(-50%,-48%); opacity: 0; pointer-events: none; }
.wv-panel.on { opacity: 1; transform: translate(-50%,-50%); pointer-events: auto; }
#wv-journal { width: min(880px, 92vw); height: min(600px, 86vh); display: flex; flex-direction: column; padding: 18px 22px; }
#wv-journal h2 { margin: 0 0 4px; font-weight: 500; font-size: 22px; }
#wv-journal .tabs { display: flex; gap: 18px; margin: 6px 0 12px; border-bottom: 1px solid rgba(244,234,216,.15); }
#wv-journal .tab { padding: 4px 0 7px; cursor: pointer; opacity: .55; border-bottom: 2px solid transparent; }
#wv-journal .tab.on { opacity: 1; border-color: ${ACCENT}; }
#wv-journal .body { flex: 1; overflow: auto; padding-right: 6px; }
#wv-journal .body::-webkit-scrollbar { width: 6px; } #wv-journal .body::-webkit-scrollbar-thumb { background: rgba(244,234,216,.2); border-radius: 3px; }
.wv-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 10px; }
.wv-card { padding: 10px 12px; border-radius: 10px; background: rgba(244,234,216,.05); border: 1px solid rgba(244,234,216,.08); }
.wv-card .hd { display: flex; gap: 10px; align-items: center; }
.wv-card .nm { font-size: 15px; } .wv-card .co { font-size: 11px; opacity: .7; }
.wv-card .tr { height: 4px; border-radius: 2px; background: rgba(244,234,216,.15); margin: 8px 0 6px; position: relative; }
.wv-card .tr i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 2px; background: ${INK}; }
.wv-card .tr b { position: absolute; left: 60%; top: -3px; bottom: -3px; width: 1px; background: ${ACCENT}; }
.wv-card .ln { font-size: 11px; opacity: .8; margin-top: 3px; }
.wv-card .ln.like::before { content: "\\2766  "; color: ${ACCENT}; }
.wv-card .ln.dislike::before { content: "\\2766  "; color: #c98a7a; }
.wv-empty { opacity: .55; font-style: italic; padding: 30px 0; text-align: center; }
.wv-entry { padding: 6px 0; border-bottom: 1px dashed rgba(244,234,216,.1); }
.wv-entry .d { font-size: 10px; opacity: .55; margin-right: 8px; }
.wv-standing { display: flex; gap: 10px; align-items: center; margin: 4px 0; }
.wv-standing .bar { flex: 1; max-width: 260px; height: 4px; background: rgba(244,234,216,.15); border-radius: 2px; position: relative; }
.wv-standing .bar i { position: absolute; top: 0; bottom: 0; background: ${ACCENT}; border-radius: 2px; }
.wv-tree text { fill: ${INK}; font-size: 11px; }
.wv-tree .sub { opacity: .6; font-size: 9px; }
.wv-tree path { stroke: rgba(244,234,216,.35); fill: none; }

#wv-menu { width: 320px; padding: 20px 22px 16px; }
#wv-menu h2 { margin: 0 0 2px; font-weight: 500; font-size: 24px; }
#wv-menu .seed { font-size: 11px; opacity: .6; margin-bottom: 12px; }
#wv-menu button { display: block; width: 100%; margin: 5px 0; padding: 8px 12px; text-align: left; color: ${INK}; font: inherit;
  background: rgba(244,234,216,.06); border: 1px solid rgba(244,234,216,.12); border-radius: 9px; cursor: pointer; }
#wv-menu button:hover { background: rgba(244,234,216,.13); }
#wv-menu .keys { margin-top: 12px; font-size: 11px; opacity: .6; line-height: 1.7; }
`;

export function injectStyle() {
  if (document.getElementById('wv-style')) return;
  const s = document.createElement('style'); s.id = 'wv-style'; s.textContent = CSS;
  document.head.appendChild(s);
}

/** Escapes text for innerHTML. */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** A small coat swatch: an SVG disc showing base, orange (tortie), white share and points. */
export function swatchSVG(coat, size = 26) {
  const c = coat || {}, r = size / 2, base = c.base || '#3b2a1e', or = c.orange || '#c8742c';
  const white = Math.max(0, Math.min(1, c.white || 0));
  const isRed = /red|ginger|orange|cream/i.test(c.label || '') && !c.tortie;
  const main = isRed ? or : base;
  const uid = 'sw' + Math.abs(hashStr((c.label || '') + base + or + white)).toString(36);
  let inner = `<circle cx="${r}" cy="${r}" r="${r - 1}" fill="${main}"/>`;
  if (c.tortie) inner += `<path d="M${r} 1 A${r - 1} ${r - 1} 0 0 1 ${size - 1} ${r} L${r} ${r} Z" fill="${or}"/><circle cx="${r * 0.7}" cy="${r * 1.35}" r="${r * 0.3}" fill="${or}"/>`;
  if (c.pattern && c.pattern !== 'solid' && c.pattern !== 'none') {
    const band = c.agoutiBand || or;
    inner += `<path d="M2 ${r * 0.7} Q${r} ${r * 0.45} ${size - 2} ${r * 0.7} M2 ${r * 1.1} Q${r} ${r * 0.85} ${size - 2} ${r * 1.1}" stroke="${band}" stroke-width="${size / 11}" fill="none" opacity=".75"/>`;
  }
  if (c.point && c.point !== 'none') inner = `<circle cx="${r}" cy="${r}" r="${r - 1}" fill="${c.undercoat || '#e6dccb'}"/><circle cx="${r}" cy="${r * 0.55}" r="${r * 0.42}" fill="${main}"/>`;
  if (white > 0.02) inner += `<path d="M1 ${size * (1 - white * 0.8)} L${size - 1} ${size * (1 - white * 0.8)} L${size - 1} ${size} L1 ${size} Z" fill="#f3efe6" clip-path="url(#${uid})"/>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex:none"><defs><clipPath id="${uid}"><circle cx="${r}" cy="${r}" r="${r - 1}"/></clipPath></defs>` +
    `<g clip-path="url(#${uid})">${inner}</g><circle cx="${r}" cy="${r}" r="${r - 1}" fill="none" stroke="rgba(244,234,216,.5)"/></svg>`;
}

function hashStr(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
