// TRAFFIC and SIMULATION tabs: normal road traffic, and what a closure does to it. Built from the modules of
// Higashikurume Urban Lab with the road network and the census volumes of Toyokawa.
import { CONFIG } from '../config.js';
import { flyToPoint } from '../core/viewer.js';
import { startPass } from '../core/declutter.js';
import { RoadNetwork } from '../data/road-network.js';
import { SpotFeed } from '../data/feeds.js';
import { candidates } from '../data/candidates.js';
import { measuredHours } from '../data/counts.js';
import { SCENARIOS } from '../sim/scenario.js';
import { Simulation } from '../sim/traffic-sim.js';
import { regulationLayer } from '../layers/regulation.js';
import { roadsLayer, METRICS, SEQ, UP, DOWN, DIFF_STEPS } from '../layers/roads.js';
import { vehiclesLayer, FLOW_COLORS } from '../layers/agents.js';
import { closuresLayer } from '../layers/closures.js';
import { spotsLayer, columnsLayer } from '../layers/spots.js';
import { heatmapLayer, HEAT_STOPS } from '../layers/heatmap.js';
import { initMonitoring, updateMonitoring, renderSpot, updateSpot } from '../ui/monitoring.js';
import { initAnalysis, updateAnalysis } from '../ui/analysis.js';
import { initDataPanel, renderGap } from '../ui/data-panel.js';
import { initSimulation, updateSimulation, renderOptions } from '../ui/simulation.js';
import * as road from '../ui/road-ui.js';
import { hm, fmtN, esc } from '../ui/charts.js';

const H = 3600; const $ = (s) => document.querySelector(s); const $$ = (s) => [...document.querySelectorAll(s)];
export const trafficLayers = [heatmapLayer, roadsLayer, closuresLayer, vehiclesLayer, columnsLayer, spotsLayer];

/** Road graph, measuring points and their feed. Points are moved onto the road they count. */
export async function loadTraffic() {
  const load = async (n) => { const r = await fetch(`data/${n}.json`); if (!r.ok) throw new Error(`${n}.json: HTTP ${r.status}`); return r.json(); };
  const [roads, points] = await Promise.all([load('traffic'), load('traffic-spots')]); const net = new RoadNetwork(roads);
  const spots = points.spots.map((s) => { const n = net.nearest(s.lon, s.lat, (e) => (s.ref ? e.ref.split(';').includes(s.ref) : !e.ref)); return { ...s, lon: n.p[0], lat: n.p[1], edge: n.e.id }; });
  return { net, spots, roles: points.roles, feed: new SpotFeed(spots, net) };
}

export const trafficTab = {
  id: 'traffic',

  init(app, params) {
    this.app = app; const { state } = app; const oneOf = (v, ok, d) => (ok.includes(v) ? v : d);
    Object.assign(state, {
      day: 'weekday', anSpot: '', assumed: true, metric: oneOf(params.get('metric'), Object.keys(METRICS), 'volume'), pane: oneOf(params.get('pane'), ['monitoring', 'analysis'], 'monitoring'),
      simView: oneOf(params.get('compare'), ['base', 'scenario', 'diff'], 'scenario'), simMetric: oneOf(params.get('indicator'), ['change', 'risk'], 'change'),
    });
    const day = params.get('day'); this.days = { traffic: oneOf(day, ['weekday', 'holiday'], 'weekday'), simulation: oneOf(day, ['weekday', 'holiday'], 'holiday') }; // the event is on a Sunday
    Object.assign(app, { regulation: regulationLayer, vehicles: vehiclesLayer, counts: null, candidates: [] });

    app.flyEdge = (e) => flyToPoint(app.Cesium, app.viewer, ...e.mid, Math.max(1500, e.len * 2.2));
    /** Time range of the SIMULATION timeline and charts. */
    app.simRange = () => (app.sim?.scenario === 'custom' ? { from: 0, to: 24 * H } : { from: 9 * H, to: 13 * H });
    app.cityBins = (d) => { const k = `${d}|${app.net.version}`; this.bins ??= new Map(); if (!this.bins.has(k)) { const o = new Array(24).fill(0); for (const s of app.spots) app.feed.bins(s.id, 'car', 3600, d).forEach((b, i) => { o[i] += b.n; }); this.bins.set(k, o); } return this.bins.get(k); };
    app.setDay = (d) => { state.day = d; if (state.tab !== 'marathon') this.days[state.tab] = d; app.tl.setDay(d); if (state.tab === 'traffic') app.tl.profile(app.cityBins(d)); this.warm(); app.refresh(true); };
    app.set = (key, v) => { state[key] = v; this.sync(); if (key === 'metric') this.gapView(); app.refresh(true); };
    app.setPane = (p) => {
      const wide = (p === 'analysis') !== (state.pane === 'analysis'); state.pane = p; this.sync(); if (p === 'analysis' && app.ready) app.select(null); $('#rightPanel').scrollTop = 0;
      if (wide && state.tab === 'traffic' && app.viewer.camera.positionCartographic.height > 2500) app.flyView(CONFIG.tabs.traffic.views[0], 1.2);
      app.refresh(true);
    };
    app.setScenario = (id) => { app.sim.setScenario(id); if (id !== 'none' && state.simView === 'base') app.set('simView', 'scenario'); };
    app.paramsChanged = () => { app.candidates = []; this.gapView(); if (app.selection?.kind === 'move') app.select(null); else app.renderSelection(); this.warm(); app.refresh(true); };
    app.setCounts = (c) => { app.counts = c; app.feed.setCounts(c); app.net.setMeasured(c ? measuredHours(c) : null); if (state.tab === 'traffic') app.tl.profile(app.cityBins(state.day)); app.paramsChanged(); };
  },

  /** After the road data and all layers are loaded. */
  ready(params) {
    const { app } = this; const { state, bus, net, spots, roles } = app;
    app.spotById = (id) => spots.find((s) => s.id === id);
    app.sim = new Simulation(net, regulationLayer, bus); app.eventModel = new Simulation(net, regulationLayer, { on() {}, emit() {} }).model; // always the 2025 event
    $('#spotList').innerHTML = Object.entries(roles).map(([k, l]) => `<div class="zone">${l}</div>${spots.filter((s) => s.role === k).map((s) => `<button class="spot" data-id="${s.id}"><small>${s.id.slice(4)}</small><span>${esc(s.name)}</span><b></b></button>`).join('')}`).join('');
    $('#spotList').addEventListener('click', (e) => { const b = e.target.closest('.spot'); if (b) app.select({ kind: 'spot', id: b.dataset.id }, true); });
    $('#metricSelect').innerHTML = Object.entries(METRICS).map(([k, m]) => `<option value="${k}">${m.label}</option>`).join(''); $('#metricSelect').addEventListener('change', (e) => app.set('metric', e.target.value));
    $('#tfAssumed').addEventListener('change', (e) => app.set('assumed', e.target.checked));
    $('#paneSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) app.setPane(b.dataset.pane); });
    for (const [box, key] of [['#simViewSeg', 'simView'], ['#simMetricSeg', 'simMetric']]) $(box).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) app.set(key, b.dataset.v); });
    initMonitoring(app); initAnalysis(app); initDataPanel(app); initSimulation(app); this.sync();
    bus.on('sim:changed', () => {
      renderOptions(app); document.body.classList.toggle('editing', this.editing());
      if (state.tab !== 'simulation') return;
      app.setTimeline(); app.clock.set(app.clock.time); if (app.selection?.kind === 'move') app.select(null); else app.renderSelection(); this.warm(); app.refresh(true);
    });
    if (params.get('hime') === 'full') app.sim.setFull(true);
    if (params.get('scenario') in SCENARIOS) app.sim.setScenario(params.get('scenario'));
    if (params.get('counts')) app.useCounts(params.get('counts'));
  },
  open(params) { if (this.app.spotById(params.get('spot'))) this.app.select({ kind: 'spot', id: params.get('spot') }, params.get('fly') === '1'); },
  editing() { return this.app.state.tab === 'simulation' && this.app.sim?.scenario === 'custom'; },

  enter(tab) {
    const { app } = this; app.state.day = this.days[tab]; document.body.classList.toggle('editing', this.editing()); this.gapView();
    if (tab === 'simulation') { renderOptions(app); this.warm(); }
  },
  leave() { document.body.classList.remove('editing'); clearTimeout(this._warm); },
  onLayer() {},

  sync() { // buttons and selects follow the state
    const { state } = this.app; $('#metricSelect').value = state.metric; document.body.dataset.pane = state.pane;
    for (const [box, v] of [['#paneSeg', state.pane], ['#simViewSeg', state.simView], ['#simMetricSeg', state.simMetric]]) $$(`${box} button`).forEach((b) => b.classList.toggle('on', (b.dataset.pane || b.dataset.v) === v));
    $('#pane-monitoring').hidden = state.pane !== 'monitoring'; $('#pane-analysis').hidden = state.pane !== 'analysis';
  },
  /** Indicator "データの有無": numbered places where an AI camera would add the most. */
  gapView() {
    const { app } = this; const on = app.state.tab === 'traffic' && app.state.metric === 'gap'; $('#tfGap').hidden = !on;
    if (on && !app.candidates.length) { app.candidates = candidates(app.net, app.eventModel.at(10.5 * H, 'holiday')); renderGap(app); }
    spotsLayer.setCandidates(on ? app.candidates : null);
  },

  /** Computes the 5-minute results of the scenario in the background, one per timer, so that charts fill up without blocking. */
  warm() {
    const { app } = this; clearTimeout(this._warm); if (app.state.tab !== 'simulation') return; const { from, to } = app.simRange(); let n = 0; app.warming = true;
    const next = () => { if (app.sim.model.warm(app.state.day, from, to)) { if (++n % 12 === 0) this.live(); this._warm = setTimeout(next, 15); } else { app.warming = false; this.live(); } };
    this._warm = setTimeout(next, 250);
  },

  timeline(title, tab) {
    if (tab === 'traffic') return { min: 0, max: 24 * H, from: 0, to: 24 * H, every: 3, title, speeds: [1, 60, 300, 900, 1800], day: true, profile: this.app.cityBins(this.app.state.day) };
    const { sim } = this.app; const { from, to } = this.app.simRange(); const marks = new Map();
    for (const r of sim.rules()) {
      const one = !r.closed.size; const est = r.official && r.end !== r.officialEnd;
      for (const [t, k] of [[r.start, 0], [r.end, 1]]) { const q = est && k ? 900 : 60; const m = Math.round(t / q) * q; const id = `${m}${k}${one}`; if (!marks.has(id)) marks.set(id, [m, `${one ? '片側' : '通行止め'}${k ? '解除' : '開始'}${r.official && k ? (est ? '（推定）' : '予定') : ''}`, one ? 'one' : 'reg', hm(t)]); }
    }
    const list = [...marks.values()].sort((a, b) => a[0] - b[0]); let last = -1e9; // labels need room
    for (const m of list) { if (m[0] - last < (to - from) * 0.075) m[1] = ''; else last = m[0]; }
    return { min: from, max: to, from, to, every: to - from > 5 * H ? 3 : 0.5, title: `SCENARIO · ${SCENARIOS[sim.scenario].label}${sim.hasChoice && sim.himeFull ? '（市役所前 全面・仮想）' : ''}`, marks: list, speeds: [1, 10, 60, 120, 300], day: true };
  },

  // ---------- everything that follows the clock ----------
  update(t, force) {
    const { app } = this; const { state } = app;
    for (const l of [roadsLayer, closuresLayer, spotsLayer, heatmapLayer]) if (l.ready) l.update(t, state.day);
    const now = performance.now(); if (!force && now - (this.last || 0) < 450) return; this.last = now;
    this.live();
    if (state.tab === 'simulation') updateSimulation(app, t); else { for (const it of spotsLayer.items) { const el = $(`#spotList [data-id="${it.s.id}"] b`); if (el && it.value != null) el.textContent = fmtN(it.value); } if (state.pane === 'analysis') updateAnalysis(app, t, force); else updateMonitoring(app, t); }
  },
  tick() { // labels must not cover each other or lie under the panels
    startPass($$('.panel, .topbar, .subbar .seg, .timeline').map((x) => x.getBoundingClientRect()).filter((r) => r.width).map((r) => [r.x, r.y, r.width, r.height]));
    const order = this.app.selection?.kind === 'spot' ? [spotsLayer, closuresLayer] : [closuresLayer, spotsLayer]; for (const l of order) if (l.ready) l.declutter();
    this.app.refresh();
  },

  // ---------- selection ----------
  render(sel) {
    const { app } = this; const { kind, id } = sel; const spot = kind === 'spot' ? app.spotById(id) : null;
    if (spot) return app.state.tab === 'traffic' ? renderSpot(app, id) : road.renderRoad(app, spot.edge, spot);
    return { road: () => road.renderRoad(app, id), junction: () => road.renderJunction(app, id), move: () => road.renderMove(app, sel.move), candidate: () => road.renderCandidate(app, id) }[kind]?.() ?? null;
  },
  live() {
    const { app } = this; const { selection: s, clock } = app; const t = clock.time; if (!s) return;
    if (s.kind === 'road') road.updateRoad(app, s.id, t); else if (s.kind === 'junction') road.updateJunction(app, s.id, t);
    else if (s.kind === 'spot') { if (app.state.tab === 'traffic') updateSpot(app, s.id, t); else road.updateRoad(app, app.spotById(s.id).edge, t); }
  },
  marked(sel) {
    const { app } = this; if (!app.net || !roadsLayer.ready) return; const spot = sel?.kind === 'spot' ? app.spotById(sel.id) : null;
    spotsLayer.select(spot?.id ?? null); roadsLayer.selected = spot ? spot.edge : sel?.kind === 'road' ? sel.id : null; roadsLayer.showRoutes(sel?.kind === 'move' ? sel.move : null);
    $$('#spotList .spot').forEach((b) => b.classList.toggle('on', b.dataset.id === spot?.id));
  },
  fly(sel) {
    const { app } = this; const { net, Cesium: C, viewer } = app; const to = (p, range) => flyToPoint(C, viewer, p[0], p[1], range);
    if (sel.kind === 'spot') { const s = app.spotById(sel.id); to([s.lon, s.lat]); } else if (sel.kind === 'road') app.flyEdge(net.edges[sel.id]);
    else if (sel.kind === 'junction') to(net.junctions[sel.id].pos); else if (sel.kind === 'candidate') to(app.candidates[sel.id].pos);
    else if (sel.kind === 'move') { const [a, b] = [net.nodes[sel.move.from], net.nodes[sel.move.to]]; to([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], Math.max(2600, sel.move.km * 1900)); }
  },
  click(position) {
    const { app } = this; const { sim, net } = app; const hit = roadsLayer.pick(position);
    if (this.editing()) { // the editor takes every click on a road
      const id = hit?.kind === 'road' ? hit : app.viewer.scene.drillPick(position, 10, 17, 17).map((p) => p.id).find((i) => i?.kind === 'road');
      if (id) { const e = net.edges[id.id]; const added = sim.toggleEdge(e); app.toast(`${e.label}（${net.ends(e)}）を${added ? '規制区間に追加しました' : '規制区間から外しました'}`, 3000); return added ? { kind: 'road', id: e.id } : null; }
    }
    const spot = spotsLayer.hitTest(position); if (spot) return { kind: 'spot', id: spot };
    const label = closuresLayer.pick(position) || hit; return label ? { kind: label.kind, id: label.id } : undefined;
  },

  // ---------- legend, caption ----------
  legend(on) {
    const { state } = this.app; const L = CONFIG.load; const sim = state.tab === 'simulation'; const out = [];
    const row = (title, items, note = '') => out.push(`<div class="lg"><b>${title}</b><div class="lg-row">${items.map(([c, t, k]) => `<span><i class="${k || ''}" style="--c:${c}"></i>${t}</span>`).join('')}</div>${note ? `<small>${note}</small>` : ''}</div>`);
    if (on.roads && !sim) { const m = METRICS[state.metric]; row(m.label, m.legend.map(([t, c]) => [c, t]), `${m.note}${['volume', 'load'].includes(state.metric) ? '。うすい線は公表値のない道路（仮定値）' : ''}`); }
    if (on.roads && sim) {
      if (state.simMetric === 'risk' && state.simView !== 'diff') row('混雑リスク（交通量÷想定容量）', L.colors.map((c, i) => [c, L.labels[i]]), `${L.warn * 100}%以上を「やや高い」、100%以上を「想定容量超」と表示`);
      else {
        if (state.simView !== 'base') row('通常より増える道路', UP.map((c, i) => [c, `+${DIFF_STEPS[i]}台/h〜`]));
        if (state.simView === 'diff') row('通常より減る道路', DOWN.map((c, i) => [c, `−${DIFF_STEPS[i]}台/h〜`])); else row(state.simView === 'base' ? '通常時の交通量' : 'その他の道路（交通量）', SEQ.map((c, i) => [c, ['300台/h未満', '300〜', '800〜', '1,600〜'][i]]), '線が太いほど交通量が多い');
      }
    }
    if (on.closures && state.simView !== 'base') row('規制', [['#ff2d55', '通行止め', 'cl'], ['#ff9a1a', '片側車線規制', 'cl']], '⊗ 両方向とも通行止め ／ ⊖ 片方向だけ通行止め（反対方向は通れます）。細い破線は開始前の予定区間');
    if (on.vehicles) row('車両（向き・シミュレーション）', [[FLOW_COLORS.NE, '北・東行き', 'dot'], [FLOW_COLORS.SW, '南・西行き', 'dot'], ...(sim && state.simView !== 'base' ? [[FLOW_COLORS.detour, '迂回中の車', 'dot']] : [])], '台数は交通量に比例（約7割を描画）。実在の車両ではありません');
    if (on.trafficHeat) out.push(`<div class="lg"><b>交通量ヒートマップ</b><div class="lg-ramp" style="background:linear-gradient(90deg,${HEAT_STOPS.map(([p, r, g, b, a]) => `rgba(${r},${g},${b},${a}) ${p * 100}%`).join(',')})"></div><div class="lg-ends"><span>少</span><span>多</span></div><small>道路の交通量を周囲約130mに広げた推定。仮定値を含みます</small></div>`);
    if (on.columns) out.push('<div class="lg"><b>3D柱 = 計測地点の交通量（台/h・両方向）</b></div>');
    return out.join('');
  },
  caption() {
    const { state, clock, sim } = this.app; const when = `${CONFIG.day[state.day].label} ${hm(clock.time)}`;
    return state.tab === 'traffic' ? [`通常時の交通量　${when}`, '令和3年度 道路交通センサス（平日調査）と仮定値による表示。車両の動きはシミュレーションです']
      : [`${SCENARIOS[sim.scenario].label}${sim.hasChoice && sim.himeFull ? '＋姫街道 市役所前 全面通行止め（仮想）' : ''}［${{ base: '通常時', scenario: '規制後', diff: '変化' }[state.simView]}］${when}`, '仮定に基づく迂回・交通負荷の推計です（公式の渋滞予測ではありません）'];
  },
  status: () => (vehiclesLayer.on && vehiclesLayer.agents ? `車両 ${fmtN(vehiclesLayer.cars + vehiclesLayer.detours)}台を描画${vehiclesLayer.detours ? `（うち迂回 ${vehiclesLayer.detours}台）` : ''}（シミュレーション）` : ''),
};
