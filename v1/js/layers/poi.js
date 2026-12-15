// Start/finish beacon, key intersections and course operation points.
import { ellipsoidHeight } from '../core/terrain-gsi.js';

const KIND_STYLE = {
  intersection: { color: '#e8f6ff', size: 8, font: '500 12px "Noto Sans JP", sans-serif' },
  aid: { color: '#5cf2a6', size: 9, font: '600 12px "Noto Sans JP", sans-serif' },
  turnaround: { color: '#c56bff', size: 9, font: '600 12px "Noto Sans JP", sans-serif' },
  note: { color: '#ffd166', size: 0, font: '600 12px "Noto Sans JP", sans-serif' },
};

export const poiLayer = {
  id: 'poi',
  label: 'スタート / 主要交差点',
  group: 'course',
  defaultVisible: true,
  entities: [],

  async init({ Cesium, viewer }) {
    this.viewer = viewer;
    const gj = await fetch('data/poi.geojson').then((r) => r.json());
    this.features = gj.features;

    for (const f of gj.features) {
      const p = f.properties;
      const [lon, lat] = f.geometry.coordinates;
      const h = await ellipsoidHeight(lon, lat);

      if (p.kind === 'startgoal') {
        this._addStartGoal(Cesium, viewer, lon, lat, h, p);
        continue;
      }
      const st = KIND_STYLE[p.kind] || KIND_STYLE.intersection;
      const color = Cesium.Color.fromCssColorString(st.color);
      const isNote = p.kind === 'note';
      this.entities.push(viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(lon, lat, h + (isNote ? 30 : 8)),
        point: st.size ? {
          pixelSize: st.size,
          color: Cesium.Color.fromCssColorString('#0a1220'),
          outlineColor: color,
          outlineWidth: 2.5,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        } : undefined,
        label: {
          text: isNote ? `⚠ ${p.name}` : p.name,
          font: st.font,
          fillColor: color,
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString(isNote ? 'rgba(60,40,0,0.78)' : 'rgba(6,14,28,0.78)'),
          backgroundPadding: new Cesium.Cartesian2(7, 4),
          pixelOffset: new Cesium.Cartesian2(0, -18),
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, isNote ? 5000 : 9000),
          scaleByDistance: new Cesium.NearFarScalar(600, 1.05, 7000, 0.78),
        },
        properties: { ...p, kind: p.kind },
      }));
      this.entities[this.entities.length - 1]._tmlOffCourse = p.kind === 'intersection' && !p.onCourse;
    }
  },

  _addStartGoal(Cesium, viewer, lon, lat, h, p) {
    const orange = Cesium.Color.fromCssColorString('#ff8a1f');
    const cyan = Cesium.Color.fromCssColorString('#22e5ff');
    const base = Cesium.Cartesian3.fromDegrees(lon, lat, h);
    // Light beam
    const beamH = 220;
    this.entities.push(viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(lon, lat, h + beamH / 2),
      cylinder: {
        length: beamH,
        topRadius: 1.5,
        bottomRadius: 9,
        material: orange.withAlpha(0.28),
        outline: false,
      },
    }));
    // Pulsing ground ring
    const t0 = performance.now();
    const pulse = () => 40 + ((performance.now() - t0) / 1000 % 2.4) * 45;
    this.entities.push(viewer.entities.add({
      position: base,
      ellipse: {
        semiMajorAxis: new Cesium.CallbackProperty(pulse, false),
        semiMinorAxis: new Cesium.CallbackProperty(pulse, false),
        height: h + 1.2,
        material: new Cesium.ColorMaterialProperty(new Cesium.CallbackProperty(() => {
          const k = ((performance.now() - t0) / 1000 % 2.4) / 2.4;
          return orange.withAlpha(0.45 * (1 - k));
        }, false)),
        outline: false,
      },
    }));
    // Track outline (static ring)
    this.entities.push(viewer.entities.add({
      position: base,
      ellipse: {
        semiMajorAxis: 95,
        semiMinorAxis: 52,
        height: h + 1.0,
        material: cyan.withAlpha(0.08),
        outline: true,
        outlineColor: cyan.withAlpha(0.6),
      },
    }));
    this.entities.push(viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(lon, lat, h + beamH + 10),
      label: {
        text: 'START / FINISH\nOKAKENアスリートフィールド',
        font: '700 14px "Rajdhani", "Noto Sans JP", sans-serif',
        fillColor: orange,
        showBackground: true,
        backgroundColor: Cesium.Color.fromCssColorString('rgba(20,10,0,0.82)'),
        backgroundPadding: new Cesium.Cartesian2(10, 6),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
      },
    }));
  },

  filter: 'course',

  /** 'course' = course intersections only, 'all' = also intersections of the regulation map. */
  setFilter(mode) {
    this.filter = mode;
    this.setVisible(this.on !== false);
  },

  setVisible(on) {
    this.on = on;
    for (const e of this.entities) e.show = on && !(e._tmlOffCourse && this.filter === 'course');
  },
};
