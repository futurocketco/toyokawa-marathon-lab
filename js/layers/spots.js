// Measuring spots: virtual AI cameras (icon + name + value) and 3D columns of the selected mode.
import { CONFIG } from '../config.js';
import { ellipsoidHeight } from '../core/terrain-gsi.js';

const ACCENT = '#ffd166'; const ICON = 24; const DY = 2;
const COLUMN = { ped: 2500, bike: 400, car: 2500 }; // value per hour drawn COLUMN_M high
const COLUMN_M = 800; const COLUMN_MAX = 1000; const RADIUS = 34;
const PLACE = { S02: [1, 34], S03: [-1, 0], S04: [-1, 0] }; // crowded centre: label side and shift (px)


function cameraIcon(on) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
  g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fillStyle = on ? ACCENT : 'rgba(6,14,28,0.94)'; g.fill(); g.lineWidth = 4; g.strokeStyle = ACCENT; g.stroke();
  g.fillStyle = on ? '#0a1220' : ACCENT; g.beginPath(); g.roundRect(15, 23, 24, 18, 4); g.fill();
  g.beginPath(); g.moveTo(41, 30); g.lineTo(50, 24); g.lineTo(50, 40); g.lineTo(41, 34); g.closePath(); g.fill();
  return c;
}

export const spotsLayer = {
  id: 'cameras',
  items: [],
  selected: null,

  async init({ Cesium: C, viewer, spots, feed, state, bus }) {
    Object.assign(this, { C, viewer, feed, state });
    this.icons = { on: cameraIcon(true), off: cameraIcon(false) };
    this.billboards = viewer.scene.primitives.add(new C.BillboardCollection({ scene: viewer.scene }));
    this.labels = viewer.scene.primitives.add(new C.LabelCollection({ scene: viewer.scene }));
    this.columns = viewer.scene.primitives.add(new C.PrimitiveCollection());
    this.scaleM = new C.Matrix4(); this.size = new C.Cartesian3();
    for (const s of spots) {
      const ground = await ellipsoidHeight(s.lon, s.lat);
      const position = C.Cartesian3.fromDegrees(s.lon, s.lat, ground + 10);
      const common = { position, disableDepthTestDistance: Number.POSITIVE_INFINITY, eyeOffset: new C.Cartesian3(0, 0, -40) };
      const icon = this.billboards.add({ ...common, width: ICON, height: ICON, pixelOffset: new C.Cartesian2(0, DY), id: { kind: 'spot', id: s.id } });
      icon.setImage('cam-off', this.icons.off);
      const [side, shift] = PLACE[s.id] || [1, 0];
      const text = (dy, font, color, bg) => this.labels.add({ ...common, text: ' ', font, fillColor: C.Color.fromCssColorString(color), showBackground: true, backgroundColor: new C.Color(0.02, 0.05, 0.1, bg), backgroundPadding: new C.Cartesian2(6, 3), pixelOffset: new C.Cartesian2(side * (ICON / 2 + 4), dy + shift), horizontalOrigin: side > 0 ? C.HorizontalOrigin.LEFT : C.HorizontalOrigin.RIGHT, verticalOrigin: C.VerticalOrigin.CENTER });
      const name = text(DY - 9, '600 11.5px "Noto Sans JP", sans-serif', '#dcebfa', 0.84); name.text = s.name;
      const label = text(DY + 9, '700 13px "JetBrains Mono", "Noto Sans JP", monospace', '#fff4d6', 0.84);
      this.items.push({ s, ground, position, icon, name, label, frame: C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(s.lon, s.lat, ground)), h: 0, key: '', pulse: -1e9 });
    }
    this._buildColumns();
    this._win = new C.Cartesian2();
    bus.on('clock:frame', () => this._frame());
  },

  _buildColumns() {
    const { C } = this;
    for (const it of this.items) {
      const geo = new C.CylinderGeometry({ length: 1, topRadius: 1, bottomRadius: 1, slices: 24, vertexFormat: C.PerInstanceColorAppearance.VERTEX_FORMAT });
      it.col = this.columns.add(new C.Primitive({
        geometryInstances: new C.GeometryInstance({ geometry: geo, modelMatrix: C.Matrix4.fromTranslation(new C.Cartesian3(0, 0, 0.5)), id: { kind: 'spot', id: it.s.id }, attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(C.Color.fromCssColorString(CONFIG.modes[this.state.metric].glow).withAlpha(0.88)) } }),
        appearance: new C.PerInstanceColorAppearance({ translucent: true, closed: true }), asynchronous: false, show: false,
      }));
    }
  },

  /** People or vehicles in the last hour. */
  update(t, day) {
    if (!this.items.length) return;
    const { metric } = this.state; const { unit, glow } = CONFIG.modes[metric];
    for (const it of this.items) {
      const none = metric === 'car' && it.s.edge == null;
      const [a, b] = this.feed.last(it.s.id, metric, 3600, t, day); const n = Math.round(a + b);
      it.value = n; it.target = none ? 0 : Math.max(2, Math.min(COLUMN_MAX, (n / COLUMN[metric]) * COLUMN_M));
      const key = `${metric}|${n}`;
      if (key !== it.key) { if (n && it.key) it.pulse = performance.now(); it.key = key; it.label.text = none ? '歩行者空間' : `${n.toLocaleString('ja-JP')} ${unit}/時`; }
      if (it.metric !== metric && it.col.ready) { it.metric = metric; it.col.getGeometryInstanceAttributes(it.col._instanceIds?.[0] ?? this._id(it)).color = this.C.ColorGeometryInstanceAttribute.toValue(this.C.Color.fromCssColorString(glow).withAlpha(0.88)); }
    }
  },
  _id(it) { return it.col.geometryInstances?.id; },

  _frame() {
    if (this.on === false && !this.colOn) return;
    const now = performance.now();
    for (const it of this.items) {
      const s = (it.s.id === this.selected ? 1.25 : 1) + 0.14 * Math.max(0, 1 - (now - it.pulse) / 350);
      if (it.icon.scale !== s) it.icon.scale = s;
      if (!this.colOn || it.target == null) continue;
      const d = it.target - it.h; if (Math.abs(d) < 0.3 && it.drawn) continue;
      it.h += d * 0.15; it.drawn = true;
      this.size.x = RADIUS; this.size.y = RADIUS; this.size.z = Math.max(0.1, it.h);
      it.col.modelMatrix = this.C.Matrix4.multiplyByScale(it.frame, this.size, it.col.modelMatrix.equals(this.C.Matrix4.IDENTITY) ? new this.C.Matrix4() : it.col.modelMatrix);
      it.col.show = it.target > 0;
    }
  },

  select(id) {
    this.selected = id;
    for (const it of this.items) { const on = it.s.id === id; it.icon.setImage(on ? 'cam-on' : 'cam-off', on ? this.icons.on : this.icons.off); }
  },

  /** The chips are drawn in front of everything, so they are hit-tested in screen space first. */
  hitTest({ x, y }) {
    if (this.on === false) return null;
    for (const it of this.items) {
      const w = this.C.SceneTransforms.worldToWindowCoordinates(this.viewer.scene, it.position, this._win);
      if (!w) continue;
      const [side, shift] = PLACE[it.s.id] || [1, 0]; const dx = (x - w.x) * side; const dy = y - w.y - DY;
      if (Math.hypot(dx, dy) < 15 || (dx > 12 && dx < 16 + Math.max(it.s.name.length * 12, 70) && Math.abs(dy - shift) < 19)) return it.s.id;
    }
    return null;
  },
  setVisible(on) { this.on = on; if (this.billboards) { this.billboards.show = on; this.labels.show = on; } },
  setColumns(on) { this.colOn = on; if (this.columns) this.columns.show = on; },
};
