// AI camera panel: camera tiles, selected-camera details and the count-per-5-minutes chart.
import { hm, toSec } from '../sim/runner-model.js';
import { EVENT_DATE } from '../sim/camera-feed.js';

const $ = (s) => document.querySelector(s);
const fmtN = (n) => n.toLocaleString('ja-JP');
const BIN = 300;
const T0 = toSec('10:30');
const T1 = toSec('11:45');
const BINS = (T1 - T0) / BIN;
// runner hues stepped down for fills on the dark panel (checked for lightness / CVD / contrast)
const FILL = { '10k': '#12a86a', '5k': '#d97400', '3k': '#d235b4' };
const TOTAL_FILL = '#3987e5';
const KIND = {
  simulation: { head: '仮想8地点', tag: 'シミュレーション値', cls: 'tag-est' },
  sample: { head: 'サンプル再生', tag: 'サンプルデータ', cls: 'tag-est' },
  measured: { head: '実機データ', tag: '実測', cls: 'tag-off' },
};
const kmName = (id) => id.replace('k', 'km');

let layer = null;
let hover = null;
let lastKey = '';

export function initCameraPanel(camLayer, bus, onSelect) {
  layer = camLayer;
  const { feed } = layer;
  $('#camSource').textContent = KIND[feed.kind].head;
  $('#camBody').innerHTML = `
    <div class="cam-grid">${layer.cameras.map((c) => `<button class="cam-tile" data-cam="${c.id}"><small>${c.id}</small><span>${c.name}</span><b>0</b></button>`).join('')}</div>
    <div class="cam-actions"><span>累計通過人数（延べ）。同じ人が複数回通ると重複して数えます。</span>
      <button id="camExport" title="表示時刻までの計測データを、実機と同じ形式で保存">⤓ JSON</button></div>`;
  const tiles = [...document.querySelectorAll('.cam-tile')];
  tiles.forEach((b) => b.addEventListener('click', () => onSelect(b.dataset.cam)));
  let now = 0;
  bus.on('clock:tick', (t) => {
    now = t;
    for (const b of tiles) {
      const s = fmtN(feed.countAt(b.dataset.cam, t).total);
      const el = b.querySelector('b');
      if (el.textContent !== s) el.textContent = s;
    }
  });
  $('#camExport').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(feed.toRecords(now), null, 1)], { type: 'application/json' }));
    a.download = `camera-counts-${EVENT_DATE}-${hm(now).replace(':', '')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

/** Static shell; live values are filled in place by updateCameraSelection(). */
export function renderCameraSelection(camLayer, id) {
  const c = camLayer.byId(id);
  const k = KIND[camLayer.feed.kind];
  const perCourse = camLayer.feed.countAt(id, 0).per;
  lastKey = '';
  hover = null;
  return `<div class="sel-kind">AI CAMERA · ${c.id}</div><div class="sel-name">${c.name}</div>
    <span class="${k.cls}">${k.tag}</span>${c.status === 'virtual' ? ' <small>仮想配置（実機は未設置）</small>' : ''}
    <div class="kpi-grid kpi3 brief">
      <div class="kpi hl"><span>累計（延べ）</span><b data-v="total"></b></div>
      <div class="kpi"><span>直近5分</span><b data-v="rate"></b></div>
      <div class="kpi"><span>ピーク5分間</span><b data-v="peak"></b></div>
    </div>
    <div class="cam-title"><span>時間帯別 通過人数</span><small>5分ごと・人</small></div>
    ${perCourse ? `<div class="cam-legend">${camLayer.feed.courseIds.map((cid) => `<span><i style="--c:${FILL[cid]}"></i>${kmName(cid)}</span>`).join('')}</div>` : ''}
    <div class="cam-chart" data-v="chart"></div>
    <details class="cam-detail"><summary>表で見る</summary><div data-v="table"></div></details>`;
}

export function updateCameraSelection(camLayer, id, t) {
  const root = $('#selectionBody');
  const { feed } = camLayer;
  const el = (k) => root.querySelector(`[data-v="${k}"]`);
  if (!el('chart')) return;
  const cum = (x) => feed.countAt(id, Math.min(x, t));
  const bins = [];
  let prev = cum(T0);
  for (let i = 0; i < BINS; i++) {
    const cur = cum(T0 + (i + 1) * BIN);
    bins.push({ from: T0 + i * BIN, total: cur.total - prev.total, per: cur.per && cur.per.map((v, k) => v - prev.per[k]) });
    prev = cur;
  }
  const total = cum(t).total;
  const rate = total - cum(t - BIN).total;
  const started = bins.filter((b) => b.from <= t).length;
  const key = `${id}|${total}|${rate}|${started}|${hover}`;
  if (key === lastKey) return;
  lastKey = key;

  el('total').textContent = fmtN(total);
  el('rate').textContent = fmtN(rate);
  const peak = bins.reduce((a, b) => (b.total > a.total ? b : a));
  el('peak').innerHTML = peak.total ? `${fmtN(peak.total)}<em>${hm(peak.from)}〜</em>` : '—';

  // scale from the full series so the axis does not jump during playback
  let max = 10;
  for (let i = 0; i < BINS; i++) max = Math.max(max, feed.countAt(id, T0 + (i + 1) * BIN).total - feed.countAt(id, T0 + i * BIN).total);
  const step = [5, 10, 25, 50, 100, 200, 250, 500, 1000].find((s) => max / s <= 4) || 2000;
  const top = Math.ceil(max / step) * step;

  const W = 290; const H = 132; const L = 30; const B = 16; const PT = 8;
  const pw = (W - L) / BINS;
  const ph = H - B - PT;
  const y = (v) => PT + ph - (v / top) * ph;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="5分ごとの通過人数">`;
  for (let v = 0; v <= top; v += step) s += `<line class="${v ? 'grid' : 'base'}" x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 5}" y="${y(v) + 3}" text-anchor="end">${fmtN(v)}</text>`;
  bins.forEach((b, i) => {
    const bw = Math.min(24, pw - 5);
    const x = L + i * pw + (pw - bw) / 2;
    if (i % 3 === 0) s += `<text x="${L + i * pw}" y="${H - 3}" text-anchor="${i ? 'middle' : 'start'}">${hm(b.from)}</text>`;
    const parts = (b.per || [b.total]).map((v, k) => ({ v, c: b.per ? FILL[feed.courseIds[k]] : TOTAL_FILL })).filter((p) => p.v > 0);
    let base = 0;
    parts.forEach((p, k) => {
      const y1 = y(base) - (k ? 2 : 0); // 2px surface gap between segments
      const y0 = y(base + p.v);
      base += p.v;
      const h = Math.max(0.5, y1 - y0);
      const r = k === parts.length - 1 ? Math.min(4, h, bw / 2) : 0;
      s += `<path fill="${p.c}" d="M${x} ${y0 + h}V${y0 + r}Q${x} ${y0} ${x + r} ${y0}H${x + bw - r}Q${x + bw} ${y0} ${x + bw} ${y0 + r}V${y0 + h}Z"/>`;
    });
  });
  bins.forEach((b, i) => { s += `<rect class="hit${hover === i ? ' on' : ''}" data-i="${i}" x="${L + i * pw}" y="${PT}" width="${pw}" height="${ph}"/>`; });
  s += '</svg>';
  const chart = el('chart');
  if (hover != null) {
    const b = bins[hover];
    const side = hover < BINS / 2 ? `left:${((L + (hover + 1) * pw + 4) / W) * 100}%` : `right:${((W - L - hover * pw + 4) / W) * 100}%`;
    s += `<div class="cam-tip" style="${side}"><b>${hm(b.from)}〜${hm(b.from + BIN)}　${fmtN(b.total)}人</b>${(b.per || []).map((v, k) => (v ? `<br><i style="--c:${FILL[feed.courseIds[k]]}"></i>${kmName(feed.courseIds[k])} ${fmtN(v)}人` : '')).join('')}</div>`;
  }
  chart.innerHTML = s;
  const setHover = (i) => { if (i !== hover) { hover = i; updateCameraSelection(camLayer, id, t); } };
  chart.onpointermove = (e) => {
    const r = chart.getBoundingClientRect();
    const i = Math.floor((((e.clientX - r.left) / r.width) * W - L) / pw);
    setHover(i >= 0 && i < BINS ? i : null);
  };
  chart.onpointerleave = () => setHover(null);

  const ids = bins[0].per ? feed.courseIds : [];
  el('table').innerHTML = `<table><tr><th>時間帯</th>${ids.map((c) => `<th>${kmName(c)}</th>`).join('')}<th>計</th></tr>${bins.filter((b) => b.from <= t)
    .map((b) => `<tr><td>${hm(b.from)}〜</td>${(b.per || []).map((v) => `<td>${fmtN(v)}</td>`).join('')}<td>${fmtN(b.total)}</td></tr>`).join('')}</table>`;
}
