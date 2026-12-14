// Moving vehicles, bicycles and pedestrians, drawn with one BillboardCollection (technique taken from the
// Toyokawa runner layer: canvas sprites, alignedAxis rotation, no per-object Entity).
// How many are on a road follows volume x length / speed at the current time; routes are random, so a single
// dot is a simulation, not an observed vehicle or person.
import { heightSampler } from '../core/terrain-gsi.js';
import { Path } from '../core/path.js';
import { rng } from '../data/assumptions.js';

export const FLOW_COLORS = { NE: '#5fe1ff', SW: '#ffb35c', ped: '#ff86b4', bike: '#c7f25c' };
const MAX_RATE = 8;       // the animation runs at most this much faster than real time
const MAX_CARS = 2200;
const WALK_REACH = 240;   // s a person stays visible around a spot
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

function sprite(hex, w, h, r, tail) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); const x = w / 2; const y = h / 2;
  if (tail) {
    const tr = g.createLinearGradient(0, y, 0, h); tr.addColorStop(0, rgba(hex, 0.65)); tr.addColorStop(1, rgba(hex, 0));
    g.fillStyle = tr; g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.lineTo(x + 0.5, h); g.lineTo(x - 0.5, h); g.fill();
  }
  const gl = g.createRadialGradient(x, y, 0, x, y, x); gl.addColorStop(0, rgba(hex, 0.7)); gl.addColorStop(1, rgba(hex, 0)); g.fillStyle = gl; g.fillRect(0, y - x, w, w);
  g.fillStyle = 'rgba(2,6,12,0.95)'; g.beginPath(); g.arc(x, y, r + 1.4, 0, 7); g.fill();
  g.fillStyle = hex; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.75)'; g.beginPath(); g.arc(x, y - r * 0.25, r * 0.4, 0, 7); g.fill();
  return c;
}
function truck(hex) {
  const c = document.createElement('canvas'); c.width = 20; c.height = 64; const g = c.getContext('2d');
  const gl = g.createRadialGradient(10, 32, 0, 10, 32, 10); gl.addColorStop(0, rgba(hex, 0.6)); gl.addColorStop(1, rgba(hex, 0)); g.fillStyle = gl; g.fillRect(0, 22, 20, 20);
  g.fillStyle = 'rgba(2,6,12,0.95)'; g.beginPath(); g.roundRect(4.4, 21, 11.2, 23, 3); g.fill();
  g.fillStyle = hex; g.beginPath(); g.roundRect(6, 22.6, 8, 19.8, 2); g.fill();
  g.fillStyle = 'rgba(2,6,12,0.7)'; g.fillRect(6, 28, 8, 1.6);
  return c;
}

class Agents {
  constructor(C, viewer, images) {
    this.C = C; this.images = images; this.list = []; this.free = []; this.rand = rng('agents');
    this.bbs = viewer.scene.primitives.add(new C.BillboardCollection({ scene: viewer.scene }));
    this.far = new C.NearFarScalar(300, 1.25, 9000, 0.6); this.eye = new C.Cartesian3(0, 0, -12); this.tmp = new C.Cartesian3();
  }
  spawn(img, [w, h], aligned) {
    const a = this.free.pop() || { b: this.bbs.add({ position: new this.C.Cartesian3(), eyeOffset: this.eye, scaleByDistance: this.far }) };
    if (a.img !== img) { a.img = img; a.b.setImage(img, this.images[img]); a.b.width = w; a.b.height = h; }
    a.aligned = aligned; a.seg = -1; a.path = null; a.b.show = true; this.list.push(a);
    return a;
  }
  kill(i) { const a = this.list[i]; a.b.show = false; this.free.push(a); this.list[i] = this.list[this.list.length - 1]; this.list.pop(); }
  place(a, path, s, dir, left) {
    const seg = path.at(s, dir, left, this.tmp); a.b.position = this.tmp;
    if (a.aligned && (seg !== a.seg || path !== a.path || dir !== a.pdir)) { a.seg = seg; a.path = path; a.pdir = dir; a.b.alignedAxis = path.dirs[seg][dir]; }
  }
}

export const vehiclesLayer = {
  id: 'vehicles',
  async init({ Cesium: C, viewer, net, state, clock, bus }) {
    Object.assign(this, { net, state, clock });
    const h = await heightSampler();
    this.paths = net.edges.map((e) => new Path(C, e.g, h, 7));
    const img = {};
    for (const k of ['NE', 'SW']) { img[`car-${k}`] = sprite(FLOW_COLORS[k], 20, 64, 3.4, true); img[`truck-${k}`] = truck(FLOW_COLORS[k]); }
    this.agents = new Agents(C, viewer, img);
    // which colour a direction of travel gets: heading north / east or south / west
    this.heading = net.edges.map((e) => { const a = e.g[0]; const b = e.g[e.g.length - 1]; const dx = b[0] - a[0]; const dy = (b[1] - a[1]) * 1.23; const ne = (Math.abs(dx) > Math.abs(dy) ? dx : dy) >= 0; return ne ? ['NE', 'SW'] : ['SW', 'NE']; });
    this.t0 = performance.now();
    bus.on('clock:frame', (t) => this.frame(t));
  },

  /** Spread over the roads in proportion to the vehicles that should be there now. */
  _targets(t) {
    const { day, impactOn } = this.state; let sum = 0; const cum = []; const arcs = [];
    for (const e of this.net.edges) for (const dir of e.one ? [0] : [0, 1]) {
      let f = this.net.flow(e, dir, t, day);
      if (impactOn) f += this.state.impact.add.get(e.id * 2 + dir)[Math.min(23, Math.floor(t / 3600))];
      const v = this.net.speed(e, dir, t) / 3.6;
      sum += ((f / 3600) * e.len) / v; cum.push(sum); arcs.push({ e, dir, f, v });
    }
    this.cum = cum; this.arcs = arcs; this.want = Math.min(MAX_CARS, Math.round(sum)); this.total = sum;
    this.flowOf = new Float64Array(this.net.edges.length * 2); this.vOf = new Float64Array(this.net.edges.length * 2);
    for (const a of arcs) { this.flowOf[a.e.id * 2 + a.dir] = a.f; this.vOf[a.e.id * 2 + a.dir] = a.v; }
  },

  frame(t) {
    const now = performance.now(); const dt = Math.min(0.1, (now - this.t0) / 1000); this.t0 = now;
    if (!this.agents || this.on === false) return;
    const { agents } = this; const { rand, list } = agents;
    if (!this.cum || now - (this.tT || 0) > 400) { this.tT = now; this._targets(t); }
    for (let k = 0; k < 400 && list.length < this.want; k++) {
      const x = rand() * this.cum[this.cum.length - 1]; let lo = 0; let hi = this.cum.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (this.cum[m] < x) lo = m + 1; else hi = m; }
      const { e, dir } = this.arcs[lo];
      const large = rand() * 100 < (e.sec ? this.net.sections[e.sec].largePct : 5);
      const a = agents.spawn(`${large ? 'truck' : 'car'}-${this.heading[e.id][dir]}`, [17, 54], true);
      Object.assign(a, { e, dir, large, s: rand() * this.paths[e.id].length, k: 0.85 + 0.3 * rand() });
      agents.place(a, this.paths[e.id], a.s, dir, this._lane(a));
    }
    while (list.length > this.want) agents.kill(Math.floor(rand() * list.length));
    if (!this.clock.playing) return;
    const rate = Math.min(MAX_RATE, this.clock.speed);
    for (let i = list.length - 1; i >= 0; i--) {
      const a = list[i]; a.s += this.vOf[a.e.id * 2 + a.dir] * a.k * rate * dt;
      const L = this.paths[a.e.id].length;
      if (a.s >= L) {
        // turn at the junction in proportion to the volumes of the roads that leave it
        const node = a.dir ? a.e.a : a.e.b; let sum = 0; const opts = this.net.out[node].filter((o) => o.e !== a.e);
        for (const o of opts) sum += this.flowOf[o.e.id * 2 + o.dir];
        if (!(sum > 0)) { agents.kill(i); continue; }
        let x = rand() * sum; let pick = opts[opts.length - 1];
        for (const o of opts) { x -= this.flowOf[o.e.id * 2 + o.dir]; if (x <= 0) { pick = o; break; } }
        a.s = Math.min(a.s - L, this.paths[pick.e.id].length * 0.9); a.e = pick.e; a.dir = pick.dir;
        const img = `${a.large ? 'truck' : 'car'}-${this.heading[a.e.id][a.dir]}`;
        if (img !== a.img) { a.img = img; a.b.setImage(img, agents.images[img]); }
      }
      agents.place(a, this.paths[a.e.id], a.s, a.dir, this._lane(a));
    }
  },
  /** Japan drives on the left: both directions stay apart (slightly wider than real lanes, for legibility). */
  _lane(a) { return a.e.one ? 0 : a.e.lanes >= 4 ? 5 + (a.k > 1 ? 3.5 : 0) : 4; },
  setVisible(on) { this.on = on; if (this.agents) this.agents.bbs.show = on; },
};

export const pedestriansLayer = {
  id: 'pedestrians',
  async init({ Cesium: C, viewer, spots, feed, state, clock, bus }) {
    Object.assign(this, { feed, state, clock, spots });
    const [walk, h] = await Promise.all([fetch('data/walk.json').then((r) => r.json()), heightSampler()]);
    this.walk = walk;
    this.paths = walk.edges.map(([, , g]) => new Path(C, g, h, 6, 40));
    this.groups = walk.near.map((ids) => {
      const at = new Map(); let sum = 0; const cum = [];
      for (const i of ids) { const [a, b] = walk.edges[i]; for (const n of [a, b]) (at.get(n) || at.set(n, []).get(n)).push(i); cum.push((sum += this.paths[i].length)); }
      return { ids, at, cum, n: { ped: 0, bike: 0 } };
    });
    this.agents = new Agents(C, viewer, { ped: sprite(FLOW_COLORS.ped, 16, 16, 2.8, false), bike: sprite(FLOW_COLORS.bike, 18, 44, 2.8, true) });
    this.t0 = performance.now();
    bus.on('clock:frame', (t) => this.frame(t));
  },
  frame(t) {
    const now = performance.now(); const dt = Math.min(0.1, (now - this.t0) / 1000); this.t0 = now;
    if (!this.agents || this.on === false) return;
    const { agents, groups, spots } = this; const { rand, list } = agents;
    if (!this.want || now - (this.tT || 0) > 600) {
      this.tT = now;
      this.want = spots.map((s) => Object.fromEntries(['ped', 'bike'].map((m) => { const [a, b] = this.feed.last(s.id, m, 1800, t, this.state.day); return [m, Math.round(((a + b) * 2 * (m === 'ped' ? WALK_REACH : WALK_REACH / 3)) / 3600)]; })));
    }
    spots.forEach((s, gi) => {
      const g = groups[gi]; if (!g.ids.length) return;
      for (const m of ['ped', 'bike']) for (let k = 0; k < 60 && g.n[m] < this.want[gi][m]; k++) {
        const x = rand() * g.cum[g.cum.length - 1]; const i = g.ids[g.cum.findIndex((c) => c >= x)];
        const a = agents.spawn(m, m === 'ped' ? [12, 12] : [13, 32], m === 'bike');
        Object.assign(a, { m, gi, i, dir: rand() < 0.5 ? 0 : 1, s: rand() * this.paths[i].length, v: (m === 'ped' ? 1.3 : 4) * (0.8 + 0.4 * rand()), left: (rand() - 0.5) * 4 });
        g.n[m]++; agents.place(a, this.paths[i], a.s, a.dir, a.left);
      }
    });
    const rate = this.clock.playing ? Math.min(MAX_RATE, this.clock.speed) : 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const a = list[i]; const g = groups[a.gi];
      if (g.n[a.m] > this.want[a.gi][a.m]) { g.n[a.m]--; agents.kill(i); continue; }
      if (!rate) continue;
      a.s += a.v * rate * dt; const p = this.paths[a.i];
      if (a.s >= p.length) {
        const [na, nb] = this.walk.edges[a.i]; const node = a.dir ? na : nb; const opts = g.at.get(node).filter((x) => x !== a.i);
        const next = opts.length ? opts[Math.floor(rand() * opts.length)] : a.i; // dead end or edge of the area: turn round
        a.dir = opts.length ? (this.walk.edges[next][0] === node ? 0 : 1) : 1 - a.dir; a.i = next; a.s = 0;
      }
      agents.place(a, this.paths[a.i], a.s, a.dir, a.left);
    }
  },
  setVisible(on) { this.on = on; if (this.agents) this.agents.bbs.show = on; },
};
