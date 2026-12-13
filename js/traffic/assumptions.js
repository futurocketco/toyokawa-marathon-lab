// Every assumed number of the traffic analysis, in one place. None of these is a measurement.
// Published values (FY2021 road traffic census) live in data/traffic.json and are never changed here.

/** Adjustable in the panel. */
export const PARAMS = {
  sunday: 0.85,   // Sunday / weekday vehicles at the same hour. The census is a weekday survey, so this is a pure assumption.
  other: 1,       // multiplier on the assumed volumes of roads without a census value
  cancel: 0,      // share of the affected trips that is not made / moved to another time (0 = everybody detours, the strictest case)
};

/** Vehicles per weekday (both directions) on roads without a census value, by OSM road class (trunk .. minor). */
export const ROAD_DEFAULT = [20000, 8000, 5000, 3000, 1000];
export const ROAD_CAPACITY = [900, 700, 600, 500, 300];  // vehicles / h / lane
export const ROAD_SPEED = [40, 28, 26, 24, 18];          // km/h where the census has no travel speed
/** Hourly capacity per direction as a share of the 12-hour capacity implied by the census congestion degree. */
export const CAPACITY_HOUR_SHARE = 0.1 * 0.55;           // peak hour 10 %, heavier direction 55 %

export const DETOUR = {
  slices: 4,        // the detoured trips are put on the network in four parts; each part sees the delay of the earlier ones
  bpr: [0.15, 4],   // travel time = free time * (1 + a * load^b)
  lookAhead: 900,   // m: drivers know the closure and leave the road at most this far before it (and return this far after it)
  turn: 60,         // deg: "going straight on" at a junction
  oneLane: 0.5,     // capacity left on a one-lane regulated direction (1 of 2 lanes)
  minFlow: 5,       // vehicles / h: smaller shares are ignored
  step: 600,        // s: the result is computed once per 10 minutes
};

/** Load (volume / assumed capacity) classes: below 0.7, 0.7-1.0, 1.0 and more. */
export const LOAD = { warn: 0.7, over: 1.0 };
