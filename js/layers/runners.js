// 3,200 simulated runners drawn with ONE BillboardCollection (no per-runner Entity).
// Running: a small glowing "comet" sprite (saturated core, dark separator ring, soft glow, short
// trail) rotated to the travel direction. Waiting / finished: a plain glowing dot.
// Lead / tail of each course (by cumulative course distance of runners currently on course) get
// distinct markers and one label each — 6 labels in total.
import { CourseGeometry } from '../sim/course-geometry.js';
import { RunnerSimulation } from '../sim/runner-model.js';

const FINISH_LINGER = 45; // s a finisher stays visible past the line
const PACK_GAP = 250;     // m behind the leader that still counts as the lead pack
export const RUNNER_COLORS = { '10k': '#19ff9c', '5k': '#ff8a00', '3k': '#ff3fd8' }; // teal-green / orange / magenta
export const TAIL_COLOR = '#ffd166';

// ---------- sprites (canvas; cached in the billboard texture atlas by id) ----------
function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function glowDot(g, x, y, r, hex, a) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, rgba(hex, a)); gr.addColorStop(0.45, rgba(hex, a * 0.4)); gr.addColorStop(1, rgba(hex, 0));
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}
function core(g, x, y, r, hex) {
  g.fillStyle = 'rgba(2,6,12,0.92)'; g.beginPath(); g.arc(x, y, r + 1.3, 0, Math.PI * 2); g.fill(); // dark outline
  g.fillStyle = hex; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, Math.PI * 2); g.fill();
}
// 24 x 80, head at the centre, trail in the lower half (= behind, once rotated to the travel axis)
function cometSprite(hex) {
  const c = document.createElement('canvas');
  c.width = 24; c.height = 80;
  const g = c.getContext('2d');
  const tr = g.createLinearGradient(0, 40, 0, 78);
  tr.addColorStop(0, rgba(hex, 0.6)); tr.addColorStop(1, rgba(hex, 0));
  g.fillStyle = tr;
  g.beginPath(); g.moveTo(8, 40); g.lineTo(16, 40); g.lineTo(12.6, 78); g.lineTo(11.4, 78); g.closePath(); g.fill();
  glowDot(g, 12, 40, 12, hex, 0.8);
  core(g, 12, 40, 3.6, hex);
  return c;
}
function dotSprite(hex) {
  const c = document.createElement('canvas');
  c.width = 20; c.height = 20;
  const g = c.getContext('2d');
  glowDot(g, 10, 10, 10, hex, 0.6);
  core(g, 10, 10, 3.2, hex);
  return c;
}
function leadSprite(hex) {
  // arrow head pointing forward, white outline (rotated to the travel axis)
  const c = document.createElement('canvas');
  c.width = 44; c.height = 44;
  const g = c.getContext('2d');
  glowDot(g, 22, 22, 22, hex, 0.75);
  g.beginPath(); g.moveTo(22, 6); g.lineTo(34, 34); g.lineTo(22, 27); g.lineTo(10, 34); g.closePath();
  g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = 'rgba(2,6,12,0.9)'; g.stroke();
  g.fillStyle = hex; g.fill();
  g.lineWidth = 2; g.strokeStyle = '#ffffff'; g.stroke();
  return c;
}
function tailSprite(hex) {
  // hollow diamond with an amber outline
  const c = document.createElement('canvas');
  c.width = 40; c.height = 40;
  const g = c.getContext('2d');
  glowDot(g, 20, 20, 20, TAIL_COLOR, 0.5);
  g.save(); g.translate(20, 20); g.rotate(Math.PI / 4);
  g.fillStyle = 'rgba(2,6,12,0.85)'; g.fillRect(-9, -9, 18, 18);
  g.lineWidth = 2.6; g.strokeStyle = TAIL_COLOR; g.strokeRect(-9, -9, 18, 18);
  g.restore();
  core(g, 20, 20, 3.4, hex);
  return c;
}
export const mmss = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? h + ':' + String(m).padStart(2, '0') : m}:${String(s % 60).padStart(2, '0')}`;
};

export const runnersLayer = {
  id: 'runners',
  label: 'ランナー（シミュレーション）',
  group: 'sim',
  defaultVisible: true,

  async init({ Cesium, viewer, bus, courseLayer }) {
    this.Cesium = Cesium;
    this.viewer = viewer;
    this.bus = bus;
    const courses = courseLayer.courses.map((c) => ({
      id: c.id,
      props: c.props,
      color: c.color,
      geom: new CourseGeometry(Cesium, c.ground.coords, c.ground.heights, { lift: 4.5, step: 2 }),
    }));
    this.sim = new RunnerSimulation(courses);
    this.geoms = courses.map((c) => c.geom);
    const sim = this.sim;
    const C = Cesium;

    // ---- runners ----
    this.bbs = viewer.scene.primitives.add(new C.BillboardCollection({ scene: viewer.scene }));
    const scale = new C.NearFarScalar(250, 1.2, 6000, 0.72);
    const eye = new C.Cartesian3(0, 0, -15); // pulled toward the camera -> drawn in front of the course lines
    this.sprites = courses.map((c) => {
      const hex = RUNNER_COLORS[c.id] || c.props.color;
      return { comet: [`comet-${c.id}`, cometSprite(hex)], dot: [`dot-${c.id}`, dotSprite(hex)] };
    });
    // tints multiply the sprite: lead pack full, field slightly translucent (less noise)
    this.tints = [
      new C.Color(1, 1, 1, 0.5),  // 0 waiting
      C.Color.WHITE,              // 1 lead pack
      new C.Color(1, 1, 1, 0.78), // 2 field
      new C.Color(0.85, 0.92, 1, 0.45), // 3 finished
    ];
    this.scales = [0.8, 1.25, 0.88, 0.75];
    this.bb = new Array(sim.n);
    for (let i = 0; i < sim.n; i++) {
      const [id, img] = this.sprites[sim.course[i]].dot;
      this.bb[i] = this.bbs.add({ position: new C.Cartesian3(), eyeOffset: eye, scaleByDistance: scale, show: false, width: 14, height: 14 });
      this.bb[i].setImage(id, img);
    }

    // ---- lead / tail markers + labels ----
    this.marks = viewer.scene.primitives.add(new C.BillboardCollection({ scene: viewer.scene }));
    this.labels = viewer.scene.primitives.add(new C.LabelCollection({ scene: viewer.scene }));
    const lblScale = new C.NearFarScalar(300, 1.0, 7000, 0.8);
    this.ends = courses.map((c, ci) => {
      const hex = RUNNER_COLORS[c.id];
      const mk = (kind) => {
        const m = this.marks.add({
          position: new C.Cartesian3(), show: false, eyeOffset: new C.Cartesian3(0, 0, -18),
          scaleByDistance: new C.NearFarScalar(250, 1.0, 6000, 0.65),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          width: kind === 'lead' ? 28 : 24, height: kind === 'lead' ? 28 : 24,
        });
        if (kind === 'lead') m.setImage(`lead-${c.id}`, leadSprite(hex)); else m.setImage(`tail-${c.id}`, tailSprite(hex));
        // per-course stagger + lead above / tail below so labels on shared roads don't pile up
        const l = this.labels.add({
          position: new C.Cartesian3(), show: false, text: ' ',
          font: '700 12.5px "JetBrains Mono", "Noto Sans JP", monospace',
          fillColor: C.Color.fromCssColorString(kind === 'lead' ? hex : TAIL_COLOR),
          showBackground: true,
          backgroundColor: new C.Color(0.01, 0.03, 0.06, 0.66),
          backgroundPadding: new C.Cartesian2(6, 3),
          pixelOffset: new C.Cartesian2(14, kind === 'lead' ? -14 : 14),
          horizontalOrigin: C.HorizontalOrigin.LEFT,
          verticalOrigin: kind === 'lead' ? C.VerticalOrigin.BOTTOM : C.VerticalOrigin.TOP,
          scaleByDistance: lblScale,
          eyeOffset: new C.Cartesian3(0, 0, -20),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
        return { m, l, kind, base: new C.Cartesian2(14, kind === 'lead' ? -14 : 14) };
      };
      return { lead: mk('lead'), tail: mk('tail') };
    });

    this.state = new Int8Array(sim.n).fill(-1);
    this.axisId = new Int32Array(sim.n).fill(-1);
    this.cat = new Int8Array(sim.n).fill(-1);
    this.scratch = new C.Cartesian3();
    this.dir = new C.Cartesian3();
    this.visibleCourses = new Set(courses.map((c) => c.id));
    this.prevLead = courses.map(() => Infinity);
    this.stats = courses.map(() => ({ running: 0, lead: null, tail: null, length: 0 }));
    this._lastText = 0;
    bus.on('clock:frame', (t) => this.update(t));
    bus.on('course:toggle', ({ id, on }) => { if (on) this.visibleCourses.add(id); else this.visibleCourses.delete(id); this._force = true; });
  },

  update(t) {
    if (!this.bbs || !this.bbs.show) return;
    const { sim, bb, geoms, scratch, dir, tints, scales, sprites } = this;
    const force = this._force;
    this._force = false;
    const nC = sim.courses.length;
    const courseOn = sim.courses.map((c) => this.visibleCourses.has(c.id));
    const leadIdx = new Int32Array(nC).fill(-1);
    const tailIdx = new Int32Array(nC).fill(-1);
    const leadS = new Float64Array(nC).fill(-1);
    const tailS = new Float64Array(nC).fill(Infinity);
    const running = new Int32Array(nC);

    for (let i = 0; i < sim.n; i++) {
      const ci = sim.course[i];
      const b = bb[i];
      let st = sim.stateAt(i, t); // 0 wait, 1 run, 2 finished, 3 pulled (DNF)
      if (st === 2 && t > sim.finT[i] + FINISH_LINGER) st = 4;
      let s = 0;
      if (st === 1) {
        s = sim.distAt(i, t);
        // lead / tail: cumulative course distance, runners currently on course only
        running[ci]++;
        if (s > leadS[ci]) { leadS[ci] = s; leadIdx[ci] = i; }
        if (s < tailS[ci]) { tailS[ci] = s; tailIdx[ci] = i; }
      } else if (st === 2) s = geoms[ci].length;
      const show = courseOn[ci] && st <= 2;
      // look: 0 waiting, 1 lead pack (within PACK_GAP of last frame's leader), 2 field, 3 finished
      const cat = !show ? -1 : st === 0 ? 0 : st === 2 ? 3 : s >= this.prevLead[ci] - PACK_GAP ? 1 : 2;
      if (force || st !== this.state[i] || cat !== this.cat[i]) {
        if (force || (st === 1) !== (this.state[i] === 1)) {
          const [id, img] = st === 1 ? sprites[ci].comet : sprites[ci].dot;
          b.setImage(id, img);
          if (st === 1) { b.width = 19; b.height = 63; } else { b.width = 16; b.height = 16; b.alignedAxis = this.Cesium.Cartesian3.ZERO; }
          this.axisId[i] = -1;
        }
        this.state[i] = st;
        this.cat[i] = cat;
        b.show = show;
        if (cat >= 0) { b.color = tints[cat]; b.scale = scales[cat]; }
      }
      if (!show) continue;
      b.position = geoms[ci].positionAt(s, st === 0 ? sim.lat[i] * 1.8 : sim.lat[i], scratch);
      if (st === 1) {
        // orientation only changes at corners: skip the write on straight sections
        const g = geoms[ci];
        const id = g.dirIdAt(s);
        if (id !== this.axisId[i]) { this.axisId[i] = id; b.alignedAxis = g.directionAt(s, dir); }
      }
    }
    for (let ci = 0; ci < nC; ci++) this.prevLead[ci] = leadS[ci] >= 0 ? leadS[ci] : Infinity;
    this._updateEnds(t, leadIdx, tailIdx, leadS, tailS, running, courseOn);
    this._declutter();
    const active = running.some((n) => n > 0);
    if (active !== this.active) { this.active = active; this.bus.emit('runners:active', active); }
  },

  _updateEnds(t, leadIdx, tailIdx, leadS, tailS, running, courseOn) {
    const { sim, geoms } = this;
    const now = performance.now();
    const refresh = now - this._lastText > 250; // label text 4x/s is plenty
    if (refresh) this._lastText = now;
    this.ends.forEach((e, ci) => {
      const c = sim.courses[ci];
      const has = running[ci] > 0;
      const two = running[ci] > 1; // a single runner on course is shown as LEAD only
      const place = (end, idx, s, kind, on) => {
        end.m.show = on;
        end.l.show = on;
        if (!on) return;
        const p = geoms[ci].positionAt(s, sim.lat[idx], this.scratch);
        end.m.position = p;
        end.l.position = p;
        if (kind === 'lead') end.m.alignedAxis = geoms[ci].directionAt(s, this.dir);
        if (refresh) end.l.text = `${c.props.nominal_km}K ${kind === 'lead' ? 'LEAD' : 'TAIL'}  ${mmss(t - c.gun)}  ${(s / 1000).toFixed(2)}km`;
      };
      place(e.lead, leadIdx[ci], leadS[ci], 'lead', courseOn[ci] && has);
      place(e.tail, tailIdx[ci], tailS[ci], 'tail', courseOn[ci] && two);
      this.stats[ci] = {
        running: running[ci],
        active: has,
        lead: has ? leadS[ci] : null,
        tail: has ? (two ? tailS[ci] : leadS[ci]) : null,
        length: two ? leadS[ci] - tailS[ci] : 0,
        elapsed: t - c.gun,
        leadIdx: leadIdx[ci],
        tailIdx: tailIdx[ci],
      };
    });
  },

  /** Screen-space declutter for the (max 6) lead/tail labels: push overlapping ones apart vertically. */
  _declutter() {
    const C = this.Cesium;
    const scene = this.viewer.scene;
    const placed = this.labelObstacles?.() || []; // boxes of other on-map labels (camera chips)
    const items = [];
    for (const e of this.ends) for (const end of [e.lead, e.tail]) {
      if (!end.l.show) continue;
      const w = C.SceneTransforms.worldToWindowCoordinates(scene, end.l.position, this._win || (this._win = new C.Cartesian2()));
      if (!w) continue;
      items.push({ end, x: w.x + 14, y: w.y, wpx: end.l.text.length * 7.8 + 12, h: 21 });
    }
    items.sort((a, b) => (a.end.kind === b.end.kind ? 0 : a.end.kind === 'lead' ? -1 : 1) || a.y - b.y);
    for (const it of items) {
      const up = it.end.kind === 'lead';
      let dy = up ? -14 : 14;
      for (let guard = 0; guard < 8; guard++) {
        const top = up ? it.y + dy - it.h : it.y + dy;
        const hit = placed.find((p) => it.x < p.x + p.w && p.x < it.x + it.wpx && top < p.top + p.h && p.top < top + it.h);
        if (!hit) { placed.push({ x: it.x, w: it.wpx, top, h: it.h }); break; }
        dy = up ? hit.top - it.y - 2 : hit.top + hit.h - it.y + 2; // move just past the blocking label
      }
      if (it.end.l.pixelOffset.y !== dy) it.end.l.pixelOffset = new C.Cartesian2(14, dy);
    }
  },

  setVisible(on) {
    if (!this.bbs) return;
    this.bbs.show = on;
    this.marks.show = on;
    this.labels.show = on;
    this._force = true;
    if (!on && this.active) { this.active = false; this.bus.emit('runners:active', false); }
  },
};
