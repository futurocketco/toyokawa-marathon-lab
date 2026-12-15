// Pre-computed lookup tables along a course: distance (m) -> ECEF position + left-lateral unit vector.
// Built once per course; runner updates are then O(1) per runner per frame.

export class CourseGeometry {
  /**
   * @param {object} Cesium
   * @param {Array<[number,number]>} coords  lon/lat (densified)
   * @param {number[]} heights  ellipsoidal ground heights (m) per coord
   * @param {number} lift  metres above ground for runner points
   * @param {number} step  table resolution (m)
   */
  constructor(Cesium, coords, heights, { lift = 4, step = 2 } = {}) {
    this.step = step;
    const n = coords.length;
    const pts = coords.map(([lon, lat], i) => Cesium.Cartesian3.fromDegrees(lon, lat, heights[i] + lift));
    const cum = new Float64Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Cesium.Cartesian3.distance(pts[i - 1], pts[i]);
    this.length = cum[n - 1];
    this.cum = cum;
    this.coords = coords;

    const m = Math.floor(this.length / step) + 2;
    this.pos = new Float64Array(m * 3);
    this.lat = new Float64Array(m * 3);
    this.tan = new Float64Array(m * 3); // unit travel direction (ECEF)
    const ell = Cesium.Ellipsoid.WGS84;
    const up = new Cesium.Cartesian3();
    const dir = new Cesium.Cartesian3();
    const left = new Cesium.Cartesian3();
    let j = 0;
    for (let k = 0; k < m; k++) {
      const s = Math.min(k * step, this.length);
      while (j < n - 2 && cum[j + 1] < s) j++;
      const seg = cum[j + 1] - cum[j] || 1;
      const t = (s - cum[j]) / seg;
      const a = pts[j];
      const b = pts[j + 1];
      this.pos[k * 3] = a.x + (b.x - a.x) * t;
      this.pos[k * 3 + 1] = a.y + (b.y - a.y) * t;
      this.pos[k * 3 + 2] = a.z + (b.z - a.z) * t;
      Cesium.Cartesian3.subtract(b, a, dir);
      if (Cesium.Cartesian3.magnitude(dir) < 1e-6) {
        // degenerate segment: reuse the previous direction
        if (k > 0) { for (let q = 0; q < 3; q++) { this.tan[k * 3 + q] = this.tan[k * 3 - 3 + q]; this.lat[k * 3 + q] = this.lat[k * 3 - 3 + q]; } }
        continue;
      }
      ell.geodeticSurfaceNormal(a, up);
      Cesium.Cartesian3.cross(up, dir, left);
      Cesium.Cartesian3.normalize(dir, dir);
      this.tan[k * 3] = dir.x;
      this.tan[k * 3 + 1] = dir.y;
      this.tan[k * 3 + 2] = dir.z;
      Cesium.Cartesian3.normalize(left, left);
      this.lat[k * 3] = left.x;
      this.lat[k * 3 + 1] = left.y;
      this.lat[k * 3 + 2] = left.z;
    }
    this.m = m;
    // direction id: increments only where the travel direction turns by > ~2 deg,
    // so per-runner orientation needs updating only when its id changes
    this.dirId = new Int32Array(m);
    let id = 0;
    for (let k = 1; k < m; k++) {
      const i = k * 3;
      const dot = this.tan[i] * this.tan[i - 3] + this.tan[i + 1] * this.tan[i - 2] + this.tan[i + 2] * this.tan[i - 1];
      if (dot < 0.9994) id++;
      this.dirId[k] = id;
    }
  }

  /** Direction id at distance s (see dirId). */
  dirIdAt(s) {
    return this.dirId[Math.min(Math.floor(Math.max(0, s) / this.step), this.m - 2)];
  }

  /** Write position at distance s with lateral offset (m, + = left of travel) into `out` (Cartesian3). */
  positionAt(s, lateral, out) {
    const f = Math.max(0, Math.min(s, this.length)) / this.step;
    const k = Math.min(Math.floor(f), this.m - 2);
    const t = f - k;
    const p = this.pos;
    const l = this.lat;
    const i = k * 3;
    out.x = p[i] + (p[i + 3] - p[i]) * t + l[i] * lateral;
    out.y = p[i + 1] + (p[i + 4] - p[i + 1]) * t + l[i + 1] * lateral;
    out.z = p[i + 2] + (p[i + 5] - p[i + 2]) * t + l[i + 2] * lateral;
    return out;
  }

  /** Write unit travel direction at distance s into `out`. */
  directionAt(s, out) {
    const k = Math.min(Math.floor(Math.max(0, s) / this.step), this.m - 2) * 3;
    out.x = this.tan[k]; out.y = this.tan[k + 1]; out.z = this.tan[k + 2];
    return out;
  }

  /** All along-course distances where the course passes within `radius` m of (lon,lat). */
  passesNear(lon, lat, radius = 25, minGap = 150) {
    const kx = 111320 * Math.cos((lat * Math.PI) / 180);
    const ky = 110540;
    const hits = [];
    for (let i = 0; i < this.coords.length; i++) {
      const d = Math.hypot((this.coords[i][0] - lon) * kx, (this.coords[i][1] - lat) * ky);
      if (d <= radius) hits.push({ s: this.cum[i], d });
    }
    const passes = [];
    for (const h of hits) {
      const last = passes[passes.length - 1];
      if (last && h.s - last.sEnd < minGap) {
        last.sEnd = h.s;
        if (h.d < last.d) { last.d = h.d; last.s = h.s; }
      } else passes.push({ s: h.s, sEnd: h.s, d: h.d });
    }
    return passes.map((p) => p.s);
  }

  /** Nearest along-course distance and its planar distance (m) to (lon,lat). */
  nearest(lon, lat) {
    const kx = 111320 * Math.cos((lat * Math.PI) / 180);
    const ky = 110540;
    let best = { s: 0, d: Infinity };
    for (let i = 0; i < this.coords.length; i++) {
      const d = Math.hypot((this.coords[i][0] - lon) * kx, (this.coords[i][1] - lat) * ky);
      if (d < best.d) best = { s: this.cum[i], d };
    }
    return best;
  }
}
