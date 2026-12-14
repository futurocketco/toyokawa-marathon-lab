// Vehicle heat map (after Higashikurume Urban Lab, where it shows pedestrians around the cameras): the hourly volume
// of every road, smoothed over about 130 m.
import { KX, KY, metres } from '../data/road-network.js';

const RECT = [137.334, 34.803, 137.418, 34.859]; const W = 220; const H = Math.round((W * (RECT[3] - RECT[1]) * KY) / ((RECT[2] - RECT[0]) * KX));
const CELL = ((RECT[2] - RECT[0]) * KX) / W; const SIGMA = 130 / CELL;
export const HEAT_STOPS = [[0, 60, 20, 110, 0], [0.12, 92, 40, 170, 0.35], [0.35, 190, 50, 160, 0.6], [0.65, 255, 110, 110, 0.75], [1, 255, 225, 150, 0.88]];
const ramp = new Uint8ClampedArray(256 * 4);
for (let i = 0; i < 256; i++) {
  const v = i / 255; const k = Math.max(1, HEAT_STOPS.findIndex((s) => s[0] >= v)); const a = HEAT_STOPS[k - 1]; const b = HEAT_STOPS[k]; const u = (v - a[0]) / (b[0] - a[0]);
  for (let c = 0; c < 4; c++) ramp[i * 4 + c] = (a[c + 1] + (b[c + 1] - a[c + 1]) * u) * (c === 3 ? 255 : 1);
}

export const heatmapLayer = {
  id: 'trafficHeat', // 'heatmap' is a planned layer of the MARATHON tab
  async init(ctx) {
    const { net } = await ctx.traffic; const { Cesium: C, viewer, state } = ctx;
    Object.assign(this, { C, net, state, sim: ctx.sim });
    // grid cells under every road: [cell, length in cells, ...]
    this.cells = net.edges.map((e) => {
      const out = [];
      for (let i = 1; i < e.g.length; i++) {
        const [a, b] = [e.g[i - 1], e.g[i]]; const L = metres(a, b); const n = Math.max(1, Math.ceil(L / CELL));
        for (let k = 0; k < n; k++) {
          const f = (k + 0.5) / n; const x = Math.floor(((a[0] + (b[0] - a[0]) * f - RECT[0]) / (RECT[2] - RECT[0])) * W); const y = Math.floor(((RECT[3] - a[1] - (b[1] - a[1]) * f) / (RECT[3] - RECT[1])) * H);
          if (x >= 0 && y >= 0 && x < W && y < H) out.push(y * W + x, L / n / CELL);
        }
      }
      return out;
    });
    this.R = Math.ceil(SIGMA * 2.6); this.kernel = Array.from({ length: 2 * this.R + 1 }, (_, i) => Math.exp(-((i - this.R) ** 2) / (2 * SIGMA * SIGMA)));
    this.full = this._grid((a) => net.flow(a.e, a.dir, 17.5 * 3600, 'weekday')).reduce((m, v) => Math.max(m, v), 1) * 0.75; // one scale for all hours
    this.canvas = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; }); this.flip = 0;
    this.material = new C.Material({ fabric: { type: 'Image', uniforms: { image: this.canvas[0], repeat: new C.Cartesian2(1, 1) } }, translucent: true });
    this.prim = viewer.scene.groundPrimitives.add(new C.GroundPrimitive({
      geometryInstances: new C.GeometryInstance({ geometry: new C.RectangleGeometry({ rectangle: C.Rectangle.fromDegrees(...RECT), vertexFormat: C.EllipsoidSurfaceAppearance.VERTEX_FORMAT }) }),
      appearance: new C.EllipsoidSurfaceAppearance({ material: this.material, aboveGround: false }), classificationType: C.ClassificationType.TERRAIN, show: false,
    }));
  },
  _grid(flow) {
    const { kernel, R } = this; const g = new Float32Array(W * H);
    for (const e of this.net.edges) { const v = e.arcs.reduce((s, a) => s + flow(a), 0); const c = this.cells[e.id]; for (let i = 0; i < c.length; i += 2) g[c[i]] += v * c[i + 1]; }
    const blur = (src, dx, dy) => {
      const o = new Float32Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = src[y * W + x]; if (v) for (let i = -R; i <= R; i++) { const X = x + i * dx; const Y = y + i * dy; if (X >= 0 && Y >= 0 && X < W && Y < H) o[Y * W + X] += v * kernel[i + R]; } }
      return o;
    };
    return blur(blur(g, 1, 0), 0, 1);
  },
  update(t) {
    if (!this.prim || !this.on) return;
    const { state, net } = this; const r = state.tab === 'simulation' ? this.sim().at(t, state.day) : null;
    const key = `${Math.floor(t / 300)}|${state.day}|${state.tab}|${state.simView}|${state.assumed}|${net.version}|${r ? this.sim().model.sig : ''}`; if (key === this.key) return; this.key = key;
    const f = this._grid(r ? (a) => (state.simView === 'base' ? r.base : r.flow)[a.key] : (a) => (net.shown(a.e, state) ? net.flow(a.e, a.dir, t, state.day) : 0));
    this.flip ^= 1; const c = this.canvas[this.flip]; const g = c.getContext('2d'); const im = g.createImageData(W, H);
    for (let q = 0; q < f.length; q++) { const v = Math.min(255, Math.round((f[q] / this.full) ** 0.8 * 255)) * 4; for (let j = 0; j < 4; j++) im.data[q * 4 + j] = ramp[v + j]; }
    g.putImageData(im, 0, 0); this.material.uniforms.image = c;
  },
  setVisible(on) { this.on = on; this.key = ''; if (this.prim) this.prim.show = on; },
};
