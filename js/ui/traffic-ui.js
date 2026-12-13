// Traffic panel: views, legend, assumptions, event-day comparison, candidate sites, AI-camera import, road details.
// Every number carries the kind of data behind it; weekday census values are never labelled as Sunday values.
import { lineChart, keys, fmtN, hm, esc } from './charts.js';
import { VIEWS, EVENT_VIEWS } from '../layers/traffic.js';
import { coverage, WEIGHTS } from '../traffic/candidates.js';
import { PARAMS, DETOUR, LOAD, ROAD_DEFAULT } from '../traffic/assumptions.js';
import { CLASS_LABEL } from '../traffic/network.js';
import { parseCounts, loadCounts, countSeries } from '../traffic/counts.js';

const $ = (s) => document.querySelector(s);
const C_UP = '#3987e5'; const C_DOWN = '#d95926'; const C_NORMAL = '#9fb0c4'; const C_EVENT = '#c98500'; const C_CAM = '#199e70';
const T0 = 9 * 3600; const T1 = 13 * 3600;
export const TAG = {
  observed: '<span class="tag-off">公表実測値・平日</span>',
  estimated: '<span class="tag-est">公表推定値・平日</span>',
  none: '<span class="tag-none">交通量の公表なし</span>',
  'no-census': '<span class="tag-none">センサス値なし</span>',
  sunday: '<span class="tag-est">推計・日曜の実測ではない</span>',
  sim: '<span class="tag-sim">シミュレーション</span>',
  measured: '<span class="tag-off">AIカメラ実測値</span>',
  sample: '<span class="tag-none">サンプルデータ</span>',
};
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmtN(Math.abs(v))}`;
const date = (d) => (d ? `${d.slice(0, 4)}年${+d.slice(4, 6)}月${+d.slice(6) ? `${+d.slice(6)}日` : ''}` : '—');
const dirNames = (e) => e.dir.map((d) => `${d}行き`);

let layer; let clock; let pickRoad; let flyTo; let lastList = '';

export function initTrafficPanel({ trafficLayer, clock: c, bus, onSelect, fly, onView }) {
  layer = trafficLayer; clock = c; pickRoad = onSelect; flyTo = fly;
  const p = layer.net.params;
  $('#trBody').innerHTML = `
    <div class="tr-views">${Object.entries(VIEWS).map(([k, v]) => `<button data-v="${k}">${v.label}</button>`).join('')}</div>
    <div class="tr-tag" id="trTag"></div>
    <p class="note" id="trNote"></p>
    <div class="tr-legend" id="trLegend"></div>
    <div class="tr-legend tr-lines" id="trLines"><span><i class="ln"></i>公表実測値</span><span><i class="ln d1"></i>公表推定値</span><span><i class="ln d2"></i>公表値なし</span></div>
    <label class="toggle"><span>方向別に分けて表示</span><input type="checkbox" id="trSplit"><span class="sw"></span></label>
    <div id="trEvent" hidden>
      <div class="kpi-grid" id="trKpi"></div>
      <div class="ix-head tr-row"><span>通常より増える道路</span><span>通常</span><span>当日</span><span>差</span></div>
      <div id="trTop" class="ix-list"></div>
      <details class="cam-detail tr-assume" open><summary>前提条件（動かして確認できます）</summary>
        ${slider('sunday', '日曜の交通量（平日比）', 50, 120, p.sunday)}
        ${slider('other', '調査値のない道路の仮定交通量', 25, 200, p.other)}
        ${slider('cancel', '移動をやめる・時間を変える割合', 0, 50, p.cancel)}
        <ul class="tr-list">
          <li>センサスは平日の調査。日曜の値は公表されておらず、平日比は<b>根拠となる実測のない仮定</b>です。</li>
          <li>調査値のない道路は、種別ごとの仮定値を使用（平日・両方向：${ROAD_DEFAULT.slice(1).map((v, i) => `${CLASS_LABEL[i + 1]} ${fmtN(v)}台`).join('、')}）。通行止め区間のほとんどがこれに当たります（<b id="trShut"></b>）。</li>
          <li>通行止め区間を直進する交通を、規制の手前${DETOUR.lookAhead}m以内で主要道路へ分け、所要時間が最短になる経路へ${DETOUR.slices}回に分けて割り当て。</li>
          <li>実際の出発地・目的地、信号、右左折待ち、誘導員、細い道路への流入は考慮していません。姫街道の片側規制は、残る車線数で容量だけを下げています。</li>
          <li>色の「負荷」は、仮定した交通容量に対する割合です。1.0以上でも渋滞すると断定はできません。</li>
        </ul>
      </details>
    </div>
    <div id="trGap" hidden></div>
    <div class="tr-import">
      <div class="cam-title"><span>AIカメラの車両計測データ</span><small id="trCountState">未読込</small></div>
      <div class="tr-btns"><button id="trFileBtn">ファイルを読み込む</button><button id="trSample">サンプル</button><button id="trClear" hidden>解除</button></div>
      <input type="file" id="trFile" accept=".json,application/json" hidden>
      <p class="note" id="trCountNote">JSON（tml.traffic-counts/1）を読み込むと、その道路の推計と並べて比較できます。ファイルはこのブラウザ内だけで処理します。</p>
    </div>
    <p class="note">出典：国土交通省「<a href="https://www.mlit.go.jp/road/census/r3/" target="_blank" rel="noopener">令和3年度 全国道路・街路交通情勢調査</a>」箇所別基本表・時間帯別交通量表を加工。道路形状 © OpenStreetMap contributors。区間と道路の対応づけは路線名と区間延長による推定です。</p>`;
  $('#trBody').querySelectorAll('.tr-views button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.v)));
  $('#trSplit').addEventListener('change', (e) => layer.setSplit(e.target.checked));
  for (const k of Object.keys(PARAMS)) {
    const el = $(`#p-${k}`);
    el.addEventListener('input', () => { $(`#o-${k}`).textContent = `${el.value}%`; });
    el.addEventListener('change', () => { p[k] = Number(el.value) / 100; layer.paramsChanged(); lastList = ''; refresh(); bus.emit('traffic:params'); });
  }
  $('#trFileBtn').addEventListener('click', () => $('#trFile').click());
  $('#trFile').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) useCounts(async () => parseCounts(JSON.parse(await f.text()), layer.net)); });
  $('#trSample').addEventListener('click', () => useCounts(() => loadCounts('sample', layer.net)));
  $('#trClear').addEventListener('click', () => { layer.setCounts(null); showCounts(); bus.emit('traffic:params'); });
  bus.on('clock:tick', refresh);
  bus.on('regulation:changed', refresh);

  function setView(v) {
    if (!VIEWS[v]) return;
    layer.setView(v); lastList = '';
    const info = VIEWS[v]; const ev = EVENT_VIEWS.includes(v);
    document.querySelectorAll('.tr-views button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    $('#trTag').innerHTML = v === 'normal' ? TAG.sunday : v === 'event' ? TAG.sim : v === 'diff' ? `${TAG.sim}` : v === 'gap' ? '' : '<span class="tag-off">国の公表値・平日</span>';
    $('#trNote').textContent = info.note;
    $('#trLegend').innerHTML = info.legend.map(([l, col]) => `<span><i style="--c:${col}"></i>${l}</span>`).join('');
    $('#trLines').querySelector('span:last-child').lastChild.textContent = ev ? '仮定値（公表値なし）' : '公表値なし';
    $('#trEvent').hidden = !ev; $('#trGap').hidden = v !== 'gap';
    if (v === 'gap') renderGap();
    onView?.(v); refresh();
  }
  async function useCounts(get) {
    try { layer.setCounts(await get()); showCounts(); bus.emit('traffic:params'); const d = layer.counts.devices[0]; pickRoad(d.e.id); }
    catch (err) { $('#trCountNote').innerHTML = `<b class="st-on">読み込めませんでした：</b>${esc(err.message)}`; }
  }
  return { setView, useCounts: (name) => useCounts(() => loadCounts(name, layer.net)) };
}

const slider = (k, label, min, max, v) => `<label class="tr-slider"><span>${label}</span><b id="o-${k}">${Math.round(v * 100)}%</b><input type="range" id="p-${k}" min="${min}" max="${max}" step="5" value="${Math.round(v * 100)}"></label>`;

function showCounts() {
  const c = layer.counts; $('#trClear').hidden = !c;
  $('#trCountState').innerHTML = c ? TAG[c.kind] : '未読込';
  $('#trCountNote').innerHTML = c
    ? `${c.devices.length}台・${fmtN(c.used)}件を表示中。${c.kind === 'sample' ? '形式確認用のデータで、<b>実測ではありません</b>。' : ''}${c.skipped ? `${fmtN(c.skipped)}件は形式が合わず除外。` : ''}${c.notes.map(esc).join('、')}`
    : 'JSON（tml.traffic-counts/1）を読み込むと、その道路の推計と並べて比較できます。ファイルはこのブラウザ内だけで処理します。';
}

function refresh() {
  if (!layer?.on || !EVENT_VIEWS.includes(layer.view)) return;
  const r = layer.result();
  const key = `${r.t}|${r.closed.size}|${r.lane.size}|${r.total}`;
  if (key === lastList) return;
  lastList = key;
  const all = layer.net.edges.map((e) => ({ e, ...layer.edgeState(e, r) }));
  const over = (k) => all.filter((x) => x[k] >= LOAD.over).reduce((s, x) => s + x.e.len, 0) / 1000;
  const shut = layer.net.edges.filter((e) => e.reg?.some((d) => d.closed.length));
  const km = (f) => shut.filter(f).reduce((s, e) => s + e.len, 0) / 1000;
  $('#trShut').textContent = `${km(() => true).toFixed(1)}km中 ${km((e) => !e.published).toFixed(1)}km`;
  $('#trKpi').innerHTML = r.total
    ? `<div class="kpi"><span>規制区間の通常交通（推計・延べ）</span><b>${fmtN(r.total)}<em>台/時</em></b></div>
       <div class="kpi"><span>うち迂回として割り当て</span><b>${fmtN(r.moved)}<em>台/時</em></b></div>
       <div class="kpi"><span>規制区域内の出入り（経路なし）</span><b>${fmtN(r.stuck)}<em>台/時</em></b></div>
       <div class="kpi"><span>負荷1.0以上の道路（通常→当日）</span><b>${over('r0').toFixed(1)}→${over('r1').toFixed(1)}<em>km</em></b></div>`
    : `<div class="kpi tr-wide"><span>${hm(Math.floor(r.t / DETOUR.step) * DETOUR.step)} 時点</span><b class="tr-off">規制時間外のため、通常の日曜（推計）と同じ</b></div>`;
  // one line per road and census section, taken where the increase is largest
  const best = new Map();
  for (const x of all) { const d = x.event - x.base; const k = x.e.sec || `${x.e.name}|${x.e.cls}`; if (d >= 30 && (!best.has(k) || d > best.get(k).d)) best.set(k, { ...x, d }); }
  const top = [...best.values()].sort((a, b) => b.d - a.d).slice(0, 8);
  $('#trTop').innerHTML = top.length ? top.map((x) => `<button class="ix-row tr-row" data-id="${x.e.id}"><span>${esc(x.e.name || `市道（${layer.net.nodeName(x.e.a)}付近）`)}<small>${x.e.published ? '通常＝センサス×平日比' : '通常＝仮定値'}</small></span><b>${fmtN(x.base)}</b><b>${fmtN(x.event)}</b><em>${signed(x.d)}</em></button>`).join('')
    : '<p class="note">この時刻に30台/時以上増える道路はありません。</p>';
  $('#trTop').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { const e = layer.net.edges[b.dataset.id]; pickRoad(e.id); flyTo(e.g[Math.floor(e.g.length / 2)]); }));
}

function renderGap() {
  const { net, cands } = layer; const cov = coverage(net); const reg = coverage(net, (e) => e.reg);
  const bar = (c, label) => { const sum = Object.values(c).reduce((a, b) => a + b, 0); const col = { observed: '#12a594', estimated: '#8fa3ba', none: '#ff8f3d', 'no-census': '#ffd84d' };
    return `<div class="crow"><div class="crow-h"><span>${label}</span><span>${sum.toFixed(1)}km（観測値あり ${c.observed.toFixed(1)}km・公表推定値 ${c.estimated.toFixed(1)}km）</span></div><div class="bar">${Object.entries(c).map(([k, v]) => `<i style="width:${(100 * v) / sum}%;background:${col[k]}"></i>`).join('')}</div></div>`; };
  $('#trGap').innerHTML = `${bar(cov, '分析範囲の主要道路')}${bar(reg, '規制がかかる道路')}
    <div class="cam-title"><span>AIカメラの候補地点</span><small>10:30の試算で評価</small></div>
    <div class="tr-cands">${cands.map((c, i) => `<button data-i="${i}"><b>${i + 1}</b><span>${esc(c.name)}<small>${reasons(c).join('・')}</small></span><em>${Math.round(c.score)}</em></button>`).join('')}</div>
    <p class="note">点数＝調査の空白 ${WEIGHTS.gap * 100}点＋迂回で増える交通量 ${WEIGHTS.detour * 100}点＋規制区域の境目 ${WEIGHTS.regulation * 100}点。優先順位を話し合うための目安です。仮定値を含むため、前提を変えると順位も変わります。電源・柱・画角・設置許可は調べていません。</p>`;
  $('#trGap').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { const c = cands[b.dataset.i]; pickRoad(null, Number(b.dataset.i)); flyTo(c.pos); }));
}
const reasons = (c) => [
  c.missing && `接続する${c.edges.length}本中${c.missing}本に公表値なし`, c.estimated && `${c.estimated}本は推定値のみ`,
  c.add >= 30 && `迂回で約${fmtN(c.add)}台/時増（試算）`, c.openReg ? '規制区域の境目' : c.reg && '規制区域内', c.camera && `${c.camera.id}と同じ交差点`].filter(Boolean);

export function renderCandidate(i) {
  const c = layer.cands[i];
  if (!c) return null;
  return `<div class="sel-kind">AIカメラ候補地点 ${i + 1}</div><div class="sel-name">${esc(c.name)}</div>${TAG.sim} <small>設置の可否は未調査</small>
    <ul class="tr-list">${reasons(c).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <table class="kv">${c.edges.map((e) => `<tr><th>${esc(e.label)}（${e.dir[e.a === c.node ? 0 : 1]}側）</th><td>${TAG[e.kind]}</td></tr>`).join('')}</table>
    <p class="note">ここで車両を数えると、平日の公表値がない道路の実態と、大会当日の迂回量を確かめられます。${c.camera ? `人数カウント用の仮想カメラ ${c.camera.id} と共用できる可能性があります。` : ''}</p>`;
}

/** Static shell of the selection card; charts are filled by updateRoad(). */
export function renderRoad(id) {
  const { net } = layer; const e = net.edges[id]; const s = e.sec && net.sections[e.sec]; const dn = dirNames(e);
  const pair = (a) => (a[0] || a[1] ? `${a[0] ?? '—'} / ${a[1] ?? '—'} km/h` : '—');
  const reg = e.reg && e.arcs.map((a) => { const c = e.reg[a.dir]; return c.closed.length ? `${dn[a.dir]}：通行止め` : c.lane.length ? `${dn[a.dir]}：1車線規制` : `${dn[a.dir]}：通行可`; });
  const vol = s?.up ? `<table class="kv">
      <tr><th>平日12時間</th><td><b>${fmtN(s.v12)}台</b>（7〜19時・大型車 ${s.largePct ?? '—'}%）</td></tr>
      <tr><th>平日24時間</th><td><b>${fmtN(s.v24)}台</b></td></tr>
      <tr><th>混雑度</th><td><b>${s.congestion ?? '—'}</b> <small>1日を通した指標</small></td></tr>
      <tr><th>旅行速度</th><td>昼間 ${pair(s.speed.off)}<br>朝夕 ${pair(s.speed.peak)} <small>上り / 下り</small></td></tr>
      <tr><th>${s.kind === 'observed' ? '観測' : '値の由来'}</th><td>${s.kind === 'observed' ? `${date(s.date)}・${esc(s.point || '地点名の記載なし')}${s.here ? '' : '<br><small>同じ調査単位の別区間での観測値</small>'}` : `令和3年度は非観測。国の表に載る推定値等${s.date ? `<br><small>表の記載：${date(s.date)} ${esc(s.point)}</small>` : ''}`}</td></tr>
      <tr><th>区間</th><td>${esc(s.from)} 〜 ${esc(s.to)}<br><small>${e.sec}・${s.km}km・${s.lanes}車線</small></td></tr></table>
      <div class="cam-title"><span>平日の時間帯別 交通量</span><small>台/時</small></div>${keys([{ label: '上り', color: C_UP }, { label: '下り', color: C_DOWN }])}<div data-c="day"></div>
      <p class="note">この道路では ${e.fwd === 'up' ? `${dn[0]}が上り` : `${dn[0]}が下り`}（区間の起点・終点から推定）。${s.night === 'assumed' ? '19時〜翌7時の内訳は、公表された夜間合計を仮の割合で配分した値です。' : ''}</p>
      <details class="cam-detail"><summary>表で見る</summary><table><tr><th>時間帯</th><th>上り</th><th>下り</th><th>計</th></tr>${s.up.map((v, h) => (h >= 7 && h < 19 ? `<tr><td>${h}時台</td><td>${fmtN(v)}</td><td>${fmtN(s.down[h])}</td><td>${fmtN(v + s.down[h])}</td></tr>` : '')).join('')}</table></details>`
    : `<p class="note">${s ? `センサスの対象区間ですが、交通量は公表されていません（${esc(s.from)}〜${esc(s.to)}）。${s.speed.off.some(Boolean) ? `旅行速度（昼間）は ${pair(s.speed.off)}。` : ''}` : 'センサスの区間と対応づけられない道路です。対象外の市道か、路線の旧道などに当たります。'} 下の推計は、道路の種別ごとの<b>仮定値</b>から計算しています。</p>`;
  const devs = layer.counts?.devices.filter((d) => d.e === e) || [];
  return `<div class="sel-kind">ROAD · ${esc(CLASS_LABEL[e.cls])}${e.ref ? ` ${esc(e.ref)}号` : ''}</div><div class="sel-name">${esc(e.label)}</div>${TAG[e.kind]}
    ${reg ? `<p class="note"><b>大会当日の規制</b>　${reg.join(' ／ ')}</p>` : ''}${vol}
    <div class="cam-title"><span>通常の日曜と大会当日</span><small>両方向計・台/時</small></div>${TAG.sunday} ${TAG.sim}
    ${keys([{ label: '通常の日曜（推計）', color: C_NORMAL }, { label: '大会当日（試算）', color: C_EVENT }, ...(devs.length ? [{ label: layer.counts.kind === 'measured' ? 'AIカメラ実測' : 'サンプル計測', color: C_CAM }] : [])])}
    <div data-c="event"></div><table class="kv" data-c="now"></table>
    ${devs.map((d) => `<p class="note">${TAG[layer.counts.kind]} ${esc(d.name)}（${[...d.days.keys()].map(esc).join('、')}）${[...d.days.keys()].length > 1 ? ' グラフは最新日' : ''}</p>`).join('')}`;
}

export function updateRoad(id) {
  const root = $('#selectionBody'); const { net } = layer; const e = net.edges[id]; const s = e.sec && net.sections[e.sec]; const t = clock.time;
  const day = root.querySelector('[data-c="day"]'); const ev = root.querySelector('[data-c="event"]');
  if (!ev) return;
  if (day) lineChart(day, { series: [{ label: '上り', color: C_UP, values: s.up }, { label: '下り', color: C_DOWN, values: s.down }], unit: '台', t });
  const slots = Array.from({ length: (T1 - T0) / DETOUR.step }, (_, i) => layer.edgeState(e, layer.model.at(T0 + i * DETOUR.step)));
  const series = [{ label: '通常の日曜', color: C_NORMAL, values: slots.map((x) => x.base) }, { label: '大会当日', color: C_EVENT, values: slots.map((x) => x.event) }];
  const dev = layer.counts?.devices.find((d) => d.e === e);
  if (dev) {
    const last = [...dev.days.keys()].sort().pop(); const q = countSeries(dev, last, T0, T1, 1800); // 30-minute means on the 10-minute axis
    series.push({ label: layer.counts.kind === 'measured' ? '実測' : 'サンプル', color: C_CAM, values: slots.map((_, i) => q[Math.floor(i / 3)]) });
  }
  lineChart(ev, { series, unit: '台/時', t, from: T0, to: T1, every: 1 });
  const r = layer.result(); const dn = dirNames(e);
  root.querySelector('[data-c="now"]').innerHTML = `<tr><th>${hm(t)}</th><td>通常 → 当日（負荷）</td></tr>${e.arcs.map((a) => {
    const b = r.base.get(a.key); const f = r.flow.get(a.key); const shut = r.closed.has(a.key);
    return `<tr><th>${dn[a.dir]}</th><td>${fmtN(b)} → <b>${shut ? '通行止め' : `${fmtN(f)}台/時`}</b>${shut ? '' : ` <small>（${(b / e.capacity).toFixed(2)} → ${(f / r.capOf(a)).toFixed(2)}）</small>`}</td></tr>`; }).join('')}`;
}
