// Ember Isles Rescue — boot, fixed-step game loop, phase transitions and best-score storage.
// Flight rules live in flight.js, drawing in render.js, controls in input.js, sound in audio.js.
import { BEST_KEY, STEP } from './config.js';
import { PHASE, createRun, stepFlight } from './flight.js';
import { createInput } from './input.js';
import { drawFrame } from './render.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';
import { buildDecorations } from './world.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const decor = buildDecorations();
const input = createInput(canvas);
const audio = createAudio();

let run = createRun();
let camera = 'chase';
let previousPhase = PHASE.TITLE;

try {
  run.best = Number(localStorage.getItem(BEST_KEY) || 0) || 0;
} catch {
  run.best = 0;
}

// Screenshot staging: ?shot=start|play|action|end renders one frozen, honest frame.
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const shotMode = shot !== null;
if (shotMode) camera = stageShot(shot, run);

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

function announce(text) {
  if (statusEl) statusEl.textContent = text;
}

function startRun() {
  const best = run.best;
  run = createRun();
  run.best = best;
  run.phase = PHASE.FLYING;
  run.message = 'Sortie 1 · Volcano Survey — thread the gold ring.';
  run.messageTime = 4;
  announce('Takeoff. Sortie 1: thread six survey rings around Ember Peak.');
}

function handleAction(action) {
  audio.unlock();
  if (action === 'mute') {
    announce(audio.toggleMute() ? 'Sound muted.' : 'Sound on.');
    return;
  }
  if (action === 'camera') {
    camera = camera === 'chase' ? 'cockpit' : 'chase';
    announce(camera === 'cockpit' ? 'Cockpit view.' : 'Chase view.');
    return;
  }
  if (action === 'help') {
    if (run.phase === PHASE.HELP) run.phase = previousPhase;
    else if (run.phase === PHASE.FLYING || run.phase === PHASE.TITLE) {
      previousPhase = run.phase;
      run.phase = PHASE.HELP;
    }
    return;
  }
  if (action === 'pause') {
    if (run.phase === PHASE.FLYING) run.phase = PHASE.PAUSED;
    else if (run.phase === PHASE.PAUSED) run.phase = PHASE.FLYING;
    return;
  }
  if (action === 'restart') {
    if (run.phase !== PHASE.TITLE) startRun();
    return;
  }
  if (action === 'confirm') {
    if (run.phase === PHASE.TITLE || run.phase === PHASE.WON || run.phase === PHASE.LOST) {
      audio.play('click');
      startRun();
    } else if (run.phase === PHASE.PAUSED) run.phase = PHASE.FLYING;
    else if (run.phase === PHASE.HELP) run.phase = previousPhase;
    return;
  }
  // Flight one-shots are applied inside the next simulation step.
  pendingFlightActions.push(action);
}

const pendingFlightActions = [];
let accumulator = 0;
let lastTime = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  if (!shotMode) {
    for (const action of input.drainActions()) handleAction(action);
    const controls = input.controls();
    accumulator += dt;
    let guard = 0;
    while (accumulator >= STEP && guard < 8) {
      const stepControls = {
        ...controls,
        drop: pendingFlightActions.includes('drop'),
        flapsToggle: pendingFlightActions.includes('flaps'),
      };
      pendingFlightActions.length = 0;
      stepFlight(run, stepControls, STEP);
      accumulator -= STEP;
      guard += 1;
    }
    if (accumulator >= STEP) accumulator = 0; // tab was asleep; do not spiral

    for (const event of run.events.splice(0)) {
      audio.play(event);
      if (event === 'win' || event === 'crash') {
        announce(run.phase === PHASE.WON
          ? `All crews safe. Final score ${run.score}.`
          : `Down in the isles. ${run.lostReason} Final score ${run.score}.`);
        if (run.score > run.best) {
          run.best = run.score;
          try { localStorage.setItem(BEST_KEY, String(run.best)); } catch { /* private mode */ }
        }
      }
    }
    audio.update(run.plane.throttle, run.plane.speed, run.phase === PHASE.FLYING);
  }

  drawFrame(ctx, run, decor, canvas.width, canvas.height, camera);
}

requestAnimationFrame(frame);
announce('Ember Isles Rescue. Press Enter to take off, H for controls.');
