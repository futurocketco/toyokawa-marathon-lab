// Regulated sections of the running scenario (red dashes + no-entry signs, orange for one-lane sections)
// and the change labels "+320台/h +45%" on the roads that gain most traffic.
import { drape } from '../core/path.js';
import { heightSampler } from '../core/terrain-gsi.js';
import { metres } from '../data/road-network.js';
import { edgeState } from '../sim/detour.js';
import { takeBox } from '../core/declutter.js';
import { fmtN } from '../ui/charts.js';

const CLOSED = '#ff2d55'; const LANE = '#ff9a1a';
function sign(kind) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
  g.beginPath(); g.arc(32, 32, 29, 0, 7); g.fillStyle = '#fff'; g.fill(); g.beginPath(); g.arc(32, 32, 26, 0, 7); g.fillStyle = kind === 'lane' ? LANE : '#d8002b'; g.fill();
  if (kind === 'lane') { g.fillStyle = '#1b1200'; g.font = '700 22px "Noto Sans JP", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('片側', 32, 33); return c; }
  g.strokeStyle = '#fff'; g.lineWidth = 8; g.lineCap = 'round'; // both directions closed: cross; one direction: bar
  if (kind === 'dir') { g.beginPath(); g.moveTo(17, 32); g.lineTo(47, 32); g.stroke(); } else for (const [x0, x1] of [[21, 43], [43, 21]]) { g.beginPath(); g.moveTo(x0, 21); g.lineTo(x1, 43); g.stroke(); }
  return c;
}
const signed = (v) => `${v > 0 ? '+' : '−'}${fmtN(Math.abs(v))}`;

export const closuresLayer = {
  id: 'closures', label: '通行止め区間', group: 'traffic', defaultVisible: false,
  async init(ctx) {
    const { net } = await ctx.traffic; const { Cesium: C, viewer, state } = ctx;
    Object.assign(this, { C, viewer, net, state, sim: ctx.sim, h: await heightSampler(), win: new C.Cartesian2(), labelItems: [] });
    this.root = viewer.scene.primitives.add(new C.PrimitiveCollection()); this.root.show = false;
    this.lines = this.root.add(new C.PolylineCollection()); this.signs = this.root.add(new C.BillboardCollection({ scene: viewer.scene })); this.labels = this.root.add(new C.LabelCollection({ scene: viewer.scene }));
    this.img = { closed: sign('closed'), dir: sign('dir'), lane: sign('lane') };
  },

  update(t) {
    if (!this.on || !this.net) return;
    const { C, net, state } = this; const sim = this.sim(); const rules = sim.rules(); const show = state.simView !== 'base';
    const st = (r) => (t >= r.start && t < r.end ? 'on' : t < r.start ? 'pre' : 'off');
    const key = `${show}|${rules.map((r) => `${r.id}${st(r)}${r.closed.size}/${r.lane.size}`).join()}|${sim.rows.map((r) => r.type).join()}|${sim.scenario}`;
    if (key !== this.key) {
      this.key = key; this.lines.removeAll(); this.signs.removeAll(); const placed = [];
      const edges = new Map(); // edge -> { closed, lane, active }
      for (const r of show ? rules : []) { const s = st(r); if (s === 'off') continue; for (const k of [...r.closed, ...r.lane]) { const id = k >> 1; const x = edges.get(id) || edges.set(id, { c: new Set(), l: new Set(), pre: new Set() }).get(id); (s === 'pre' ? x.pre : r.closed.has(k) ? x.c : x.l).add(k); } }
      for (const [id, x] of edges) {
        const e = net.edges[id]; const active = x.c.size || x.l.size; const closed = x.c.size || !x.l.size; const color = C.Color.fromCssColorString(closed ? CLOSED : LANE);
        this.lines.add({ positions: drape(C, e.g, this.h, 6), width: active ? (closed ? 9 : 7) : 3, id: { kind: 'road', id },
          material: C.Material.fromType('PolylineDash', { color: color.withAlpha(active ? 1 : 0.6), gapColor: active ? C.Color.fromCssColorString('#2a0611').withAlpha(0.55) : C.Color.TRANSPARENT, dashLength: active ? 20 : 12 }) });
        if (!active || placed.some((p) => metres(p, e.mid) < 260)) continue;
        placed.push(e.mid); const img = !closed ? 'lane' : x.c.size < e.arcs.length ? 'dir' : 'closed';
        this.signs.add({ position: C.Cartesian3.fromDegrees(...e.mid, this.h(...e.mid) + 14), image: this.img[img], width: 24, height: 24, disableDepthTestDistance: Number.POSITIVE_INFINITY, eyeOffset: new C.Cartesian3(0, 0, -30), scaleByDistance: new C.NearFarScalar(800, 1.15, 9000, 0.7), id: { kind: 'road', id } });
      }
    }
    this._labels(t, show);
  },

  /** The biggest changes, at most one label per 350 m. */
  _labels(t, show) {
    const { C, net, state } = this; const r = this.sim().at(t, state.day); const k2 = `${show}|${r.slot}|${this.key}|${state.day}|${net.version}`;
    if (k2 === this.k2) return; this.k2 = k2; this.labels.removeAll(); this.labelItems = []; if (!show || !(r.moves.length || r.fading)) return;
    const all = net.edges.map((e) => ({ e, ...edgeState(r, e) })).filter((x) => !x.closed && x.add >= 30).sort((a, b) => b.add - a.add); const at = [];
    for (const x of all) {
      if (at.some((p) => metres(p, x.e.mid) < 350)) continue; at.push(x.e.mid); if (at.length > 16) break;
      const color = x.add >= 250 ? '#ff4b3e' : x.add >= 100 ? '#ff9330' : '#ffd84d'; const hot = x.r1 >= 1 ? '  ⚠容量超' : '';
      const text = `${signed(x.add)}台/h  ${signed(x.pct * 100)}%${hot}\n通常${fmtN(x.base)} → ${fmtN(x.after)}`;
      const position = C.Cartesian3.fromDegrees(...x.e.mid, this.h(...x.e.mid) + 12);
      const label = this.labels.add({ position, text, font: '700 13px "Noto Sans JP", sans-serif', fillColor: C.Color.fromCssColorString('#ffffff'), showBackground: true, backgroundColor: C.Color.fromCssColorString('#0a1220').withAlpha(0.9), backgroundPadding: new C.Cartesian2(8, 5), horizontalOrigin: C.HorizontalOrigin.LEFT, verticalOrigin: C.VerticalOrigin.BOTTOM, pixelOffset: new C.Cartesian2(12, -10), disableDepthTestDistance: Number.POSITIVE_INFINITY, id: { kind: 'road', id: x.e.id } });
      const dot = this.labels.add({ position, text: '●', font: '700 15px sans-serif', fillColor: C.Color.fromCssColorString(color), outlineColor: C.Color.BLACK, outlineWidth: 3, style: C.LabelStyle.FILL_AND_OUTLINE, horizontalOrigin: C.HorizontalOrigin.CENTER, verticalOrigin: C.VerticalOrigin.CENTER, disableDepthTestDistance: Number.POSITIVE_INFINITY, id: { kind: 'road', id: x.e.id } });
      this.labelItems.push({ position, label, dot, w: 30 + Math.max(...text.split('\n').map((q) => [...q].reduce((s, c) => s + (c.charCodeAt(0) > 255 ? 13 : 7.6), 0))) });
    }
  },
  declutter() {
    if (!this.on) return;
    for (const it of this.labelItems) { const w = this.C.SceneTransforms.worldToWindowCoordinates(this.viewer.scene, it.position, this.win); it.label.show = !!w && takeBox(w.x + 2, w.y - 54, it.w, 46); it.dot.show = it.label.show; }
  },
  pick(pos) {
    if (!this.on) return null; const p = this.viewer.scene.drillPick(pos, 6, 7, 7).find((x) => [this.signs, this.labels].includes(x.collection) && x.id?.kind === 'road'); return p?.id || null;
  },
  setVisible(on) { this.on = on; this.key = this.k2 = ''; if (this.root) this.root.show = on; },
};
