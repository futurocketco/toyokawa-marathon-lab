// Every assumed number behind the demo data, in one place. Nothing here is a measurement.
// Values depend only on the TYPE of a place or the CLASS of a road, never on the individual location,
// so no real place is made to look busier than another without a source.

/** Average daily passengers of Higashi-Kurume station, FY2024 (Seibu Railway, via the city's statistics book). */
export const STATION_PASSENGERS = 51222;

/** Pedestrians / bicycles per weekday passing a spot, by type. The two station exits share the station total equally. */
export const SPOT_TYPES = {
  station: { label: '駅', ped: STATION_PASSENGERS / 2, bike: 3000, holiday: 0.75, shape: 'commute' },
  shop: { label: '商業施設', ped: 4000, bike: 1400, holiday: 1.35, shape: 'shop' },
  civic: { label: '公共施設', ped: 2200, bike: 900, holiday: 0.85, shape: 'daytime' },
  park: { label: '公園・水辺', ped: 1600, bike: 600, holiday: 1.5, shape: 'leisure' },
  housing: { label: '住宅地', ped: 2200, bike: 1000, holiday: 0.85, shape: 'commute' },
  junction: { label: '交差点', ped: 1500, bike: 900, holiday: 0.85, shape: 'commute' },
};

/** Vehicles per day (both directions) on main roads without a census value. */
export const ROAD_DEFAULT = { 1: 10000, 2: 7000, 3: 4000 };
export const ROAD_CAPACITY = { 1: 700, 2: 600, 3: 500 }; // vehicles / h / direction (2-lane road)
export const ROAD_SPEED = { 1: 25, 2: 22, 3: 20 };       // km/h
export const HOLIDAY_ROAD = 0.9;                         // holiday / weekday vehicles
/** Capacity per direction and hour as a share of the 12-hour capacity implied by the census congestion degree. */
export const CAPACITY_HOUR_SHARE = 0.1 * 0.55;           // peak hour 10 %, heavier direction 55 %

const norm = (a) => { const s = a.reduce((x, y) => x + y, 0); return a.map((v) => v / s); };
// relative hourly weights 0..23 h
export const SHAPE = {
  weekday: {
    commute: norm([0.6, 0.2, 0.1, 0.1, 0.4, 1.6, 5, 10.5, 10, 5.5, 4, 3.8, 4.2, 4, 4, 4.8, 6, 8, 8.6, 7, 5, 3.6, 2.4, 1.2]),
    shop: norm([0, 0, 0, 0, 0, 0.1, 0.4, 1, 2, 5, 9, 9.5, 9, 8, 8, 9, 10, 10, 8, 6, 4, 1.6, 0.5, 0.1]),
    daytime: norm([0, 0, 0, 0, 0.1, 0.3, 1.5, 5, 8, 9, 9, 8, 8, 8, 8, 8.5, 8.5, 7, 4, 2.5, 1.5, 0.8, 0.4, 0.1]),
    leisure: norm([0, 0, 0, 0.1, 0.8, 3, 6, 6, 6, 8, 9, 8, 7, 7, 8, 9, 9, 6, 3, 1.8, 1.2, 0.8, 0.4, 0.1]),
  },
  holiday: {
    commute: norm([0.8, 0.3, 0.1, 0.1, 0.3, 0.9, 2.2, 3.8, 5, 6.5, 7.4, 7.2, 7, 7, 7, 7.2, 7.5, 7.5, 6.8, 5.4, 4, 3, 2, 1]),
    shop: norm([0, 0, 0, 0, 0, 0.1, 0.2, 0.6, 1.5, 5, 9.5, 11, 10.5, 10.5, 11, 11, 10, 8.5, 6.5, 4.5, 2.6, 1, 0.4, 0.1]),
    daytime: norm([0, 0, 0, 0, 0.1, 0.3, 1, 2.5, 5, 9, 10.5, 10, 9, 10, 10.5, 10, 8.5, 5.5, 3, 1.8, 1, 0.6, 0.3, 0.1]),
    leisure: norm([0, 0, 0, 0.1, 0.8, 2.5, 4.5, 5.5, 7, 10, 11, 10, 8, 9, 10.5, 10, 8, 4.5, 2.2, 1.2, 0.8, 0.5, 0.3, 0.1]),
    road: norm([1.4, 0.9, 0.7, 0.6, 0.8, 1.4, 2.4, 3.6, 4.8, 6, 6.9, 7.1, 6.8, 6.8, 6.9, 7, 7, 6.6, 6, 4.8, 3.8, 3.1, 2.5, 1.9]),
  },
};

/** Deterministic pseudo random numbers (mulberry32 seeded by a string): the same demo data on every load. */
export function rng(key) {
  let h = 1779033703 ^ key.length;
  for (let i = 0; i < key.length; i++) { h = Math.imul(h ^ key.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
