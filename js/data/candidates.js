// Where is census data missing, and where would a vehicle-counting AI camera add the most? No Cesium in here.
// The score only orders junctions for discussion; mounting, power, permission and angle of view are not examined.
import { metres } from './road-network.js';
import { edgeState } from '../sim/detour.js';

export const WEIGHTS = { gap: 0.4, detour: 0.4, regulation: 0.2 };
const SPACING = 350; // m between two candidates

/** km of road by data kind. `filter` picks the edges. */
export function coverage(net, filter = () => true) {
  const out = { observed: 0, estimated: 0, none: 0, 'no-census': 0 };
  for (const e of net.edges) if (filter(e)) out[e.kind] += e.len / 1000;
  return out;
}

export function candidates(net, result, n = 8) {
  const state = new Map(net.edges.map((e) => [e.id, edgeState(result, e)]));
  const regulated = (e) => e.arcs.some((a) => result.closed.has(a.key) || result.lane.has(a.key));
  const list = [];
  net.nodes.forEach((pos, i) => {
    const edges = [...new Set([...net.out[i], ...net.into[i]].map((a) => a.e))].filter((e) => e.len > 30 || regulated(e));
    if (edges.length < 3) return;
    const vol = edges.reduce((s, e) => s + state.get(e.id).base, 0);
    const blind = edges.reduce((s, e) => s + (e.kind === 'observed' ? 0 : e.kind === 'estimated' ? 0.5 : 1) * state.get(e.id).base, 0) / (vol || 1);
    const add = edges.reduce((s, e) => s + Math.max(0, state.get(e.id).add), 0) / 2; // in and out
    const reg = edges.filter(regulated).length;
    const border = reg && edges.some((e) => !regulated(e)); // edge of the closed area: where drivers have to turn off
    if (!add && !reg) return;
    list.push({ node: i, pos, edges, blind, add, reg, border, missing: edges.filter((e) => !e.published).length, estimated: edges.filter((e) => e.kind === 'estimated').length });
  });
  const top = Math.max(1, ...list.map((c) => c.add));
  for (const c of list) { c.score = 100 * (WEIGHTS.gap * c.blind + WEIGHTS.detour * Math.sqrt(c.add / top) + WEIGHTS.regulation * (c.border ? 1 : c.reg ? 0.4 : 0)); c.name = net.nodeName(c.node); }
  list.sort((a, b) => b.score - a.score);
  const pick = [];
  for (const c of list) { if (pick.every((p) => metres(p.pos, c.pos) > SPACING)) pick.push(c); if (pick.length === n) break; }
  return pick;
}
