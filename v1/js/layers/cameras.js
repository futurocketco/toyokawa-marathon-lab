// Virtual AI cameras at key intersections: icon + cumulative pass count, driven by a camera feed.
import { ellipsoidHeight } from '../core/terrain-gsi.js';

const ACCENT = '#ffd166';
const CHIP_Y = 24; // px below the intersection dot (its name label sits above)
const ICON = 26;

function cameraIcon(selected) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2);
  g.fillStyle = selected ? ACCENT : 'rgba(6,14,28,0.92)'; g.fill();
  g.lineWidth = 4; g.strokeStyle = ACCENT; g.stroke();
  const ink = selected ? '#0a1220' : ACCENT;
  g.fillStyle = ink;
  g.beginPath(); g.roundRect(15, 23, 24, 18, 4); g.fill();
  g.beginPath(); g.moveTo(41, 30); g.lineTo(50, 24); g.lineTo(50, 40); g.lineTo(41, 34); g.closePath(); g.fill();
  return c;
}

export const camerasLayer = {
  id: 'cameras',
  label: 'AIカメラ',
  group: 'sensors',
  defaultVisible: true,
  cameras: [],
  items: [],
  feed: null,
  selected: null,

  async init({ Cesium: C, viewer, bus }) {
    this.C = C;
    this.viewer = viewer;
    const gj = await fetch('data/cameras.geojson').then((r) => { if (!r.ok) throw new Error(`cameras.geojson: HTTP ${r.status}`); return r.json(); });
    this.icons = { on: cameraIcon(true), off: cameraIcon(false) };
    this.billboards = viewer.scene.primitives.add(new C.BillboardCollection({ scene: viewer.scene }));
    this.labels = viewer.scene.primitives.add(new C.LabelCollection({ scene: viewer.scene }));
    for (const f of gj.features) {
      const [lon, lat] = f.geometry.coordinates;
      const position = C.Cartesian3.fromDegrees(lon, lat, (await ellipsoidHeight(lon, lat)) + 8);
      const common = { position, disableDepthTestDistance: Number.POSITIVE_INFINITY, eyeOffset: new C.Cartesian3(0, 0, -17) };
      const icon = this.billboards.add({ ...common, width: ICON, height: ICON, pixelOffset: new C.Cartesian2(0, CHIP_Y) });
      icon.setImage('cam-off', this.icons.off);
      const label = this.labels.add({
        ...common,
        text: '0',
        font: '700 13px "JetBrains Mono", "Noto Sans JP", monospace',
        fillColor: C.Color.fromCssColorString('#fff4d6'),
        showBackground: true,
        backgroundColor: new C.Color(0.02, 0.05, 0.1, 0.82),
        backgroundPadding: new C.Cartesian2(6, 4),
        pixelOffset: new C.Cartesian2(ICON / 2 + 7, CHIP_Y),
        horizontalOrigin: C.HorizontalOrigin.LEFT,
        verticalOrigin: C.VerticalOrigin.CENTER,
      });
      this.cameras.push(f.properties);
      this.items.push({ id: f.properties.id, position, icon, label, count: 0, pulse: -Infinity });
    }
    this._win = new C.Cartesian2();
    bus.on('clock:tick', (t) => this.update(t));
    bus.on('clock:frame', () => this._animate());
  },

  setFeed(feed) { this.feed = feed; },
  byId(id) { return this.cameras.find((c) => c.id === id); },

  update(t) {
    if (!this.feed || this.on === false) return;
    for (const it of this.items) {
      const n = this.feed.countAt(it.id, t).total;
      if (n === it.count) continue;
      if (n > it.count) it.pulse = performance.now();
      it.count = n;
      it.label.text = n.toLocaleString('ja-JP');
    }
  },

  /** Short icon "blink" while people are being counted. */
  _animate() {
    if (this.on === false) return;
    const now = performance.now();
    for (const it of this.items) {
      const k = Math.max(0, 1 - (now - it.pulse) / 400);
      const scale = (it.id === this.selected ? 1.25 : 1) + 0.18 * k;
      if (it.icon.scale !== scale) it.icon.scale = scale;
    }
  },

  select(id) {
    if (id === this.selected) return;
    this.selected = id;
    for (const it of this.items) {
      const on = it.id === id;
      it.icon.setImage(on ? 'cam-on' : 'cam-off', on ? this.icons.on : this.icons.off);
    }
    document.querySelectorAll('.cam-tile').forEach((b) => b.classList.toggle('on', b.dataset.cam === id));
  },

  /** Screen boxes of the visible chips (CSS px). */
  boxes() {
    if (this.on === false) return [];
    const out = [];
    for (const it of this.items) {
      const w = this.C.SceneTransforms.worldToWindowCoordinates(this.viewer.scene, it.position, this._win);
      if (w) out.push({ id: it.id, x: w.x - ICON / 2, w: ICON + 14 + it.label.text.length * 8 + 8, top: w.y + CHIP_Y - ICON / 2, h: ICON });
    }
    return out;
  },

  hitTest({ x, y }) {
    return this.boxes().find((b) => x >= b.x - 3 && x <= b.x + b.w + 3 && y >= b.top - 3 && y <= b.top + b.h + 3)?.id ?? null;
  },

  setVisible(on) {
    this.on = on;
    if (!this.billboards) return;
    this.billboards.show = on;
    this.labels.show = on;
  },
};
