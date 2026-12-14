// From Higashikurume Urban Lab. Ground-following paths: draping, and constant-speed positions with a sideways offset.
import { KX, KY } from '../data/road-network.js';

function densify(coords, step) {
  const out = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const [a, b] = [coords[i - 1], coords[i]];
    const n = Math.max(1, Math.ceil(Math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

export function drape(C, coords, height, lift, step = 25) {
  return densify(coords, step).map(([x, y]) => C.Cartesian3.fromDegrees(x, y, height(x, y) + lift));
}

export class Path {
  constructor(C, coords, height, lift, step = 30) {
    const pts = densify(coords, step); const n = pts.length;
    this.n = n; this.s = new Float64Array(n); this.p = new Float64Array(n * 3);
    this.d = new Float64Array(n * 3); this.l = new Float64Array(n * 3); // per segment: direction and left unit vectors
    const a = new C.Cartesian3(); const b = new C.Cartesian3(); const up = new C.Cartesian3(); const v = new C.Cartesian3();
    pts.forEach(([x, y], i) => { C.Cartesian3.pack(C.Cartesian3.fromDegrees(x, y, height(x, y) + lift, undefined, a), this.p, i * 3); });
    this.dirs = [];
    for (let i = 0; i < n - 1; i++) {
      C.Cartesian3.unpack(this.p, i * 3, a); C.Cartesian3.unpack(this.p, i * 3 + 3, b);
      this.s[i + 1] = this.s[i] + Math.max(1e-3, C.Cartesian3.distance(a, b));
      C.Cartesian3.normalize(C.Cartesian3.subtract(b, a, v), v); C.Cartesian3.normalize(a, up);
      C.Cartesian3.pack(v, this.d, i * 3);
      const fwd = C.Cartesian3.clone(v);
      this.dirs.push([fwd, C.Cartesian3.negate(v, new C.Cartesian3())]);
      C.Cartesian3.pack(C.Cartesian3.normalize(C.Cartesian3.cross(up, v, v), v), this.l, i * 3);
    }
    this.length = this.s[n - 1];
  }

  /** s metres from the start of travel; dir 1 travels the path backwards. Returns the segment index. */
  at(s, dir, left, out) {
    const x = dir ? this.length - s : s;
    let lo = 0; let hi = this.n - 2;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.s[m] <= x) lo = m; else hi = m - 1; }
    const u = (x - this.s[lo]) / (this.s[lo + 1] - this.s[lo]); const k = lo * 3; const off = dir ? -left : left; const { p, l } = this;
    out.x = p[k] + (p[k + 3] - p[k]) * u + l[k] * off;
    out.y = p[k + 1] + (p[k + 4] - p[k + 1]) * u + l[k + 1] * off;
    out.z = p[k + 2] + (p[k + 5] - p[k + 2]) * u + l[k + 2] * off;
    return lo;
  }
}
