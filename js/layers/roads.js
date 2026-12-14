// Road load: line width = vehicles per hour, colour = load against the assumed capacity.
// In simulation mode the same lines show before / after / difference.
import { CONFIG } from '../config.js';
import { heightSampler } from '../core/terrain-gsi.js';
import { drape } from '../core/path.js';

const DIFF = ['#8a5cf6', '#b36bff', '#e07bff', '#ffa3f0'];
export const DIFF_STEPS = [10, 50, 150, 300];

export const roadsLayer = {
  id: 'roads',
  view: 'base', // base | after | diff
  impact: null,

  async init({ Cesium: C, viewer, net }) {
    this.C = C; this.net = net;
    const h = await heightSampler();
    this.lines = viewer.scene.primitives.add(new C.PolylineCollection());
    const { colors } = CONFIG.load;
    this.mat = Object.fromEntries([...colors, ...DIFF].map((c) => [c, C.Color.fromCssColorString(c)]));
    this.items = net.edges.map((e) => {
      const positions = drape(C, e.g, h, 5, 25);
      const line = this.lines.add({ positions, width: 3, material: C.Material.fromType('Color', { color: this.mat[colors[0]].withAlpha(0.8) }), id: { kind: 'road', id: e.id } });
      return { e, line, key: '' };
    });
  },

  value(e, t, day) {
    const dirs = e.one ? [0] : [0, 1];
    let v = 0; let add = 0; let ratio = 0;
    for (const d of dirs) {
      const f = this.net.flow(e, d, t, day); const a = this.impact ? this.addAt(e, d, t) : 0;
      v += f; add += a; ratio = Math.max(ratio, (f + (this.view === 'base' ? 0 : a)) / e.capacity);
    }
    return { v, add, ratio };
  },
  addAt(e, d, t) { return this.impact.add.get(e.id * 2 + d)[Math.min(23, Math.floor(t / 3600))]; },

  update(t, day) {
    if (!this.items || this.on === false) return;
    const { warn, over, colors } = CONFIG.load;
    for (const it of this.items) {
      const { v, add, ratio } = this.value(it.e, t, day);
      let color; let width; let alpha = 0.85; let show = true;
      if (this.view === 'diff' && this.impact) {
        const k = DIFF_STEPS.findLastIndex((s) => add >= s);
        show = k >= 0; color = DIFF[Math.max(0, k)]; width = 3 + 2.4 * Math.max(0, k);
      } else {
        color = colors[ratio >= over ? 2 : ratio >= warn ? 1 : 0];
        width = 1.5 + 8.5 * Math.sqrt(Math.min(1, (v + (this.view === 'after' ? add : 0)) / 2600));
      }
      if (it.e.id === this.selected) { width += 4; alpha = 1; show = true; }
      width = Math.round(width * 2) / 2;
      const key = `${color}|${width}|${alpha}|${show}`;
      if (key === it.key) continue;
      it.key = key;
      it.line.show = show; it.line.width = width;
      this.C.Color.clone(this.mat[color], it.line.material.uniforms.color); it.line.material.uniforms.color.alpha = alpha;
    }
  },

  setVisible(on) { this.on = on; if (this.lines) this.lines.show = on; for (const it of this.items || []) it.key = ''; },
};
