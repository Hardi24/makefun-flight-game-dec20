// The Ember Isles: a deterministic volcanic archipelago — islands, the survey-ring course,
// rescue beacon pads, the Ember Strip runway, clouds and boats. Pure data + terrain height;
// render.js draws it, flight.js collides with it. No randomness at runtime: a seeded table.

/** Tiny deterministic PRNG so the archipelago is identical on every load and in screenshots. */
export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// x = east, z = north, y = up (metres). Ember Peak is the big volcano north of the strip.
export const ISLANDS = [
  { x: 0, z: 1500, radius: 780, height: 430, kind: 'volcano', name: 'Ember Peak' },
  { x: -1250, z: 700, radius: 520, height: 210, kind: 'green', name: 'Fern Isle' },
  { x: 1350, z: 850, radius: 560, height: 240, kind: 'green', name: 'Palm Crown' },
  { x: -700, z: 2350, radius: 600, height: 300, kind: 'rock', name: 'Slate Tooth' },
  { x: 900, z: 2500, radius: 640, height: 270, kind: 'green', name: 'Mist Garden' },
  { x: -1900, z: 1900, radius: 480, height: 180, kind: 'green', name: 'Turtle Back' },
  { x: 2100, z: 2100, radius: 520, height: 200, kind: 'rock', name: 'Gull Rock' },
  { x: -1500, z: -500, radius: 500, height: 150, kind: 'green', name: 'Low Shoal' },
  { x: 1600, z: -350, radius: 540, height: 170, kind: 'green', name: 'Coral Hook' },
  { x: 0, z: -1600, radius: 700, height: 120, kind: 'green', name: 'South Meadow' },
  { x: -2600, z: 900, radius: 620, height: 260, kind: 'rock', name: 'Far Pillar' },
  { x: 2700, z: 600, radius: 600, height: 230, kind: 'green', name: 'East Lantern' },
  { x: 300, z: 3400, radius: 800, height: 340, kind: 'rock', name: 'North Crown' },
];

// The home strip: a flat island south of Ember Peak with one north-facing runway.
export const STRIP = {
  x: 0, z: -250, radius: 620, height: 26,
  runway: { x: 0, z: -250, length: 560, width: 46, heading: 0 }, // heading 0 = north
};

/** Terrain height (m) at a world point: smooth cones for islands, flat top for the strip. */
export function terrainHeight(x, z) {
  let h = 0;
  const dStrip = Math.hypot(x - STRIP.x, z - STRIP.z);
  if (dStrip < STRIP.radius) {
    const t = Math.max(0, 1 - dStrip / STRIP.radius);
    h = Math.max(h, STRIP.height * Math.min(1, t * 3));
  }
  for (const isle of ISLANDS) {
    const d = Math.hypot(x - isle.x, z - isle.z);
    if (d < isle.radius) {
      const t = 1 - d / isle.radius;
      const cone = isle.height * Math.pow(t, 1.35);
      if (cone > h) h = cone;
    }
  }
  return h;
}

// Sortie 1: six survey rings looping around Ember Peak, each facing the next leg of the course.
export const RINGS = [
  { x: 0, y: 300, z: 350, heading: 0, radius: 34 },
  { x: -620, y: 340, z: 1050, heading: -0.7, radius: 34 },
  { x: -520, y: 470, z: 1850, heading: 0.5, radius: 32 },
  { x: 420, y: 520, z: 2150, heading: 1.5, radius: 32 },
  { x: 850, y: 380, z: 1300, heading: 2.6, radius: 34 },
  { x: 380, y: 280, z: 500, heading: 3.4, radius: 36 },
];

// Sortie 2: three stranded-crew beacon pads on island shoulders. Pods dropped near them count.
export const BEACONS = [
  { x: -1250, z: 700, name: 'Fern Isle crew' },
  { x: 1350, z: 850, name: 'Palm Crown crew' },
  { x: 900, z: 2500, name: 'Mist Garden crew' },
].map((b) => ({ ...b, y: terrainHeight(b.x, b.z), radius: 90 }));

/** Deterministic decoration: trees on green slopes, clouds, boats, crater smoke anchors. */
export function buildDecorations() {
  const rand = seededRandom(20261220);
  const trees = [];
  for (const isle of ISLANDS) {
    if (isle.kind === 'volcano') continue;
    const count = Math.floor(isle.radius / 14);
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const d = isle.radius * (0.25 + rand() * 0.62);
      const x = isle.x + Math.cos(a) * d;
      const z = isle.z + Math.sin(a) * d;
      const y = terrainHeight(x, z);
      if (y > 12 && y < isle.height * 0.72) trees.push({ x, y, z, s: 9 + rand() * 10 });
    }
  }
  const clouds = [];
  for (let i = 0; i < 46; i++) {
    clouds.push({
      x: (rand() - 0.5) * 7000,
      y: 430 + rand() * 260,
      z: (rand() - 0.5) * 7000 + 900,
      s: 130 + rand() * 260,
      drift: 1.5 + rand() * 3,
    });
  }
  const boats = [];
  for (let i = 0; i < 9; i++) {
    boats.push({
      x: (rand() - 0.5) * 4200,
      z: (rand() - 0.5) * 4200 + 700,
      heading: rand() * Math.PI * 2,
      speed: 3 + rand() * 4,
    });
  }
  return { trees, clouds, boats };
}

/** Compass label for a heading in radians (0 = north, clockwise). */
export function compassLabel(headingRad) {
  const deg = ((headingRad * 180) / Math.PI % 360 + 360) % 360;
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return points[Math.round(deg / 45) % 8];
}

export function headingDegrees(headingRad) {
  return Math.round(((headingRad * 180) / Math.PI % 360 + 360) % 360);
}
