// Traffic regulation (2025 event) from the city's official regulation map:
//   closed (red), one-lane (orange), passable roads + permitted direction (cyan lines & arrows).
// State follows the simulation clock. Release time is either the OFFICIAL schedule (10:00–12:00,
// one-lane 10:10–11:10) or an ESTIMATE from the runner simulation (last runner passing the section).
import { ellipsoidHeight } from '../core/terrain-gsi.js';
import { toSec, hm } from '../sim/runner-model.js';

export const REGULATION_STYLE = {
  closed: { css: '#ff2d55', width: 16, label: '車両通行禁止', short: '通行止め' },
  'one-lane': { css: '#ff7a1a', width: 12, label: '片側1車線のみ規制', short: '片側規制' },
  open: { css: '#45d4ff', width: 4, label: '車両通行可（矢印＝通行可能方向）', short: '通行可' },
};

const LIFT = 1.2; // below the course lines (2.5 m+)
const ARROW_EVERY = 170; // m
const ARROW_LEN = 38; // m

function localXY(lat0) {
  return { kx: 111320 * Math.cos((lat0 * Math.PI) / 180), ky: 110540 };
}
function densify(coords, step = 12) {
  const { kx, ky } = localXY(coords[0][1]);
  const out = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const [ax, ay] = coords[i - 1];
    const [bx, by] = coords[i];
    const n = Math.max(1, Math.ceil(Math.hypot((bx - ax) * kx, (by - ay) * ky) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}
/** Offset a polyline sideways by `m` metres (+ = left of travel direction). */
function offsetLine(coords, m) {
  if (!m) return coords;
  const { kx, ky } = localXY(coords[0][1]);
  return coords.map((c, i) => {
    const a = coords[Math.max(0, i - 1)];
    const b = coords[Math.min(coords.length - 1, i + 1)];
    const dx = (b[0] - a[0]) * kx;
    const dy = (b[1] - a[1]) * ky;
    const L = Math.hypot(dx, dy) || 1;
    return [c[0] + ((-dy / L) * m) / kx, c[1] + ((dx / L) * m) / ky];
  });
}
function cumulative(coords) {
  const { kx, ky } = localXY(coords[0][1]);
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + Math.hypot((coords[i][0] - coords[i - 1][0]) * kx, (coords[i][1] - coords[i - 1][1]) * ky));
  return cum;
}
function sliceByDistance(coords, cum, s0, s1) {
  const out = [];
  for (let i = 0; i < coords.length; i++) {
    if (cum[i] >= s0 && cum[i] <= s1) out.push(coords[i]);
  }
  return out.length >= 2 ? out : null;
}

export const regulationLayer = {
  id: 'regulation',
  label: '交通規制',
  group: 'regulation',
  defaultVisible: true,
  items: [],
  time: 10 * 3600,
  releaseMode: 'official', // 'official' | 'estimated'

  async init({ Cesium, viewer, bus }) {
    this.Cesium = Cesium;
    this.viewer = viewer;
    this.bus = bus;
    const gj = await fetch('data/regulation.geojson').then((r) => r.json());
    this.meta = gj.metadata;
    const colors = Object.fromEntries(Object.entries(REGULATION_STYLE).map(([k, v]) => [k, Cesium.Color.fromCssColorString(v.css)]));
    this.colors = colors;

    for (const f of gj.features) {
      const p = f.properties;
      const base = densify(f.geometry.coordinates);
      const forward = p.type === 'open' && p.direction === 'forward';
      const off = p.type === 'one-lane' ? 4 : forward ? 7 : 0;
      const coords = offsetLine(base, off);
      const hs = await Promise.all(coords.map(([lon, lat]) => ellipsoidHeight(lon, lat)));
      const toPos = (cs, lift) => cs.map(([lon, lat], i) => Cesium.Cartesian3.fromDegrees(lon, lat, (hs[Math.min(i, hs.length - 1)] ?? hs[0]) + lift));
      const item = {
        props: p, base, coords, entities: [], arrows: [],
        start: toSec(p.start), officialEnd: toSec(p.end), estEnd: null, state: null,
      };
      const st = REGULATION_STYLE[p.type];
      const line = viewer.entities.add({
        polyline: { positions: toPos(coords, LIFT + (p.type === 'open' ? 0.3 : 0)), width: st.width, arcType: Cesium.ArcType.NONE, material: colors[p.type] },
        properties: { kind: 'regulation', id: p.id },
      });
      item.line = line;
      item.entities.push(line);

      if (p.type === 'open') {
        // arrows along the line; both-way roads get a pair (one per side)
        const cum = cumulative(coords);
        const total = cum[cum.length - 1];
        const sides = p.direction === 'both' ? [3.2, -3.2] : [0];
        for (let s0 = Math.min(60, total / 3); s0 + ARROW_LEN <= total; s0 += ARROW_EVERY) {
          for (const side of sides) {
            let seg = sliceByDistance(coords, cum, s0, s0 + ARROW_LEN);
            if (!seg) continue;
            if (side < 0) seg = seg.slice().reverse(); // opposite direction
            seg = offsetLine(seg, Math.abs(side) ? 3.2 : 0);
            const hh = await ellipsoidHeight(seg[0][0], seg[0][1]);
            const arrow = viewer.entities.add({
              polyline: {
                positions: seg.map(([lon, lat]) => Cesium.Cartesian3.fromDegrees(lon, lat, hh + LIFT + 1.2)),
                width: 15,
                arcType: Cesium.ArcType.NONE,
                material: new Cesium.PolylineArrowMaterialProperty(colors.open),
              },
              properties: { kind: 'regulation', id: p.id },
            });
            item.arrows.push(arrow);
            item.entities.push(arrow);
          }
        }
      }
      this.items.push(item);
    }

    bus.on('clock:tick', (t) => { this.time = t; this._apply(); });
    bus.on('regulation:releaseMode', (m) => { this.releaseMode = m; this._apply(true); });
  },

  /** Estimated release per section = last simulated runner passing the farthest covered course point. */
  computeEstimates(sim, geoms) {
    const closedItems = this.items.filter((i) => i.props.type !== 'open');
    for (const it of closedItems) {
      let best = -Infinity;
      let covered = false;
      // interior samples only: segment ends sit on junctions shared with other course sections
      const cum = cumulative(it.base);
      const total = cum[cum.length - 1];
      const margin = Math.min(35, total * 0.25);
      const samples = it.base.filter((_, k) => k % 2 === 0 && cum[k] >= margin && cum[k] <= total - margin);
      for (const [lon, lat] of samples) {
        geoms.forEach((g, ci) => {
          // a course can use the same road more than once: take every pass
          for (const s of g.passesNear(lon, lat, 22, 120)) { covered = true; best = Math.max(best, sim.lastPassTime(ci, s)); }
        });
      }
      if (!covered) {
        // side street closed for access: follows the nearest course point
        let near = { d: Infinity };
        for (const [lon, lat] of [it.base[0], it.base[it.base.length - 1]]) {
          geoms.forEach((g, ci) => { const n = g.nearest(lon, lat); if (n.d < near.d) near = { ...n, ci }; });
        }
        best = sim.lastPassTime(near.ci, near.s);
      }
      it.estEnd = Number.isFinite(best) ? Math.max(it.start + 60, best) : it.officialEnd;
      it.covered = covered;
    }
    // passable roads are relevant while any closure is in force
    const lastClosed = Math.max(...closedItems.filter((i) => i.props.type === 'closed').map((i) => i.estEnd));
    for (const it of this.items) if (it.props.type === 'open') it.estEnd = lastClosed;
    this._apply(true);
  },

  endOf(it) {
    return this.releaseMode === 'estimated' && it.estEnd != null ? it.estEnd : it.officialEnd;
  },

  stateOf(it, t = this.time) {
    if (t < it.start) return 'scheduled';
    if (t < this.endOf(it)) return 'active';
    return 'released';
  },

  _apply(force = false) {
    const C = this.Cesium;
    for (const it of this.items) {
      const st = this.stateOf(it);
      if (st === it.state && !force) continue;
      it.state = st;
      const color = this.colors[it.props.type];
      const isOpen = it.props.type === 'open';
      const on = this.on !== false;
      if (st === 'active') {
        it.line.polyline.material = isOpen ? color.withAlpha(0.9)
          : new C.PolylineDashMaterialProperty({ color: color.withAlpha(0.95), gapColor: color.withAlpha(0.3), dashLength: it.props.type === 'closed' ? 18 : 12 });
        it.entities.forEach((e) => { e.show = on; });
        if (isOpen && this.arrowsOnly) it.line.show = false; // traffic view: keep the direction arrows, free the road for its own colour
      } else if (st === 'scheduled') {
        it.line.polyline.material = new C.PolylineDashMaterialProperty({ color: color.withAlpha(0.28), gapColor: C.Color.TRANSPARENT, dashLength: 10 });
        it.line.show = on && !isOpen;
        it.arrows.forEach((e) => { e.show = false; });
      } else {
        it.line.polyline.material = new C.PolylineDashMaterialProperty({ color: C.Color.fromCssColorString('#8aa0b8').withAlpha(0.35), gapColor: C.Color.TRANSPARENT, dashLength: 6 });
        it.line.show = on && !isOpen;
        it.arrows.forEach((e) => { e.show = false; });
      }
    }
    this.viewer.scene.requestRender();
    this.bus?.emit('regulation:changed', this);
  },

  summary(t = this.time) {
    const by = (type, state) => this.items.filter((i) => i.props.type === type && this.stateOf(i, t) === state);
    const len = (arr) => arr.reduce((a, i) => a + cumulative(i.base).at(-1), 0) / 1000;
    return {
      closedActive: by('closed', 'active').length,
      closedTotal: this.items.filter((i) => i.props.type === 'closed').length,
      closedKmActive: len(by('closed', 'active')),
      oneLaneActive: by('one-lane', 'active').length,
      closedKmTotal: len(this.items.filter((i) => i.props.type === 'closed')),
      oneLaneKmTotal: len(this.items.filter((i) => i.props.type === 'one-lane')),
    };
  },

  byId(id) { return this.items.find((i) => i.props.id === id); },

  describe(id) {
    const it = this.byId(id);
    if (!it) return null;
    const p = it.props;
    return {
      title: p.label, type: p.type, typeLabel: REGULATION_STYLE[p.type].label, passable: p.passable,
      official: `${p.start}〜${p.end}`, estimated: it.estEnd != null && p.type !== 'open' ? hm(it.estEnd) : null,
      covered: it.covered, state: this.stateOf(it), note: p.note,
    };
  },

  setArrowsOnly(on) { if (on !== !!this.arrowsOnly) { this.arrowsOnly = on; this._apply(true); } },

  setVisible(on) {
    this.on = on;
    this._apply(true);
  },
};
