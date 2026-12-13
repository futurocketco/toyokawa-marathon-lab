// Main-road graph with hourly demand (no Cesium in here). Adapted from Higashikurume Urban Lab.
// Weekday values of census sections are published counts / published estimates; everything else comes from
// assumptions.js. Three demands are kept strictly apart:
//   weekday(e, dir, t)  published weekday values only (null where nothing is published)
//   normal(e, dir, t)   estimate for an ordinary event-type day (Sunday) = weekday value or class default x factor
//   event day           = normal + detour simulation (detour.js)
import { PARAMS, ROAD_DEFAULT, ROAD_CAPACITY, ROAD_SPEED, CAPACITY_HOUR_SHARE } from './assumptions.js';

export const KX = 111320 * Math.cos((34.832 * Math.PI) / 180);
export const KY = 110950;
export const metres = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY);
export const CLASS_LABEL = ['国道', '主要地方道', '一般県道', '主要な市道', '市道'];

/** Value at time t (s) interpolated between the centres of the hourly bins. */
export function atTime(hourly, t) {
  const x = (((t / 3600 - 0.5) % 24) + 24) % 24;
  const i = Math.floor(x);
  return hourly[i] + (hourly[(i + 1) % 24] - hourly[i]) * (x - i);
}

/** Nearest point of a polyline: { d: metres, seg: index of the segment }. */
export function nearestOn(g, lon, lat) {
  let best = { d: Infinity, seg: 0 };
  for (let i = 1; i < g.length; i++) {
    const a = g[i - 1]; const b = g[i];
    const bx = (b[0] - a[0]) * KX; const by = (b[1] - a[1]) * KY;
    const px = (lon - a[0]) * KX; const py = (lat - a[1]) * KY;
    const u = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by || 1)));
    const d = Math.hypot(px - u * bx, py - u * by);
    if (d < best.d) best = { d, seg: i - 1 };
  }
  return best;
}
/** Compass bearing (deg, clockwise from north) of a -> b. */
export const bearing = (a, b) => ((Math.atan2((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) * 180) / Math.PI + 360) % 360;
export const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

export class RoadNetwork {
  constructor({ nodes, edges, sections, names }, params = { ...PARAMS }) {
    Object.assign(this, { nodes, edges, sections, names, params });
    // unmeasured roads use the average weekday shape of the census sections
    const shape = new Array(24).fill(0);
    const list = Object.values(sections).filter((s) => s.up);
    for (const s of list) for (let h = 0; h < 24; h++) shape[h] += (s.up[h] + s.down[h]) / s.v24 / list.length;
    for (const e of edges) {
      const sec = e.sec ? sections[e.sec] : null;
      // observed / estimated (both published) | none (census section without a published volume) | no-census
      e.kind = sec ? sec.kind : 'no-census';
      e.published = !!sec?.up;
      e.hourly = e.published ? [sec[e.fwd], sec[e.fwd === 'up' ? 'down' : 'up']] : [0, 1].map(() => shape.map((w) => (w * ROAD_DEFAULT[e.cls]) / 2));
      e.dirs = e.one ? [0] : [0, 1];
      e.capacity = e.published && sec.congestion ? (sec.v12 / sec.congestion) * CAPACITY_HOUR_SHARE
        : ROAD_CAPACITY[e.cls] * Math.max(1, e.one ? (sec ? e.lanes / 2 : e.lanes) : e.lanes / 2);
      e.label = e.name || CLASS_LABEL[e.cls];
    }
    this.out = nodes.map(() => []);
    for (const e of edges) {
      const n = e.g.length;
      const arcs = [{ e, dir: 0, from: e.a, to: e.b, start: bearing(e.g[0], e.g[1]), end: bearing(e.g[n - 2], e.g[n - 1]) }];
      if (!e.one) arcs.push({ e, dir: 1, from: e.b, to: e.a, start: bearing(e.g[n - 1], e.g[n - 2]), end: bearing(e.g[1], e.g[0]) });
      e.arcs = arcs;
      for (const a of arcs) { a.key = e.id * 2 + a.dir; this.out[a.from].push(a); }
    }
    this.into = nodes.map(() => []);
    for (const e of edges) for (const a of e.arcs) this.into[a.to].push(a);
  }

  weekday(e, dir, t) { return e.published ? atTime(e.hourly[dir], t) : null; }
  normal(e, dir, t) { return atTime(e.hourly[dir], t) * this.params.sunday * (e.published ? 1 : this.params.other); }

  /** Off-peak census travel speed in this direction (km/h), or the class default. */
  speed(e, dir) {
    const sec = e.sec && this.sections[e.sec];
    return sec?.speed.off[(dir === 0) === (e.fwd === 'up') ? 0 : 1] || ROAD_SPEED[e.cls];
  }

  nearest(lon, lat) {
    let best = null;
    for (const e of this.edges) { const n = nearestOn(e.g, lon, lat); if (!best || n.d < best.d) best = { e, ...n }; }
    return best;
  }

  nodeName(n) {
    if (this.names[n]) return this.names[n];
    const roads = [...new Set(this.out[n].concat(this.into[n]).map((a) => a.e.name.replace(/^愛知県道\d+号\s*/, '')).filter(Boolean))].slice(0, 2);
    if (roads.length > 1) return `${roads.join('×')} 交差部`;
    // no name of its own: describe it from the nearest named junction
    const p = this.nodes[n];
    const ref = Object.keys(this.names).map((k) => ({ name: this.names[k], d: metres(this.nodes[k], p), k })).sort((a, b) => a.d - b.d)[0];
    const at = ref ? `${ref.name}の${['北', '北東', '東', '南東', '南', '南西', '西', '北西'][Math.round(bearing(this.nodes[ref.k], p) / 45) % 8]} 約${Math.max(10, Math.round(ref.d / 10) * 10)}m` : '市道の交差部';
    return roads.length ? `${roads[0]}（${at}）` : at;
  }
}
