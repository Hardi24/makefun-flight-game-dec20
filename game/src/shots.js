// Screenshot scenes behind ?shot=start|play|action|end. Each stages the real game state
// (same renderer, same HUD, same physics values a player would reach) at a photogenic
// moment, so screenshots are honest renders and identical on every capture.
import { PHASE } from './flight.js';
import { BEACONS, RINGS, STRIP } from './world.js';

/** Place the plane on a heading toward a point, at a set distance/altitude/speed. */
function pose(run, tx, ty, tz, dist, lateral = 0) {
  const p = run.plane;
  const heading = Math.atan2(tx - p.x, tz - p.z);
  p.x = tx - Math.sin(heading) * dist + Math.cos(heading) * lateral;
  p.z = tz - Math.cos(heading) * dist - Math.sin(heading) * lateral;
  p.y = ty;
  p.heading = heading;
}

/**
 * Stage `run` for the named screenshot and return the camera to use.
 * start = title over the live sunset approach; play = threading ring 3 by Ember Peak;
 * action = pod falling onto a beacon pad; end = landed, final score panel.
 */
export function stageShot(name, run) {
  const p = run.plane;
  run.time = 14.35; // fixed clock: sun, blinkers, smoke and clouds land the same every time

  if (name === 'play') {
    run.phase = PHASE.FLYING;
    run.sortieIndex = 0;
    run.ringsDone = 2;
    run.stats.rings = 2;
    run.stats.centerRings = 1;
    run.score = 1450;
    run.sortieTime = 58;
    const ring = RINGS[2];
    p.x = ring.x + 330;
    p.z = ring.z - 520;
    p.y = ring.y - 18;
    pose(run, ring.x, ring.y + 14, ring.z, 470, -135);
    p.speed = 58;
    p.throttle = 0.78;
    p.bank = 0.34;
    p.pitch = 0.1;
    p.fuel = 86;
    p.hull = 100;
    run.windGust = 2;
    p.verticalSpeed = 6.5;
    run.message = 'Ring 2/6 threaded. +400';
    run.messageTime = 3;
    return 'chase';
  }

  if (name === 'action') {
    run.phase = PHASE.FLYING;
    run.sortieIndex = 1;
    run.ringsDone = RINGS.length;
    run.stats.rings = RINGS.length;
    run.stats.centerRings = 3;
    run.beaconsDone = [true, false, false];
    run.stats.podsHit = 1;
    run.stats.podsDropped = 2;
    run.podsLeft = 4;
    run.score = 4525;
    run.sortieTime = 74;
    const beacon = BEACONS[1];
    p.x = beacon.x - 420;
    p.z = beacon.z - 640;
    p.y = beacon.y + 210;
    pose(run, beacon.x, beacon.y + 205, beacon.z, 720, -190);
    p.speed = 49;
    p.throttle = 0.64;
    p.bank = -0.22;
    p.pitch = -0.05;
    p.fuel = 63;
    p.hull = 94;
    // A pod mid-fall under its parachute, just short of the pad.
    run.windGust = 5;
    p.verticalSpeed = -2.5;
    run.pods = [{
      x: beacon.x - 55, y: beacon.y + 135, z: beacon.z - 85,
      vx: 20, vy: -24, vz: 30, landed: false, hit: false, age: 2.4,
    }];
    run.message = 'Pod away — 4 left in the rack.';
    run.messageTime = 3;
    return 'chase';
  }

  if (name === 'end') {
    run.phase = PHASE.WON;
    run.sortieIndex = 2;
    run.ringsDone = RINGS.length;
    run.stats.rings = RINGS.length;
    run.stats.centerRings = 4;
    run.beaconsDone = [true, true, true];
    run.stats.podsHit = 3;
    run.stats.podsDropped = 4;
    run.podsLeft = 2;
    run.sortieTime = 132;
    p.x = STRIP.runway.x + 245;
    p.z = STRIP.runway.z - 430;
    p.y = STRIP.height + 64;
    p.heading = 0.02;
    p.speed = 34;
    run.windGust = 9;
    p.verticalSpeed = -1.1;
    p.throttle = 0.08;
    p.bank = 0;
    p.pitch = 0.03;
    p.flaps = true;
    p.fuel = 41;
    p.hull = 88;
    run.landed = { points: 2180, smoothness: 0.86, centre: 0.93, verticalSpeed: -1.1, speed: 34 };
    run.score = 9840;
    run.best = 9840;
    return 'chase';
  }

  // start (default): title screen over the autopilot sunset approach to ring one.
  run.phase = PHASE.TITLE;
  run.sortieIndex = 0;
  run.score = 0;
  p.x = -140;
  p.z = -620;
  p.y = 315;
  pose(run, RINGS[0].x, RINGS[0].y + 24, RINGS[0].z, 600, -165);
  p.speed = 55;
  p.throttle = 0.72;
  p.bank = 0.16;
  p.pitch = 0.04;
  p.fuel = 100;
  p.hull = 100;
  return 'chase';
}
