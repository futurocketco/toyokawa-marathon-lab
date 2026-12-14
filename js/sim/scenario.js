// Regulation scenarios. A rule is { id, label, start, end (s of day), closed: Set(arcKey), lane: Set(arcKey), ... };
// the detour model only knows rules, so official and hand-made closures work the same way.
import { angleDiff } from '../data/road-network.js';

export const SCENARIOS = {
  none: { label: '通常時', sub: '交通規制なし', desc: '規制をかけない状態です。比較の基準になります。' },
  event2025: { label: '2025年大会の交通規制', sub: '公式の規制図・時刻', desc: '2025年11月16日（日）の公式情報をもとにした規制。通行止め10:00〜12:00、姫街道の片側規制10:10〜11:10（いずれも予定時刻）。' },
  himekaido: { label: '姫街道の規制のみ', sub: '体育館前〜中央通5丁目', desc: '姫街道だけを規制した場合の影響を切り出して見ます。' },
  custom: { label: 'カスタム交通規制', sub: '地図で道路を選ぶ', desc: '地図の道路をクリックして、規制する区間・種類・時刻を自由に設定します。' },
};
const H = 3600;

/** Rules of the official 2025 map. `end` follows the release mode chosen on the marathon page. */
export function officialRules(net, regulation) {
  return regulation.items.filter((i) => i.props.type !== 'open').map((it) => {
    const { id, label, start } = it.props; const closed = new Set(); const lane = new Set(); const edges = new Set();
    for (const e of net.edges) for (const a of e.reg ? e.arcs : []) {
      if (e.reg[a.dir].closed.includes(id)) { closed.add(a.key); edges.add(e.id); }
      if (e.reg[a.dir].lane.includes(id) && e.len > 15) { lane.add(a.key); edges.add(e.id); } // junction stubs do not count
    }
    return { id, label, start: it.start, end: regulation.endOf(it), officialEnd: it.officialEnd, closed, lane, edges: [...edges], official: true, startText: start };
  }).filter((r) => r.closed.size || r.lane.size);
}

export function himekaidoRules(net, regulation, full) {
  const r = officialRules(net, regulation).find((x) => x.id === 'r-himekaido');
  if (!full) return [r];
  return [{ ...r, id: 'hime-full', label: '姫街道 市役所前（全面通行止め・仮想）', closed: new Set(r.edges.flatMap((id) => net.edges[id].arcs.map((a) => a.key))), lane: new Set(), official: false }];
}

/** The 2025 event; `full` closes Himekaido in front of the city hall in both directions instead of one lane (hypothetical). */
export const eventRules = (net, regulation, full) => (full ? [...officialRules(net, regulation).filter((r) => r.id !== 'r-himekaido'), ...himekaidoRules(net, regulation, true)] : officialRules(net, regulation));
/** Scenarios in which Himekaido can be one lane (as in 2025) or fully closed. */
export const HIME_CHOICE = ['event2025', 'himekaido'];

export const TYPES = { closed: '全面通行止め', lane: '片側1車線規制', dir0: '', dir1: '', asis: '公式図どおり' };
let seq = 0;
/** A row of the custom editor for a clicked road; the opposite carriageway is taken along. */
export function customRow(net, e, { start = 10 * H, end = 12 * H } = {}) {
  const twin = net.twin(e); const edges = [e.id, ...(twin ? [twin.id] : [])];
  return { id: `c${++seq}`, label: net.roadName(e), where: net.ends(e), edges, type: 'closed', start, end, dirs: e.dir };
}
/** Copies existing rules into editable rows. */
export const rowsFrom = (net, rules) => rules.map((r) => ({ id: `c${++seq}`, label: r.label, where: '', edges: r.edges, type: 'asis', start: r.start, end: r.end, dirs: net.edges[r.edges[0]].dir, asis: { closed: r.closed, lane: r.lane } }));

export function customRule(net, row) {
  const rule = { id: row.id, label: row.label, start: row.start, end: row.end, closed: new Set(), lane: new Set(), edges: row.edges };
  if (row.type === 'asis') return { ...rule, ...row.asis };
  const ref = net.edges[row.edges[0]].arcs[0].start; // "direction 0" of the row = direction 0 of the clicked road
  for (const id of row.edges) for (const a of net.edges[id].arcs) {
    const same = angleDiff(a.start, ref) <= 90;
    if (row.type === 'closed' || (row.type === 'dir0' && same) || (row.type === 'dir1' && !same)) rule.closed.add(a.key);
    if (row.type === 'lane') rule.lane.add(a.key);
  }
  return rule;
}
/** Content of the rules, so that cached results are dropped when anything changes. */
export const signature = (rules) => rules.map((r) => `${r.id}:${r.start}-${r.end}:${[...r.closed].join('.')}/${[...r.lane].join('.')}`).join('|');
