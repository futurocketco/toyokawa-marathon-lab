// Measuring spots: virtual AI cameras (icon + name + vehicles per hour) and 3D columns. From Higashikurume Urban Lab;
// new here: labels that would cover each other are hidden, values after a closure, numbered candidate sites.
import { CONFIG } from '../config.js';
import { heightSampler } from '../core/terrain-gsi.js';
import { takeBox } from '../core/declutter.js';
import { edgeState } from '../sim/detour.js';

const ACCENT = '#ffd166'; const ICON = 24; const DY = 2;
const COLUMN = 2500; // vehicles per hour drawn COLUMN_M high
const COLUMN_M = 800; const COLUMN_MAX = 1000; const RADIUS = 30;

function cameraIcon(on) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
  g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fillStyle = on ? ACCENT : 'rgba(6,14,28,0.94)'; g.fill(); g.lineWidth = 4; g.strokeStyle = ACCENT; g.stroke();
  g.fillStyle = on ? '#0a1220' : ACCENT; g.beginPath(); g.roundRect(15, 23, 24, 18, 4); g.fill();
  g.beginPath(); g.moveTo(41, 30); g.lineTo(50, 24); g.lineTo(50, 40); g.lineTo(41, 34); g.closePath(); g.fill();
  return c;
}

export const spotsLayer = {
  id: 'spots', // 'cameras' are the runner-counting cameras of the MARATHON tab
  items: [],
  selected: null,

  async init(ctx) {
    const { net, spots, feed } = await ctx.traffic; const { Cesium: C, viewer, state, bus } = ctx; const h = this.h = await heightSampler();
    Object.assign(this, { C, viewer, net, feed, state, sim: ctx.sim });
    this.icons = { on: cameraIcon(true), off: cameraIcon(false) };
    this.billboards = viewer.scene.primitives.add(new C.BillboardCollection({ scene: viewer.scene }));
    this.labels = viewer.scene.primitives.add(new C.LabelCollection({ scene: viewer.scene }));
    this.columns = viewer.scene.primitives.add(new C.PrimitiveCollection());
    this.cands = viewer.scene.primitives.add(new C.LabelCollection({ scene: viewer.scene })); this.cands.show = false;
    this.billboards.show = this.labels.show = !!this.on; this.columns.show = !!this.colOn; this.size = new C.Cartesian3();
    for (const s of [...spots].sort((a, b) => !!b.main - !!a.main)) { // main points keep their label first
      const ground = h(s.lon, s.lat);
      const position = C.Cartesian3.fromDegrees(s.lon, s.lat, ground + 10);
      const common = { position, disableDepthTestDistance: Number.POSITIVE_INFINITY, eyeOffset: new C.Cartesian3(0, 0, -40) };
      const icon = this.billboards.add({ ...common, width: ICON, height: ICON, pixelOffset: new C.Cartesian2(0, DY), id: { kind: 'spot', id: s.id } });
      icon.setImage('spot-off', this.icons.off);
      const text = (dy, font, color, bg) => this.labels.add({ ...common, text: ' ', font, fillColor: C.Color.fromCssColorString(color), showBackground: true, backgroundColor: new C.Color(0.02, 0.05, 0.1, bg), backgroundPadding: new C.Cartesian2(6, 3), pixelOffset: new C.Cartesian2(ICON / 2 + 4, dy), horizontalOrigin: C.HorizontalOrigin.LEFT, verticalOrigin: C.VerticalOrigin.CENTER });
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
        geometryInstances: new C.GeometryInstance({ geometry: geo, modelMatrix: C.Matrix4.fromTranslation(new C.Cartesian3(0, 0, 0.5)), id: { kind: 'spot', id: it.s.id }, attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(C.Color.fromCssColorString(CONFIG.modes.car.glow).withAlpha(0.88)) } }),
        appearance: new C.PerInstanceColorAppearance({ translucent: true, closed: true }), asynchronous: false, show: false,
      }));
    }
  },

  /** Vehicles of the last hour (TRAFFIC), or per hour before / after the closure (SIMULATION). */
  update(t, day) {
    if (!this.items.length || !(this.on || this.colOn)) return;
    const { state, net, feed } = this; const r = state.tab === 'simulation' ? this.sim().at(t, day) : null;
    for (const it of this.items) {
      const e = net.edges[it.s.edge]; const x = r && edgeState(r, e); const closed = !!x && state.simView !== 'base' && x.closed;
      const n = Math.round(x ? (state.simView === 'base' ? x.base : x.after) : feed.last(it.s.id, 'car', 3600, t, day).reduce((a, b) => a + b, 0));
      it.value = n; it.target = Math.max(2, Math.min(COLUMN_MAX, (n / COLUMN) * COLUMN_M));
      const text = closed ? '通行止め' : `${n.toLocaleString('ja-JP')} 台/h${e.published || net.isMeasured(e, day) ? '' : '（仮定）'}`;
      if (text !== it.text) { if (it.text) it.pulse = performance.now(); it.text = text; it.label.text = text; }
    }
  },

  _frame() {
    if (!this.on && !this.colOn) return;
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
    for (const it of this.items) { const on = it.s.id === id; it.icon.setImage(on ? 'spot-on' : 'spot-off', on ? this.icons.on : this.icons.off); }
  },

  /** Hides labels that would cover an earlier one; the icons always stay. */
  declutter() {
    if (!this.on) return;
    for (const it of [...this.items].sort((a, b) => (b.s.id === this.selected) - (a.s.id === this.selected))) {
      const w = this.C.SceneTransforms.worldToWindowCoordinates(this.viewer.scene, it.position, this._win); it.at = w ? [w.x, w.y] : null;
      it.w = 12 + Math.max(it.s.name.length * 11.5, (it.text || '').length * 9.5);
      it.shown = !!w && takeBox(w.x - 12, w.y - 18, it.w + 28, 38); it.name.show = it.label.show = it.shown;
    }
  },

  /** The chips are drawn in front of everything, so they are hit-tested in screen space first. */
  hitTest({ x, y }) {
    if (!this.on) return null;
    for (const it of this.items) { const p = it.at; if (p && (Math.hypot(x - p[0], y - p[1] - DY) < 15 || (it.shown && x > p[0] && x < p[0] + 16 + it.w && Math.abs(y - p[1] - DY) < 19))) return it.s.id; }
    return null;
  },

  /** Numbered candidate sites (indicator "データの有無"). */
  setCandidates(list) {
    const { C } = this; if (!this.cands) return; this.cands.removeAll(); this.cands.show = !!list;
    (list || []).forEach((c, i) => this.cands.add({ position: C.Cartesian3.fromDegrees(...c.pos, this.h(...c.pos) + 10), text: `候補${i + 1}`, font: '700 13px "Noto Sans JP", sans-serif', fillColor: C.Color.fromCssColorString('#0a1220'), showBackground: true, backgroundColor: C.Color.fromCssColorString('#ffd84d'), backgroundPadding: new C.Cartesian2(7, 4), horizontalOrigin: C.HorizontalOrigin.CENTER, verticalOrigin: C.VerticalOrigin.CENTER, disableDepthTestDistance: Number.POSITIVE_INFINITY, id: { kind: 'candidate', id: i } }));
  },
  setVisible(on) { this.on = on; if (this.billboards) { this.billboards.show = on; this.labels.show = on; } },
  setColumns(on) { this.colOn = on; if (this.columns) this.columns.show = on; },
};
export const columnsLayer = { id: 'columns', async init() {}, setVisible(on) { spotsLayer.setColumns(on); } };
