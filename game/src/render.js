// Renderer for Ember Isles Rescue: a software-projected 3D chase view on Canvas 2D.
// Sunset sky and sun glitter, faceted volcanic islands, sea grid, runway, glowing survey
// rings, beacon pads, the red bush plane in frame, lit dashboard gauges and the full HUD
// (heading tape, speed and altitude tapes, fuel/hull, minimap, target arrow).
import { FONT, MONO, PALETTE, SORTIES } from './config.js';
import { PHASE, currentSortie, targetReadout } from './flight.js';
import { BEACONS, ISLANDS, RINGS, STRIP, compassLabel, headingDegrees, terrainHeight } from './world.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const TAU = Math.PI * 2;

/** Camera + projection closure for one frame. Chase view sits behind/above the plane. */
function makeProjector(run, W, H, camera) {
  const p = run.plane;
  const fwd = { x: Math.sin(p.heading), z: Math.cos(p.heading) };
  const right = { x: Math.cos(p.heading), z: -Math.sin(p.heading) };
  const back = camera === 'cockpit' ? 0 : 48;
  const cam = {
    x: p.x - fwd.x * back,
    y: p.y + (camera === 'cockpit' ? 3 : 14),
    z: p.z - fwd.z * back,
  };
  const pitch = p.pitch * 0.55;
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const focal = H * 0.98;
  const cx = W / 2;
  const cy = H * 0.455;
  const roll = -p.bank * 0.32;
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);

  function project(x, y, z, clampNear = false) {
    const rx = x - cam.x;
    const ry = y - cam.y;
    const rz = z - cam.z;
    const camX = rx * right.x + rz * right.z;
    const camZ0 = rx * fwd.x + rz * fwd.z;
    const camY = ry * cosP - camZ0 * sinP;
    let camZ = ry * sinP + camZ0 * cosP;
    if (camZ < 10) {
      if (!clampNear) return null;
      camZ = 10;
    }
    let sx = cx + (camX / camZ) * focal;
    let sy = cy - (camY / camZ) * focal;
    const dx = sx - cx;
    const dy = sy - cy;
    sx = cx + dx * cosR - dy * sinR;
    sy = cy + dx * sinR + dy * cosR;
    return { x: sx, y: sy, z: camZ, scale: focal / camZ };
  }
  return { project, cam, fwd, right };
}

function poly(ctx, points, fill) {
  if (points.some((q) => !q)) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  const b = clamp(Math.round((n & 255) * f), 0, 255);
  return `rgb(${r},${g},${b})`;
}

// ---------------------------------------------------------------- sky & sea
function drawSky(ctx, run, W, H) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  g.addColorStop(0, PALETTE.skyTop);
  g.addColorStop(0.42, PALETTE.skyMid);
  g.addColorStop(0.72, PALETTE.skyLow);
  g.addColorStop(1, PALETTE.horizon);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Early stars in the indigo band.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 90; i++) {
    const x = ((i * 137.5 + run.plane.heading * -160) % (W + 40) + W + 40) % (W + 40) - 20;
    const y = (i * 53.7) % (H * 0.3);
    const r = (i % 3) * 0.55 + 0.6;
    ctx.globalAlpha = 0.25 + ((i * 29) % 10) / 16;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Sun low over the western sea (fixed world azimuth), with a halo.
  const sunAz = -1.15; // rad, west-northwest
  let rel = sunAz - run.plane.heading;
  while (rel > Math.PI) rel -= TAU;
  while (rel < -Math.PI) rel += TAU;
  if (Math.abs(rel) < 1.25) {
    const sx = W / 2 + Math.tan(rel) * H * 0.98;
    const sy = H * 0.455 - (0.045 + run.plane.pitch * 0.3) * H;
    const halo = ctx.createRadialGradient(sx, sy, 4, sx, sy, H * 0.34);
    halo.addColorStop(0, 'rgba(255,217,138,0.95)');
    halo.addColorStop(0.18, 'rgba(255,160,90,0.55)');
    halo.addColorStop(1, 'rgba(255,120,80,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sx - H * 0.36, sy - H * 0.36, H * 0.72, H * 0.72);
    ctx.fillStyle = PALETTE.sun;
    ctx.beginPath(); ctx.arc(sx, sy, H * 0.038, 0, TAU); ctx.fill();
  }
  return rel;
}

function drawSea(ctx, run, W, H, proj, sunRel) {
  const horizonY = H * 0.455 + run.plane.pitch * H * 0.32;
  const g = ctx.createLinearGradient(0, horizonY, 0, H);
  g.addColorStop(0, '#2b7f96');
  g.addColorStop(0.35, PALETTE.seaNear);
  g.addColorStop(1, PALETTE.seaDeep);
  ctx.fillStyle = g;
  ctx.fillRect(0, Math.max(0, horizonY), W, H - Math.max(0, horizonY));

  // Projected swell grid, snapped to world coordinates so it streams past as you fly.
  ctx.strokeStyle = 'rgba(190,240,255,0.09)';
  ctx.lineWidth = 1.4;
  const step = 420;
  const range = 3800;
  const x0 = Math.floor((run.plane.x - range) / step) * step;
  const z0 = Math.floor((run.plane.z - range) / step) * step;
  for (let gx = x0; gx < run.plane.x + range; gx += step) {
    ctx.beginPath();
    let pen = false;
    for (let gz = z0; gz < run.plane.z + range; gz += step / 2) {
      const q = proj.project(gx, 0, gz);
      if (!q || q.z > 4200) { pen = false; continue; }
      if (!pen) { ctx.moveTo(q.x, q.y); pen = true; } else ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
  }
  for (let gz = z0; gz < run.plane.z + range; gz += step) {
    ctx.beginPath();
    let pen = false;
    for (let gx = x0; gx < run.plane.x + range; gx += step / 2) {
      const q = proj.project(gx, 0, gz);
      if (!q || q.z > 4200) { pen = false; continue; }
      if (!pen) { ctx.moveTo(q.x, q.y); pen = true; } else ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
  }

  // Sun glitter path.
  if (Math.abs(sunRel) < 1.1) {
    const sx = W / 2 + Math.tan(sunRel) * H * 0.98;
    ctx.strokeStyle = 'rgba(255,205,120,0.34)';
    for (let i = 0; i < 42; i++) {
      const t = i / 42;
      const y = horizonY + 6 + t * t * H * 0.42;
      const wdt = 10 + t * 92 * (0.5 + ((i * 37) % 10) / 14);
      const off = Math.sin(i * 12.9 + run.time * 2.2) * (8 + t * 46);
      ctx.lineWidth = 1 + t * 2.6;
      ctx.beginPath();
      ctx.moveTo(sx + off - wdt / 2, y);
      ctx.lineTo(sx + off + wdt / 2, y);
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- terrain
function islandColour(isle, heightFrac, facing) {
  let base;
  if (heightFrac < 0.06) base = PALETTE.sand;
  else if (isle.kind === 'volcano') base = heightFrac > 0.78 ? '#3d3348' : heightFrac > 0.4 ? '#5c4a5e' : PALETTE.forest;
  else if (isle.kind === 'rock') base = heightFrac > 0.93 ? PALETTE.snow : heightFrac > 0.55 ? '#7d6a80' : PALETTE.rock;
  else base = heightFrac > 0.62 ? PALETTE.forest : PALETTE.grass;
  return shade(base, 0.72 + facing * 0.5);
}

function drawIsland(ctx, isle, proj, run) {
  const SEG = 30;
  const peak = proj.project(isle.x, isle.height, isle.z);
  const ringPts = [];
  const midPts = [];
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * TAU;
    const wobble = 1 + 0.13 * Math.sin(a * 3 + isle.x * 0.01) + 0.07 * Math.sin(a * 7 + isle.z * 0.01);
    const rx = isle.x + Math.cos(a) * isle.radius * wobble;
    const rz = isle.z + Math.sin(a) * isle.radius * wobble;
    ringPts.push(proj.project(rx, -4, rz));
    const mx = isle.x + Math.cos(a) * isle.radius * 0.52 * wobble;
    const mz = isle.z + Math.sin(a) * isle.radius * 0.52 * wobble;
    midPts.push(proj.project(mx, terrainHeight(mx, mz), mz));
  }
  // Foam collar at the waterline (only the segments in front of the camera).
  ctx.strokeStyle = 'rgba(230,250,255,0.55)';
  ctx.lineWidth = Math.max(1.5, (peak ? peak.scale : 0.4) * 7);
  ctx.beginPath();
  for (let i = 0; i < SEG; i++) {
    if (!ringPts[i] || !ringPts[i + 1]) continue;
    ctx.moveTo(ringPts[i].x, ringPts[i].y);
    ctx.lineTo(ringPts[i + 1].x, ringPts[i + 1].y);
  }
  ctx.stroke();
  if (!peak) return;

  for (let i = 0; i < SEG; i++) {
    const a = ((i + 0.5) / SEG) * TAU;
    const facing = 0.5 + 0.5 * Math.cos(a + 2.2); // sunset lights the western faces
    poly(ctx, [ringPts[i], ringPts[i + 1], midPts[i + 1], midPts[i]], islandColour(isle, 0.3, facing));
    poly(ctx, [midPts[i], midPts[i + 1], peak], islandColour(isle, 0.85, facing));
  }

  if (isle.kind === 'volcano') {
    // Lava crater, a glowing flow down the lit face, and drifting smoke.
    const craterR = Math.max(3, peak.scale * 95);
    const glow = ctx.createRadialGradient(peak.x, peak.y, 1, peak.x, peak.y, craterR * 2.4);
    glow.addColorStop(0, 'rgba(255,120,40,0.85)');
    glow.addColorStop(1, 'rgba(255,60,20,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(peak.x, peak.y, craterR * 2.4, 0, TAU); ctx.fill();
    ctx.fillStyle = PALETTE.lava;
    ctx.beginPath(); ctx.ellipse(peak.x, peak.y, craterR, craterR * 0.34, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath(); ctx.ellipse(peak.x, peak.y, craterR * 0.55, craterR * 0.18, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,90,42,0.9)';
    ctx.lineWidth = Math.max(2, peak.scale * 16);
    ctx.beginPath();
    ctx.moveTo(peak.x, peak.y + craterR * 0.2);
    ctx.quadraticCurveTo(peak.x - craterR * 1.5, peak.y + craterR * 1.7, peak.x - craterR * 2.5, peak.y + craterR * 3.4);
    ctx.stroke();
    for (let i = 0; i < 7; i++) {
      const t = ((run.time * 0.05 + i / 7) % 1);
      const sx = peak.x + t * craterR * 5.5 + Math.sin(i * 7 + run.time) * craterR * 0.3;
      const sy = peak.y - craterR * 0.6 - t * craterR * 4.6;
      ctx.fillStyle = `rgba(70,58,84,${0.34 * (1 - t)})`;
      ctx.beginPath(); ctx.arc(sx, sy, craterR * (0.55 + t * 1.5), 0, TAU); ctx.fill();
    }
  }
}

function drawStrip(ctx, proj, run) {
  const SEG = 26;
  const pts = [];
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * TAU;
    const x = STRIP.x + Math.cos(a) * STRIP.radius;
    const z = STRIP.z + Math.sin(a) * STRIP.radius;
    pts.push(proj.project(x, terrainHeight(x, z) - 2, z));
  }
  const centre = proj.project(STRIP.x, STRIP.height, STRIP.z);
  for (let i = 0; i < SEG; i++) {
    poly(ctx, [centre, pts[i], pts[i + 1]], shade(PALETTE.grass, 0.88 + (i % 2) * 0.07));
  }
  ctx.strokeStyle = 'rgba(230,250,255,0.5)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < SEG; i++) {
    if (!pts[i] || !pts[i + 1]) continue;
    ctx.moveTo(pts[i].x, pts[i].y);
    ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
  }
  ctx.stroke();

  // Village huts and a windsock beside the strip.
  for (let i = 0; i < 7; i++) {
    const hx = STRIP.x + 150 + (i % 3) * 64;
    const hz = STRIP.z - 190 + Math.floor(i / 3) * 110;
    const base = proj.project(hx, terrainHeight(hx, hz), hz);
    if (!base || base.z > 2600) continue;
    const s = base.scale;
    ctx.fillStyle = '#f0e2c4';
    ctx.fillRect(base.x - 13 * s, base.y - 15 * s, 26 * s, 15 * s);
    ctx.fillStyle = '#b0483a';
    ctx.beginPath();
    ctx.moveTo(base.x - 16 * s, base.y - 15 * s);
    ctx.lineTo(base.x, base.y - 27 * s);
    ctx.lineTo(base.x + 16 * s, base.y - 15 * s);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,210,110,0.95)';
    ctx.fillRect(base.x - 4 * s, base.y - 10 * s, 7 * s, 7 * s);
  }

  // Runway slab, centreline, threshold bars and edge lights.
  const r = STRIP.runway;
  const y = STRIP.height + 1.2;
  const SLABS = 10;
  for (let i = 0; i < SLABS; i++) {
    const zA = r.z - r.length / 2 + (i / SLABS) * r.length;
    const zB = r.z - r.length / 2 + ((i + 1) / SLABS) * r.length;
    poly(ctx, [
      proj.project(r.x - r.width / 2, y, zA),
      proj.project(r.x + r.width / 2, y, zA),
      proj.project(r.x + r.width / 2, y, zB),
      proj.project(r.x - r.width / 2, y, zB),
    ], i % 2 ? '#363e4e' : '#313947');
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  for (let i = 0; i < 9; i++) {
    const z = r.z - r.length / 2 + 40 + i * 60;
    const a = proj.project(r.x, y + 0.4, z);
    const b = proj.project(r.x, y + 0.4, z + 30);
    if (!a || !b) continue;
    ctx.lineWidth = Math.max(1.5, a.scale * 4.5);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  for (let i = -2; i <= 2; i++) {
    const a = proj.project(r.x + i * 9, y + 0.4, r.z - r.length / 2 + 8);
    const b = proj.project(r.x + i * 9, y + 0.4, r.z - r.length / 2 + 42);
    if (!a || !b) continue;
    ctx.lineWidth = Math.max(1.5, a.scale * 4);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  const blink = 0.65 + 0.35 * Math.sin(run.time * 5);
  for (let i = 0; i <= 10; i++) {
    const z = r.z - r.length / 2 + i * (r.length / 10);
    for (const side of [-1, 1]) {
      const q = proj.project(r.x + side * (r.width / 2 + 5), y + 2, z);
      if (!q) continue;
      ctx.fillStyle = `rgba(255,220,130,${blink})`;
      ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(1.6, q.scale * 3.4), 0, TAU); ctx.fill();
    }
  }
  // PAPI-style approach lights on the left of the threshold.
  for (let i = 0; i < 4; i++) {
    const q = proj.project(r.x - r.width / 2 - 16 - i * 7, y + 3, r.z - r.length / 2 + 30);
    if (!q) continue;
    ctx.fillStyle = i < 2 ? '#ff5a5a' : '#ffffff';
    ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(2, q.scale * 4.4), 0, TAU); ctx.fill();
  }
}

// ---------------------------------------------------------------- objectives
function drawRing(ctx, ring, state, proj, run) {
  const SEG = 40;
  const pts = [];
  const rightX = Math.cos(ring.heading);
  const rightZ = -Math.sin(ring.heading);
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * TAU;
    const ox = Math.cos(a) * ring.radius;
    const oy = Math.sin(a) * ring.radius;
    pts.push(proj.project(ring.x + rightX * ox, ring.y + oy, ring.z + rightZ * ox));
  }
  if (pts.some((q) => !q)) return;
  const centre = proj.project(ring.x, ring.y, ring.z);
  const pulse = state === 'next' ? 0.75 + 0.25 * Math.sin(run.time * 5) : 1;
  const colour = state === 'next' ? `rgba(255,200,60,${pulse})`
    : state === 'done' ? 'rgba(90,255,160,0.4)' : 'rgba(110,220,255,0.5)';
  ctx.save();
  ctx.shadowColor = colour;
  ctx.shadowBlur = state === 'next' ? 26 : 10;
  ctx.strokeStyle = colour;
  ctx.lineWidth = clamp(centre.scale * 5.2, 2.5, 15);
  ctx.beginPath();
  pts.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = clamp(centre.scale * 1.6, 1, 4.5);
  ctx.stroke();
  ctx.restore();
  // Four marker lights on the rim.
  for (let i = 0; i < 4; i++) {
    const q = pts[i * 10];
    ctx.fillStyle = state === 'next' ? '#ffe9a8' : '#cfefff';
    ctx.beginPath(); ctx.arc(q.x, q.y, clamp(centre.scale * 3.4, 1.8, 7), 0, TAU); ctx.fill();
  }
  if (state === 'done') {
    ctx.strokeStyle = 'rgba(120,255,175,0.95)';
    ctx.lineWidth = clamp(centre.scale * 4, 2, 8);
    const s = clamp(centre.scale * 17, 7, 34);
    ctx.beginPath();
    ctx.moveTo(centre.x - s, centre.y);
    ctx.lineTo(centre.x - s * 0.3, centre.y + s * 0.75);
    ctx.lineTo(centre.x + s, centre.y - s * 0.8);
    ctx.stroke();
  }
}

function drawBeacon(ctx, beacon, done, isTarget, proj, run) {
  const base = proj.project(beacon.x, beacon.y, beacon.z, true);
  const top = proj.project(beacon.x, beacon.y + 260, beacon.z, true);
  const pulse = 0.6 + 0.4 * Math.sin(run.time * 4.2);
  // Light column so the pad reads from kilometres away.
  const grad = ctx.createLinearGradient(base.x, base.y, top.x, top.y);
  const rgb = done ? '90,255,160' : '255,170,60';
  grad.addColorStop(0, `rgba(${rgb},${0.72 * pulse})`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = grad;
  const wBase = clamp(base.scale * 46, 5, 90);
  const wTop = clamp(top.scale * 46, 3, 60);
  ctx.beginPath();
  ctx.moveTo(base.x - wBase / 2, base.y);
  ctx.lineTo(base.x + wBase / 2, base.y);
  ctx.lineTo(top.x + wTop / 2, top.y);
  ctx.lineTo(top.x - wTop / 2, top.y);
  ctx.closePath(); ctx.fill();
  // Pad circle on the ground.
  ctx.strokeStyle = done ? 'rgba(90,255,160,0.95)' : `rgba(255,190,70,${0.75 + 0.25 * pulse})`;
  ctx.lineWidth = clamp(base.scale * 5, 2, 9);
  ctx.beginPath();
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * TAU;
    const x = beacon.x + Math.cos(a) * beacon.radius * 0.62;
    const z = beacon.z + Math.sin(a) * beacon.radius * 0.62;
    const q = proj.project(x, terrainHeight(x, z) + 2.5, z, true);
    if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
  }
  ctx.stroke();
  // Tent + crates at the pad centre.
  const s = clamp(base.scale, 0.12, 2.4);
  ctx.fillStyle = done ? '#3f9e5f' : '#e86a4e';
  ctx.beginPath();
  ctx.moveTo(base.x - 17 * s, base.y);
  ctx.lineTo(base.x, base.y - 19 * s);
  ctx.lineTo(base.x + 17 * s, base.y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8a6a42';
  ctx.fillRect(base.x + 15 * s, base.y - 9 * s, 11 * s, 9 * s);
  if (isTarget && !done) {
    ctx.fillStyle = '#ffe9a8';
    ctx.font = `bold ${clamp(19 * s, 14, 26)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('▼ DROP HERE', base.x, top.y + clamp(46 * s, 20, 70));
  }
}

function drawDecor(ctx, decor, proj, run) {
  // Boats with sails.
  for (const boat of decor.boats) {
    const bx = boat.x + Math.sin(boat.heading) * ((run.time * boat.speed) % 900);
    const bz = boat.z + Math.cos(boat.heading) * ((run.time * boat.speed) % 900);
    const q = proj.project(bx, 0, bz);
    if (!q || q.z > 3200) continue;
    const s = clamp(q.scale, 0.08, 1.6);
    ctx.fillStyle = '#f4ead8';
    ctx.beginPath();
    ctx.moveTo(q.x, q.y - 26 * s);
    ctx.lineTo(q.x, q.y - 3 * s);
    ctx.lineTo(q.x + 15 * s, q.y - 3 * s);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7a4a3a';
    ctx.beginPath();
    ctx.moveTo(q.x - 15 * s, q.y - 2 * s);
    ctx.lineTo(q.x + 17 * s, q.y - 2 * s);
    ctx.lineTo(q.x + 11 * s, q.y + 4 * s);
    ctx.lineTo(q.x - 10 * s, q.y + 4 * s);
    ctx.closePath(); ctx.fill();
  }
  // Trees: dark cones on the green slopes, far ones skipped.
  for (const tree of decor.trees) {
    const q = proj.project(tree.x, tree.y, tree.z);
    if (!q || q.z > 2400 || q.z < 30) continue;
    const h = tree.s * q.scale * 2.1;
    if (h < 2.2) continue;
    const w = h * 0.34;
    ctx.fillStyle = '#1e5c3a';
    ctx.beginPath();
    ctx.moveTo(q.x, q.y - h);
    ctx.lineTo(q.x - w, q.y);
    ctx.lineTo(q.x + w, q.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,190,120,0.35)';
    ctx.beginPath();
    ctx.moveTo(q.x, q.y - h);
    ctx.lineTo(q.x - w, q.y);
    ctx.lineTo(q.x, q.y);
    ctx.closePath(); ctx.fill();
  }
  // Pods under parachutes / landed crates.
  for (const pod of run.pods) {
    const q = proj.project(pod.x, pod.y, pod.z);
    if (!q) continue;
    const s = clamp(q.scale, 0.1, 2.2);
    if (!pod.landed) {
      ctx.fillStyle = '#ffcf4d';
      ctx.beginPath();
      ctx.arc(q.x, q.y - 15 * s, 16 * s, Math.PI, 0);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = Math.max(1, s);
      ctx.beginPath();
      ctx.moveTo(q.x - 15 * s, q.y - 15 * s); ctx.lineTo(q.x, q.y);
      ctx.moveTo(q.x + 15 * s, q.y - 15 * s); ctx.lineTo(q.x, q.y);
      ctx.stroke();
    }
    ctx.fillStyle = pod.hit ? '#3f9e5f' : '#c2703a';
    ctx.fillRect(q.x - 7 * s, q.y - 6 * s, 14 * s, 12 * s);
    ctx.strokeStyle = 'rgba(60,35,15,0.8)';
    ctx.strokeRect(q.x - 7 * s, q.y - 6 * s, 14 * s, 12 * s);
  }
}

function drawClouds(ctx, decor, proj, run) {
  for (const cloud of decor.clouds) {
    const cx = cloud.x + ((run.time * cloud.drift) % 600);
    const q = proj.project(cx, cloud.y, cloud.z);
    if (!q || q.z > 5200 || q.z < 120) continue;
    const s = cloud.s * q.scale * 0.72;
    if (s < 14) continue;
    const alpha = clamp(1.15 - q.z / 3400, 0.1, 0.4);
    for (let i = 0; i < 5; i++) {
      const ox = (i - 2) * s * 0.42;
      const oy = Math.sin(i * 2.4) * s * 0.07;
      const r = s * (0.34 - Math.abs(i - 2) * 0.055);
      const g = ctx.createRadialGradient(q.x + ox, q.y + oy - r * 0.3, r * 0.15, q.x + ox, q.y + oy, r);
      g.addColorStop(0, `rgba(255,224,205,${alpha})`);
      g.addColorStop(0.65, `rgba(244,170,180,${alpha * 0.55})`);
      g.addColorStop(1, 'rgba(220,140,170,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(q.x + ox, q.y + oy, r, 0, TAU); ctx.fill();
    }
  }
}

// ---------------------------------------------------------------- the plane
function drawPlane(ctx, run, W, H, camera) {
  const p = run.plane;
  const s = H / 720;
  const cx = W / 2;
  const cy = H * (camera === 'cockpit' ? 0.78 : 0.615) - p.pitch * H * 0.1;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(p.bank * 0.82);
  ctx.scale(s * 0.82, s * 0.82);

  if (camera === 'cockpit') {
    // Nose, spinning prop disc and wing roots framing the view.
    ctx.fillStyle = 'rgba(240,240,245,0.16)';
    ctx.beginPath(); ctx.ellipse(0, -128, 150, 148, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, -128, 150, 148, 0, 0, TAU); ctx.stroke();
    ctx.fillStyle = PALETTE.planeRed;
    ctx.beginPath();
    ctx.moveTo(-58, 90); ctx.quadraticCurveTo(-52, -96, 0, -118);
    ctx.quadraticCurveTo(52, -96, 58, 90); ctx.closePath(); ctx.fill();
    ctx.fillStyle = PALETTE.planeCream;
    ctx.beginPath(); ctx.ellipse(0, -108, 20, 15, 0, 0, TAU); ctx.fill();
    for (const side of [-1, 1]) {
      ctx.fillStyle = PALETTE.planeCream;
      ctx.beginPath();
      ctx.moveTo(side * 46, 62); ctx.lineTo(side * 330, 118); ctx.lineTo(side * 336, 146); ctx.lineTo(side * 52, 96);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = PALETTE.planeRed;
      ctx.beginPath();
      ctx.moveTo(side * 268, 104); ctx.lineTo(side * 330, 118); ctx.lineTo(side * 336, 146); ctx.lineTo(side * 272, 134);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    return;
  }

  // Exhaust puffs trailing from the cowling.
  for (let i = 0; i < 6; i++) {
    const t = ((run.time * 1.6 + i / 6) % 1);
    ctx.fillStyle = `rgba(235,230,240,${0.2 * (1 - t) * (0.4 + p.throttle)})`;
    ctx.beginPath();
    ctx.arc(26 + t * 16, -64 + t * 130, 5 + t * 17, 0, TAU);
    ctx.fill();
  }

  // Propeller disc, seen past the nose.
  const propBlur = 0.05 + p.throttle * 0.07;
  ctx.fillStyle = `rgba(245,245,250,${propBlur})`;
  ctx.beginPath(); ctx.ellipse(0, -118, 104, 102, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.ellipse(0, -118, 104, 102, 0, 0, TAU); ctx.stroke();
  const bladeA = run.time * (14 + p.throttle * 40);
  ctx.strokeStyle = 'rgba(40,36,44,0.55)';
  ctx.lineWidth = 7;
  for (let i = 0; i < 2; i++) {
    const a = bladeA + i * Math.PI;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * -96, -118 + Math.sin(a) * -94);
    ctx.lineTo(Math.cos(a) * 96, -118 + Math.sin(a) * 94);
    ctx.stroke();
  }

  // Main wing: cream top, red tips, aileron lines, registration on the right wing.
  for (const side of [-1, 1]) {
    ctx.fillStyle = PALETTE.planeCream;
    ctx.beginPath();
    ctx.moveTo(side * 30, -66);
    ctx.lineTo(side * 318, -34);
    ctx.lineTo(side * 326, -8);
    ctx.lineTo(side * 34, -30);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(120,70,60,0.25)';
    ctx.beginPath();
    ctx.moveTo(side * 34, -30); ctx.lineTo(side * 326, -8); ctx.lineTo(side * 324, 2); ctx.lineTo(side * 36, -18);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = PALETTE.planeRed;
    ctx.beginPath();
    ctx.moveTo(side * 252, -42); ctx.lineTo(side * 318, -34); ctx.lineTo(side * 326, -8); ctx.lineTo(side * 256, -16);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,60,55,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(side * 120, -54); ctx.lineTo(side * 122, -24);
    ctx.moveTo(side * 205, -46); ctx.lineTo(side * 208, -18);
    ctx.stroke();
    // Wing struts down to the gear.
    ctx.strokeStyle = '#8c2b2b';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(side * 128, -26); ctx.lineTo(side * 44, 66);
    ctx.moveTo(side * 196, -20); ctx.lineTo(side * 48, 62);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(140,43,43,0.9)';
  ctx.font = `bold 21px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.save();
  ctx.translate(178, -26);
  ctx.rotate(0.055);
  ctx.fillText('VK-7', 0, 0);
  ctx.restore();

  // Fuselage: nose far and small, tail near and wide.
  const body = ctx.createLinearGradient(-46, 0, 46, 0);
  body.addColorStop(0, '#8c2222');
  body.addColorStop(0.38, PALETTE.planeRed);
  body.addColorStop(0.55, '#e05252');
  body.addColorStop(1, '#7c1d1d');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-30, -128);
  ctx.quadraticCurveTo(-40, -60, -44, 6);
  ctx.quadraticCurveTo(-42, 74, -26, 118);
  ctx.lineTo(26, 118);
  ctx.quadraticCurveTo(42, 74, 44, 6);
  ctx.quadraticCurveTo(40, -60, 30, -128);
  ctx.quadraticCurveTo(0, -142, -30, -128);
  ctx.closePath(); ctx.fill();
  // Cream cheatline.
  ctx.fillStyle = PALETTE.planeCream;
  ctx.beginPath();
  ctx.moveTo(-43, 18); ctx.quadraticCurveTo(0, 30, 43, 18);
  ctx.lineTo(41, 40); ctx.quadraticCurveTo(0, 52, -41, 40);
  ctx.closePath(); ctx.fill();

  // Canopy glass with sunset glint and the pilot's helmet.
  const glass = ctx.createLinearGradient(0, -104, 0, -34);
  glass.addColorStop(0, '#bfe6ff');
  glass.addColorStop(0.5, '#3d6f9e');
  glass.addColorStop(1, '#1d3550');
  ctx.fillStyle = glass;
  ctx.beginPath(); ctx.ellipse(0, -66, 27, 40, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#f2c14e';
  ctx.beginPath(); ctx.arc(0, -58, 13, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(30,30,40,0.85)';
  ctx.beginPath(); ctx.ellipse(0, -60, 13, 6.5, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,220,170,0.75)';
  ctx.beginPath(); ctx.ellipse(-12, -88, 7, 15, 0.5, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,28,0.6)';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.ellipse(0, -66, 27, 40, 0, 0, TAU); ctx.stroke();

  // Spinner.
  ctx.fillStyle = PALETTE.planeCream;
  ctx.beginPath(); ctx.ellipse(0, -126, 13, 10, 0, 0, TAU); ctx.fill();

  // Landing gear with wheel pants.
  for (const side of [-1, 1]) {
    ctx.strokeStyle = '#4a4a55';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(side * 34, 44); ctx.lineTo(side * 56, 96); ctx.stroke();
    ctx.fillStyle = PALETTE.planeRed;
    ctx.beginPath(); ctx.ellipse(side * 58, 104, 15, 21, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#22222a';
    ctx.beginPath(); ctx.ellipse(side * 58, 112, 10, 14, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#cfd6e2';
    ctx.beginPath(); ctx.arc(side * 58, 112, 4.5, 0, TAU); ctx.fill();
  }

  // Tailplane and fin, nearest the camera.
  for (const side of [-1, 1]) {
    ctx.fillStyle = PALETTE.planeCream;
    ctx.beginPath();
    ctx.moveTo(side * 16, 92);
    ctx.lineTo(side * 128, 112);
    ctx.lineTo(side * 130, 130);
    ctx.lineTo(side * 18, 116);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = PALETTE.planeRed;
    ctx.beginPath();
    ctx.moveTo(side * 96, 106); ctx.lineTo(side * 128, 112); ctx.lineTo(side * 130, 130); ctx.lineTo(side * 98, 124);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = PALETTE.planeRed;
  ctx.beginPath();
  ctx.moveTo(-7, 128);
  ctx.quadraticCurveTo(-9, 66, 0, 34);
  ctx.quadraticCurveTo(9, 66, 7, 128);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = PALETTE.planeCream;
  ctx.beginPath();
  ctx.moveTo(-6, 96); ctx.lineTo(6, 96); ctx.lineTo(6.6, 112); ctx.lineTo(-6.6, 112);
  ctx.closePath(); ctx.fill();

  // Navigation lights and strobe.
  const blink = (run.time % 1.1) < 0.09;
  ctx.fillStyle = '#ff4444';
  ctx.shadowColor = '#ff4444'; ctx.shadowBlur = 14;
  ctx.beginPath(); ctx.arc(-324, -20, 5.5, 0, TAU); ctx.fill();
  ctx.fillStyle = '#44ff88';
  ctx.shadowColor = '#44ff88';
  ctx.beginPath(); ctx.arc(324, -20, 5.5, 0, TAU); ctx.fill();
  if (blink) {
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 22;
    ctx.beginPath(); ctx.arc(0, 130, 5, 0, TAU); ctx.fill();
  }
  ctx.shadowBlur = 0;
  ctx.restore();
}

// ---------------------------------------------------------------- HUD
function panel(ctx, x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PALETTE.panel;
  ctx.fill();
  ctx.strokeStyle = 'rgba(125,255,212,0.35)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function drawCompassTape(ctx, run, W) {
  const w = Math.min(460, W * 0.42);
  const x = W / 2 - w / 2;
  panel(ctx, x, 14, w, 46, 10);
  const deg = headingDegrees(run.plane.heading);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 4, 16, w - 8, 42, 8); ctx.clip();
  ctx.textAlign = 'center';
  const firstTick = Math.floor((deg - 65) / 5) * 5;
  for (let abs = firstTick; abs <= deg + 65; abs += 5) {
    const heading = ((abs % 360) + 360) % 360;
    const d = abs - deg;
    const tx = W / 2 + d * (w / 130);
    const major = heading % 30 === 0;
    ctx.strokeStyle = major ? PALETTE.hud : 'rgba(125,255,212,0.45)';
    ctx.lineWidth = major ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.moveTo(tx, 52);
    ctx.lineTo(tx, major ? 38 : 45);
    ctx.stroke();
    if (major) {
      const label = heading === 0 ? 'N' : heading === 90 ? 'E' : heading === 180 ? 'S' : heading === 270 ? 'W' : String(heading / 10).padStart(2, '0');
      ctx.fillStyle = heading % 90 === 0 ? PALETTE.hudAmber : PALETTE.text;
      ctx.font = `bold 16px ${MONO}`;
      ctx.fillText(label, tx, 34);
    }
  }
  ctx.restore();
  ctx.fillStyle = PALETTE.hudAmber;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 8, 12); ctx.lineTo(W / 2 + 8, 12); ctx.lineTo(W / 2, 24);
  ctx.closePath(); ctx.fill();
  ctx.font = `bold 17px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText(`${String(deg).padStart(3, '0')}° ${compassLabel(run.plane.heading)}`, W / 2, 78);
}

function drawTape(ctx, x, y, h, value, step, label, unit, colour) {
  panel(ctx, x, y, 86, h, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, 80, h - 6, 8); ctx.clip();
  ctx.textAlign = 'center';
  const pxPerUnit = h / (step * 6);
  const base = Math.round(value / step) * step;
  for (let v = base - step * 4; v <= base + step * 4; v += step) {
    if (v < 0) continue;
    const ty = y + h / 2 - (v - value) * pxPerUnit;
    ctx.strokeStyle = 'rgba(125,255,212,0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x + 10, ty); ctx.lineTo(x + 26, ty); ctx.stroke();
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `13px ${MONO}`;
    ctx.fillText(String(Math.round(v)), x + 52, ty + 4.5);
  }
  ctx.restore();
  // Current-value window.
  ctx.fillStyle = '#0a2e2a';
  ctx.beginPath(); ctx.roundRect(x + 8, y + h / 2 - 17, 70, 34, 7); ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = colour;
  ctx.font = `bold 21px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(value)), x + 43, y + h / 2 + 7.5);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 13px ${FONT}`;
  ctx.fillText(label, x + 43, y - 8);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `11px ${FONT}`;
  ctx.fillText(unit, x + 43, y + h + 16);
}

function drawGauge(ctx, x, y, r, label, frac, text, colour) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = '#101826';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,200,87,0.65)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.strokeStyle = i >= 8 ? PALETTE.hudRed : 'rgba(240,245,255,0.75)';
    ctx.lineWidth = i % 5 === 0 ? 2.6 : 1.4;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78);
    ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92);
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(a) * r * 0.18, y - Math.sin(a) * r * 0.18);
  ctx.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
  ctx.stroke();
  ctx.fillStyle = '#e8eef8';
  ctx.beginPath(); ctx.arc(x, y, r * 0.1, 0, TAU); ctx.fill();
  ctx.fillStyle = PALETTE.hudAmber;
  ctx.font = `bold ${Math.round(r * 0.34)}px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y + r * 0.62);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `bold ${Math.round(r * 0.24)}px ${FONT}`;
  ctx.fillText(label, x, y - r * 0.6);
}

function drawDashboard(ctx, run, W, H) {
  const p = run.plane;
  const dashH = Math.round(H * 0.155);
  const y = H - dashH;
  const g = ctx.createLinearGradient(0, y, 0, H);
  g.addColorStop(0, 'rgba(16,22,36,0.92)');
  g.addColorStop(1, 'rgba(6,9,16,0.97)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, y + 26);
  ctx.quadraticCurveTo(W / 2, y - 18, W, y + 26);
  ctx.lineTo(W, H);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,200,87,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, y + 26);
  ctx.quadraticCurveTo(W / 2, y - 18, W, y + 26);
  ctx.stroke();

  const knots = p.speed * 1.944;
  const feet = p.y * 3.281;
  const r = dashH * 0.36;
  const gy = y + dashH * 0.56;
  const cx = W / 2;
  const gap = r * 2.45;
  drawGauge(ctx, cx - gap * 2, gy, r, 'AIRSPEED', knots / 200, `${Math.round(knots)}`, PALETTE.hud);
  drawGauge(ctx, cx - gap, gy, r, 'ALT FT', feet / 2200, `${Math.round(feet)}`, PALETTE.hud);
  // Artificial horizon in the middle.
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, gy, r, 0, TAU); ctx.clip();
  ctx.translate(cx, gy);
  ctx.rotate(-p.bank);
  const pitchPx = p.pitch * r * 1.7;
  ctx.fillStyle = '#3d7ab8';
  ctx.fillRect(-r * 1.5, -r * 1.5 + pitchPx, r * 3, r * 1.5);
  ctx.fillStyle = '#8a5a34';
  ctx.fillRect(-r * 1.5, pitchPx, r * 3, r * 1.5);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-r * 1.5, pitchPx); ctx.lineTo(r * 1.5, pitchPx); ctx.stroke();
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, gy, r, 0, TAU);
  ctx.strokeStyle = 'rgba(255,200,87,0.65)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.strokeStyle = PALETTE.hudAmber;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, gy); ctx.lineTo(cx - r * 0.2, gy); ctx.lineTo(cx, gy + r * 0.16);
  ctx.lineTo(cx + r * 0.2, gy); ctx.lineTo(cx + r * 0.62, gy);
  ctx.stroke();
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `bold ${Math.round(r * 0.27)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', cx, gy - r * 0.52);
  drawGauge(ctx, cx + gap, gy, r, 'VSI', 0.5 + p.verticalSpeed / 44, `${p.verticalSpeed >= 0 ? '+' : ''}${Math.round(p.verticalSpeed * 197)}`, PALETTE.hud);
  drawGauge(ctx, cx + gap * 2, gy, r, 'FUEL %', p.fuel / 100, `${Math.round(p.fuel)}`, p.fuel < 22 ? PALETTE.hudRed : PALETTE.hudAmber);

  // Throttle quadrant on the left of the panel.
  const tx = cx - gap * 2 - r * 2.1;
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `bold 12px ${FONT}`;
  ctx.fillText('THROTTLE', tx, gy - r - 6);
  ctx.fillStyle = '#1c2739';
  ctx.beginPath(); ctx.roundRect(tx - 11, gy - r * 0.9, 22, r * 1.8, 8); ctx.fill();
  ctx.fillStyle = PALETTE.hudAmber;
  const th = r * 1.8 * p.throttle;
  ctx.beginPath(); ctx.roundRect(tx - 11, gy + r * 0.9 - th, 22, th, 8); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `bold 14px ${MONO}`;
  ctx.fillText(`${Math.round(p.throttle * 100)}%`, tx, gy + r + 20);

  // Flaps + gear lamps on the right.
  const lx = cx + gap * 2 + r * 2.05;
  const lamp = (ly, label, on, colour) => {
    ctx.beginPath(); ctx.arc(lx - 34, ly, 8, 0, TAU);
    ctx.fillStyle = on ? colour : '#2a3448';
    ctx.shadowColor = colour;
    ctx.shadowBlur = on ? 12 : 0;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = on ? PALETTE.text : PALETTE.muted;
    ctx.font = `bold 13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, lx - 19, ly + 4.5);
  };
  lamp(gy - r * 0.55, 'FLAPS', p.flaps, '#7dffd4');
  lamp(gy, 'GEAR ▼', true, '#8dff7d');
  lamp(gy + r * 0.55, 'STALL', p.stalled && (run.time % 0.6) < 0.4, '#ff5a5a');
}

function drawMinimap(ctx, run, W, H) {
  const size = Math.min(168, H * 0.24);
  const x = W - size - 18;
  const y = H - size - Math.round(H * 0.155) - 26;
  panel(ctx, x, y, size, size, 12);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, size - 6, size - 6, 10); ctx.clip();
  ctx.fillStyle = 'rgba(20,70,95,0.9)';
  ctx.fillRect(x, y, size, size);
  const scale = size / 8600;
  const mx = (wx) => x + size / 2 + (wx - run.plane.x) * scale;
  const my = (wz) => y + size / 2 - (wz - run.plane.z) * scale;
  for (const isle of ISLANDS) {
    ctx.fillStyle = isle.kind === 'volcano' ? '#8a5a6e' : '#3f9e5f';
    ctx.beginPath(); ctx.arc(mx(isle.x), my(isle.z), isle.radius * scale, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = '#e8c98a';
  ctx.beginPath(); ctx.arc(mx(STRIP.x), my(STRIP.z), STRIP.radius * scale, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(mx(STRIP.runway.x), my(STRIP.runway.z - STRIP.runway.length / 2));
  ctx.lineTo(mx(STRIP.runway.x), my(STRIP.runway.z + STRIP.runway.length / 2));
  ctx.stroke();
  RINGS.forEach((ring, i) => {
    ctx.strokeStyle = i < run.ringsDone ? '#5affa0' : i === run.ringsDone ? '#ffc857' : 'rgba(140,220,255,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(mx(ring.x), my(ring.z), 5, 0, TAU); ctx.stroke();
  });
  BEACONS.forEach((b, i) => {
    ctx.fillStyle = run.beaconsDone[i] ? '#5affa0' : '#ffb03c';
    ctx.beginPath(); ctx.arc(mx(b.x), my(b.z), 4.4, 0, TAU); ctx.fill();
  });
  // Own ship triangle.
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  ctx.rotate(run.plane.heading);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(0, -10); ctx.lineTo(6.5, 8); ctx.lineTo(0, 4); ctx.lineTo(-6.5, 8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `bold 11px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('EMBER ISLES', x + 10, y + 17);
  ctx.fillStyle = PALETTE.hudAmber;
  ctx.textAlign = 'right';
  ctx.fillText('N ↑', x + size - 10, y + 17);
}

function drawHud(ctx, run, W, H) {
  const p = run.plane;
  const sortie = currentSortie(run);
  drawCompassTape(ctx, run, W);
  const overlay = run.phase === PHASE.TITLE || run.phase === PHASE.WON || run.phase === PHASE.LOST;
  if (overlay) {
    // Cover/end frames: heading tape + altitude tape + dashboard carry the instruments;
    // the title/end panel owns the rest of the frame.
    const tapeH = Math.min(300, H * 0.44);
    drawTape(ctx, W - 108, H * 0.5 - tapeH / 2, tapeH, p.y * 3.281, 200, 'ALTITUDE', 'feet', PALETTE.hud);
    if (run.phase !== PHASE.TITLE) {
      drawTape(ctx, 22, H * 0.5 - tapeH / 2, tapeH, p.speed * 1.944, 20, 'SPEED', 'knots', PALETTE.hud);
    }
    return;
  }

  // Mission card, top-left.
  panel(ctx, 16, 14, 330, 118, 12);
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.hudAmber;
  ctx.font = `bold 17px ${FONT}`;
  ctx.fillText(sortie.title, 32, 42);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `14.5px ${FONT}`;
  wrapText(ctx, sortie.brief, 32, 64, 300, 19, 2);
  const left = Math.max(0, sortie.timeLimit - run.sortieTime);
  ctx.fillStyle = left < 45 ? PALETTE.hudRed : PALETTE.hud;
  ctx.font = `bold 16px ${MONO}`;
  const progress = sortie.goal === 'rings' ? `Rings ${run.ringsDone}/${RINGS.length}`
    : sortie.goal === 'pods' ? `Crews ${run.beaconsDone.filter(Boolean).length}/${BEACONS.length} · Pods ${run.podsLeft}`
    : 'Runway 36 · wind → east';
  ctx.fillText(`${progress}   ⏱ ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`, 32, 118);

  // Score card, top-right.
  panel(ctx, W - 216, 14, 200, 86, 12);
  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `bold 12px ${FONT}`;
  ctx.fillText('SCORE', W - 34, 38);
  ctx.fillStyle = '#fff';
  ctx.font = `bold 30px ${MONO}`;
  ctx.fillText(run.score.toLocaleString('en-US'), W - 34, 70);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `12.5px ${FONT}`;
  ctx.fillText(`best ${Math.max(run.best, run.score).toLocaleString('en-US')}`, W - 34, 90);

  // Speed / altitude tapes.
  const tapeH = Math.min(300, H * 0.44);
  const tapeY = H * 0.5 - tapeH / 2;
  drawTape(ctx, 22, tapeY, tapeH, p.speed * 1.944, 20, 'SPEED', 'knots', p.stalled ? PALETTE.hudRed : PALETTE.hud);
  drawTape(ctx, W - 108, tapeY, tapeH, p.y * 3.281, 200, 'ALTITUDE', 'feet', PALETTE.hud);

  // Fuel / hull bars, bottom-left above the dashboard.
  const barY = H - Math.round(H * 0.155) - 74;
  const bar = (y, label, value, colour) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.text;
    ctx.font = `bold 13px ${FONT}`;
    ctx.fillText(label, 22, y + 13);
    ctx.fillStyle = 'rgba(10,18,32,0.8)';
    ctx.beginPath(); ctx.roundRect(78, y, 190, 15, 7); ctx.fill();
    ctx.fillStyle = value < 25 ? PALETTE.hudRed : colour;
    ctx.beginPath(); ctx.roundRect(78, y, 190 * clamp(value / 100, 0, 1), 15, 7); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `bold 12.5px ${MONO}`;
    ctx.fillText(`${Math.round(value)}%`, 276, y + 13);
  };
  bar(barY, 'FUEL', p.fuel, PALETTE.hudAmber);
  bar(barY + 26, 'HULL', p.hull, '#7dff9a');
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `13px ${FONT}`;
  ctx.fillText(`Wind → ${Math.round(run.windGust * 1.944)} kt crosswind`, 22, barY + 68);

  drawMinimap(ctx, run, W, H);

  // Target diamond + arrow + distance.
  const target = targetReadout(run);
  if (target && run.phase === PHASE.FLYING) {
    const cx = W / 2;
    const cy = H * 0.4;
    const ax = cx + Math.sin(target.relBearing) * 118;
    const ay = cy - Math.cos(target.relBearing) * 62;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(target.relBearing);
    ctx.fillStyle = PALETTE.hudAmber;
    ctx.shadowColor = PALETTE.hudAmber;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(0, -17); ctx.lineTo(11, 9); ctx.lineTo(0, 3); ctx.lineTo(-11, 9);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#fff';
    ctx.font = `bold 16px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 6;
    const distText = target.dist >= 1000 ? `${(target.dist / 1000).toFixed(1)} km` : `${Math.round(target.dist)} m`;
    ctx.fillText(`${target.label} · ${distText}`, cx, cy - 92);
    ctx.shadowBlur = 0;
  }

  // Centre reticle.
  ctx.strokeStyle = 'rgba(125,255,212,0.85)';
  ctx.lineWidth = 2.2;
  const rx = W / 2;
  const ry = H * 0.4;
  ctx.beginPath();
  ctx.moveTo(rx - 34, ry); ctx.lineTo(rx - 12, ry);
  ctx.moveTo(rx + 12, ry); ctx.lineTo(rx + 34, ry);
  ctx.moveTo(rx, ry - 22); ctx.lineTo(rx, ry - 9);
  ctx.stroke();
  ctx.fillStyle = PALETTE.hud;
  ctx.beginPath(); ctx.arc(rx, ry, 2.6, 0, TAU); ctx.fill();

  // Warnings and the message line.
  if (p.stalled && run.phase === PHASE.FLYING && (run.time % 0.7) < 0.45) {
    ctx.fillStyle = PALETTE.hudRed;
    ctx.font = `bold 30px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('⚠ STALL — NOSE DOWN, ADD POWER', W / 2, 128);
  } else if (p.fuel < 20 && run.phase === PHASE.FLYING) {
    ctx.fillStyle = PALETTE.hudAmber;
    ctx.font = `bold 22px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('⚠ LOW FUEL', W / 2, 124);
  }
  if (run.messageTime > 0 && run.message) {
    ctx.font = `bold 19px ${FONT}`;
    const w = ctx.measureText(run.message).width + 44;
    panel(ctx, W / 2 - w / 2, H * 0.155, w, 40, 20);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(run.message, W / 2, H * 0.155 + 27);
  }
  if (run.ringFlash > 0) {
    ctx.fillStyle = `rgba(255,215,110,${run.ringFlash * 0.16})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const words = text.split(' ');
  let line = '';
  let lines = 0;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y + lines * lineHeight);
      lines += 1;
      line = word;
      if (lines >= maxLines) return;
    } else line = test;
  }
  if (line && lines < maxLines) ctx.fillText(line, x, y + lines * lineHeight);
}

// ---------------------------------------------------------------- overlays
function drawTitle(ctx, run, W, H) {
  const w = Math.min(492, W * 0.46);
  const x = 34;
  const y = H * 0.13;
  const h = H * 0.675;
  panel(ctx, x, y, w, h, 18);
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.hudAmber;
  ctx.font = `bold 15px ${FONT}`;
  ctx.fillText('✈  SUNSET RESCUE FLYING', x + 34, y + 44);
  ctx.fillStyle = '#fff';
  ctx.font = `bold 47px ${FONT}`;
  ctx.fillText('EMBER ISLES', x + 32, y + 96);
  ctx.fillStyle = '#ffb36b';
  ctx.fillText('RESCUE', x + 32, y + 146);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `17px ${FONT}`;
  wrapText(ctx, 'One red bush plane, one volcanic archipelago, three crews waiting for dark. Survey the peak, drop the pods, grease the crosswind landing.', x + 34, y + 176, w - 68, 23, 3);
  let ly = y + 246;
  for (const sortie of SORTIES) {
    ctx.fillStyle = PALETTE.hud;
    ctx.font = `bold 16.5px ${FONT}`;
    ctx.fillText(sortie.title, x + 34, ly);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `14.5px ${FONT}`;
    ctx.fillText(sortie.brief, x + 34, ly + 21);
    ly += 47;
  }
  // Start button.
  const bw = 250;
  const bh = 54;
  const bx = x + 34;
  const by = y + h - bh - 28;
  const pulse = 0.85 + 0.15 * Math.sin(run.time * 4);
  ctx.fillStyle = `rgba(194,46,46,${pulse})`;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 14); ctx.fill();
  ctx.strokeStyle = '#ffd98a';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `bold 22px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('▶  TAKE OFF', bx + bw / 2, by + 36);
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `14px ${FONT}`;
  ctx.fillText('Enter / click to fly', bx + bw + 18, by + 34);
  if (run.best > 0) {
    ctx.fillStyle = PALETTE.hudAmber;
    ctx.font = `bold 15px ${FONT}`;
    ctx.fillText(`Best score ${run.best.toLocaleString('en-US')}`, x + 34, y + h - 8);
  }
}

function drawHelp(ctx, W, H, paused) {
  const w = Math.min(620, W * 0.7);
  const h = Math.min(520, H * 0.78);
  const x = W / 2 - w / 2;
  const y = H / 2 - h / 2;
  ctx.fillStyle = 'rgba(4,8,16,0.55)';
  ctx.fillRect(0, 0, W, H);
  panel(ctx, x, y, w, h, 18);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = `bold 34px ${FONT}`;
  ctx.fillText(paused ? 'PAUSED' : 'HOW TO FLY', W / 2, y + 54);
  const rows = [
    ['W / S or mouse wheel', 'Throttle up / down'],
    ['↑ ↓ or mouse up/down', 'Pitch — climb and descend'],
    ['← → / A D or mouse', 'Bank and turn'],
    ['SPACE', 'Drop a supply pod (Sortie 2)'],
    ['F', 'Flaps — slow down for landing'],
    ['C', 'Chase view / cockpit view'],
    ['P', 'Pause'], ['M', 'Mute'], ['R', 'Restart run'],
  ];
  ctx.font = `16.5px ${FONT}`;
  rows.forEach(([key, what], i) => {
    const ry = y + 102 + i * 36;
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.hudAmber;
    ctx.font = `bold 16.5px ${MONO}`;
    ctx.fillText(key, W / 2 - 18, ry);
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.text;
    ctx.font = `16.5px ${FONT}`;
    ctx.fillText(what, W / 2 + 18, ry);
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.hud;
  ctx.font = `bold 17px ${FONT}`;
  ctx.fillText(paused ? 'P or Enter to resume' : 'H or Enter to close', W / 2, y + h - 30);
}

function drawEnd(ctx, run, W, H) {
  const won = run.phase === PHASE.WON;
  const w = Math.min(640, W * 0.72);
  const h = Math.min(500, H * 0.76);
  const x = W / 2 - w / 2;
  const y = H / 2 - h / 2;
  ctx.fillStyle = won ? 'rgba(20,40,20,0.35)' : 'rgba(40,10,10,0.45)';
  ctx.fillRect(0, 0, W, H);
  panel(ctx, x, y, w, h, 20);
  ctx.textAlign = 'center';
  ctx.fillStyle = won ? '#8dff7d' : PALETTE.hudRed;
  ctx.font = `bold 44px ${FONT}`;
  ctx.fillText(won ? '🏆 ALL CREWS SAFE' : '✈ DOWN IN THE ISLES', W / 2, y + 66);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `17px ${FONT}`;
  const sub = won
    ? 'Survey flown, pods delivered, and a sunset landing on Ember Strip.'
    : run.lostReason;
  wrapTextCentred(ctx, sub, W / 2, y + 102, w - 90, 24, 3);
  const rows = [
    ['Survey rings', `${run.stats.rings}/${RINGS.length}  (${run.stats.centerRings} dead centre)`],
    ['Pods on target', `${run.stats.podsHit}/${BEACONS.length}  (${run.stats.podsDropped} dropped)`],
    ['Fuel remaining', `${Math.round(run.plane.fuel)}%`],
    ['Hull remaining', `${Math.round(run.plane.hull)}%`],
  ];
  if (run.landed) {
    rows.push(['Touchdown', `${Math.abs(Math.round(run.landed.verticalSpeed * 197))} ft/min · ${Math.round(run.landed.speed * 1.944)} kt`]);
    rows.push(['Landing points', run.landed.points.toLocaleString('en-US')]);
  }
  rows.forEach(([k, v], i) => {
    const ry = y + 176 + i * 34;
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `16px ${FONT}`;
    ctx.fillText(k, W / 2 - 16, ry);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = `bold 16.5px ${MONO}`;
    ctx.fillText(v, W / 2 + 16, ry);
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.hudAmber;
  ctx.font = `bold 15px ${FONT}`;
  ctx.fillText('FINAL SCORE', W / 2, y + h - 108);
  ctx.fillStyle = '#fff';
  ctx.font = `bold 52px ${MONO}`;
  ctx.fillText(run.score.toLocaleString('en-US'), W / 2, y + h - 56);
  ctx.fillStyle = PALETTE.hud;
  ctx.font = `bold 17px ${FONT}`;
  ctx.fillText('Press R or Enter to fly again', W / 2, y + h - 22);
}

function wrapTextCentred(ctx, text, cx, y, maxWidth, lineHeight, maxLines) {
  const words = text.split(' ');
  let line = '';
  let lines = 0;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, cx, y + lines * lineHeight);
      lines += 1;
      line = word;
      if (lines >= maxLines) return;
    } else line = test;
  }
  if (line && lines < maxLines) ctx.fillText(line, cx, y + lines * lineHeight);
}

/** Draw one full frame: world, plane, dashboard, HUD and the active overlay. */
export function drawFrame(ctx, run, decor, W, H, camera) {
  const proj = makeProjector(run, W, H, camera);
  const sunRel = drawSky(ctx, run, W, H);
  drawSea(ctx, run, W, H, proj, sunRel);

  const sorted = [...ISLANDS].sort((a, b) => {
    const da = Math.hypot(a.x - proj.cam.x, a.z - proj.cam.z);
    const db = Math.hypot(b.x - proj.cam.x, b.z - proj.cam.z);
    return db - da;
  });
  for (const isle of sorted) drawIsland(ctx, isle, proj, run);
  drawStrip(ctx, proj, run);
  drawDecor(ctx, decor, proj, run);

  const goal = currentSortie(run).goal;
  RINGS.forEach((ring, i) => {
    const state = i < run.ringsDone ? 'done' : i === run.ringsDone && goal === 'rings' ? 'next' : 'later';
    drawRing(ctx, ring, state, proj, run);
  });
  const targetBeacon = run.beaconsDone.findIndex((d) => !d);
  BEACONS.forEach((beacon, i) => {
    drawBeacon(ctx, beacon, run.beaconsDone[i], goal === 'pods' && i === targetBeacon, proj, run);
  });
  drawClouds(ctx, decor, proj, run);
  drawPlane(ctx, run, W, H, camera);
  drawDashboard(ctx, run, W, H);
  drawHud(ctx, run, W, H);

  if (run.phase === PHASE.TITLE) drawTitle(ctx, run, W, H);
  else if (run.phase === PHASE.HELP) drawHelp(ctx, W, H, false);
  else if (run.phase === PHASE.PAUSED) drawHelp(ctx, W, H, true);
  else if (run.phase === PHASE.WON || run.phase === PHASE.LOST) drawEnd(ctx, run, W, H);
}
