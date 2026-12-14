// ANALYSIS mode: compare hours, places and weekday / holiday.
import { CONFIG, tag } from '../config.js';
import { MODES } from '../data/feeds.js';
import { lineChart, keys, fmtN, seqColor } from './charts.js';
import { dirNames } from './monitoring.js';
const $ = (s) => document.querySelector(s); const M = CONFIG.modes;

export function initAnalysis(app) {
  $('#pane-analysis').innerHTML = `
    <section class="filters"><div class="mini" id="anMode">${MODES.map((m) => `<button data-m="${m}">${M[m].label}</button>`).join('')}</div><select id="anSpot"><option value="">全20地点の合計</option>${app.spots.map((s) => `<option value="${s.id}">${s.name}</option>`).join('')}</select><span class="note" style="margin:0" id="anDay"></span></section>
    <div class="an">
      <section><h3><span class="h-idx">A1</span>HOURLY<small>時間帯別・平日と休日</small></h3><div id="anK1"></div><div id="anC1"></div><table class="tbl" id="anT1"></table></section>
      <section><h3><span class="h-idx">A2</span>DIRECTION<small id="anA2s"></small></h3><div id="anK2"></div><div id="anC2"></div><div class="tagrow" id="anTag"></div><p class="note" id="anNote"></p></section>
      <section class="wide"><h3><span class="h-idx">A3</span>TIME × PLACE<small>1時間ごとの通行量。地点名をクリックで絞り込み</small></h3><div class="heat" id="anHeat"></div><div class="lg-ends" style="margin-top:6px"><span>少</span><span id="anMax"></span></div></section>
      <section class="wide"><h3><span class="h-idx">A4</span>PLACES<small>1日の合計（多い順）</small></h3><div id="anBars" style="display:grid;grid-template-columns:1fr 1fr;gap:0 22px"></div></section>
    </div>`;
  $('#anMode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) app.setMetric(b.dataset.m); });
  const pick = (id) => { app.state.anSpot = id; $('#anSpot').value = id; app.refresh(true); };
  $('#anSpot').addEventListener('change', (e) => pick(e.target.value));
  for (const box of ['#anHeat', '#anBars']) $(box).addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) pick(b.dataset.id === app.state.anSpot ? '' : b.dataset.id); });
}

export function updateAnalysis(app, t, force) {
  const { feed, spots, state } = app; const { day, metric: m, anSpot } = state; const unit = M[m].unit;
  const s = spots.find((x) => x.id === anSpot); const list = s ? [s] : spots;
  const total = (d, k) => { const o = new Array(24).fill(0); for (const x of list) feed.bins(x.id, m, 3600, d).forEach((b, i) => { o[i] += b[k]; }); return o; };
  const wd = total('weekday', 'n'); const hd = total('holiday', 'n'); const cmp = [{ ...CONFIG.day.weekday, values: wd }, { ...CONFIG.day.holiday, values: hd }];
  const key = `${m}|${anSpot}|${day}|${Math.floor(t / 600)}|${feed.top?.name}`; if (!force && key === updateAnalysis.key) return; updateAnalysis.key = key;
  document.querySelectorAll('#anMode button').forEach((b) => b.classList.toggle('on', b.dataset.m === m)); $('#anDay').textContent = `A2〜A4は${CONFIG.day[day].label}の値`;
  $('#anK1').innerHTML = keys(cmp); lineChart($('#anC1'), { series: cmp, t, unit, width: 340, height: 150 });
  const add = (a) => a.reduce((x, y) => x + y, 0); const peak = (a) => { const i = a.indexOf(Math.max(...a)); return add(a) ? `${i}時台 ${fmtN(a[i])}` : '—'; };
  $('#anT1').innerHTML = `<tr><th></th><th>1日計</th><th>ピーク</th></tr>${cmp.map((c) => `<tr><td><i class="ck" style="--c:${c.color}"></i> ${c.label}</td><td>${fmtN(add(c.values))}${unit}</td><td>${peak(c.values)}</td></tr>`).join('')}<tr><td>休日 ÷ 平日</td><td>${add(wd) ? `${Math.round((add(hd) / add(wd)) * 100)}%` : '—'}</td><td></td></tr>`;
  const names = s ? dirNames(app, s, m) : m === 'car' ? ['A方向', 'B方向'] : ['A方向（駅へ等）', 'B方向（駅から等）']; const dir = [{ label: names[0], color: M[m].color, values: total(day, 'a') }, { label: names[1], color: '#c98500', values: total(day, 'b') }];
  $('#anA2s').textContent = `方向別・${CONFIG.day[day].label}`; $('#anK2').innerHTML = keys(dir); lineChart($('#anC2'), { series: dir, t, unit, width: 340, height: 150 });
  const kinds = [...new Set(list.filter((x) => m !== 'car' || x.edge != null).map((x) => feed.kind(x.id, m, day)))]; $('#anTag').innerHTML = kinds.map((k) => tag(k)).join('');
  $('#anNote').textContent = s && m === 'car' && s.edge == null ? 'この地点では車両を計測していません。' : m === 'car' ? '平日の都道はR3センサスの実測（7〜19時）と公表推定値、市道と休日は一律の仮定です。' : '歩行者・自転車は公開の計測値がないため、地点の種別ごとに一律の仮定から生成しています。';
  const rows = spots.filter((x) => m !== 'car' || x.edge != null).map((x) => ({ s: x, v: feed.bins(x.id, m, 3600, day).map((b) => b.n) })); const max = Math.max(...rows.flatMap((r) => r.v)); const h = Math.min(23, Math.floor(t / 3600));
  $('#anHeat').innerHTML = `<span></span>${Array.from({ length: 24 }, (_, i) => `<u class="${i === h ? 'now' : ''}">${i}</u>`).join('')}${rows.map((r) => `<span data-id="${r.s.id}" style="cursor:pointer">${r.s.name}</span>${r.v.map((v, i) => `<i style="--c:${seqColor(v / max)}" title="${r.s.name} ${i}時台 ${fmtN(v)}${unit}"></i>`).join('')}`).join('')}`;
  $('#anMax').textContent = `多（最大 ${fmtN(max)}${unit}/時）`;
  const bars = rows.map((r) => ({ s: r.s, n: add(r.v) })).sort((a, b) => b.n - a.n); const bm = bars[0].n;
  $('#anBars').innerHTML = bars.map((b) => `<button class="hbar${b.s.id === anSpot ? ' on' : ''}" data-id="${b.s.id}"><span>${b.s.name}</span><div><i style="--c:${M[m].color};width:${Math.max(1, (b.n / bm) * 100)}%"></i></div><b>${fmtN(b.n)}</b></button>`).join('');
}
