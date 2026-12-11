// 3,200 simulated runners drawn with a single PointPrimitiveCollection (no per-runner Entity).
import { CourseGeometry } from '../sim/course-geometry.js';
import { RunnerSimulation } from '../sim/runner-model.js';

const FINISH_LINGER = 45; // s a finisher stays visible past the line

export const runnersLayer = {
  id: 'runners',
  label: 'ランナー（シミュレーション）',
  group: 'sim',
  defaultVisible: true,

  async init({ Cesium, viewer, bus, courseLayer }) {
    this.Cesium = Cesium;
    this.viewer = viewer;
    // Course geometry tables (shared with stats / regulation estimates)
    const courses = courseLayer.courses.map((c) => ({
      id: c.id,
      props: c.props,
      color: c.color,
      geom: new CourseGeometry(Cesium, c.ground.coords, c.ground.heights, { lift: 4, step: 2 }),
    }));
    this.sim = new RunnerSimulation(courses);
    this.geoms = courses.map((c) => c.geom);

    const pts = new Cesium.PointPrimitiveCollection({ blendOption: Cesium.BlendOption.TRANSLUCENT });
    this.points = viewer.scene.primitives.add(pts);
    const scale = new Cesium.NearFarScalar(150, 2.2, 5000, 0.85);
    this.colors = courses.map((c) => ({
      run: Cesium.Color.lerp(c.color, Cesium.Color.WHITE, 0.55, new Cesium.Color()),
      wait: c.color.withAlpha(0.45),
      fin: Cesium.Color.WHITE.withAlpha(0.6),
      outline: c.color.withAlpha(0.9),
    }));
    this.prims = new Array(this.sim.n);
    for (let i = 0; i < this.sim.n; i++) {
      const col = this.colors[this.sim.course[i]];
      this.prims[i] = pts.add({
        position: new Cesium.Cartesian3(),
        pixelSize: 3.8,
        color: col.run,
        outlineColor: col.outline,
        outlineWidth: 1.6,
        scaleByDistance: scale,
        show: false,
      });
    }
    this.state = new Int8Array(this.sim.n).fill(-1);
    this.scratch = new Cesium.Cartesian3();
    this.visibleCourses = new Set(courses.map((c) => c.id));
    bus.on('clock:frame', (t) => this.update(t));
    bus.on('course:toggle', ({ id, on }) => { if (on) this.visibleCourses.add(id); else this.visibleCourses.delete(id); this._force = true; });
  },

  update(t) {
    if (!this.points || !this.points.show) return;
    const { sim, prims, geoms, colors, scratch } = this;
    const force = this._force;
    this._force = false;
    const courseOn = sim.courses.map((c) => this.visibleCourses.has(c.id));
    for (let i = 0; i < sim.n; i++) {
      const ci = sim.course[i];
      const p = prims[i];
      let st = sim.stateAt(i, t);
      if (st === 2 && t > sim.finT[i] + FINISH_LINGER) st = 4; // gone
      const show = courseOn[ci] && st !== 3 && st !== 4;
      if (st !== this.state[i] || force) {
        this.state[i] = st;
        p.show = show;
        if (st === 0) p.color = colors[ci].wait;
        else if (st === 1) p.color = colors[ci].run;
        else if (st === 2) p.color = colors[ci].fin;
      }
      if (!show) continue;
      let s;
      let lat = sim.lat[i];
      if (st === 0) {
        // waiting at the start line, spread across the track width
        s = 0;
        lat *= 1.8;
      } else {
        s = sim.distAt(i, Math.min(t, sim.finT[i]));
      }
      p.position = geoms[ci].positionAt(s, lat, scratch);
    }
  },

  setVisible(on) {
    if (this.points) { this.points.show = on; this._force = true; }
  },
};
