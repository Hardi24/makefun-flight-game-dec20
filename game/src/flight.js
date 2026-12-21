// Flight model and mission rules for Ember Isles Rescue: throttle, bank-to-turn, stall,
// fuel, hull damage, wind, ring threading, pod drops and the crosswind landing judgement.
// Pure simulation — render.js only reads this state, input.js only feeds it controls.

import { PLANE, SCORE, SORTIES, WORLD } from './config.js';
import { BEACONS, RINGS, STRIP, terrainHeight } from './world.js';

export const PHASE = { TITLE: 'title', FLYING: 'flying', PAUSED: 'paused', HELP: 'help', WON: 'won', LOST: 'lost' };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** Fresh run: on final approach south of the strip, pointed at Ember Peak and ring one. */
export function createRun() {
  return {
    phase: PHASE.TITLE,
    sortieIndex: 0,
    time: 0,
    sortieTime: 0,
    score: 0,
    best: 0,
    plane: {
      x: 0, y: 290, z: -950,
      heading: 0, pitch: 0, bank: 0,
      speed: 52, throttle: PLANE.cruiseThrottle,
      fuel: PLANE.startFuel, hull: PLANE.startHull,
      flaps: false, stalled: false, verticalSpeed: 0,
    },
    ringsDone: 0,
    ringFlash: 0,
    beaconsDone: [false, false, false],
    pods: [],            // falling supply pods {x,y,z,vx,vy,vz,landed,hit}
    podsLeft: 6,
    podCooldown: 0,
    message: '',
    messageTime: 0,
    windGust: 0,
    landed: null,        // landing judgement once down
    lostReason: '',
    events: [],          // sound cues drained by main.js each frame
    stats: { rings: 0, centerRings: 0, podsHit: 0, podsDropped: 0 },
  };
}

export function currentSortie(run) {
  return SORTIES[run.sortieIndex];
}

/** The objective the HUD arrow points at right now, or null when the sortie is complete. */
export function currentTarget(run) {
  const goal = currentSortie(run).goal;
  if (goal === 'rings' && run.ringsDone < RINGS.length) {
    const r = RINGS[run.ringsDone];
    return { x: r.x, y: r.y, z: r.z, label: `Ring ${run.ringsDone + 1}/${RINGS.length}` };
  }
  if (goal === 'pods') {
    const i = run.beaconsDone.findIndex((d) => !d);
    if (i >= 0) return { x: BEACONS[i].x, y: BEACONS[i].y + 30, z: BEACONS[i].z, label: BEACONS[i].name };
  }
  if (goal === 'landing') {
    return { x: STRIP.runway.x, y: STRIP.height + 10, z: STRIP.runway.z, label: 'Ember Strip' };
  }
  return null;
}

function say(run, text, seconds = 3.2) {
  run.message = text;
  run.messageTime = seconds;
}

function advanceSortie(run) {
  if (run.sortieIndex >= SORTIES.length - 1) return;
  run.sortieIndex += 1;
  run.sortieTime = 0;
  run.plane.fuel = Math.min(100, run.plane.fuel + 45);
  if (currentSortie(run).goal === 'pods') run.podsLeft = 6;
  say(run, `${currentSortie(run).title} — ${currentSortie(run).brief}`, 5);
  run.events.push('sortie');
}

function lose(run, reason) {
  run.phase = PHASE.LOST;
  run.lostReason = reason;
  run.events.push('crash');
}

function win(run) {
  const p = run.plane;
  const timeLeft = Math.max(0, currentSortie(run).timeLimit - run.sortieTime);
  run.score += Math.round(p.fuel * SCORE.fuelBonusPerPct + p.hull * SCORE.hullBonusPerPct + timeLeft * SCORE.timeBonusPerSec);
  run.phase = PHASE.WON;
  run.events.push('win');
}

/**
 * One fixed simulation step. controls: {pitch, roll, throttleDelta, drop, flapsToggle}
 * with pitch/roll in [-1, 1]. Title phase flies a gentle autopilot circuit for the backdrop.
 */
export function stepFlight(run, controls, dt) {
  run.time += dt;
  if (run.messageTime > 0) run.messageTime -= dt;
  if (run.ringFlash > 0) run.ringFlash -= dt;
  if (run.podCooldown > 0) run.podCooldown -= dt;
  if (run.phase !== PHASE.FLYING && run.phase !== PHASE.TITLE) return;

  const p = run.plane;
  const sortie = currentSortie(run);
  const autopilot = run.phase === PHASE.TITLE;

  // --- controls -------------------------------------------------------------
  let pitchIn = controls.pitch;
  let rollIn = controls.roll;
  if (autopilot) {
    const target = RINGS[0];
    const want = Math.atan2(target.x - p.x, target.z - p.z);
    let diff = want - p.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    rollIn = clamp(diff * 1.4, -0.55, 0.55);
    pitchIn = clamp((300 - p.y) / 220, -0.4, 0.4);
    p.throttle = PLANE.cruiseThrottle;
    if (p.z > 500) { p.z = -950; p.x = 0; p.y = 290; p.heading = 0; } // loop the backdrop
  } else {
    p.throttle = clamp(p.throttle + controls.throttleDelta * dt * 0.55, 0, 1);
    if (controls.flapsToggle) {
      p.flaps = !p.flaps;
      say(run, p.flaps ? 'Flaps down — slower, draggier, gentler.' : 'Flaps up.');
      run.events.push('flap');
    }
    if (controls.drop) dropPod(run);
  }

  // --- aerodynamics -----------------------------------------------------------
  const targetBank = rollIn * PLANE.maxBank;
  p.bank = lerp(p.bank, targetBank, 1 - Math.exp(-dt * 3.2));
  const targetPitch = pitchIn * PLANE.maxPitch;
  p.pitch = lerp(p.pitch, targetPitch, 1 - Math.exp(-dt * 2.6));

  const drag = p.flaps ? 0.78 : 1;
  const thrustSpeed = PLANE.maxSpeed * (0.32 + 0.68 * p.throttle) * drag;
  const gravityTrade = -Math.sin(p.pitch) * 34; // climb bleeds speed, dive gains it
  p.speed = clamp(lerp(p.speed, thrustSpeed + gravityTrade, 1 - Math.exp(-dt * 0.55)), 8, 105);

  p.stalled = p.speed < PLANE.stallSpeed && !autopilot;
  const turnAuthority = clamp(p.speed / 46, 0.25, 1.15);
  p.heading += Math.sin(p.bank) * PLANE.turnRate * turnAuthority * dt;

  let climb = Math.sin(p.pitch) * PLANE.climbRate * clamp(p.speed / 52, 0.3, 1.25);
  if (p.stalled) climb -= 17;
  if (p.y > WORLD.ceiling && climb > 0) climb *= Math.max(0, 1 - (p.y - WORLD.ceiling) / 90);
  p.verticalSpeed = lerp(p.verticalSpeed, climb, 1 - Math.exp(-dt * 2.2));
  p.y += p.verticalSpeed * dt;

  // Wind: steady crosswind per sortie plus a slow gust sine; pushes the plane sideways.
  run.windGust = sortie.wind * (0.65 + 0.35 * Math.sin(run.time * 0.45));
  const windX = run.windGust; // blows toward +x (east)
  p.x += (Math.sin(p.heading) * p.speed + windX * 0.55) * dt;
  p.z += Math.cos(p.heading) * p.speed * dt;

  if (!autopilot) {
    p.fuel = Math.max(0, p.fuel - PLANE.fuelBurn * (0.25 + p.throttle) * dt);
    run.sortieTime += dt;
    if (p.fuel <= 0) { p.throttle = 0; if (p.speed < 30) return lose(run, 'Out of fuel over the Ember Isles. The sea is not a runway.'); }
    if (run.sortieTime > sortie.timeLimit) return lose(run, `The light faded on ${sortie.title}. Sortie scrubbed.`);
    checkObjectives(run);
    if (run.phase !== PHASE.FLYING) return;
    checkGround(run);
  }
}

function dropPod(run) {
  if (currentSortie(run).goal !== 'pods') {
    if (run.podCooldown <= 0) { say(run, 'Pods are for Sortie 2. Fly the rings first.'); run.podCooldown = 1.2; }
    return;
  }
  if (run.podsLeft <= 0) { say(run, 'No pods left in the rack.'); return; }
  if (run.podCooldown > 0) return;
  const p = run.plane;
  run.podsLeft -= 1;
  run.podCooldown = 1.1;
  run.stats.podsDropped += 1;
  run.pods.push({
    x: p.x, y: p.y - 4, z: p.z,
    vx: Math.sin(p.heading) * p.speed * 0.92 + run.windGust,
    vy: p.verticalSpeed - 2,
    vz: Math.cos(p.heading) * p.speed * 0.92,
    landed: false, hit: false, age: 0,
  });
  run.events.push('drop');
  say(run, `Pod away — ${run.podsLeft} left in the rack.`);
}

function checkObjectives(run) {
  const p = run.plane;
  const goal = currentSortie(run).goal;

  // Falling pods always simulate, whatever the sortie.
  for (const pod of run.pods) {
    if (pod.landed) continue;
    pod.age += STEP_DT;
    pod.vy -= 9.8 * STEP_DT * 2.1;          // heavy pod, small parachute
    if (pod.vy < -26) pod.vy = -26;
    pod.vx *= 0.995; pod.vz *= 0.995;
    pod.x += pod.vx * STEP_DT;
    pod.y += pod.vy * STEP_DT;
    pod.z += pod.vz * STEP_DT;
    const ground = terrainHeight(pod.x, pod.z);
    if (pod.y <= ground + 2) {
      pod.y = ground + 2;
      pod.landed = true;
      judgePod(run, pod);
    }
  }

  if (goal === 'rings' && run.ringsDone < RINGS.length) {
    const ring = RINGS[run.ringsDone];
    const d = Math.hypot(p.x - ring.x, p.y - ring.y, p.z - ring.z);
    if (d < ring.radius) {
      const centred = d < ring.radius * 0.45;
      run.ringsDone += 1;
      run.stats.rings += 1;
      if (centred) run.stats.centerRings += 1;
      run.score += SCORE.ring + (centred ? SCORE.ringCenterBonus : 0);
      run.ringFlash = 0.9;
      run.events.push(centred ? 'ringCenter' : 'ring');
      say(run, centred ? `Dead centre! +${SCORE.ring + SCORE.ringCenterBonus}` : `Ring ${run.ringsDone}/${RINGS.length} threaded. +${SCORE.ring}`);
      if (run.ringsDone >= RINGS.length) advanceSortie(run);
    }
  }

  if (goal === 'pods' && run.beaconsDone.every(Boolean)) advanceSortie(run);
}

const STEP_DT = 1 / 60;

function judgePod(run, pod) {
  let best = -1;
  let bestDist = Infinity;
  BEACONS.forEach((b, i) => {
    if (run.beaconsDone[i]) return;
    const d = Math.hypot(pod.x - b.x, pod.z - b.z);
    if (d < bestDist) { bestDist = d; best = i; }
  });
  if (best >= 0 && bestDist <= BEACONS[best].radius) {
    run.beaconsDone[best] = true;
    pod.hit = true;
    run.stats.podsHit += 1;
    run.score += SCORE.podHit;
    run.events.push('podHit');
    say(run, `${BEACONS[best].name} supplied! +${SCORE.podHit}`, 4);
  } else if (best >= 0 && bestDist <= BEACONS[best].radius * 2.1) {
    run.score += SCORE.podNear;
    run.events.push('podNear');
    say(run, `Close — the crew can hike to that one. +${SCORE.podNear}`, 4);
  } else {
    run.events.push('podMiss');
    say(run, 'Pod lost to the hillside. Lead the target less, fly lower.');
  }
  if (run.podsLeft <= 0 && !run.beaconsDone.every(Boolean) && run.pods.every((q) => q.landed)) {
    lose(run, 'The pod rack is empty and a crew is still waiting in the dark.');
  }
}

function checkGround(run) {
  const p = run.plane;
  const ground = terrainHeight(p.x, p.z);
  const agl = p.y - ground;
  if (agl > 3) return;

  const r = STRIP.runway;
  const onStrip = Math.abs(p.x - r.x) < r.width && Math.abs(p.z - r.z) < r.length / 2 + 30;
  const headingErr = Math.min(
    Math.abs(((p.heading % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)),
    Math.abs((((p.heading - Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)),
  );
  const gentle = p.verticalSpeed > -7.5;
  const slowEnough = p.speed < 46;

  if (onStrip && headingErr < 0.35 && gentle && slowEnough && Math.abs(p.bank) < 0.3) {
    p.y = ground + 3;
    if (currentSortie(run).goal === 'landing') {
      const smoothness = clamp(1 - Math.abs(p.verticalSpeed) / 7.5, 0, 1);
      const centre = clamp(1 - Math.abs(p.x - r.x) / r.width, 0, 1);
      const points = SCORE.landingBase + Math.round(SCORE.smoothLanding * (smoothness * 0.65 + centre * 0.35));
      run.score += points;
      run.landed = { points, smoothness, centre, verticalSpeed: p.verticalSpeed, speed: p.speed };
      say(run, `Touchdown on Ember Strip! +${points}`, 5);
      win(run);
    } else {
      // Early touchdown: bounce back into the air with a hull scrape, sortie continues.
      p.hull = Math.max(1, p.hull - 6);
      p.y = ground + 26;
      p.pitch = 0.12;
      say(run, 'That was the strip, not the objective — climbing away. Hull scraped.');
      run.events.push('scrape');
    }
    return;
  }

  if (ground <= 1) return lose(run, 'Ditched in the sea between the islands. The rescue boat is coming.');
  if (p.verticalSpeed < -16 || p.speed > 62) {
    return lose(run, `Flew into the hillside at ${Math.round(p.speed * 1.94)} knots. Ember Peak keeps its secrets.`);
  }
  p.hull -= 22;
  p.y = ground + 30;
  p.speed = Math.max(30, p.speed * 0.72);
  run.events.push('scrape');
  if (p.hull <= 0) return lose(run, 'One scrape too many — the airframe gave up over the ridge.');
  say(run, `Terrain scrape! Hull ${Math.round(p.hull)}%. Climb!`);
}

/** Distance and bearing helper for the HUD target readout. */
export function targetReadout(run) {
  const t = currentTarget(run);
  if (!t) return null;
  const p = run.plane;
  const dx = t.x - p.x;
  const dz = t.z - p.z;
  const dist = Math.hypot(dx, dz, t.y - p.y);
  let rel = Math.atan2(dx, dz) - p.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  return { ...t, dist, relBearing: rel };
}
