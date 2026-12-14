// MONITORING mode and the selection card (camera / road).
import { CONFIG, tag } from '../config.js';
import { MODES } from '../data/feeds.js';
import { SPOT_TYPES } from '../data/assumptions.js';
import { lineChart, keys, fmtN, hm, esc } from './charts.js';
const $ = (s) => document.querySelector(s);
const M = CONFIG.modes;
const sum = ([a, b]) => a + b;

export function initMonitoring(app) {
  $('#pane-monitoring').innerHTML = `
    <section><h3><span class="h-idx">NOW</span>CITY MONITOR<small>20地点の合計・直近1時間</small></h3>
      <div class="kpis" id="cityKpi">${MODES.map((m) => `<div><span><i style="--c:${M[m].color}"></i>${M[m].label}</span><b data-m="${m}">—</b><small data-c="${m}"></small></div>`).join('')}</div>
      <div class="ttl"><span>時間帯別の通行量</span><small>20地点合計・1時間ごと</small></div>${keys(MODES.map((m) => M[m]))}<div id="cityChart"></div>
      <div class="ttl"><span>道路の交通負荷</span><small>主要道路の延長に占める割合</small></div><div id="loadShare" class="ckeys"></div>
      <p class="note">延べ通過数です。同じ人や車が複数の地点で数えられます。</p></section>
    <section><h3><span class="h-idx">CAM</span>AI CAMERAS<small>仮想20台・クリックで詳細</small></h3><table class="tbl" id="camTable"></table></section>`;
  $('#camTable').addEventListener('click', (e) => { const r = e.target.closest('[data-id]'); if (r) app.select({ kind: 'spot', id: r.dataset.id }); });
}

export function updateMonitoring(app, t) {
  const { feed, spots, state, net } = app; const { day } = state;
  for (const m of MODES) {
    $(`#cityKpi [data-m="${m}"]`).innerHTML = `${fmtN(spots.reduce((a, s) => a + sum(feed.last(s.id, m, 3600, t, day)), 0))}<em>${M[m].unit}/時</em>`;
    $(`#cityKpi [data-c="${m}"]`).textContent = `累計 ${fmtN(spots.reduce((a, s) => a + sum(feed.cumulative(s.id, m, t, day)), 0))}`;
  }
  lineChart($('#cityChart'), { series: MODES.map((m) => ({ ...M[m], values: app.cityBins(m, day) })), t });
  const len = [0, 0, 0]; let all = 0;
  for (const e of net.edges) { const r = Math.max(...(e.one ? [0] : [0, 1]).map((d) => net.flow(e, d, t, day) / e.capacity)); len[r >= CONFIG.load.over ? 2 : r >= CONFIG.load.warn ? 1 : 0] += e.len; all += e.len; }
  $('#loadShare').innerHTML = len.map((v, i) => `<span><i class="ck" style="--c:${CONFIG.load.colors[i]}"></i>${CONFIG.load.labels[i]} ${Math.round((v / all) * 100)}%</span>`).join('');
  $('#camTable').innerHTML = `<tr><th>地点</th>${MODES.map((m) => `<th>${M[m].label}</th>`).join('')}</tr>${spots.map((s) => `<tr class="go" data-id="${s.id}"><td>${s.name}</td>${MODES.map((m) => `<td>${m === 'car' && s.edge == null ? '—' : fmtN(sum(feed.last(s.id, m, 3600, t, day)))}</td>`).join('')}</tr>`).join('')}`;
}

// ---------- selection: camera ----------
export function dirNames(app, s, mode) {
  if (mode !== 'car' && s.type === 'station') return ['駅へ', '駅から'];
  if (s.edge == null) return ['東・北方向', '西・南方向'];
  return app.net.edges[s.edge].dir.map((d) => `${d}方面へ`);
}
const REACH = { public: '公開実測（R3センサスの時間値）', estimate: '推定値（R3センサス非観測区間）' };

export function renderSpot(app, id) {
  const s = app.spots.find((x) => x.id === id); const e = s.edge == null ? null : app.net.edges[s.edge];
  $('#selectionBody').innerHTML = `
    <div class="sel-kind">AI CAMERA · ${s.cam}</div><div class="sel-name">${s.name}</div>
    <div class="note" style="margin:0">${SPOT_TYPES[s.type].label}｜${s.place}${e ? `｜車両の計測断面: ${e.label}` : '｜車両の計測なし'}</div>
    <dl class="meta2"><dt>稼働状況</dt><dd data-v="state"></dd><dt>最終データ取得</dt><dd data-v="last"></dd></dl>
    <table class="tbl" data-v="table"></table>
    <div class="mini" data-v="modes">${MODES.filter((m) => m !== 'car' || e).map((m) => `<button data-m="${m}">${M[m].label}</button>`).join('')}</div>
    <div class="tagrow" data-v="tag"></div>
    <div class="ttl"><span>時系列（15分ごと）</span><small>方向別</small></div><div data-v="k1"></div><div data-v="c1"></div>
    <div class="ttl"><span>平日・休日の比較</span><small>1時間ごと・両方向計</small></div><div data-v="k2"></div><div data-v="c2"></div>`;
  $('#selectionBody [data-v="modes"]').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) app.setMetric(b.dataset.m); });
}

export function updateSpot(app, id, t) {
  const s = app.spots.find((x) => x.id === id); const { feed, state } = app; const { day } = state; const el = (k) => $(`#selectionBody [data-v="${k}"]`); if (!el('table')) return;
  const mode = state.metric === 'car' && s.edge == null ? 'ped' : state.metric; const st = feed.status(id, t, day);
  el('state').innerHTML = `<span class="${st.online ? 'online' : 'offline'}">● ${st.online ? '稼働中' : 'データ停止'}</span>${st.virtual ? '（仮想デバイス）' : ''}`;
  el('last').textContent = `${st.date ? `${st.date} ` : ''}${hm(st.last)}${st.date ? '' : '（再生時刻）'}`;
  const cell = (m, sec) => (m === 'car' && s.edge == null ? '—' : fmtN(sum(sec ? feed.last(id, m, sec, t, day) : feed.cumulative(id, m, t, day))));
  el('table').innerHTML = `<tr><th></th><th>直近1分</th><th>15分</th><th>1時間</th><th>累計</th></tr>${MODES.map((m) => `<tr><td><i class="ck" style="--c:${M[m].color}"></i> ${M[m].label}</td>${[60, 900, 3600, 0].map((x) => `<td>${cell(m, x)}</td>`).join('')}</tr>`).join('')}`;
  document.querySelectorAll('#selectionBody [data-v="modes"] button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
  const kind = feed.kind(id, mode, day);
  el('tag').innerHTML = tag(kind, REACH[kind]) + (kind === 'public' ? tag('estimate', '19〜7時の時間配分') : '') + (kind === 'public' || kind === 'estimate' ? tag('sample', '15分・1分への配分') : '');
  const names = dirNames(app, s, mode); const q = feed.bins(id, mode, 900, day); const one = mode === 'car' && app.net.edges[s.edge].one;
  const ser = [{ label: names[0], color: M[mode].color, values: q.map((b) => b.a) }, { label: names[1], color: '#c98500', values: q.map((b) => b.b) }].slice(0, one ? 1 : 2);
  el('k1').innerHTML = keys(ser); lineChart(el('c1'), { series: ser, t, unit: M[mode].unit });
  const cmp = ['weekday', 'holiday'].map((d) => ({ ...CONFIG.day[d], values: feed.bins(id, mode, 3600, d).map((b) => b.n) }));
  el('k2').innerHTML = keys(cmp); lineChart(el('c2'), { series: cmp, t, unit: M[mode].unit });
}

// ---------- selection: road ----------
export function renderRoad(app, id) {
  const e = app.net.edges[id]; const sec = e.sec && app.net.sections[e.sec];
  const date = sec?.date?.replace(/(\d{4})(\d\d)(\d\d)/, '$1年$2月$3日');
  $('#selectionBody').innerHTML = `<div class="sel-kind">ROAD SECTION</div><div class="sel-name">${e.label}</div><div class="tagrow" data-v="tag"></div>
    <table class="tbl" data-v="table"></table><div class="ttl"><span>時間帯別 自動車交通量</span><small>両方向計・台/時</small></div><div data-v="k1"></div><div data-v="c1"></div>
    <dl class="meta2">${sec ? `<dt>調査</dt><dd>令和3年度 道路交通センサス</dd><dt>区間</dt><dd>${sec.route}（${sec.from}〜${sec.to}）</dd><dt>調査日・時間</dt><dd>${sec.kind === 'observed' ? `${date} 7〜19時（方向別）` : '非観測区間（公表された推定値）'}</dd>${sec.point ? `<dt>観測地点</dt><dd>${sec.point}</dd>` : ''}<dt>24時間交通量</dt><dd>${fmtN(sec.v24)}台</dd><dt>混雑度（公表値）</dt><dd>${sec.congestion ?? '—'}</dd>` : '<dt>データ</dt><dd>公開値のない道路。道路種別ごとに一律の仮定（4,000〜10,000台/日）</dd>'}<dt>想定交通容量</dt><dd>${fmtN(e.capacity)}台/時・方向</dd></dl>`;
}
export function updateRoad(app, id, t) {
  const e = app.net.edges[id]; const { net, state } = app; const { day } = state; const el = (k) => $(`#selectionBody [data-v="${k}"]`); if (!el('table')) return; const kind = net.hasDemandKind(e, day);
  el('tag').innerHTML = tag(kind, REACH[kind]) + (kind === 'public' ? tag('estimate', '19〜7時の時間配分') : '');
  const imp = state.impactOn && state.impact; const h = Math.min(23, Math.floor(t / 3600)); const { warn, over, colors, labels } = CONFIG.load;
  const rows = (e.one ? [0] : [0, 1]).map((d) => { const f = net.flow(e, d, t, day); const a = imp ? imp.add.get(id * 2 + d)[h] : 0; const r = (f + a) / e.capacity; const k = r >= over ? 2 : r >= warn ? 1 : 0; return `<tr><td>${e.dir[d]}方面へ</td><td>${fmtN(f)}</td>${imp ? `<td class="up">+${fmtN(a)}</td>` : ''}<td>${Math.round(net.speed(e, d, t))}km/h</td><td><i class="ld" style="--c:${colors[k]}"></i>${labels[k]} ${Math.round(r * 100)}%</td></tr>`; });
  el('table').innerHTML = `<tr><th>方向</th><th>台/時</th>${imp ? '<th>増加</th>' : ''}<th>速度</th><th>負荷</th></tr>${rows.join('')}`;
  const tot = (d) => e.demand[d][0].map((v, i) => v + e.demand[d][1][i]);
  const ser = imp ? [{ label: '通常時', color: '#3987e5', values: tot(day) }, { label: '需要増加時', color: '#d95926', values: imp.links[id].hourly.map((x) => x.base + x.add) }] : ['weekday', 'holiday'].map((d) => ({ ...CONFIG.day[d], values: tot(d) }));
  el('k1').innerHTML = keys(ser); lineChart(el('c1'), { series: ser, t, unit: '台' });
}
