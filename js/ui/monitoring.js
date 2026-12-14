// TRAFFIC tab, MONITORING view, and the selection card of a camera. From Higashikurume Urban Lab.
import { CONFIG, tag } from '../config.js';
import { lineChart, keys, fmtN, hm, esc, hit } from './charts.js';
import { loadMark, holidayNote } from './road-ui.js';
const $ = (s) => document.querySelector(s);
const M = CONFIG.modes;
const sum = ([a, b]) => a + b;

export function initMonitoring(app) {
  $('#pane-monitoring').innerHTML = `
    <section><h3><span class="h-idx">NOW</span>CITY MONITOR<small id="cityWhen"></small></h3><div class="tagrow" id="cityTag"></div>
      <div class="kpis" id="cityKpi"></div>
      <div class="ttl"><span>時間帯別の交通量</span><small>${app.spots.length}地点合計・1時間ごと</small></div><div id="cityKeys"></div><div id="cityChart"></div>
      <div class="ttl"><span>道路の交通負荷</span><small>主要道路の延長に占める割合</small></div><div id="loadShare" class="ckeys"></div>
      <p class="note">延べ通過数です。同じ車が複数の地点で数えられます。</p></section>
    <section id="tfGap" hidden></section>
    <section><h3><span class="h-idx">CAM</span>AI CAMERAS<small>仮想${app.spots.length}台・クリックで移動</small></h3><table class="tbl" id="camTable"></table></section>`;
  $('#camTable').addEventListener('click', (e) => { const r = hit(e, '[data-id]'); if (r) app.select({ kind: 'spot', id: r.dataset.id }, true); });
}

const SHORT = { observed: '実測', estimated: '公表推定', assumed: '仮定', holiday: '推定', sensor: 'AI実測', sample: 'サンプル' };

export function updateMonitoring(app, t) {
  const { feed, spots, state, net } = app; const { day } = state; const c = CONFIG.modes.car;
  $('#cityWhen').textContent = `${CONFIG.day[day].label} ${hm(t)}`;
  $('#cityTag').innerHTML = day === 'weekday' ? tag('observed') + tag('estimated') + tag('assumed', '一部は仮定値') : tag('holiday', '休日の公表データなし：仮定に基づく推定値');
  const rows = spots.map((s) => { const e = net.edges[s.edge]; return { s, e, n: sum(feed.last(s.id, 'car', 3600, t, day)), r: Math.max(...e.arcs.map((a) => net.flow(e, a.dir, t, day))) / e.capacity }; });
  const main = rows.find((x) => x.s.id === 'TRF-03'); const total = rows.reduce((a, x) => a + x.n, 0);
  $('#cityKpi').innerHTML = `<div><span><i style="--c:${c.color}"></i>${spots.length}地点の合計</span><b>${fmtN(total)}<em>台/h</em></b><small>累計 ${fmtN(spots.reduce((a, s) => a + sum(feed.cumulative(s.id, 'car', t, day)), 0))}</small></div>
    <div><span>姫街道（野口町）</span><b>${fmtN(main.n)}<em>台/h</em></b><small>負荷 ${loadMark(main.r)}</small></div><div><span>描画中の車両</span><b>${fmtN(app.vehicles.cars)}<em>台</em></b><small>シミュレーション</small></div>`;
  const ser = ['weekday', 'holiday'].map((d) => ({ ...CONFIG.day[d], values: app.cityBins(d) })); $('#cityKeys').innerHTML = keys(ser); lineChart($('#cityChart'), { series: ser, t, unit: '台' });
  const len = [0, 0, 0]; let all = 0;
  for (const e of net.edges) { const r = Math.max(...e.arcs.map((a) => net.flow(e, a.dir, t, day) / e.capacity)); len[r >= CONFIG.load.over ? 2 : r >= CONFIG.load.warn ? 1 : 0] += e.len; all += e.len; }
  $('#loadShare').innerHTML = len.map((v, i) => `<span><i class="ck" style="--c:${CONFIG.load.colors[i]}"></i>${CONFIG.load.labels[i]} ${Math.round((v / all) * 100)}%</span>`).join('');
  $('#camTable').innerHTML = `<tr><th>地点</th><th>台/h</th><th>負荷</th><th>データ</th></tr>${rows.sort((a, b) => b.n - a.n).map((x) => `<tr class="go" data-id="${x.s.id}"><td>${x.s.name}</td><td>${fmtN(x.n)}</td><td>${loadMark(x.r)}</td><td>${SHORT[feed.kind(x.s.id, 'car', day)]}</td></tr>`).join('')}`;
}

// ---------- selection: camera ----------
export const dirNames = (app, s) => app.net.edges[s.edge].dir.map((d) => `${d}方面へ`);
const REACH = { observed: '公表実測値（R3センサスの時間値）', estimated: '公表推定値（R3センサス非観測区間）' };

export function renderSpot(app, id) {
  const s = app.spotById(id); const e = app.net.edges[s.edge]; const sec = e.sec && app.net.sections[e.sec];
  return `<div class="sel-kind">AI CAMERA · ${s.id}</div><div class="sel-name">${esc(s.name)}</div>
    <div class="note" style="margin:0">${esc(app.roles[s.role])}｜計測断面: ${esc(e.label)}</div>
    <dl class="meta2"><dt>状態</dt><dd data-v="state"></dd></dl>
    <table class="tbl" data-v="table"></table>
    <div class="tagrow" data-v="tag"></div>
    <div class="ttl"><span>時系列（15分ごと）</span><small>方向別</small></div><div data-v="k1"></div><div data-v="c1"></div>
    <div class="ttl"><span>平日・休日の比較</span><small>1時間ごと・両方向計</small></div><div data-v="k2"></div><div data-v="c2"></div><p class="note" data-v="note"></p>
    <dl class="meta2"><dt>出典</dt><dd>${sec ? '国土交通省 令和3年度（2021年度）道路交通センサス' : '公表値のない道路（種別ごとの仮定）'}</dd>${sec?.up ? `<dt>平日24時間</dt><dd>${fmtN(sec.v24)}台</dd>` : ''}<dt>想定交通容量</dt><dd>${fmtN(e.capacity)}台/h・方向</dd></dl>
    <button class="btn" data-v="road">この道路の詳細・調査内容</button>`;
}

export function updateSpot(app, id, t) {
  const s = app.spotById(id); const e = app.net.edges[s.edge]; const { feed, state } = app; const { day } = state; const el = (k) => $(`#selectionBody [data-v="${k}"]`); if (!el('table')) return;
  const { measured } = feed.status(id, day); const c = M.car;
  el('state').innerHTML = measured.length ? `${feed.counts.kind === 'sensor' ? 'AIカメラの計測値' : 'サンプルデータ'}を表示中（${measured.join('、')}）` : '実機は未設置（提案用の仮想カメラ）';
  el('road').onclick = () => app.select({ kind: 'road', id: e.id });
  const names = dirNames(app, s); const dirs = e.arcs.map((a) => a.dir);
  const cell = (d, x) => fmtN((x ? feed.last(id, 'car', x, t, day) : feed.cumulative(id, 'car', t, day))[d]);
  el('table').innerHTML = `<tr><th>方向</th><th>直近1分</th><th>15分</th><th>1時間</th><th>累計</th><th>負荷</th></tr>${dirs.map((d) => `<tr><td>${names[d]}</td>${[60, 900, 3600, 0].map((x) => `<td>${cell(d, x)}</td>`).join('')}<td>${loadMark(app.net.flow(e, d, t, day) / e.capacity)}</td></tr>`).join('')}`;
  const kind = feed.kind(id, 'car', day);
  el('tag').innerHTML = tag(kind, REACH[kind]) + (kind === 'observed' ? tag('estimated', '19〜7時の時間配分') : '') + (measured.length ? '' : tag('assumed', '15分・1分への配分'));
  const q = feed.bins(id, 'car', 900, day);
  const ser = dirs.map((d) => ({ label: names[d], color: [c.color, '#c98500'][d], values: q.map((b) => (d ? b.b : b.a)) }));
  el('k1').innerHTML = keys(ser); lineChart(el('c1'), { series: ser, t, unit: c.unit });
  const cmp = ['weekday', 'holiday'].map((d) => ({ ...CONFIG.day[d], values: feed.bins(id, 'car', 3600, d).map((b) => b.n) }));
  el('k2').innerHTML = keys(cmp); lineChart(el('c2'), { series: cmp, t, unit: c.unit }); el('note').textContent = holidayNote(app.net, e);
}
