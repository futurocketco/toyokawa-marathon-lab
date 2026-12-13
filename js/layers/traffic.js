// Road traffic: colour and width by volume, congestion degree, travel speed, event-day estimate, difference
// and census gaps. The LINE STYLE always tells the kind of data behind a road:
//   solid = observed in the census | dashed = published estimate | short dashes = no census value (assumption)
import { heightSampler } from '../core/terrain-gsi.js';
import { RoadNetwork, KX, KY } from '../traffic/network.js';
import { DetourModel, edgeState } from '../traffic/detour.js';
import { candidates } from '../traffic/candidates.js';
import { LOAD } from '../traffic/assumptions.js';

const SEQ = ['#2f6fbf', '#3987e5', '#86b6ef', '#e3f0ff']; // volume: one hue, brighter = more
const LOADC = ['#12a594', '#ffd84d', '#f0384c'];
const CONG = ['#12a594', '#ffd84d', '#ff8f3d', '#f0384c'];
const SPEED = ['#f0384c', '#ff8f3d', '#ffd84d', '#12a594'];
const UP = ['#b36bff', '#d58bff', '#f5c4ff'];
const DOWN = ['#1f9ad6', '#4fb7ea', '#a5e0ff'];
const GAP = { observed: '#5b6b7e', estimated: '#8fa3ba', none: '#ff8f3d', 'no-census': '#ffd84d' };
const NODATA = '#71839a';
export const DIFF_STEPS = [30, 100, 250];
const step = (v, t) => t.filter((x) => v >= x).length;
const vstep = [300, 800, 1600];

/** Everything the panel needs to explain a view. `unit` classes are [label, colour]. */
export const VIEWS = {
  weekday: { label: '平日の交通量', note: '国土交通省 令和3年度調査の平日の公表値。線が太く明るいほど交通量が多い（両方向の合計）。値のない道路は灰色で、数値を表示しません。', legend: [['300台/時未満', SEQ[0]], ['300〜', SEQ[1]], ['800〜', SEQ[2]], ['1,600台/時以上', SEQ[3]], ['公表値なし', NODATA]] },
  congestion: { label: '混雑度', note: 'センサス公表の混雑度（平日12時間の交通量÷交通容量）。1日を通した指標で、その時刻の渋滞を示すものではありません。', legend: [['1.0未満', CONG[0]], ['1.0〜1.25', CONG[1]], ['1.25〜1.75', CONG[2]], ['1.75以上', CONG[3]], ['公表値なし', NODATA]] },
  speed: { label: '旅行速度', note: 'センサス公表の平日昼間（非混雑時）の旅行速度。上りと下りの遅い方で色分け。', legend: [['20km/h未満', SPEED[0]], ['20〜', SPEED[1]], ['30〜', SPEED[2]], ['40km/h以上', SPEED[3]], ['公表値なし', NODATA]] },
  normal: { label: '通常の日曜（推計）', note: '平日の値に仮の係数を掛けた推計で、日曜の実測ではありません。色は仮定した交通容量に対する負荷。', legend: [['負荷 0.7未満', LOADC[0]], ['0.7〜1.0', LOADC[1]], ['1.0以上', LOADC[2]]] },
  event: { label: '大会当日（試算）', note: '規制で通れない交通を、通れる道路に振り替えた簡易シミュレーション。実際の渋滞や迂回経路の予測ではありません。', legend: [['負荷 0.7未満', LOADC[0]], ['0.7〜1.0', LOADC[1]], ['1.0以上', LOADC[2]]] },
  diff: { label: '通常日曜との差', note: '大会当日（試算）−通常の日曜（推計）。どちらも推計値です。', legend: [['+30台/時〜', UP[0]], ['+100〜', UP[1]], ['+250台/時以上', UP[2]], ['−30台/時〜', DOWN[0]], ['−100〜', DOWN[1]], ['−250台/時以下', DOWN[2]]] },
  gap: { label: '調査の空白', note: 'センサスの観測値がない道路を強調。番号はAIカメラの候補地点（設置の可否は未調査）。', legend: [['センサス対象外・照合できず', GAP['no-census']], ['対象だが交通量の公表なし', GAP.none], ['公表推定値のみ', GAP.estimated], ['観測値あり', GAP.observed]] },
};
export const EVENT_VIEWS = ['normal', 'event', 'diff'];

function offset(g, m) {
  return g.map((c, i) => {
    const a = g[Math.max(0, i - 1)]; const b = g[Math.min(g.length - 1, i + 1)];
    const dx = (b[0] - a[0]) * KX; const dy = (b[1] - a[1]) * KY; const L = Math.hypot(dx, dy) || 1;
    return [c[0] + ((-dy / L) * m) / KX, c[1] + ((dx / L) * m) / KY];
  });
}
function densify(g, d = 25) {
  const out = [g[0]];
  for (let i = 1; i < g.length; i++) {
    const [a, b] = [g[i - 1], g[i]]; const n = Math.max(1, Math.ceil(Math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) / d));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

export const trafficLayer = {
  id: 'traffic', label: '道路交通量（センサス）', group: 'traffic', defaultVisible: false,
  view: 'weekday', split: false, selected: null, time: 0, counts: null, cands: [],

  async init({ Cesium: C, viewer, bus, regulationLayer }) {
    this.C = C; this.viewer = viewer; this.bus = bus;
    const res = await fetch('data/traffic.json');
    if (!res.ok) throw new Error(`traffic.json: HTTP ${res.status}`);
    this.net = new RoadNetwork(await res.json());
    this.model = new DetourModel(this.net, regulationLayer);
    this.h = await heightSampler();
    this.root = viewer.scene.primitives.add(new C.PrimitiveCollection());
    this.root.show = false;
    this.sets = {}; // 'total' = one line per road, 'split' = one line per direction (built on first use)
    this.labels = this.root.add(new C.LabelCollection({ scene: viewer.scene }));
    this.points = this.root.add(new C.PointPrimitiveCollection());
    bus.on('clock:tick', (t) => { this.time = t; this.update(); });
    bus.on('regulation:changed', () => this.update());
  },

  _set(name) {
    if (this.sets[name]) return this.sets[name];
    const C = this.C; const lines = this.root.add(new C.PolylineCollection());
    const items = this.net.edges.flatMap((e) => (name === 'total' ? [{ e, arcs: e.arcs }] : e.arcs.map((a) => ({ e, arcs: [a] }))));
    for (const it of items) {
      let g = densify(it.e.g);
      if (name === 'split' && !it.e.one) g = offset(g, it.arcs[0].dir ? -5 : 5); // traffic keeps left
      const p = g.map(([x, y]) => C.Cartesian3.fromDegrees(x, y, this.h(x, y) + 2));
      const dash = { observed: 0, estimated: 18, none: 8, 'no-census': 8 }[it.e.kind];
      const color = C.Color.fromCssColorString(NODATA);
      const material = dash ? C.Material.fromType('PolylineDash', { color, gapColor: C.Color.TRANSPARENT, dashLength: dash }) : C.Material.fromType('Color', { color });
      it.line = lines.add({ positions: p, width: 2, material, id: { kind: 'road', id: it.e.id } });
    }
    return (this.sets[name] = { lines, items });
  },

  result() { return this.model.at(this.time); },

  /** { color, width } of a set of arcs in the current view; null hides the line. */
  style(e, arcs, r) {
    const w = (v) => 2 + 8 * Math.sqrt(Math.min(1, v / (this.split ? 1300 : 2600)));
    const sec = e.sec && this.net.sections[e.sec];
    if (this.view === 'weekday') {
      if (!e.published) return { color: NODATA, width: 1.5 };
      const v = arcs.reduce((s, a) => s + this.net.weekday(e, a.dir, this.time), 0);
      return { color: SEQ[step(v * (this.split && !e.one ? 2 : 1), vstep)], width: w(v) };
    }
    if (this.view === 'congestion') return sec?.congestion ? { color: CONG[step(sec.congestion, [1, 1.25, 1.75])], width: 5 } : { color: NODATA, width: 1.5 };
    if (this.view === 'speed') {
      const s = sec && arcs.map((a) => sec.speed.off[(a.dir === 0) === (e.fwd === 'up') ? 0 : 1]).concat(e.one || this.split ? [] : sec.speed.off).filter(Boolean);
      return s?.length ? { color: SPEED[step(Math.min(...s), [20, 30, 40])], width: 5 } : { color: NODATA, width: 1.5 };
    }
    if (this.view === 'gap') return { color: GAP[e.kind], width: e.kind === 'observed' ? 2 : e.published ? 2.5 : 4.5 };
    let base = 0; let ev = 0; let ratio = 0; let open = false;
    for (const a of arcs) {
      const b = r.base.get(a.key); const f = r.flow.get(a.key); base += b; ev += f;
      const shut = r.closed.has(a.key);
      if (this.view === 'normal') { ratio = Math.max(ratio, b / e.capacity); open = true; } else if (!shut) { ratio = Math.max(ratio, f / r.capOf(a)); open = true; }
    }
    if (this.view === 'diff') {
      const d = ev - base; const k = step(Math.abs(d), DIFF_STEPS) - 1;
      return k < 0 ? null : { color: (d > 0 ? UP : DOWN)[k], width: 3.5 + 2 * k };
    }
    return open ? { color: LOADC[step(ratio, [LOAD.warn, LOAD.over])], width: w(this.view === 'normal' ? base : ev) } : null;
  },

  update(force = false) {
    if (!this.net || !this.on) return;
    const name = this.split ? 'split' : 'total';
    const set = this._set(name);
    for (const [k, s] of Object.entries(this.sets)) s.lines.show = k === name;
    const r = EVENT_VIEWS.includes(this.view) ? this.result() : null;
    for (const it of set.items) {
      let st = this.style(it.e, it.arcs, r);
      const sel = it.e.id === this.selected;
      if (sel) st = { color: st?.color || NODATA, width: (st?.width || 2) + 4 };
      const key = st ? `${st.color}|${Math.round(st.width * 2)}` : '';
      if (key === it.key && !force) continue;
      it.key = key; it.line.show = !!st;
      if (!st) continue;
      it.line.width = st.width;
      it.line.material.uniforms.color = this.C.Color.fromCssColorString(st.color).withAlpha(sel ? 1 : 0.92);
    }
    this.viewer.scene.requestRender();
  },

  setView(v) { this.view = v; this.markers(); this.update(); },
  setSplit(on) { this.split = on; this.update(true); },
  select(id) { if (id !== this.selected) { this.selected = id; this.update(); } },
  paramsChanged() { this.model.clear(); this.findCandidates(); this.markers(); this.update(); },
  setCameras(list) { this.cameras = list; this.findCandidates(); },

  /** Candidates are judged at 10:30, when every closure is in force. */
  findCandidates() { this.cands = candidates(this.net, this.model.at(10.5 * 3600), this.cameras || []); },

  markers() {
    const C = this.C; this.labels.removeAll(); this.points.removeAll();
    const put = (pos, text, bg, id) => this.labels.add({
      position: C.Cartesian3.fromDegrees(pos[0], pos[1], this.h(pos[0], pos[1]) + 10), text, font: '700 13px "Noto Sans JP", sans-serif',
      fillColor: C.Color.fromCssColorString('#0a1220'), showBackground: true, backgroundColor: C.Color.fromCssColorString(bg), backgroundPadding: new C.Cartesian2(7, 4),
      horizontalOrigin: C.HorizontalOrigin.CENTER, verticalOrigin: C.VerticalOrigin.CENTER, disableDepthTestDistance: Number.POSITIVE_INFINITY, id,
    });
    if (this.view === 'gap') this.cands.forEach((c, i) => put(c.pos, `候補${i + 1}`, '#ffd84d', { kind: 'candidate', index: i }));
    for (const d of this.counts?.devices || []) put(d.pos, `${this.counts.kind === 'measured' ? '実測' : 'サンプル'} ${d.name}`, this.counts.kind === 'measured' ? '#5cf2a6' : '#b9c6d6', { kind: 'road', id: d.e.id });
  },
  setCounts(c) { this.counts = c; this.markers(); },

  /** Road under the pointer; markers win. */
  pick(pos) {
    if (!this.on) return null;
    const hit = this.viewer.scene.drillPick(pos, 8, 9, 9).map((p) => p.id).filter((id) => id?.kind === 'road' || id?.kind === 'candidate');
    return hit.find((i) => i.kind === 'candidate') || hit[0] || null;
  },
  edgeState(e, r = this.result()) { return edgeState(this.net, r, e); },

  setVisible(on) { this.on = on; if (this.root) this.root.show = on; if (on) { this.markers(); this.update(true); } },
};
