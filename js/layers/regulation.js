// Traffic-regulation segments (2025 event) from the city's regulation map, with a time filter.
import { ellipsoidHeight } from '../core/terrain-gsi.js';

const LIFT = 1.2; // below course lines (2.5 m+) so courses stay on top
const STYLE = {
  closed: { css: '#ff3355', width: 22, label: '通行止め（車両通行不可）' },
  'one-lane': { css: '#ffc23d', width: 14, label: '片側1車線規制' },
};

const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

function densify(coords, step = 12) {
  const out = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const [ax, ay] = coords[i - 1];
    const [bx, by] = coords[i];
    const d = Math.hypot((bx - ax) * 91300, (by - ay) * 111000);
    const n = Math.max(1, Math.ceil(d / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

export const regulationLayer = {
  id: 'regulation',
  label: '交通規制区間（2025年大会）',
  group: 'course',
  defaultVisible: false,
  items: [],
  time: null, // minutes since 00:00, null = show all

  async init({ Cesium, viewer, bus }) {
    this.viewer = viewer;
    const gj = await fetch('data/regulation.geojson').then((r) => r.json());
    this.meta = gj.metadata;
    for (const f of gj.features) {
      const p = f.properties;
      const st = STYLE[p.type];
      const color = Cesium.Color.fromCssColorString(st.css);
      const coords = densify(f.geometry.coordinates);
      const hs = await Promise.all(coords.map(([lon, lat]) => ellipsoidHeight(lon, lat)));
      const positions = coords.map(([lon, lat], i) => Cesium.Cartesian3.fromDegrees(lon, lat, hs[i] + LIFT));
      const ent = viewer.entities.add({
        polyline: {
          positions,
          width: st.width,
          arcType: Cesium.ArcType.NONE,
          material: new Cesium.PolylineDashMaterialProperty({
            color: color.withAlpha(0.85),
            gapColor: color.withAlpha(0.18),
            dashLength: p.type === 'closed' ? 18 : 12,
          }),
        },
        properties: { kind: 'regulation', ...p },
      });
      let len = 0;
      for (let i = 1; i < positions.length; i++) len += Cesium.Cartesian3.distance(positions[i - 1], positions[i]);
      this.items.push({ props: p, ent, len, start: toMin(p.start), end: toMin(p.end) });
    }
    bus.on('regulation:time', (min) => { this.time = min; this._apply(); });
  },

  stats() {
    const sum = (t) => this.items.filter((i) => i.props.type === t).reduce((a, i) => a + i.len, 0);
    return { closedKm: sum('closed') / 1000, oneLaneKm: sum('one-lane') / 1000, segments: this.items.length };
  },

  activeAt(min) {
    return this.items.filter((i) => min >= i.start && min < i.end);
  },

  _apply() {
    for (const it of this.items) {
      const active = this.time == null || (this.time >= it.start && this.time < it.end);
      it.ent.show = this.on && active;
    }
    this.viewer.scene.requestRender();
  },

  setVisible(on) {
    this.on = on;
    this._apply();
  },
};

export const REGULATION_STYLE = STYLE;
