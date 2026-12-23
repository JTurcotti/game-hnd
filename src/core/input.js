// src/core/input.js -- OWNER D1. Semantic input. Keyboard + mouse only (no gamepad/touch).
// Bindings: WASD move, Shift run, Alt or Ctrl sneak, Space jump/climb/pounce, E interact/action wheel,
// 1-9 pick wheel action, M meow, C sit, J journal, Tab cycle target, Esc menu/release pointer, P photo mode,
// mouse = look (pointer lock on canvas click), wheel = zoom.
const KEYMAP = {
  KeyW: 'fwd', KeyS: 'back', KeyA: 'left', KeyD: 'right', ArrowUp: 'fwd', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right',
  ShiftLeft: 'run', ShiftRight: 'run', AltLeft: 'sneak', ControlLeft: 'sneak',
  Space: 'jump', KeyE: 'interact', KeyM: 'meow', KeyC: 'sit', KeyJ: 'journal', Tab: 'target', Escape: 'menu', KeyP: 'photo',
  Digit1: 'action1', Digit2: 'action2', Digit3: 'action3', Digit4: 'action4', Digit5: 'action5',
  Digit6: 'action6', Digit7: 'action7', Digit8: 'action8', Digit9: 'action9',
};

export function createInput(canvasGetter) {
  const held = new Set(), pressed = new Set();
  let lookX = 0, lookY = 0, zoom = 0, enabled = true;
  const onKey = (e, down) => {
    const a = KEYMAP[e.code]; if (!a) return;
    if (a === 'target' || a === 'jump') e.preventDefault();
    if (down) { if (!held.has(a)) pressed.add(a); held.add(a); } else held.delete(a);
  };
  addEventListener('keydown', e => enabled && onKey(e, true));
  addEventListener('keyup', e => onKey(e, false));
  addEventListener('blur', () => held.clear());
  addEventListener('mousemove', e => {
    if (!enabled) return;
    if (document.pointerLockElement || e.buttons & 1) { lookX += e.movementX; lookY += e.movementY; }
  });
  addEventListener('wheel', e => { zoom += Math.sign(e.deltaY); }, { passive: true });
  addEventListener('mousedown', e => {
    const cv = canvasGetter(); if (cv && e.target === cv && !document.pointerLockElement) { try { cv.requestPointerLock?.()?.catch?.(() => {}); } catch (_) { /* pointer lock unavailable (headless) */ } }
  });
  return {
    held: a => held.has(a),
    pressed: a => pressed.has(a),
    /** {x: right(+)/left(-), y: fwd(+)/back(-)} camera-relative, unnormalised */
    axis: () => ({ x: (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0), y: (held.has('fwd') ? 1 : 0) - (held.has('back') ? 1 : 0) }),
    /** mouse delta in pixels since last frame */
    look: () => ({ x: lookX, y: lookY }),
    zoom: () => zoom,
    /** for scripted tests: inject a press or hold */
    inject(a, down = true) { if (down) { pressed.add(a); held.add(a); } else held.delete(a); },
    injectLook(dx, dy) { lookX += dx; lookY += dy; },
    setEnabled(v) { enabled = v; if (!v) held.clear(); },
    endFrame() { pressed.clear(); lookX = 0; lookY = 0; zoom = 0; },
  };
}
