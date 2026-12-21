// Keyboard + mouse controls for Ember Isles Rescue. Held keys and mouse offset steer the
// plane; one-shot keys (drop, flaps, pause…) are queued as actions for main.js to consume.

export function createInput(canvas) {
  const held = new Set();
  const actions = [];
  let mouseSteer = null;   // {x, y} in [-1, 1] while the pointer is over the canvas
  let wheelThrottle = 0;

  const GAME_KEYS = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyC', 'KeyP', 'KeyH', 'KeyM', 'KeyR', 'Enter',
  ]);

  window.addEventListener('keydown', (e) => {
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    held.add(e.code);
    if (e.code === 'Space') actions.push('drop');
    if (e.code === 'KeyF') actions.push('flaps');
    if (e.code === 'KeyC') actions.push('camera');
    if (e.code === 'KeyP' || e.code === 'Escape') actions.push('pause');
    if (e.code === 'KeyH') actions.push('help');
    if (e.code === 'KeyM') actions.push('mute');
    if (e.code === 'KeyR') actions.push('restart');
    if (e.code === 'Enter') actions.push('confirm');
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    mouseSteer = {
      x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
      y: ((e.clientY - rect.top) / rect.height) * 2 - 1,
    };
  });
  canvas.addEventListener('pointerleave', () => { mouseSteer = null; });
  canvas.addEventListener('pointerdown', () => actions.push('confirm'));
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    wheelThrottle += e.deltaY < 0 ? 0.14 : -0.14;
  }, { passive: false });

  const dead = (v, zone = 0.14) => (Math.abs(v) < zone ? 0 : (v - Math.sign(v) * zone) / (1 - zone));

  return {
    /** Continuous controls for this frame; consumes accumulated wheel throttle. */
    controls() {
      let pitch = 0;
      let roll = 0;
      if (held.has('ArrowUp')) pitch += 1;
      if (held.has('ArrowDown')) pitch -= 1;
      if (held.has('ArrowLeft') || held.has('KeyA')) roll -= 1;
      if (held.has('ArrowRight') || held.has('KeyD')) roll += 1;
      if (pitch === 0 && roll === 0 && mouseSteer) {
        roll = dead(mouseSteer.x) * 0.95;
        pitch = dead(-mouseSteer.y) * 0.9; // mouse up = climb
      }
      let throttleDelta = 0;
      if (held.has('KeyW')) throttleDelta += 1;
      if (held.has('KeyS')) throttleDelta -= 1;
      throttleDelta += wheelThrottle * 4;
      wheelThrottle = 0;
      return { pitch, roll, throttleDelta };
    },
    /** Drain queued one-shot actions ('drop', 'flaps', 'pause', …). */
    drainActions() {
      return actions.splice(0, actions.length);
    },
  };
}
