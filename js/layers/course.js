// Marathon course layer: glowing route lines, light curtains (3D), km markers. Exposes ground geometry for the runner simulation.
import { ellipsoidHeight } from '../core/terrain-gsi.js';

const LINE_LIFT = 2.5; // metres above ground so the line is not z-fought by terrain/roads
const CURTAIN_H = 26;

function haversine(a, b) {
  const R = 6371008.8;
  const r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r;
  const dLon = (b[0] - a[0]) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Insert vertices so no segment is longer than `step` metres (terrain-following). */
function densify(coords, step = 12) {
  const out = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const n = Math.ceil(haversine(a, b) / step);
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

function curtainImage(css) {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.55, css + '22');
  grad.addColorStop(1, css + 'aa');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 128);
  return c;
}

export const courseLayer = {
  id: 'courses',
  label: 'マラソンコース',
  group: 'course',
  defaultVisible: true,
  courses: [], // { id, props, entities:[], cumulative:[], positions:[], visible }
  mode: '3d',

  async init({ Cesium, viewer, bus }) {
    this.Cesium = Cesium;
    this.viewer = viewer;
    const [courses, kms] = await Promise.all([
      fetch('data/courses.geojson').then((r) => r.json()),
      fetch('data/km-markers.geojson').then((r) => r.json()),
    ]);
    this.meta = courses.metadata;

    const lifts = { '10k': 2.5, '5k': 3.2, '3k': 3.9 }; // stacked so shared road sections don't z-fight
    for (const f of courses.features) {
      const p = f.properties;
      const lift = lifts[p.id] ?? LINE_LIFT;
      const coords = densify(f.geometry.coordinates);
      const heights = await Promise.all(coords.map(([lon, lat]) => ellipsoidHeight(lon, lat)));
      const positions = coords.map(([lon, lat], i) => Cesium.Cartesian3.fromDegrees(lon, lat, heights[i] + lift));
      const cumulative = [0];
      for (let i = 1; i < positions.length; i++) cumulative.push(cumulative[i - 1] + Cesium.Cartesian3.distance(positions[i - 1], positions[i]));
      const color = Cesium.Color.fromCssColorString(p.color);
      const course = { id: p.id, props: p, positions, cumulative, color, visible: true, kms: [], ground: { coords, heights } };

      course.glow = viewer.entities.add({
        polyline: { positions, width: 16, arcType: Cesium.ArcType.NONE,
          material: new Cesium.PolylineGlowMaterialProperty({ glowPower: 0.2, taperPower: 1.0, color: color.withAlpha(0.95) }) },
      });
      course.core = viewer.entities.add({
        polyline: { positions, width: 3, arcType: Cesium.ArcType.NONE, material: Cesium.Color.lerp(color, Cesium.Color.WHITE, 0.55, new Cesium.Color()) },
      });
      course.curtain = viewer.entities.add({
        wall: {
          positions,
          minimumHeights: heights.map((h) => h + 0.5),
          maximumHeights: heights.map((h) => h + CURTAIN_H),
          material: new Cesium.ImageMaterialProperty({ image: curtainImage(p.color), transparent: true }),
        },
      });

      for (const m of kms.features.filter((k) => k.properties.course === p.id)) {
        const [lon, lat] = m.geometry.coordinates;
        const h = await ellipsoidHeight(lon, lat);
        const label = `${m.properties.km}K${m.properties.cutoff ? ' ' + m.properties.cutoff : ''}`;
        course.kms.push(viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(lon, lat, h + 6),
          point: { pixelSize: 7, color, outlineColor: Cesium.Color.BLACK, outlineWidth: 1.5, disableDepthTestDistance: Number.POSITIVE_INFINITY },
          label: {
            text: label,
            font: '600 11px "JetBrains Mono", "Roboto Mono", monospace',
            fillColor: color,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            pixelOffset: new Cesium.Cartesian2(9, -9),
            horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 7000),
            scaleByDistance: new Cesium.NearFarScalar(800, 1.1, 6000, 0.8),
          },
          properties: { kind: 'km', course: p.id, km: m.properties.km, cutoff: m.properties.cutoff },
        }));
      }

      this.courses.push(course);
    }

    bus.on('course:toggle', ({ id, on }) => this.setCourseVisible(id, on));
    bus.on('course:focus', (id) => this.setFocus(id));
    // while the simulation plays, tone the course glow down so the runners stand out
    // (and whenever runners are actually on the course)
    const reDim = () => {
      const dim = this._playing || this._runnersOn;
      if (dim !== !!this.dim) { this.dim = dim; this.setFocus(this.focus ?? null); }
    };
    bus.on('clock:state', (clock) => { this._playing = !!clock.playing; reDim(); });
    bus.on('runners:active', (on) => { this._runnersOn = on; reDim(); });
    this.setFocus('10k');
  },

  setCourseVisible(id, on) {
    const c = this.courses.find((x) => x.id === id);
    if (!c) return;
    c.visible = on;
    this._apply();
  },

  /** Focus one course (bright, km labels, curtain); others stay visible but dimmed. null = all equal. */
  setFocus(id) {
    this.focus = id;
    const { Cesium } = this;
    for (const c of this.courses) {
      const hi = !id || c.id === id;
      const k = this.dim ? 0.5 : 1;
      c.glow.polyline.width = (hi ? 18 : 9) * (this.dim ? 0.8 : 1);
      c.glow.polyline.material = new Cesium.PolylineGlowMaterialProperty({ glowPower: hi ? 0.2 : 0.25, taperPower: 1.0, color: c.color.withAlpha((hi ? 0.7 : 0.35) * k) });
      c.core.polyline.width = (hi ? 3.5 : 1.5) * (this.dim ? 0.75 : 1);
      c.core.polyline.material = Cesium.Color.lerp(c.color, Cesium.Color.WHITE, hi ? 0.55 : 0.1, new Cesium.Color()).withAlpha((hi ? 1 : 0.55) * (this.dim ? 0.55 : 1));
      c.focused = hi;
    }
    this._apply();
  },

  _apply() {
    const layerOn = this.layerOn !== false;
    for (const c of this.courses) {
      const on = layerOn && c.visible;
      c.glow.show = on;
      c.core.show = on;
      c.curtain.show = on && this.mode !== '2d' && c.focused && this.focus !== null;
      c.kms.forEach((e) => { e.show = on && c.focused; });
    }
    this.viewer.scene.requestRender();
  },

  setVisible(on) {
    this.layerOn = on;
    this._apply();
  },

  onModeChange(mode) {
    this.mode = mode;
    this._apply();
  },
};
