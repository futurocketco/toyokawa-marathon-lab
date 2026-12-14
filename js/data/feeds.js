// Vehicle counts at the measuring spots. The map, the panels and the charts only talk to this interface:
//   cumulative(id, mode, t, day)     -> [dirA, dirB] counted since 00:00
//   last(id, mode, sec, t, day)      -> [dirA, dirB] counted in the last `sec` seconds
//   bins(id, mode, sec, day)         -> totals per bin over the whole day
//   kind(id, mode, day)              -> observed | estimated | assumed | holiday | sensor | sample
// The numbers follow the road network, so the map and the cameras can never disagree: census values where they
// exist, assumptions elsewhere, and imported AI-camera counts (counts.js) for the hours they cover.
import { rng } from './assumptions.js';
import { countSeries, datesOf } from './counts.js';

export const MODES = ['car']; // Higashikurume also has 'ped' and 'bike'; there is no such data for Toyokawa
const DAY = 86400;

/** Splits an hourly series into 1440 whole numbers whose hourly sums stay exactly the same; returns running totals. */
function toMinutes(hourly, key) {
  const rand = rng(key);
  const out = new Float64Array(1441);
  let sum = 0;
  for (let h = 0; h < 24; h++) {
    const prev = hourly[(h + 23) % 24]; const cur = hourly[h]; const next = hourly[(h + 1) % 24];
    const w = [];
    for (let m = 0; m < 60; m++) {
      const x = (m + 0.5) / 60;
      const base = x < 0.5 ? (prev + cur) / 2 + (cur - (prev + cur) / 2) * 2 * x : cur + ((cur + next) / 2 - cur) * 2 * (x - 0.5);
      w.push((base + 1e-6) * (0.55 + 0.9 * rand()));
    }
    const total = w.reduce((a, b) => a + b, 0);
    const n = Math.round(cur);
    let acc = 0;
    for (let m = 0; m < 60; m++) { acc += w[m]; out[h * 60 + m + 1] = sum + Math.round((n * acc) / total); }
    sum += n;
  }
  return out;
}

export class SpotFeed {
  constructor(spots, net) {
    this.spots = new Map(spots.map((s) => [s.id, s]));
    this.net = net;
    this.counts = null; // imported counts: { kind, devices }
    this.cache = new Map();
  }
  setCounts(c) { this.counts = c; this.cache.clear(); }
  device(id) { return this.counts?.devices.find((d) => d.id === id) || null; }

  minutes(id, dir, day) {
    if (this.version !== this.net.version) { this.version = this.net.version; this.cache.clear(); } // assumptions changed
    const key = `${id}/car/${dir}/${day}`;
    let m = this.cache.get(key);
    if (m) return m;
    const e = this.net.edges[this.spots.get(id).edge];
    m = toMinutes(e.demand[day][dir], key);
    const d = this.device(id); // measured quarters keep their own value instead of a share of the hour
    if (d) {
      const q = countSeries(d, day, dir, 0, DAY, 900); const step = Array.from({ length: 1440 }, (_, i) => m[i + 1] - m[i]);
      q.forEach((v, i) => { if (v != null) for (let k = 0; k < 15; k++) step[i * 15 + k] = v / 60; });
      let sum = 0; m = new Float64Array(1441); step.forEach((v, i) => { m[i + 1] = sum += v; });
    }
    this.cache.set(key, m);
    return m;
  }

  cumulative(id, mode, t, day) {
    const x = Math.max(0, Math.min(1440, t / 60)); const i = Math.floor(x);
    return [0, 1].map((dir) => { const m = this.minutes(id, dir, day); return i >= 1440 ? m[1440] : m[i] + (m[i + 1] - m[i]) * (x - i); });
  }
  kind(id, mode, day) { return this.net.kindOf(this.net.edges[this.spots.get(id).edge], day); }
  /** Days measured at this spot, or nothing: the cameras are proposals, no device is installed. */
  status(id, day) { const d = this.device(id); return { measured: d ? datesOf(d, day) : [] }; }

  /** Counted in the last `sec` seconds (reaches back over midnight into a day of the same kind). */
  last(id, mode, sec, t, day) {
    const now = this.cumulative(id, mode, t, day);
    const from = t - sec;
    if (from >= 0) { const p = this.cumulative(id, mode, from, day); return [now[0] - p[0], now[1] - p[1]]; }
    const end = this.cumulative(id, mode, DAY, day); const p = this.cumulative(id, mode, DAY + from, day);
    return [now[0] + end[0] - p[0], now[1] + end[1] - p[1]];
  }

  /** Totals per bin over the whole day: [{from, a, b, n}]. */
  bins(id, mode, sec, day) {
    const out = []; let p = [0, 0];
    for (let s = 0; s < DAY; s += sec) { const c = this.cumulative(id, mode, s + sec, day); out.push({ from: s, a: c[0] - p[0], b: c[1] - p[1], n: c[0] + c[1] - p[0] - p[1] }); p = c; }
    return out;
  }
}
