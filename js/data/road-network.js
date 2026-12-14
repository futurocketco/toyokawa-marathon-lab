// Main-road graph with hourly demand (no Cesium in here). Adapted from Higashikurume Urban Lab.
// demand.weekday: published census values where they exist, class defaults elsewhere
// demand.holiday: always an estimate (weekday total x factor, spread with an assumed holiday shape)
// AI-camera counts (counts.js) can replace single hours of either day.
import { PARAMS, ROAD_DEFAULT, ROAD_CAPACITY, ROAD_SPEED, CAPACITY_HOUR_SHARE, HOLIDAY_SHAPE } from './assumptions.js';

export const KX = 111320 * Math.cos((34.832 * Math.PI) / 180);
export const KY = 110950;
export const metres = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY);
export const CLASS_LABEL = ['国道', '主要地方道', '一般県道', '主要な市道', '生活道路・市道'];

/** Value at time t (s) interpolated between the centres of the hourly bins. */
export function atTime(hourly, t) {
  const x = (((t / 3600 - 0.5) % 24) + 24) % 24;
  const i = Math.floor(x);
  return hourly[i] + (hourly[(i + 1) % 24] - hourly[i]) * (x - i);
}

/** Nearest point of a polyline: { d: metres, seg: index of the segment, p: [lon, lat] }. */
export function nearestOn(g, lon, lat) {
  let best = { d: Infinity, seg: 0 };
  for (let i = 1; i < g.length; i++) {
    const a = g[i - 1]; const b = g[i];
    const bx = (b[0] - a[0]) * KX; const by = (b[1] - a[1]) * KY;
    const px = (lon - a[0]) * KX; const py = (lat - a[1]) * KY;
    const u = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by || 1)));
    const d = Math.hypot(px - u * bx, py - u * by);
    if (d < best.d) best = { d, seg: i - 1, p: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u] };
  }
  return best;
}
/** Compass bearing (deg, clockwise from north) of a -> b. */
export const bearing = (a, b) => ((Math.atan2((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) * 180) / Math.PI + 360) % 360;
export const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
/** Point halfway along a polyline. */
export function midOf(g) {
  let h = 0; for (let i = 1; i < g.length; i++) h += metres(g[i - 1], g[i]) / 2;
  for (let i = 1; i < g.length; i++) { const L = metres(g[i - 1], g[i]); if (h <= L || i === g.length - 1) { const f = Math.min(1, h / (L || 1)); return [g[i - 1][0] + (g[i][0] - g[i - 1][0]) * f, g[i - 1][1] + (g[i][1] - g[i - 1][1]) * f]; } h -= L; }
  return g[0];
}

export class RoadNetwork {
  constructor({ nodes, edges, sections, names }, params = { ...PARAMS }) {
    Object.assign(this, { nodes, edges, sections, names, params });
    this.measured = null; // { kind: 'sensor' | 'sample', hours: Map(`${arcKey}|${day}` -> 24 values or null) }
    const shape = new Array(24).fill(0); // unmeasured roads use the average weekday shape of the census sections
    const list = Object.values(sections).filter((s) => s.up);
    for (const s of list) for (let h = 0; h < 24; h++) shape[h] += (s.up[h] + s.down[h]) / s.v24 / list.length;
    this.shape = shape;
    this.out = nodes.map(() => []); this.into = nodes.map(() => []);
    for (const e of edges) {
      const sec = e.sec ? sections[e.sec] : null;
      // observed / estimated (both published) | none (census section without a published volume) | no-census
      e.kind = sec ? sec.kind : 'no-census';
      e.published = !!sec?.up;
      e.dirs = e.one ? [0] : [0, 1];
      e.capacity = e.published && sec.congestion ? (sec.v12 / sec.congestion) * CAPACITY_HOUR_SHARE
        : ROAD_CAPACITY[e.cls] * Math.max(1, e.one ? (sec ? e.lanes / 2 : e.lanes) : e.lanes / 2);
      e.mid = midOf(e.g);
      const n = e.g.length;
      e.arcs = [{ e, dir: 0, from: e.a, to: e.b, start: bearing(e.g[0], e.g[1]), end: bearing(e.g[n - 2], e.g[n - 1]) }];
      if (!e.one) e.arcs.push({ e, dir: 1, from: e.b, to: e.a, start: bearing(e.g[n - 1], e.g[n - 2]), end: bearing(e.g[1], e.g[0]) });
      for (const a of e.arcs) { a.key = e.id * 2 + a.dir; this.out[a.from].push(a); this.into[a.to].push(a); }
    }
    this.arcs = edges.flatMap((e) => e.arcs);
    this._junctions();
    for (const e of edges) e.label = this.roadName(e);
    this.rebuild();
  }

  /** Named junctions. A crossing of divided roads has several nodes: nodes with the same name within 80 m belong together. */
  _junctions() {
    const list = [];
    for (const [k, name] of Object.entries(this.names)) {
      const n = Number(k); const p = this.nodes[n]; const j = list.find((x) => x.name === name && metres(x.pos, p) < 80);
      if (j) j.nodes.push(n); else list.push({ name, pos: p, nodes: [n] });
    }
    for (const j of list) {
      const own = new Set(j.nodes); j.pos = [0, 1].map((i) => j.nodes.reduce((s, n) => s + this.nodes[n][i], 0) / j.nodes.length);
      j.into = j.nodes.flatMap((n) => this.into[n].filter((a) => !own.has(a.from)));
      j.edges = [...new Set(j.nodes.flatMap((n) => [...this.into[n], ...this.out[n]]).filter((a) => !(own.has(a.from) && own.has(a.to))).map((a) => a.e))];
    }
    this.junctions = list.filter((j) => j.edges.length >= 3); this.junctions.forEach((j, i) => { j.id = i; });
  }

  /** Call after changing params or measured values. */
  rebuild() {
    const { shape, sections, params: p } = this;
    for (const e of this.edges) {
      const sec = e.published ? sections[e.sec] : null;
      const weekday = [0, 1].map((dir) => (sec ? [...sec[(dir === 0) === (e.fwd === 'up') ? 'up' : 'down']] : shape.map((w) => (w * ROAD_DEFAULT[e.cls] * p.other) / 2)));
      const holiday = weekday.map((a) => { const sum = a.reduce((x, y) => x + y, 0); return HOLIDAY_SHAPE.map((w) => w * sum * p.holiday); });
      if (e.one) weekday[1] = holiday[1] = new Array(24).fill(0);
      e.demand = { weekday, holiday };
      if (this.measured) for (const day of ['weekday', 'holiday']) for (const a of e.arcs) this.measured.hours.get(`${a.key}|${day}`)?.forEach((v, h) => { if (v != null) e.demand[day][a.dir][h] = v; });
    }
    this.version = (this.version || 0) + 1;
  }
  setMeasured(m) { this.measured = m; this.rebuild(); }
  isMeasured(e, day) { return !!this.measured && e.arcs.some((a) => this.measured.hours.has(`${a.key}|${day}`)); }

  /** Vehicles per hour in one direction. */
  flow(e, dir, t, day) { return atTime(e.demand[day][dir], t); }
  /** Vehicles per hour, 24 values, both directions together. */
  hourly(e, day) { return e.demand[day][0].map((v, h) => v + (e.one ? 0 : e.demand[day][1][h])); }
  /** What kind of value the road shows: observed | estimated | assumed | holiday | sensor | sample. */
  kindOf(e, day) { return this.isMeasured(e, day) ? this.measured.kind : day === 'holiday' ? 'holiday' : e.published ? e.kind : 'assumed'; }

  /** Roads without any published or measured volume can be switched off; they are then unknown, not empty. */
  shown(e, { assumed, day }) { return assumed || e.published || this.isMeasured(e, day); }

  /** Census travel speed in this direction (km/h), slower in the commuting hours, or the class default. */
  speed(e, dir, t = 11 * 3600) {
    const sec = e.sec && this.sections[e.sec]; const h = t / 3600;
    const set = sec && ((h >= 7 && h < 9) || (h >= 17 && h < 19) ? sec.speed.peak : sec.speed.off);
    return set?.[(dir === 0) === (e.fwd === 'up') ? 0 : 1] || ROAD_SPEED[e.cls];
  }

  nearest(lon, lat, ok = () => true) {
    let best = null;
    for (const e of this.edges) { if (!ok(e)) continue; const n = nearestOn(e.g, lon, lat); if (!best || n.d < best.d) best = { e, ...n }; }
    return best;
  }

  /** The opposite carriageway of a one-way piece, if there is one beside it. */
  twin(e) {
    if (!e.one || !e.ref) return null;
    const c = this.edges.filter((f) => f !== e && f.one && f.ref === e.ref && angleDiff(e.arcs[0].start, f.arcs[0].start) > 120).map((f) => ({ f, d: nearestOn(f.g, ...e.mid).d })).sort((a, b) => a.d - b.d)[0];
    return c && c.d < 40 ? c.f : null;
  }

  nodeName(n) {
    if (this.names[n]) return this.names[n];
    const roads = [...new Set(this.out[n].concat(this.into[n]).map((a) => plain(a.e.name)).filter(Boolean))].slice(0, 2);
    if (roads.length > 1) return `${roads.join('×')} 交差部`;
    const p = this.nodes[n]; // no name of its own: describe it from the nearest named junction
    const ref = Object.keys(this.names).map((k) => ({ name: this.names[k], d: metres(this.nodes[k], p), k })).sort((a, b) => a.d - b.d)[0];
    const at = ref ? `${ref.name}の${['北', '北東', '東', '南東', '南', '南西', '西', '北西'][Math.round(bearing(this.nodes[ref.k], p) / 45) % 8]}約${Math.max(10, Math.round(ref.d / 10) * 10)}m` : '市道の交差部';
    return roads.length ? `${roads[0]}（${at}）` : at;
  }
  roadName(e) { return plain(e.name) || `${e.cls === 4 ? '生活道路' : '市道'}（${this._near(e)}付近）`; }
  /** "A〜B" when both ends have names, otherwise the nearest named junction. */
  ends(e) {
    const n = [e.a, e.b].map((i) => this.names[i]).filter(Boolean);
    return n.length === 2 && n[0] !== n[1] ? `${n[0]}〜${n[1]}` : `${this._near(e)}付近`;
  }
  _near(e) { e.near ??= Object.entries(this.names).map(([k, name]) => ({ name, d: metres(this.nodes[k], e.mid) })).sort((a, b) => a.d - b.d)[0]?.name || ''; return e.near; }
}
export const plain = (name) => name.replace(/^愛知県道\d+号\s*/, '').replace(/\(.+\)$/, '');

/** True when direction 0 of a road runs mostly north or east (the vehicle colours and the totals use this split). */
export const northEast = (e) => { const a = e.g[0]; const b = e.g[e.g.length - 1]; const dx = (b[0] - a[0]) * KX; const dy = (b[1] - a[1]) * KY; return (Math.abs(dx) > Math.abs(dy) ? dx : dy) >= 0; };
