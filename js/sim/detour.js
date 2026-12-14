// Simple detour estimate for road closures. NOT a forecast of congestion or of the routes drivers really take.
// 1. The normal flow on the regulated directions is split into movements (straight on where possible).
//    Closed direction: everybody has to leave. One-lane direction: the share that avoids it, or the excess over capacity.
// 2. Each movement leaves the road up to `lookAhead` before the closure and comes back after it.
// 3. Its trips are put on up to three alternative routes (logit by travel time), in slices, so that roads that fill
//    up become slower (BPR curve) and attract fewer of the later trips. One-way streets, road class and capacity count.
// Unknown and therefore ignored: true origins / destinations, signals, queues, unmapped minor streets, guidance by staff.
import { DETOUR, LOAD } from '../data/assumptions.js';
import { angleDiff } from '../data/road-network.js';
import { signature } from './scenario.js';

class Heap {
  constructor() { this.a = []; }
  push(k, v) { const { a } = this; let i = a.push([k, v]) - 1; while (i) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const { a } = this; const top = a[0]; const last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { let m = 2 * i + 1; if (m >= a.length) break; if (m + 1 < a.length && a[m + 1][0] < a[m][0]) m++; if (a[i][0] <= a[m][0]) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top;
  }
}

function quickest(net, from, to, cost) {
  const dist = new Float64Array(net.nodes.length).fill(Infinity); const via = new Array(net.nodes.length); const q = new Heap();
  dist[from] = 0; q.push(0, from);
  while (q.a.length) {
    const [d, u] = q.pop();
    if (u === to) break;
    if (d > dist[u]) continue;
    for (const arc of net.out[u]) { const c = d + cost(arc); if (c < dist[arc.to]) { dist[arc.to] = c; via[arc.to] = arc; q.push(c, arc.to); } }
  }
  if (dist[to] === Infinity) return null;
  const path = [];
  for (let n = to; n !== from; n = via[n].from) path.unshift(via[n]);
  return path;
}
const sum = (path, f) => path.reduce((s, a) => s + f(a), 0);

/** Up to `routes` clearly different routes with their shares. */
function alternatives(net, from, to, cost) {
  const used = new Set(); const found = [];
  for (let k = 0; k < DETOUR.routes; k++) {
    const r = quickest(net, from, to, (a) => cost(a) * (used.has(a.key) ? 1.4 : 1));
    if (!r) break;
    const sec = sum(r, cost); const len = sum(r, (a) => a.e.len); const fresh = sum(r, (a) => (used.has(a.key) ? 0 : a.e.len));
    for (const a of r) used.add(a.key);
    if (k && (fresh < 0.2 * len || sec > found[0].sec * DETOUR.worst)) continue;
    found.push({ arcs: r, sec });
  }
  const best = Math.min(...found.map((r) => r.sec)); const w = found.map((r) => Math.exp(-(r.sec - best) / DETOUR.logit)); const tot = w.reduce((a, b) => a + b, 0);
  return found.map((r, i) => ({ ...r, share: w[i] / tot }));
}

export function runDetour(net, t, day, rules) {
  const closed = new Set(); const lane = new Set(); const p = net.params;
  for (const r of rules) { for (const k of r.closed) closed.add(k); for (const k of r.lane) lane.add(k); }
  for (const k of closed) lane.delete(k);
  const size = net.edges.length * 2; const base = new Float64Array(size); const left = new Float64Array(size);
  for (const a of net.arcs) { base[a.key] = net.flow(a.e, a.dir, t, day); left[a.key] = base[a.key]; }
  const capOf = (a) => a.e.capacity * (lane.has(a.key) ? a.e.laneLeft ?? DETOUR.oneLane : 1);
  const leave = new Map(); // arc key -> vehicles that have to go / choose to go elsewhere
  for (const a of net.arcs) {
    if (closed.has(a.key)) leave.set(a.key, base[a.key]);
    else if (lane.has(a.key)) leave.set(a.key, Math.max(p.avoid * base[a.key], base[a.key] - capOf(a)));
  }
  const straight = (list, arc, back, ok, limit) => {
    let best = null;
    for (const a of list) {
      if (!ok(a) || a.e === arc.e) continue;
      const turn = back ? angleDiff(a.end, arc.start) : angleDiff(arc.end, a.start);
      if (turn <= limit && (!best || turn < best.turn)) best = { a, turn };
    }
    return best?.a;
  };

  // ---- movements on the regulated directions, biggest flow first ----
  const moves = [];
  const seeds = net.arcs.filter((a) => leave.has(a.key)).sort((a, b) => leave.get(b.key) - leave.get(a.key));
  for (const seed of seeds) {
    const isClosed = closed.has(seed.key);
    while (leave.get(seed.key) > DETOUR.minFlow) {
      const path = [seed]; const seen = new Set([seed.from, seed.to]);
      const more = (a) => leave.get(a.key) > DETOUR.minFlow && closed.has(a.key) === isClosed;
      const go = (list, arc, back) => straight(list, arc, back, more, DETOUR.turn) || straight(list, arc, back, more, DETOUR.turnMax);
      for (let a; (a = go(net.out[path.at(-1).to], path.at(-1), false)) && !seen.has(a.to);) { path.push(a); seen.add(a.to); }
      for (let a; (a = go(net.into[path[0].from], path[0], true)) && !seen.has(a.from);) { path.unshift(a); seen.add(a.from); }
      const n = Math.min(...path.map((a) => leave.get(a.key)));
      const core = path.slice();
      for (const a of core) { leave.set(a.key, leave.get(a.key) - n); left[a.key] -= n; }
      const open = (a) => !closed.has(a.key) && !lane.has(a.key) && left[a.key] >= n;
      let len = 0;
      for (let a; len < DETOUR.lookAhead && (a = straight(net.into[path[0].from], path[0], true, open, DETOUR.turn)) && !seen.has(a.from);) { path.unshift(a); seen.add(a.from); len += a.e.len; left[a.key] -= n; }
      len = 0;
      for (let a; len < DETOUR.lookAhead && (a = straight(net.out[path.at(-1).to], path.at(-1), false, open, DETOUR.turn)) && !seen.has(a.to);) { path.push(a); seen.add(a.to); len += a.e.len; left[a.key] -= n; }
      moves.push({ from: path[0].from, to: path.at(-1).to, n, path, core, lane: !isClosed, routes: new Map() });
    }
  }

  // ---- put them back on the open network ----
  const flow = Float64Array.from(base);
  for (const m of moves) for (const a of m.path) flow[a.key] = Math.max(0, flow[a.key] - m.n);
  for (const k of closed) flow[k] = 0;
  const [ba, bb] = DETOUR.bpr;
  const free = (a) => a.e.len / (net.speed(a.e, a.dir, t) / 3.6);
  const time = (a, f, c) => free(a) * (1 + ba * Math.min(3, f / c) ** bb);
  let stuck = 0; let moved = 0;
  for (let k = 0; k < DETOUR.slices; k++) {
    const add = new Float64Array(size);
    for (const m of moves) {
      const n = (m.n * (1 - p.cancel)) / DETOUR.slices;
      const own = m.lane ? new Set(m.core.map((a) => a.key)) : null; // whoever avoids the one-lane section does not use it
      const cost = (a) => (closed.has(a.key) || own?.has(a.key) ? Infinity : time(a, flow[a.key], capOf(a)) * DETOUR.classCost[a.e.cls]);
      const alt = alternatives(net, m.from, m.to, cost);
      if (!alt.length) { stuck += n; m.stuck = true; continue; }
      moved += n;
      for (const r of alt) {
        for (const a of r.arcs) add[a.key] += n * r.share;
        const id = r.arcs.map((a) => a.key).join(); const old = m.routes.get(id);
        if (old) old.n += n * r.share; else m.routes.set(id, { arcs: r.arcs, n: n * r.share });
      }
    }
    for (let i = 0; i < size; i++) flow[i] += add[i];
  }
  let dKm = 0; let dSec = 0;
  for (const m of moves) {
    m.routes = [...m.routes.values()].sort((a, b) => b.n - a.n);
    m.km = sum(m.path, (a) => a.e.len) / 1000; m.sec = sum(m.path, (a) => time(a, base[a.key], a.e.capacity));
    for (const r of m.routes) { r.km = sum(r.arcs, (a) => a.e.len) / 1000; r.sec = sum(r.arcs, (a) => time(a, flow[a.key], capOf(a))); dKm += r.n * (r.km - m.km); dSec += r.n * (r.sec - m.sec); }
  }
  const total = moves.reduce((s, m) => s + m.n, 0);
  return { t, day, rules, closed, lane, base, flow, moves, total, moved, stuck, cancelled: total * p.cancel, dKm: moved ? dKm / moved : 0, dSec: moved ? dSec / moved : 0, capOf };
}

/** Results per 5 minutes for a list of rules; recomputed only when rules, day, assumptions or measured values change. */
export class DetourModel {
  constructor(net, getRules) { this.net = net; this.getRules = getRules; this.cache = new Map(); }
  /** Number of 5-minute slots between two times that are not computed yet; computes one of them per call. */
  warm(day, from, to) {
    for (let t = from; t < to; t += DETOUR.step) if (!this.has(t, day)) { this.at(t, day); return true; }
    return false;
  }
  has(t, day) { return this.sig === `${this.net.version}|${signature(this.getRules())}` && this.cache.has(`${Math.min(86100, Math.floor(t / DETOUR.step) * DETOUR.step)}|${day}`); }
  at(t, day) {
    const rules = this.getRules(); const sig = `${this.net.version}|${signature(rules)}`;
    if (sig !== this.sig) { this.sig = sig; this.cache.clear(); }
    const slot = Math.min(86100, Math.floor(t / DETOUR.step) * DETOUR.step); const key = `${slot}|${day}`;
    let r = this.cache.get(key);
    if (r) return r;
    const tm = slot + DETOUR.step / 2; // state in the middle of the slot: a closure from 10:00 is in force at 10:00
    const active = rules.filter((x) => tm >= x.start && tm < x.end);
    const ended = rules.filter((x) => tm >= x.end && tm < x.end + DETOUR.recover && x.end > x.start);
    r = runDetour(this.net, tm, day, active);
    if (ended.length) { // just released: the detour fades out instead of vanishing
      const before = runDetour(this.net, tm, day, [...active, ...ended]); const w = (tm - Math.max(...ended.map((x) => x.end))) / DETOUR.recover;
      r.flow = before.flow.map((f, i) => f + (r.flow[i] - f) * w); r.fading = { moves: before.moves, left: 1 - w };
    }
    r.ended = ended; r.slot = slot;
    this.cache.set(key, r);
    return r;
  }
}

/** Both directions of a road: vehicles / h before and after, and the highest load of the open directions. */
export function edgeState(r, e) {
  let base = 0; let after = 0; let r0 = 0; let r1 = 0; let open = 0;
  for (const a of e.arcs) {
    base += r.base[a.key]; after += r.flow[a.key]; r0 = Math.max(r0, r.base[a.key] / e.capacity);
    if (!r.closed.has(a.key)) { open++; r1 = Math.max(r1, r.flow[a.key] / r.capOf(a)); }
  }
  return { base, after, add: after - base, pct: base ? (after - base) / base : 0, r0, r1, closed: !open, partly: open < e.arcs.length, lane: e.arcs.some((a) => r.lane.has(a.key)) };
}
/** Vehicles / h entering a junction before and after, and the highest load of the open approaches. */
export function junctionState(r, j) {
  let base = 0; let after = 0; let r0 = 0; let r1 = 0;
  for (const a of j.into) {
    base += r.base[a.key]; after += r.flow[a.key]; r0 = Math.max(r0, r.base[a.key] / a.e.capacity);
    if (!r.closed.has(a.key)) r1 = Math.max(r1, r.flow[a.key] / r.capOf(a));
  }
  return { base, after, add: after - base, pct: base ? (after - base) / base : 0, r0, r1 };
}
export const isOver = (x) => x >= LOAD.over;
