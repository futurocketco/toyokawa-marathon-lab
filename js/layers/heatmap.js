// Pedestrian + bicycle heat map: Gaussian interpolation of the counts at the measuring spots.
import { KX, KY } from '../data/road-network.js';

const RECT = [139.482, 35.729, 139.553, 35.778]; const W = 220; const H = Math.round((W * (RECT[3] - RECT[1]) * KY) / ((RECT[2] - RECT[0]) * KX));
const SIGMA = 260; const FULL = 2200; // m; people per hour for the top of the scale
export const HEAT_STOPS = [[0, 60, 20, 110, 0], [0.12, 92, 40, 170, 0.35], [0.35, 190, 50, 160, 0.6], [0.65, 255, 110, 110, 0.75], [1, 255, 225, 150, 0.88]];
const ramp = new Uint8ClampedArray(256 * 4);
for (let i = 0; i < 256; i++) {
  const v = i / 255; const k = Math.max(1, HEAT_STOPS.findIndex((s) => s[0] >= v)); const a = HEAT_STOPS[k - 1]; const b = HEAT_STOPS[k]; const u = (v - a[0]) / (b[0] - a[0]);
  for (let c = 0; c < 4; c++) ramp[i * 4 + c] = (a[c + 1] + (b[c + 1] - a[c + 1]) * u) * (c === 3 ? 255 : 1);
}

export const heatmapLayer = {
  id: 'heatmap',
  async init({ Cesium: C, viewer, spots, feed }) {
    Object.assign(this, { C, feed, spots });
    this.kernel = spots.map((s) => {
      const k = new Float32Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const dx = (RECT[0] + ((x + 0.5) / W) * (RECT[2] - RECT[0]) - s.lon) * KX; const dy = (RECT[3] - ((y + 0.5) / H) * (RECT[3] - RECT[1]) - s.lat) * KY;
        k[y * W + x] = Math.exp(-(dx * dx + dy * dy) / (2 * SIGMA * SIGMA));
      }
      return k;
    });
    this.canvas = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; }); this.flip = 0;
    this.material = new C.Material({ fabric: { type: 'Image', uniforms: { image: this.canvas[0], repeat: new C.Cartesian2(1, 1) } }, translucent: true });
    this.prim = viewer.scene.groundPrimitives.add(new C.GroundPrimitive({
      geometryInstances: new C.GeometryInstance({ geometry: new C.RectangleGeometry({ rectangle: C.Rectangle.fromDegrees(...RECT), vertexFormat: C.EllipsoidSurfaceAppearance.VERTEX_FORMAT }) }),
      appearance: new C.EllipsoidSurfaceAppearance({ material: this.material, aboveGround: false }), classificationType: C.ClassificationType.TERRAIN, show: false,
    }));
  },
  update(t, day) {
    if (!this.prim || !this.on) return;
    const key = `${Math.floor(t / 300)}|${day}|${this.feed.top?.name}`; if (key === this.key) return; this.key = key;
    const f = new Float32Array(W * H);
    this.spots.forEach((s, i) => { let n = 0; for (const m of ['ped', 'bike']) { const [a, b] = this.feed.last(s.id, m, 3600, t, day); n += a + b; } const w = Math.sqrt(n / FULL); const k = this.kernel[i]; for (let q = 0; q < f.length; q++) f[q] += w * k[q]; });
    this.flip ^= 1; const c = this.canvas[this.flip]; const g = c.getContext('2d'); const im = g.createImageData(W, H);
    for (let q = 0; q < f.length; q++) { const v = Math.min(255, Math.round(f[q] * 255)) * 4; im.data[q * 4] = ramp[v]; im.data[q * 4 + 1] = ramp[v + 1]; im.data[q * 4 + 2] = ramp[v + 2]; im.data[q * 4 + 3] = ramp[v + 3]; }
    g.putImageData(im, 0, 0); this.material.uniforms.image = c;
  },
  setVisible(on) { this.on = on; this.key = ''; if (this.prim) this.prim.show = on; },
};
