// Main-road graph with hourly demand. Weekday values on numbered roads are the published counts of the
// FY2021 road traffic census; everything else comes from assumptions.js. No Cesium in here.
import { ROAD_DEFAULT, ROAD_CAPACITY, ROAD_SPEED, HOLIDAY_ROAD, CAPACITY_HOUR_SHARE, SHAPE } from './assumptions.js';

export const KX = 111320 * Math.cos((35.755 * Math.PI) / 180);
export const KY = 110950;
export const metres = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY);

/** Value at time t (s) interpolated between the centres of the hourly bins (wraps at midnight). */
export function atTime(hourly, t) {
  const x = (((t / 3600 - 0.5) % 24) + 24) % 24;
  const i = Math.floor(x);
  return hourly[i] + (hourly[(i + 1) % 24] - hourly[i]) * (x - i);
}

export class RoadNetwork {
  constructor({ nodes, edges, sections, gateways, names }) {
    Object.assign(this, { nodes, edges, sections, gateways, names });
    // the weekday shape used for unmeasured roads is the average shape of the measured ones
    const shape = new Array(24).fill(0);
    const list = Object.values(sections);
    for (const s of list) for (let h = 0; h < 24; h++) shape[h] += (s.up[h] + s.down[h]) / s.v24 / list.length;
    this.shape = shape;
    for (const e of edges) {
      const sec = e.sec ? sections[e.sec] : null;
      e.kind = sec ? (sec.kind === 'observed' ? 'public' : 'estimate') : 'sample';
      const daily = ROAD_DEFAULT[e.cls] / 2;
      const weekday = sec ? [sec[e.fwd], sec[e.fwd === 'up' ? 'down' : 'up']] : [0, 1].map(() => shape.map((w) => w * daily));
      const holiday = weekday.map((a) => { const sum = a.reduce((x, y) => x + y, 0); return SHAPE.holiday.road.map((w) => w * sum * HOLIDAY_ROAD); });
      if (e.one) { weekday[1] = new Array(24).fill(0); holiday[1] = weekday[1]; }
      e.demand = { weekday, holiday };
      e.capacity = sec?.congestion ? (sec.v12 / sec.congestion) * CAPACITY_HOUR_SHARE : (ROAD_CAPACITY[e.cls] * Math.max(2, e.lanes)) / 2;
      e.label = e.name || '市道（主要）';
    }
    this.out = nodes.map(() => []); // directed arcs leaving / entering a node
    this.into = nodes.map(() => []);
    for (const e of edges) {
      this.out[e.a].push({ e, dir: 0, to: e.b }); this.into[e.b].push({ e, dir: 0, from: e.a });
      if (!e.one) { this.out[e.b].push({ e, dir: 1, to: e.a }); this.into[e.a].push({ e, dir: 1, from: e.b }); }
    }
    this.addition = null; // set by the simulation: (edge, dir, day) => hourly vehicles on top of the demand
  }

  /** Vehicles per hour. */
  flow(e, dir, t, day) { return atTime(e.demand[day][dir], t); }
  hasDemandKind(e, day) { return day === 'holiday' ? 'sample' : e.kind; }

  /** km/h: census travel speeds by direction, slower in the commuting hours. */
  speed(e, dir, t) {
    const sec = e.sec && this.sections[e.sec];
    if (!sec) return ROAD_SPEED[e.cls];
    const h = t / 3600;
    const set = (h >= 7 && h < 9) || (h >= 17 && h < 19) ? sec.speed.peak : sec.speed.off;
    const up = dir === 0 ? e.fwd === 'up' : e.fwd !== 'up';
    return set[up ? 0 : 1] || ROAD_SPEED[e.cls];
  }

  nearest(lon, lat) {
    let best = null;
    for (const e of this.edges) {
      for (let i = 1; i < e.g.length; i++) {
        const a = e.g[i - 1]; const b = e.g[i];
        const bx = (b[0] - a[0]) * KX; const by = (b[1] - a[1]) * KY;
        const px = (lon - a[0]) * KX; const py = (lat - a[1]) * KY;
        const u = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by || 1)));
        const d = Math.hypot(px - u * bx, py - u * by);
        if (!best || d < best.d) best = { e, d };
      }
    }
    const { a, b } = best.e;
    const node = metres(this.nodes[a], [lon, lat]) <= metres(this.nodes[b], [lon, lat]) ? a : b;
    return { ...best, node };
  }
}
