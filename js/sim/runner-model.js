// Runner simulation model (pure JS, no rendering).
// Everything here is a SIMULATION ASSUMPTION, not measured data:
//   pace distributions, start-line delays, fatigue, lateral spread.
// Official inputs: capacity, gun times, time limits and intermediate cut-off times (2025 開催要項).
// Cut-off rule (assumption): intermediate cut-offs are applied on net time (each runner's start-line
// loss is added), the final time limit on gun time. Runners over a limit are pulled, never forced to finish.
//
// Kinematics per runner: speed decays linearly with distance, v(s) = v0 (1 - f s / L)
//   => s(t) = (L/f) (1 - exp(-v0 f (t - t0) / L)),   t(s) = t0 - (L / (v0 f)) ln(1 - f s / L)
// Closed form both ways, so position and passing times are O(1).

export const SIM_ASSUMPTIONS = {
  seed: 20251116,
  courses: {
    '10k': { groups: [{ share: 1, label: '10km', medianPace: 5.5, sigma: 0.13, min: 3.2, max: 9.5 }], startSpread: 120 },
    '5k': { groups: [{ share: 1, label: '5km', medianPace: 6.0, sigma: 0.16, min: 3.4, max: 10 }], startSpread: 90 },
    '3k': {
      groups: [
        { share: 0.35, label: '中学生（10・11部）', medianPace: 4.6, sigma: 0.12, min: 3.2, max: 8 },
        { share: 0.65, label: 'ジョギングの部', medianPace: 7.2, sigma: 0.2, min: 4.5, max: 13 },
      ],
      startSpread: 120,
    },
  },
  fatigueMax: 0.08,   // up to 8 % slower at the finish than at the start
  lateralSigma: 1.6,  // m, clamped to ±3.6 m (≈ road width)
};

// mulberry32 + Box-Muller (deterministic)
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r) {
  const u = Math.max(r(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
export const hms = (sec) => {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
export const hm = (sec) => hms(sec).slice(0, 5);
export const toSec = (hhmm) => { const [h, m, s = 0] = hhmm.split(':').map(Number); return h * 3600 + m * 60 + s; };

export class RunnerSimulation {
  /**
   * @param {Array<{id, props, geom: CourseGeometry}>} courses  props from courses.geojson
   */
  constructor(courses, assumptions = SIM_ASSUMPTIONS) {
    this.kind = 'simulation';
    this.assumptions = assumptions;
    this.courses = courses.map((c, ci) => {
      const p = c.props;
      const L = c.geom.length;
      const gun = toSec(p.start);
      const checkpoints = p.cutoffs.map((cut, k) => ({ s: (k + 1) * 1000, t: toSec(cut) })).filter((cp) => cp.s < L);
      checkpoints.push({ s: L, t: gun + p.limit_min * 60, final: true });
      return { ...c, index: ci, L, gun, checkpoints, count: p.capacity };
    });
    this._generate();
    this._lastPassCurves();
  }

  _generate() {
    const r = rng(this.assumptions.seed);
    const total = this.courses.reduce((a, c) => a + c.count, 0);
    this.n = total;
    const A = (n) => new Float64Array(n);
    Object.assign(this, { course: new Uint8Array(total), t0: A(total), v0: A(total), f: A(total), lat: A(total),
      dnfT: A(total), dnfS: A(total), finT: A(total), group: new Uint8Array(total) });
    let i = 0;
    for (const c of this.courses) {
      const conf = this.assumptions.courses[c.id];
      const tmp = [];
      for (let k = 0; k < c.count; k++) {
        let u = r(); let gi = 0;
        for (; gi < conf.groups.length - 1 && u > conf.groups[gi].share; gi++) u -= conf.groups[gi].share;
        const g = conf.groups[gi];
        const pace = Math.min(g.max, Math.max(g.min, g.medianPace * Math.exp(g.sigma * gauss(r)))); // min/km
        tmp.push({ v0: 1000 / (pace * 60), gi });
      }
      // Faster runners line up nearer the front (with noise) -> start-line crossing delay
      tmp.sort((a, b) => (b.v0 * (1 + 0.25 * (r() - 0.5))) - (a.v0 * (1 + 0.25 * (r() - 0.5))));
      tmp.forEach((t, k) => {
        this.course[i] = c.index;
        this.group[i] = t.gi;
        this.v0[i] = t.v0;
        this.f[i] = 0.005 + r() * this.assumptions.fatigueMax;
        this.t0[i] = c.gun + (k / c.count) * conf.startSpread + r() * 4;
        this.lat[i] = Math.max(-3.6, Math.min(3.6, gauss(r) * this.assumptions.lateralSigma));
        // cut-offs: never force a runner to finish
        this.dnfT[i] = Infinity;
        this.dnfS[i] = c.L;
        // Intermediate cut-offs: judged on net time (start-line loss added) — assumption.
        // Final time limit: judged on gun time, as published (no forced finishes).
        const loss = this.t0[i] - c.gun;
        for (const cp of c.checkpoints) {
          const limit = cp.final ? cp.t : cp.t + loss;
          if (this.timeAt(i, cp.s) > limit) {
            this.dnfT[i] = limit;
            this.dnfS[i] = this.distAt(i, limit);
            break;
          }
        }
        this.finT[i] = this.dnfT[i] === Infinity ? this.timeAt(i, c.L) : Infinity;
        i++;
      });
    }
  }

  /** time (s since 00:00) at which runner i reaches distance s (ignores DNF) */
  timeAt(i, s) {
    const c = this.courses[this.course[i]];
    const k = (this.f[i] * s) / c.L;
    return this.t0[i] - (c.L / (this.v0[i] * this.f[i])) * Math.log(1 - k);
  }

  /** distance of runner i at time t (ignores DNF) */
  distAt(i, t) {
    if (t <= this.t0[i]) return 0;
    const c = this.courses[this.course[i]];
    const s = (c.L / this.f[i]) * (1 - Math.exp((-this.v0[i] * this.f[i] * (t - this.t0[i])) / c.L));
    return Math.min(s, c.L);
  }

  /** state: 0 waiting, 1 running, 2 finished, 3 DNF (over time limit / cut-off) */
  stateAt(i, t) {
    if (t >= this.dnfT[i]) return 3;
    if (t >= this.finT[i]) return 2;
    if (t < this.t0[i]) return 0;
    return 1;
  }

  /** Aggregate counts at time t, total and per course. */
  counts(t) {
    const per = this.courses.map((c) => ({ id: c.id, total: c.count, waiting: 0, running: 0, finished: 0, dnf: 0, projectedDnf: 0 }));
    for (let i = 0; i < this.n; i++) {
      const p = per[this.course[i]];
      const st = this.stateAt(i, t);
      if (st === 0) p.waiting++; else if (st === 1) p.running++; else if (st === 2) p.finished++; else p.dnf++;
      if (this.dnfT[i] !== Infinity) p.projectedDnf++;
    }
    const sum = (k) => per.reduce((a, p) => a + p[k], 0);
    return { total: this.n, waiting: sum('waiting'), running: sum('running'), finished: sum('finished'), dnf: sum('dnf'), projectedDnf: sum('projectedDnf'), per };
  }

  /** Runners of course ci that have passed distance s by time t (excluding those pulled before s). */
  passCount(ci, s, t) {
    let n = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.course[i] !== ci || this.dnfS[i] < s) continue;
      if (this.timeAt(i, s) <= t) n++;
    }
    return n;
  }

  /** Expected number of runners passing s (not pulled before reaching it). */
  passTotal(ci, s) {
    let n = 0;
    for (let i = 0; i < this.n; i++) if (this.course[i] === ci && this.dnfS[i] >= s) n++;
    return n;
  }

  // Estimated time the last (non-pulled) runner passes distance s, sampled every 20 m.
  _lastPassCurves() {
    const step = 20;
    for (const c of this.courses) {
      const m = Math.ceil(c.L / step) + 1;
      const curve = new Float64Array(m).fill(-Infinity);
      const first = new Float64Array(m).fill(Infinity);
      for (let i = 0; i < this.n; i++) {
        if (this.course[i] !== c.index) continue;
        const reach = this.dnfS[i];
        for (let k = 0; k < m; k++) {
          const s = Math.min(k * step, c.L);
          if (s > reach) break;
          const tt = this.timeAt(i, s);
          if (tt > curve[k]) curve[k] = tt;
          if (tt < first[k]) first[k] = tt;
        }
      }
      c.lastPass = curve;
      c.firstPass = first;
      c.curveStep = step;
    }
  }

  lastPassTime(ci, s) {
    const c = this.courses[ci];
    return c.lastPass[Math.min(c.lastPass.length - 1, Math.round(s / c.curveStep))];
  }

  firstPassTime(ci, s) {
    const c = this.courses[ci];
    return c.firstPass[Math.min(c.firstPass.length - 1, Math.round(s / c.curveStep))];
  }
}
