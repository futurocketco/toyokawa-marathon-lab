// Every assumed number of the traffic pages, in one place. None of these is a measurement.
// Published values (FY2021 road traffic census) live in data/traffic.json and are never changed here.

/** Adjustable in the panel. */
export const PARAMS = {
  holiday: 0.9,   // holiday / weekday vehicles per day. The census is a weekday survey, so this is a pure assumption.
  other: 1,       // multiplier on the assumed volumes of roads without a published volume
  avoid: 0.2,     // share of drivers who avoid a one-lane section although it is still open
  cancel: 0,      // share of the affected trips not made / moved to another time (0 = everybody detours, the strictest case)
};

/** Vehicles per weekday (both directions) on roads without a published volume, by class (trunk .. minor). */
export const ROAD_DEFAULT = [20000, 8000, 5000, 3000, 1000];
export const ROAD_CAPACITY = [900, 700, 600, 500, 300];  // vehicles / h / lane
export const ROAD_SPEED = [40, 28, 26, 24, 18];          // km/h where the census has no travel speed
/** Hourly capacity per direction as a share of the 12-hour capacity implied by the census congestion degree. */
export const CAPACITY_HOUR_SHARE = 0.1 * 0.55;           // peak hour 10 %, heavier direction 55 %

const norm = (a) => { const s = a.reduce((x, y) => x + y, 0); return a.map((v) => v / s); };
/** Hourly distribution of holiday traffic, 0..23 h (same assumption as Higashikurume Urban Lab). */
export const HOLIDAY_SHAPE = norm([1.4, 0.9, 0.7, 0.6, 0.8, 1.4, 2.4, 3.6, 4.8, 6, 6.9, 7.1, 6.8, 6.8, 6.9, 7, 7, 6.6, 6, 4.8, 3.8, 3.1, 2.5, 1.9]);

export const DETOUR = {
  slices: 4,        // the diverted trips are loaded in four parts; each part sees the delay caused by the earlier ones
  routes: 3,        // alternative routes per movement and part
  logit: 120,       // s: a route this much slower gets 1/e of the share of the quickest one
  worst: 1.5,       // alternatives slower than this x the quickest are dropped
  bpr: [0.15, 4],   // travel time = free time * (1 + a * load^b)
  classCost: [1, 1, 1, 1.1, 1.6], // minor roads are less attractive than arterials
  lookAhead: 900,   // m: drivers know the closure, leave at most this far before it and return this far after it
  turn: 60,         // deg: "going straight on" at a junction; inside the closed area up to `turnMax` if nothing goes straight
  turnMax: 115,
  oneLane: 0.5,     // capacity left under a one-lane regulation when the lane count is unknown
  minFlow: 5,       // vehicles / h: smaller shares are ignored
  step: 300,        // s: results are computed per 5 minutes
  recover: 1200,    // s: after the release the traffic returns to normal over 20 minutes
};

/** Share of the vehicles on a normal road that is drawn (always the same, so that the density stays comparable). */
export const DRAWN = 0.7;

/** Load (volume / assumed capacity) classes. */
export const LOAD = { warn: 0.7, over: 1.0 };

/** Deterministic pseudo random numbers (mulberry32 seeded by a string). */
export function rng(key) {
  let h = 1779033703 ^ key.length;
  for (let i = 0; i < key.length; i++) { h = Math.imul(h ^ key.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
