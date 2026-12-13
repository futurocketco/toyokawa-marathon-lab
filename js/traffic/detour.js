// Simple detour estimate for the road closures. NOT a forecast of congestion or of the routes drivers really take.
// 1. The estimated normal flow on the closed directions is split into straight-through movements.
// 2. Each movement leaves the road up to `lookAhead` before the closure and comes back after it.
// 3. It takes the quickest open route; the trips are loaded in slices so that busy roads become slower (BPR curve).
// Unknown and therefore ignored: true origins / destinations, signals, queues, minor streets, guidance by staff.
import { DETOUR, PARAMS } from './assumptions.js';
import { angleDiff } from './network.js';

class Heap {
  constructor() { this.a = []; }
  push(k, v) { const { a } = this; let i = a.push([k, v]) - 1; while (i) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const { a } = this; const top = a[0]; const last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { let m = 2 * i + 1; if (m >= a.length) break; if (m + 1 < a.length && a[m + 1][0] < a[m][0]) m++; if (a[i][0] <= a[m][0]) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top;
  }
}

/** Quickest path over open arcs, or null. */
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

/** Closed arc keys and one-lane arc keys for a set of regulation ids in force. */
export function closures(net, active) {
  const closed = new Set(); const lane = new Set();
  for (const e of net.edges) {
    if (!e.reg) continue;
    for (const a of e.arcs) {
      if (e.reg[a.dir].closed.some((id) => active.has(id))) closed.add(a.key);
      else if (e.reg[a.dir].lane.some((id) => active.has(id))) lane.add(a.key);
    }
  }
  return { closed, lane };
}

export function runDetour(net, t, active, p = net.params ?? PARAMS) {
  const { closed, lane } = closures(net, active);
  const base = new Map(); const left = new Map();
  for (const e of net.edges) for (const a of e.arcs) { const f = net.normal(e, a.dir, t); base.set(a.key, f); left.set(a.key, f); }
  const cap = (a) => a.e.capacity * (lane.has(a.key) ? a.e.laneLeft ?? DETOUR.oneLane : 1);
  const straight = (list, arc, back, ok) => {
    let best = null;
    for (const a of list) {
      if (!ok(a) || a.e === arc.e) continue;
      const turn = back ? angleDiff(a.end, arc.start) : angleDiff(arc.end, a.start);
      if (turn <= DETOUR.turn && (!best || turn < best.turn)) best = { a, turn };
    }
    return best?.a;
  };

  // ---- movements on the closed directions, biggest flow first ----
  const moves = [];
  const arcs = net.edges.flatMap((e) => e.arcs).filter((a) => closed.has(a.key)).sort((a, b) => base.get(b.key) - base.get(a.key));
  for (const seed of arcs) {
    while (left.get(seed.key) > DETOUR.minFlow) {
      const path = [seed]; const seen = new Set([seed.from, seed.to]);
      const more = (a) => closed.has(a.key) && left.get(a.key) > DETOUR.minFlow;
      for (let a; (a = straight(net.out[path.at(-1).to], path.at(-1), false, more)) && !seen.has(a.to);) { path.push(a); seen.add(a.to); }
      for (let a; (a = straight(net.into[path[0].from], path[0], true, more)) && !seen.has(a.from);) { path.unshift(a); seen.add(a.from); }
      const n = Math.min(...path.map((a) => left.get(a.key)));
      for (const a of path) left.set(a.key, left.get(a.key) - n);
      // drivers leave earlier and return later, as long as the road goes straight on and carries that many vehicles
      const open = (a) => !closed.has(a.key) && left.get(a.key) >= n;
      let len = 0;
      for (let a; len < DETOUR.lookAhead && (a = straight(net.into[path[0].from], path[0], true, open)) && !seen.has(a.from);) { path.unshift(a); seen.add(a.from); len += a.e.len; }
      len = 0;
      for (let a; len < DETOUR.lookAhead && (a = straight(net.out[path.at(-1).to], path.at(-1), false, open)) && !seen.has(a.to);) { path.push(a); seen.add(a.to); len += a.e.len; }
      for (const a of path) if (!closed.has(a.key)) left.set(a.key, left.get(a.key) - n);
      moves.push({ from: path[0].from, to: path.at(-1).to, n, path, routes: [] });
    }
  }

  // ---- put them back on the open network ----
  const flow = new Map(base);
  for (const k of closed) flow.set(k, 0);
  for (const m of moves) for (const a of m.path) if (!closed.has(a.key)) flow.set(a.key, Math.max(0, flow.get(a.key) - m.n));
  const free = (a) => a.e.len / (net.speed(a.e, a.dir) / 3.6);
  const [ba, bb] = DETOUR.bpr;
  const cost = (a) => (closed.has(a.key) ? Infinity : free(a) * (1 + ba * Math.min(3, flow.get(a.key) / cap(a)) ** bb));
  let stuck = 0; let moved = 0; let extraKm = 0; let extraSec = 0;
  for (let k = 0; k < DETOUR.slices; k++) {
    const add = new Map();
    for (const m of moves) {
      const n = (m.n * (1 - p.cancel)) / DETOUR.slices;
      const r = quickest(net, m.from, m.to, cost);
      if (!r) { stuck += n; continue; }
      for (const a of r) add.set(a.key, (add.get(a.key) || 0) + n);
      moved += n; m.routes.push({ arcs: r, n });
      extraKm += n * (r.reduce((s, a) => s + a.e.len, 0) - m.path.reduce((s, a) => s + a.e.len, 0)) / 1000;
      extraSec += n * (r.reduce((s, a) => s + cost(a), 0) - m.path.reduce((s, a) => s + free(a), 0));
    }
    for (const [key, n] of add) flow.set(key, flow.get(key) + n);
  }
  const total = moves.reduce((s, m) => s + m.n, 0);
  return { t, closed, lane, base, flow, moves, total, moved, stuck, cancelled: total * p.cancel, extraKm, delay: moved ? extraSec / moved : 0, capOf: cap };
}

/** Results per 10 minutes, recomputed only when the closures or the assumptions change. */
export class DetourModel {
  constructor(net, regulation) { this.net = net; this.reg = regulation; this.cache = new Map(); }
  clear() { this.cache.clear(); }
  at(t) {
    const slot = Math.floor(t / DETOUR.step) * DETOUR.step;
    // state in the middle of the slot, so that a closure starting at 10:00 is in force from 10:00
    const active = new Set(this.reg.items.filter((i) => i.props.type !== 'open' && this.reg.stateOf(i, slot + DETOUR.step / 2) === 'active').map((i) => i.props.id));
    const key = `${slot}|${[...active].sort().join()}`;
    let r = this.cache.get(key);
    if (!r) this.cache.set(key, (r = runDetour(this.net, slot + DETOUR.step / 2, active)));
    return r;
  }
}

/** Both directions together: { base, event, r0, r1 } (vehicles / h, highest load of the open directions). */
export function edgeState(net, r, e) {
  let base = 0; let event = 0; let r0 = 0; let r1 = 0;
  for (const a of e.arcs) {
    base += r.base.get(a.key); event += r.flow.get(a.key);
    r0 = Math.max(r0, r.base.get(a.key) / e.capacity);
    if (!r.closed.has(a.key)) r1 = Math.max(r1, r.flow.get(a.key) / r.capOf(a));
  }
  return { base, event, r0, r1 };
}
