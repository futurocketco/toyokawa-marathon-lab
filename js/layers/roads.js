// Road lines: width = vehicles per hour, colour = the chosen indicator (from Higashikurume Urban Lab).
// TRAFFIC: volume, load, travel speed or data gaps. Roads without a published volume are drawn fainter: assumed, not empty.
// SIMULATION: before / after / difference; roads that gain traffic turn yellow, orange, red.
import { CONFIG } from '../config.js';
import { heightSampler } from '../core/terrain-gsi.js';
import { drape } from '../core/path.js';

export const SEQ = ['#2f6fbf', '#3987e5', '#86b6ef', '#e3f0ff'];   // volume: one hue, brighter = more
const SPEED = ['#f0384c', '#ff8f3d', '#ffd84d', '#12a594'];
export const UP = ['#ffd84d', '#ff9330', '#ff4b3e'];
export const DOWN = ['#3f7fbf', '#57a5ea', '#a9d6ff'];
const GAP = { observed: '#5b6b7e', estimated: '#8fa3ba', none: '#ff8f3d', 'no-census': '#ffd84d' };
const NODATA = '#71839a'; const LOADC = CONFIG.load.colors;
export const DIFF_STEPS = [30, 100, 250]; const VOL_STEPS = [300, 800, 1600];
const step = (v, t) => t.filter((x) => v >= x).length; const loadColor = (r) => LOADC[step(r, [CONFIG.load.warn, CONFIG.load.over])];

export const METRICS = {
  volume: { label: '交通量', legend: [['300台/h未満', SEQ[0]], ['300〜', SEQ[1]], ['800〜', SEQ[2]], ['1,600〜', SEQ[3]]], note: '両方向の合計。線が太く明るいほど多い' },
  load: { label: '交通負荷', legend: [['70%未満', LOADC[0]], ['70〜100%', LOADC[1]], ['100%以上', LOADC[2]]], note: '交通量÷想定容量（重い方の方向）。線の太さ＝交通量。渋滞の実測ではありません' },
  speed: { label: '旅行速度', legend: [['20km/h未満', SPEED[0]], ['20〜', SPEED[1]], ['30〜', SPEED[2]], ['40〜', SPEED[3]], ['公表値なし', NODATA]], note: 'センサス公表の平日昼間の速度（遅い方の方向）' },
  gap: { label: 'データの有無', legend: [['実測値あり', GAP.observed], ['公表推定値のみ', GAP.estimated], ['交通量の公表なし', GAP.none], ['センサス対象外など', GAP['no-census']]], note: '番号はAIカメラを置くと効果が大きい候補地点' },
};

export const roadsLayer = {
  id: 'roads',
  selected: null,

  async init(ctx) {
    const { net } = await ctx.traffic; const { Cesium: C, viewer, state } = ctx;
    Object.assign(this, { C, viewer, net, state, sim: ctx.sim });
    const h = this.h = await heightSampler();
    this.root = viewer.scene.primitives.add(new C.PrimitiveCollection()); this.root.show = !!this.on;
    this.lines = this.root.add(new C.PolylineCollection());
    this.colors = new Map(); // css -> Color
    this.items = net.edges.map((e) => ({ e, key: '', line: this.lines.add({ positions: drape(C, e.g, h, 5, 25), width: 3, material: C.Material.fromType('Color', { color: C.Color.fromCssColorString(NODATA) }), id: { kind: 'road', id: e.id } }) }));
    this.nodes = this.root.add(new C.PointPrimitiveCollection()); // named junctions can be clicked
    for (const j of net.junctions) this.nodes.add({ position: C.Cartesian3.fromDegrees(...j.pos, h(...j.pos) + 7), pixelSize: 8, color: C.Color.fromCssColorString('#dff3ff'), outlineColor: C.Color.fromCssColorString('#0a1c33'), outlineWidth: 2, scaleByDistance: new C.NearFarScalar(1200, 1.15, 9000, 0.45), id: { kind: 'junction', id: j.id } });
    this.route = this.root.add(new C.PolylineCollection());
  },

  _traffic(e, t) {
    const { net, state } = this; const { metric, day } = state; const grey = { color: NODATA, width: 1.5, alpha: 0.6 };
    if (metric === 'gap') return { color: GAP[e.kind], width: e.kind === 'observed' ? 2.5 : e.published ? 3 : 4.5 };
    if (metric === 'speed') {
      const s = e.sec && e.arcs.map((a) => net.sections[e.sec].speed.off[(a.dir === 0) === (e.fwd === 'up') ? 0 : 1]).filter(Boolean);
      return s?.length ? { color: SPEED[step(Math.min(...s), [20, 30, 40])], width: 5 } : grey;
    }
    if (!net.shown(e, state)) return grey; // "no value" is grey, never zero
    const f = e.arcs.map((a) => net.flow(e, a.dir, t, day)); const v = f.reduce((x, y) => x + y, 0); const alpha = e.published || net.isMeasured(e, day) ? 0.9 : 0.6;
    return { color: metric === 'load' ? loadColor(Math.max(...f) / e.capacity) : SEQ[step(v, VOL_STEPS)], width: this._width(v), alpha };
  },
  _sim(e, r) {
    const { simView, simMetric } = this.state; let base = 0; let after = 0; let r0 = 0; let r1 = 0; let open = 0;
    for (const a of e.arcs) { base += r.base[a.key]; after += r.flow[a.key]; r0 = Math.max(r0, r.base[a.key] / e.capacity); if (!r.closed.has(a.key)) { open++; r1 = Math.max(r1, r.flow[a.key] / r.capOf(a)); } }
    if (simView === 'base') return { color: simMetric === 'risk' ? loadColor(r0) : SEQ[step(base, VOL_STEPS)], width: this._width(base) };
    if (!open) return null; // drawn by the closures layer
    const d = after - base; const k = step(Math.abs(d), DIFF_STEPS) - 1;
    if (simView === 'diff') return k < 0 ? { color: '#5b6b7e', width: 1.5, alpha: 0.5 } : { color: (d > 0 ? UP : DOWN)[k], width: 4 + 2.5 * k };
    if (simMetric === 'risk') return { color: loadColor(r1), width: this._width(after) };
    return d > 0 && k >= 0 ? { color: UP[k], width: this._width(after) + 2 + k } : { color: SEQ[step(after, VOL_STEPS)], width: this._width(after), alpha: 0.7 };
  },
  _width: (v) => 1.5 + 8.5 * Math.sqrt(Math.min(1, v / 2600)),

  update(t) {
    if (!this.items || !this.on) return;
    const r = this.state.tab === 'simulation' ? this.sim().at(t, this.state.day) : null;
    for (const it of this.items) {
      let s = r ? this._sim(it.e, r) : this._traffic(it.e, t);
      if (it.e.id === this.selected) s = { color: s?.color || NODATA, width: (s?.width || 3) + 4, alpha: 1 };
      const width = s && Math.round(s.width * 2) / 2; const key = s ? `${s.color}|${width}|${s.alpha ?? 0.9}` : '';
      if (key === it.key) continue;
      it.key = key; it.line.show = !!s; if (!s) continue;
      if (!this.colors.has(s.color)) this.colors.set(s.color, this.C.Color.fromCssColorString(s.color));
      const u = it.line.material.uniforms.color; this.C.Color.clone(this.colors.get(s.color), u); u.alpha = s.alpha ?? 0.9; it.line.width = width;
    }
  },

  /** Highlights one detour: the usual way (white dashes) and its alternative routes. */
  showRoutes(move) {
    if (!this.route) return; const { C } = this; this.route.removeAll(); if (!move) return;
    const add = (arcs, color, lift, width, dash) => { for (const a of arcs) this.route.add({ positions: drape(C, a.e.g, this.h, lift), width, material: dash ? C.Material.fromType('PolylineDash', { color, gapColor: C.Color.TRANSPARENT, dashLength: 14 }) : C.Material.fromType('PolylineGlow', { color, glowPower: 0.25 }) }); };
    add(move.path, C.Color.WHITE.withAlpha(0.85), 9, 3, true);
    move.routes.slice(0, 3).forEach((q, i) => add(q.arcs, C.Color.fromCssColorString('#ff6bf0').withAlpha(1 - 0.22 * i), 8, 16 - 4 * i));
  },

  /** Candidate site, junction or road under the pointer (they may lie under buildings or vehicles). */
  pick(pos) {
    if (!this.on) return null;
    const hit = this.viewer.scene.drillPick(pos, 10, 13, 13).map((p) => p.id).filter((id) => ['road', 'junction', 'candidate'].includes(id?.kind));
    return hit.find((i) => i.kind === 'candidate') || hit.find((i) => i.kind === 'junction') || hit[0] || null;
  },
  setVisible(on) { this.on = on; if (this.root) this.root.show = on; },
};
