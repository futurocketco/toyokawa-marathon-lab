// Selection card for a road section, a junction, a detour or a candidate site (cameras of the TRAFFIC tab: monitoring.js).
// Every number carries the kind of data behind it; weekday census values are never labelled as holiday values.
import { CONFIG, tag } from '../config.js';
import { lineChart, keys, fmtN, hm, esc } from './charts.js';
import { CLASS_LABEL } from '../data/road-network.js';
import { edgeState, junctionState } from '../sim/detour.js';
import { countSeries, datesOf, DAY_LABEL } from '../data/counts.js';
import { DETOUR } from '../data/assumptions.js';

const $ = (s) => document.querySelector(s);
export const COLOR = { a: '#3987e5', b: '#d95926', weekday: '#3987e5', holiday: '#d95926', normal: '#9fb0c4', event: '#ff9330', camera: '#199e70' };
const loadIx = (r) => (r >= CONFIG.load.over ? 2 : r >= CONFIG.load.warn ? 1 : 0);
export const loadMark = (r) => `<i class="load-dot" style="--c:${CONFIG.load.colors[loadIx(r)]}" title="${CONFIG.load.labels[loadIx(r)]}"></i>${Math.round(r * 100)}%`;
export const signed = (v, u = '') => `${v > 0.5 ? '+' : v < -0.5 ? '−' : '±'}${fmtN(Math.abs(v))}${u}`;
export const signedPct = (x) => (x.base < 1 ? '—' : `${signed(x.pct * 100)}%`);
const date = (d) => (d ? `${d.slice(0, 4)}年${+d.slice(4, 6)}月${+d.slice(6) ? `${+d.slice(6)}日` : ''}` : '—');
const dirs = (e) => e.dir.map((d) => `${d}行き`);
const el = (k) => $(`#selectionBody [data-v="${k}"]`);
const minutes = (s) => `${s < 0 ? '−' : '+'}${Math.abs(s / 60).toFixed(1)}分`; const km = (x) => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(2)}km`;
export const deltaText = (dKm, dSec) => `${km(dKm)}・${minutes(dSec)}`;

/** The census is a weekday survey: say where the holiday line comes from. */
export const holidayNote = (net, e) => (net.isMeasured(e, 'holiday') ? `休日は、読み込んだ${net.measured.kind === 'sensor' ? 'AIカメラの実測値' : 'サンプルデータ（実測ではありません）'}です。計測のない時間帯は仮定に基づく推定値です。` : `休日の公表データはありません。休日は「平日の${Math.round(net.params.holiday * 100)}%・日中に集中」という仮定から計算した推定値です。`);

export function renderRoad(app, id, spot = null) {
  const { net, state } = app; const e = net.edges[id]; const s = e.sec && net.sections[e.sec]; const sim = state.tab === 'simulation';
  const pair = (a) => (a[0] || a[1] ? `${a[0] ?? '—'} / ${a[1] ?? '—'} km/h` : '—');
  const dev = app.counts?.devices.find((d) => d.e === e);
  const source = s ? `<dl class="meta2"><dt>出典・調査年</dt><dd>国土交通省 令和3年度（2021年度）道路交通センサス</dd><dt>調査</dt><dd>${s.kind === 'observed' ? `平日 ${date(s.date)}・${esc(s.point || '地点名の記載なし')}${s.here ? '' : '（同じ調査単位の別区間で観測）'}` : s.kind === 'estimated' ? '非観測区間。国の表に載る推定値（平日）' : '調査対象だが交通量の公表なし'}</dd>
      <dt>区間</dt><dd>${esc(s.from)}〜${esc(s.to)}（${s.lanes}車線・${s.km}km）</dd>${s.up ? `<dt>平日24時間</dt><dd>${fmtN(s.v24)}台（昼間12時間 ${fmtN(s.v12)}台）</dd><dt>大型車混入率</dt><dd>${s.largePct ?? '—'}%</dd><dt>混雑度</dt><dd>${s.congestion ?? '—'}（1日を通した指標）</dd>` : ''}<dt>旅行速度 上/下</dt><dd>昼間 ${pair(s.speed.off)}、朝夕 ${pair(s.speed.peak)}</dd></dl>`
    : `<p class="note">センサスの区間と対応づけられない道路です。<b>交通量ゼロではなく「不明」</b>で、表示値は道路種別（${CLASS_LABEL[e.cls]}）ごとの仮定から計算しています。</p>`;
  return `<div class="sel-kind">${spot ? `AI CAMERA · ${spot.id}（仮想）` : `ROAD · ${esc(CLASS_LABEL[e.cls])}${e.ref ? ` ${esc(e.ref)}号` : ''}`}</div><div class="sel-name">${esc(spot ? spot.name : net.roadName(e))}</div>
    <div class="note" style="margin:0">${spot ? `計測断面: ${esc(net.roadName(e))}｜実機は未設置` : esc(net.ends(e))}</div><div class="tagrow" data-v="tag"></div>
    ${sim ? `<div class="cmp" data-v="cmp"></div><div class="note" data-v="detour"></div>` : '<div class="bigv" data-v="big"></div>'}
    <table class="tbl" data-v="dir"></table>
    ${sim ? `<div class="ttl"><span>通常時と規制後の推移</span><small>両方向計・台/h</small></div><div data-v="k3"></div><div data-v="c3"></div>` : `
    <div class="ttl"><span>時間帯別の交通量</span><small data-v="dayname"></small></div><div data-v="k1"></div><div data-v="c1"></div>
    <div class="ttl"><span>平日・休日の比較</span><small>両方向計・台/h</small></div><div data-v="k2"></div><div data-v="c2"></div><p class="note">${holidayNote(net, e)}</p>`}
    ${dev ? `<p class="note">${tag(app.counts.kind)} ${esc(dev.id)}：${['weekday', 'holiday', 'event'].filter((k) => datesOf(dev, k).length).map((k) => `${DAY_LABEL[k]} ${datesOf(dev, k).join('、')}`).join('／')}</p>` : ''}
    <details ${sim ? '' : 'open'}><summary>データの出典と調査内容</summary>${source}</details>`;
}

export function updateRoad(app, id, t) {
  const { net, state } = app; const e = net.edges[id]; const { day } = state; const dn = dirs(e); if (!el('dir')) return; const sim = state.tab === 'simulation'; const kind = net.kindOf(e, day);
  const night = kind === 'observed' && (t < 7 * 3600 || t >= 19 * 3600);
  el('tag').innerHTML = (sim ? `${tag('sim')} <span class="note">通常値の元：</span>` : '') + tag(kind) + (kind === 'holiday' && !e.published ? tag('assumed', '平日も仮定値') : '') + (night ? tag('estimated', '19〜7時は時間配分を仮定') : '');
  if (!sim) {
    const f = e.arcs.map((a) => net.flow(e, a.dir, t, day)); const sum = f.reduce((a, b) => a + b, 0);
    el('big').innerHTML = `<b>${fmtN(sum)}</b><span>台/h<small>${hm(t)}・${DAY_LABEL[day]}${day === 'holiday' ? '（推定）' : ''}・両方向計</small></span>`;
    el('dir').innerHTML = `<tr><th>方向</th><th>台/h</th><th>速度</th><th>負荷</th></tr>${e.arcs.map((a, i) => `<tr><td>${dn[a.dir]}</td><td>${fmtN(f[i])}</td><td>${Math.round(net.speed(e, a.dir, t))}km/h</td><td>${loadMark(f[i] / e.capacity)}</td></tr>`).join('')}`;
    el('dayname').textContent = `方向別・${DAY_LABEL[day]}${day === 'holiday' ? '（推定）' : ''}`;
    const s1 = e.arcs.map((a, i) => ({ label: dn[a.dir], color: [COLOR.a, COLOR.b][i], values: e.demand[day][a.dir] })); el('k1').innerHTML = keys(s1); lineChart(el('c1'), { series: s1, t, unit: '台' });
    const s2 = ['weekday', 'holiday'].map((d) => ({ label: d === 'weekday' ? '平日' : '休日（推定）', color: COLOR[d], values: net.hourly(e, d), dash: d === 'holiday' && !net.isMeasured(e, d) ? '5 3' : '' })); el('k2').innerHTML = keys(s2); lineChart(el('c2'), { series: s2, t, unit: '台' });
    return;
  }
  const r = app.sim.at(t, day); const x = edgeState(r, e);
  el('cmp').innerHTML = compare(x, t, x.closed ? '通行止め' : null); detourNote(app, r, (a) => a.e === e, x.closed);
  el('dir').innerHTML = `<tr><th>方向</th><th>通常</th><th>規制後</th><th>負荷</th></tr>${e.arcs.map((a) => { const shut = r.closed.has(a.key); return `<tr><td>${dn[a.dir]}${r.lane.has(a.key) ? '<br><small class="st-on">片側規制中</small>' : ''}</td><td>${fmtN(r.base[a.key])}</td><td>${shut ? '<span class="st-on">通行止め</span>' : fmtN(r.flow[a.key])}</td><td>${shut ? '—' : `${Math.round((r.base[a.key] / e.capacity) * 100)}→${loadMark(r.flow[a.key] / r.capOf(a))}`}</td></tr>`; }).join('')}`;
  simChart(app, (q) => edgeState(q, e), t, app.counts?.devices.find((d) => d.e === e));
}
const compare = (x, t, shut) => `<div><span>通常時</span><b>${fmtN(x.base)}<em>台/h</em></b><small>負荷 ${loadMark(x.r0)}</small></div><div class="to"><span>規制後（${hm(t)}）</span><b>${shut || `${fmtN(x.after)}<em>台/h</em>`}</b><small>${shut ? '' : `負荷 ${loadMark(x.r1)}`}</small></div><div class="${x.add > 0.5 ? 'up' : ''}"><span>変化</span><b>${signed(x.add)}<em>台/h</em></b><small>${signedPct(x)}</small></div>`;

/** Distance and time of the detours that start on, or use, the selected roads. */
function detourNote(app, r, has, shut) {
  const ms = r.moves.filter((m) => m.core.some(has)); const users = r.moves.flatMap((m) => (m.routes || []).filter((q) => q.arcs.some(has)).map((q) => ({ m, q })));
  const avg = (list) => { const n = list.reduce((s, x) => s + x.q.n, 0); return n ? [list.reduce((s, x) => s + x.q.n * (x.q.km - x.m.km), 0) / n, list.reduce((s, x) => s + x.q.n * (x.q.sec - x.m.sec), 0) / n, n] : null; };
  const own = avg(ms.flatMap((m) => m.routes.map((q) => ({ m, q })))); const use = avg(users); const lost = ms.filter((m) => m.stuck).reduce((s, m) => s + m.n, 0); const out = [];
  if (own) out.push(`ここを通れず迂回する車: 距離・時間の変化 <b>${deltaText(own[0], own[1])}</b>（平均）`);
  if (lost > 1) out.push(`<b class="st-on">迂回路が見つからない交通 約${fmtN(lost)}台/h</b>`);
  if (use && !shut) out.push(`ここを使う迂回車 約${fmtN(use[2])}台/h。元の経路との差 <b>${deltaText(use[0], use[1])}</b>（平均）`);
  el('detour').innerHTML = out.join('<br>');
}

function simChart(app, pickState, t, dev) {
  const { from, to } = app.simRange(); const { day } = app.state; const full = to - from > 5 * 3600; const step = full ? 1800 : DETOUR.step; const n = (to - from) / step;
  const xs = Array.from({ length: n }, (_, i) => { const s = from + i * step; return app.sim.model.has(s, day) ? pickState(app.sim.at(s, day)) : null; });
  const series = [{ label: '通常時', color: COLOR.normal, values: xs.map((x) => x?.base ?? null) }, { label: '規制後（試算）', color: COLOR.event, values: xs.map((x) => x?.after ?? null) }];
  if (dev && datesOf(dev, 'event').length) { const q = dev.e.arcs.map((a) => countSeries(dev, 'event', a.dir, from, to, 900)); series.push({ label: `大会当日の${app.counts.kind === 'sensor' ? 'AIカメラ実測' : 'サンプル計測'}`, color: COLOR.camera, values: xs.map((_, i) => { const v = q.map((a) => a[Math.floor((i * step) / 900)]); return v.some((x) => x == null) ? null : v.reduce((a, b) => a + b, 0); }) }); }
  el('k3').innerHTML = keys(series) + (app.warming ? '<div class="note">計算中…</div>' : ''); lineChart(el('c3'), { series, unit: '台/h', t, from, to, every: full ? 6 : 1 });
}

export function renderJunction(app, id) {
  const j = app.net.junctions[id]; const sim = app.state.tab === 'simulation';
  return `<div class="sel-kind">JUNCTION</div><div class="sel-name">${esc(j.name)}</div><div class="tagrow" data-v="tag"></div>
    ${sim ? '<div class="cmp" data-v="cmp"></div><div class="note" data-v="detour"></div>' : '<div class="bigv" data-v="big"></div>'}<div class="ttl"><span>流入する道路ごとの交通量</span><small>台/h</small></div><table class="tbl" data-v="dir"></table>
    ${sim ? '<div class="ttl"><span>通常時と規制後の推移</span><small>流入計・台/h</small></div><div data-v="k3"></div><div data-v="c3"></div>' : '<div class="ttl"><span>流入交通量の平日・休日比較</span><small>台/h</small></div><div data-v="k2"></div><div data-v="c2"></div>'}
    <p class="note">分析対象の道路から交差点に入る交通量の合計です。右左折の内訳は公表されていないため表示していません。出典：令和3年度 道路交通センサス（公表値のある道路）、その他は仮定値。</p>`;
}
export function updateJunction(app, id, t) {
  const { net, state } = app; const j = net.junctions[id]; const { day } = state; if (!el('dir')) return; const sim = state.tab === 'simulation';
  const kinds = [...new Set(j.into.map((a) => net.kindOf(a.e, day)))]; el('tag').innerHTML = (sim ? `${tag('sim')} <span class="note">通常値の元：</span>` : '') + kinds.map((k) => tag(k)).join('');
  const from = (a) => `${net.roadName(a.e)}<br><small>${a.e.dir[a.dir]}行き</small>`;
  if (!sim) {
    const f = j.into.map((a) => net.flow(a.e, a.dir, t, day)); el('big').innerHTML = `<b>${fmtN(f.reduce((a, b) => a + b, 0))}</b><span>台/h<small>${hm(t)}・${DAY_LABEL[day]}${day === 'holiday' ? '（推定）' : ''}・流入計</small></span>`;
    el('dir').innerHTML = `<tr><th>流入する道路</th><th>台/h</th><th>負荷</th></tr>${j.into.map((a, i) => `<tr><td>${from(a)}</td><td>${fmtN(f[i])}</td><td>${loadMark(f[i] / a.e.capacity)}</td></tr>`).join('')}`;
    const s2 = ['weekday', 'holiday'].map((d) => ({ label: d === 'weekday' ? '平日' : '休日（推定）', color: COLOR[d], dash: d === 'holiday' ? '5 3' : '', values: Array.from({ length: 24 }, (_, h) => j.into.reduce((s, a) => s + a.e.demand[d][a.dir][h], 0)) })); el('k2').innerHTML = keys(s2); return void lineChart(el('c2'), { series: s2, t, unit: '台' });
  }
  const r = app.sim.at(t, day); const x = junctionState(r, j); el('cmp').innerHTML = compare(x, t, null); const set = new Set(j.into.map((a) => a.key)); detourNote(app, r, (a) => set.has(a.key), false);
  el('dir').innerHTML = `<tr><th>流入する道路</th><th>通常</th><th>規制後</th><th>負荷</th></tr>${j.into.map((a) => { const shut = r.closed.has(a.key); return `<tr><td>${from(a)}</td><td>${fmtN(r.base[a.key])}</td><td>${shut ? '<span class="st-on">通行止め</span>' : fmtN(r.flow[a.key])}</td><td>${shut ? '—' : loadMark(r.flow[a.key] / r.capOf(a))}</td></tr>`; }).join('')}`;
  simChart(app, (q) => junctionState(q, j), t);
}

export function renderMove(app, m) {
  const { net } = app;
  return `<div class="sel-kind">DETOUR</div><div class="sel-name">${esc(net.nodeName(m.from))} → ${esc(net.nodeName(m.to))}</div><div class="tagrow">${tag('sim')}</div>
    <p class="note">通常 ${fmtN(m.n)}台/h・${m.km.toFixed(2)}km・${(m.sec / 60).toFixed(1)}分。地図の白い破線が通常の経路、ピンクの線が代替経路です。</p>
    ${m.stuck ? '<div class="warn-note"><b>迂回路が見つかりません。</b>出入口が規制区域の中にあるため、許可車両の扱いなど現地での対応が必要です。</div>' : ''}
    ${m.routes.length ? `<table class="tbl"><tr><th>代替経路</th><th>台/h</th><th>距離・時間の変化</th></tr>${m.routes.slice(0, 5).map((q, i) => { const names = [...new Set(q.arcs.filter((a) => !m.path.includes(a)).sort((a, b) => b.e.len - a.e.len).map((a) => net.roadName(a.e)))].slice(0, 2); return `<tr><td>${i + 1}. ${esc(names.join('、') || '—')} 経由</td><td>${fmtN(q.n)}</td><td>${km(q.km - m.km)}<br>${minutes(q.sec - m.sec)}</td></tr>`; }).join('')}</table>` : ''}`;
}
export const reasons = (c) => [c.missing && `接続する${c.edges.length}本中${c.missing}本に公表値なし`, c.estimated && `${c.estimated}本は推定値のみ`, c.add >= 30 && `大会時に約${fmtN(c.add)}台/h増（試算）`, c.border ? '規制区域の境目' : c.reg && '規制区域内'].filter(Boolean);
export function renderCandidate(app, i) {
  const c = app.candidates[i]; if (!c) return '';
  return `<div class="sel-kind">AIカメラ候補地点 ${i + 1}</div><div class="sel-name">${esc(c.name)}</div><div class="tagrow">${tag('sim')}</div><ul class="tr-list">${reasons(c).map((r) => `<li>${esc(r)}</li>`).join('')}</ul><table class="tbl">${c.edges.map((e) => `<tr><td>${esc(app.net.roadName(e))}</td><td>${tag(app.net.kindOf(e, 'weekday'))}</td></tr>`).join('')}</table><p class="note">平日の公表値がない道路の実態と、大会当日の迂回量を確かめられる場所です。電源・柱・画角・設置許可は調べていません。</p>`;
}
