// Ember Isles Rescue — every tuning number, colour and mission table in one place.
// Units: metres, seconds, knots for the gauges. The world is a volcanic island chain at sunset.

export const VIEW = { width: 1280, height: 720 };
export const STEP = 1 / 60;

export const PLANE = {
  maxSpeed: 78,          // m/s at full throttle, level
  stallSpeed: 24,        // m/s — below this the wing lets go
  cruiseThrottle: 0.72,
  turnRate: 0.62,        // rad/s at full bank
  maxBank: 1.05,         // rad
  maxPitch: 0.42,        // rad
  climbRate: 26,         // m/s vertical at full pitch and speed
  fuelBurn: 0.55,        // %/s at full throttle
  startFuel: 100,
  startHull: 100,
};

export const WORLD = {
  seaLevel: 0,
  ceiling: 620,          // m — soft ceiling, the plane levels off
  bounds: 5200,          // m from origin before the "turn back" warning
};

// Three sorties flown back to back. Score and hull carry over; fuel is topped up between sorties.
export const SORTIES = [
  {
    id: 'survey',
    title: 'Sortie 1 · Volcano Survey',
    brief: 'Thread all 6 survey rings around Ember Peak. Gold ring is next.',
    goal: 'rings',
    timeLimit: 240,
    wind: 2,
  },
  {
    id: 'rescue',
    title: 'Sortie 2 · Beacon Rescue',
    brief: 'Drop a supply pod (SPACE) onto each of the 3 lit beacon pads.',
    goal: 'pods',
    timeLimit: 240,
    wind: 5,
  },
  {
    id: 'landing',
    title: 'Sortie 3 · Crosswind Landing',
    brief: 'Land on the Ember Strip runway: slow, aligned, gentle. F = flaps.',
    goal: 'landing',
    timeLimit: 300,
    wind: 9,
  },
];

export const SCORE = {
  ring: 400,
  ringCenterBonus: 250,
  podHit: 700,
  podNear: 200,
  landingBase: 1500,
  smoothLanding: 800,
  fuelBonusPerPct: 6,
  hullBonusPerPct: 8,
  timeBonusPerSec: 2,
};

export const PALETTE = {
  skyTop: '#2b3a6e',
  skyMid: '#7a4a8c',
  skyLow: '#e86a4e',
  horizon: '#ffb36b',
  sun: '#ffd98a',
  seaDeep: '#14506b',
  seaNear: '#1d7a8c',
  sand: '#e8c98a',
  grass: '#3f9e5f',
  forest: '#256b46',
  rock: '#6b5a6e',
  snow: '#f4ecff',
  lava: '#ff5a2a',
  planeRed: '#c22e2e',
  planeCream: '#f6ead2',
  hud: '#7dffd4',
  hudAmber: '#ffc857',
  hudRed: '#ff5a5a',
  panel: 'rgba(10,18,32,0.78)',
  text: '#f2f7ff',
  muted: '#a9bdd6',
};

export const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
export const MONO = '"Consolas", "SF Mono", ui-monospace, monospace';
export const BEST_KEY = 'ember-isles-rescue.best';
