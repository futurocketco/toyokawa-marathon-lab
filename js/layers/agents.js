// Moving vehicles, drawn with one BillboardCollection (canvas sprites, alignedAxis rotation, no per-object Entity).
// From Higashikurume Urban Lab; new here: the diverted vehicles of the SIMULATION tab follow their computed routes.
// How many are on a road follows volume x length / speed at the current time; turns are random in proportion to
// the volumes, so a single dot is a simulation, not an observed vehicle.
import { heightSampler } from '../core/terrain-gsi.js';
import { Path } from '../core/path.js';
import { rng, DRAWN } from '../data/assumptions.js';

export const FLOW_COLORS = { NE: '#5fe1ff', SW: '#ffb35c', detour: '#ff6bf0' };
const MAX_RATE = 8;       // the animation runs at most this much faster than real time
const MAX_CARS = 4500;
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

/** Index of the first running total above x. */
function draw(cum, x) { let lo = 0; let hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; } return lo; }

export const vehiclesLayer = {
  id: 'vehicles',
  cars: 0, detours: 0,

  async init(ctx) {
    const { net } = await ctx.traffic; const { Cesium: C, viewer, state, clock, bus } = ctx;
    Object.assign(this, { net, state, clock, sim: ctx.sim });
    const h = await heightSampler();
    this.paths = net.edges.map((e) => new Path(C, e.g, h, 7));
    const img = { detour: sprite(FLOW_COLORS.detour, 20, 64, 4.2, true) };
    for (const k of ['NE', 'SW']) { img[`car-${k}`] = sprite(FLOW_COLORS[k], 20, 64, 3.4, true); img[`truck-${k}`] = truck(FLOW_COLORS[k]); }
    this.agents = new Agents(C, viewer, img); this.agents.bbs.show = !!this.on;
    // which colour a direction of travel gets: heading north / east or south / west
    this.heading = net.edges.map((e) => { const a = e.g[0]; const b = e.g[e.g.length - 1]; const dx = b[0] - a[0]; const dy = (b[1] - a[1]) * 1.22; const ne = (Math.abs(dx) > Math.abs(dy) ? dx : dy) >= 0; return ne ? ['NE', 'SW'] : ['SW', 'NE']; });
    this.t0 = performance.now();
    bus.on('clock:frame', (t) => this.frame(t));
  },

  /** Vehicles that should be there now: ordinary ones spread over the roads, diverted ones over their routes. */
  _targets(t) {
    const { net, state } = this; const { day } = state; const size = net.edges.length * 2; const flow = new Float64Array(size); const routes = []; let nDet = 0; this.closed = null;
    if (state.tab !== 'simulation') for (const a of net.arcs) flow[a.key] = net.shown(a.e, state) ? net.flow(a.e, a.dir, t, day) : 0;
    else {
      const r = this.sim().at(t, day);
      if (state.simView === 'base') flow.set(r.base);
      else {
        this.closed = r.closed; const part = r.fading ? r.fading.left : 1; if (state.simView !== 'diff') flow.set(r.flow); // DIFFERENCE: only what changes
        for (const m of r.fading ? r.fading.moves : r.moves) for (const q of m.routes) {
          const n = q.n * part; nDet += (n * q.sec) / 3600; routes.push({ arcs: q.arcs, cum: nDet });
          for (const a of q.arcs) flow[a.key] = Math.max(0, flow[a.key] - n); // drawn as diverted vehicles instead
        }
      }
    }
    let sum = 0; const cum = []; this.vOf = new Float64Array(size);
    for (const a of net.arcs) { const v = net.speed(a.e, a.dir, t) / 3.6; this.vOf[a.key] = v; sum += ((flow[a.key] / 3600) * a.e.len) / v; cum.push(sum); }
    Object.assign(this, { cum, routes, flowOf: flow, want: Math.min(MAX_CARS, Math.round(sum * DRAWN)), wantDet: Math.round(nDet), total: sum });
  },

  frame(t) {
    const now = performance.now(); const dt = Math.min(0.1, (now - this.t0) / 1000); this.t0 = now;
    if (!this.agents || !this.on) return;
    const { agents, state, net } = this; const { rand, list } = agents;
    const view = `${state.tab}|${state.simView}|${state.assumed}`;
    if (view !== this.view) { this.view = view; this.tT = 0; for (let i = list.length - 1; i >= 0; i--) if (list[i].route || state.simView === 'diff') agents.kill(i); }
    if (!this.tT || now - this.tT > 400) { this.tT = now; this._targets(t); }
    let nDet = 0; for (const a of list) if (a.route) nDet++;
    let nCar = list.length - nDet;
    for (let k = 0; k < 500 && nCar < this.want; k++, nCar++) {
      const { e, dir } = net.arcs[draw(this.cum, rand() * this.total)];
      const large = rand() * 100 < ((e.sec && net.sections[e.sec].largePct) || 5);
      const a = agents.spawn(`${large ? 'truck' : 'car'}-${this.heading[e.id][dir]}`, [17, 54], true);
      Object.assign(a, { e, dir, large, route: null, s: rand() * this.paths[e.id].length, k: 0.85 + 0.3 * rand() });
      agents.place(a, this.paths[e.id], a.s, dir, this._lane(a));
    }
    const cumR = this.routes.map((q) => q.cum);
    for (let k = 0; k < 200 && nDet < this.wantDet; k++, nDet++) { // every diverted vehicle is drawn
      const { arcs } = this.routes[draw(cumR, rand() * cumR[cumR.length - 1])]; const i = Math.floor(rand() * arcs.length); const { e, dir } = arcs[i];
      const a = agents.spawn('detour', [21, 67], true);
      Object.assign(a, { e, dir, route: arcs, i, s: rand() * this.paths[e.id].length, k: 0.85 + 0.3 * rand() });
      agents.place(a, this.paths[e.id], a.s, dir, this._lane(a));
    }
    for (let i = list.length - 1; i >= 0 && (nCar > this.want || nDet > this.wantDet); i--) {
      if (list[i].route) { if (nDet > this.wantDet) { nDet--; agents.kill(i); } } else if (nCar > this.want) { nCar--; agents.kill(i); }
    }
    const rate = this.clock.playing ? Math.min(MAX_RATE, this.clock.speed) : 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const a = list[i];
      if (this.closed?.has(a.e.id * 2 + a.dir)) { agents.kill(i); continue; } // nobody drives on a closed road
      if (!rate) continue;
      a.s += (this.vOf[a.e.id * 2 + a.dir] || 7) * a.k * rate * dt;
      const L = this.paths[a.e.id].length;
      if (a.s >= L) {
        let pick;
        if (a.route) pick = a.route[++a.i];
        else { // turn at the junction in proportion to the volumes of the roads that leave it
          const node = a.dir ? a.e.a : a.e.b; let sum = 0; const opts = net.out[node].filter((o) => o.e !== a.e);
          for (const o of opts) sum += this.flowOf[o.key];
          if (sum > 0) { let x = rand() * sum; pick = opts[opts.length - 1]; for (const o of opts) { x -= this.flowOf[o.key]; if (x <= 0) { pick = o; break; } } }
        }
        if (!pick) { agents.kill(i); continue; }
        a.s = Math.min(a.s - L, this.paths[pick.e.id].length * 0.9); a.e = pick.e; a.dir = pick.dir;
        const img = a.route ? 'detour' : `${a.large ? 'truck' : 'car'}-${this.heading[a.e.id][a.dir]}`;
        if (img !== a.img) { a.img = img; a.b.setImage(img, agents.images[img]); }
      }
      agents.place(a, this.paths[a.e.id], a.s, a.dir, this._lane(a));
    }
    this.cars = nCar; this.detours = nDet;
  },
  /** Japan drives on the left: both directions stay apart (slightly wider than real lanes, for legibility). */
  _lane(a) { return a.e.one ? 0 : a.e.lanes >= 4 ? 5 + (a.k > 1 ? 3.5 : 0) : 4; },
  setVisible(on) { this.on = on; if (this.agents) this.agents.bbs.show = on; },
};
