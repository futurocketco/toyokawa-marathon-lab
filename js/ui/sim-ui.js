// Timeline (bottom), simulation stats card, regulation card and live selection details.
import { hms, hm, toSec } from '../sim/runner-model.js';
import { REGULATION_STYLE } from '../layers/regulation.js';
import { RUNNER_COLORS, TAIL_COLOR, mmss } from '../layers/runners.js';

const $ = (s) => document.querySelector(s);
const fmtN = (n) => n.toLocaleString('ja-JP');
const TL_MIN = toSec('09:30');
const TL_MAX = toSec('12:30');
const MARKS = [
  ['10:00', '規制開始', 'reg'], ['10:10', '片側規制', 'one'], ['10:30', '10km', 'c10'], ['10:45', '5km', 'c5'],
  ['10:55', '3km', 'c3'], ['11:10', '片側解除予定', 'one'], ['12:00', '規制終了予定', 'reg'],
];

// ---------------- timeline ----------------
export function initTimeline(clock, bus) {
  const range = $('#tlRange');
  range.min = TL_MIN; range.max = TL_MAX; range.step = 1;
  const pct = (t) => ((t - TL_MIN) / (TL_MAX - TL_MIN)) * 100;
  $('#tlMarks').innerHTML = MARKS.map(([t, l, c]) => `<span class="mk ${c}" style="left:${pct(toSec(t))}%"><i></i><em>${t}</em><b>${l}</b></span>`).join('');
  $('#tlScale').innerHTML = ['09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30'].map((t) => `<span style="left:${pct(toSec(t))}%">${t}</span>`).join('');

  const play = $('#tlPlay');
  const syncState = () => {
    play.textContent = clock.playing ? '❚❚' : '▶';
    play.classList.toggle('on', clock.playing);
    document.querySelectorAll('#tlSpeed button').forEach((b) => b.classList.toggle('on', Number(b.dataset.x) === clock.speed));
  };
  play.addEventListener('click', () => clock.play());
  $('#tlReset').addEventListener('click', () => { clock.play(false); clock.set(TL_MIN); });
  document.querySelectorAll('#tlSpeed button').forEach((b) => b.addEventListener('click', () => clock.setSpeed(Number(b.dataset.x))));
  let dragging = false;
  range.addEventListener('input', () => { dragging = true; clock.set(Number(range.value)); });
  range.addEventListener('change', () => { dragging = false; });
  const jump = () => { const v = $('#tlJump').value; if (v) clock.set(toSec(v)); };
  $('#tlJumpBtn').addEventListener('click', jump);
  $('#tlJump').addEventListener('keydown', (e) => { if (e.key === 'Enter') jump(); });

  const progress = $('#tlProgress');
  bus.on('clock:frame', (t) => {
    $('#tlTime').textContent = hms(t);
    if (!dragging) range.value = Math.max(TL_MIN, Math.min(TL_MAX, t));
    progress.style.width = `${Math.max(0, Math.min(100, pct(t)))}%`;
  });
  bus.on('clock:state', syncState);
  syncState();
}

// ---------------- simulation card ----------------
export function initSimPanel({ sim, intersections, courses, bus, onSelectPoi, packStats }) {
  const body = $('#simBody');
  body.innerHTML = `
    <div class="kpi-grid kpi3">
      <div class="kpi"><span>参加予定</span><b id="kTotal">${fmtN(sim.n)}</b></div>
      <div class="kpi"><span>スタート待機</span><b id="kWait">—</b></div>
      <div class="kpi hl"><span>走行中</span><b id="kRun">—</b></div>
      <div class="kpi"><span>ゴール</span><b id="kFin">—</b></div>
      <div class="kpi warn"><span>制限時間超過</span><b id="kDnf">—</b></div>
      <div class="kpi"><span>ゴール達成率</span><b id="kRate">—</b></div>
    </div>
    <div class="run-legend">
      ${courses.map((c) => `<span style="--c:${RUNNER_COLORS[c.id]}"><i class="dot"></i>${c.props.nominal_km}km</span>`).join('')}
      <span style="--c:#fff"><i class="lead">▲</i>先頭</span><span style="--c:${TAIL_COLOR}"><i class="tail">◇</i>最後尾</span>
    </div>
    <div id="simCourses"></div>
    <div class="pack-head"><span>ランナー集団</span><span>先頭</span><span>最後尾</span><span>全長</span></div>
    <div id="simPack" class="pack-list"></div>
    <div class="ix-head"><span>主要交差点</span><span>通過(延べ)</span><span>最後尾<br><i class="tag-est">推定</i></span><span>規制解除<br><i class="tag-off">公式予定</i></span></div>
    <div id="simIx" class="ix-list"></div>
    <p class="note warn-note">ランナーの走行速度・分布・通過時刻はシミュレーション上の仮定であり、実測値ではありません（ペースは対数正規分布、途中関門はネットタイム判定、制限時間超過者は収容）。定員・スタート時刻・制限時間・関門時刻は2025年大会の公式情報。</p>`;
  const colorOf = RUNNER_COLORS;
  // last-runner time per intersection = latest of all courses (and all passes) using that road
  $('#simIx').innerHTML = intersections.map((x, k) => `<button class="ix-row" data-k="${k}" title="${x.perCourse.map((p) => `${p.name} 最後尾 ${hm(p.last)}`).join(' / ')}">
    <span>${x.name}${x.perCourse.length > 1 ? `<small>${x.perCourse.length}コース共用</small>` : ''}</span><b data-n></b>
    <em>${hm(x.lastPass)}</em><u>${x.official ? hm(x.official) : '—'}</u></button>`).join('');
  $('#simIx').querySelectorAll('.ix-row').forEach((b) => b.addEventListener('click', () => onSelectPoi(intersections[Number(b.dataset.k)])));

  const update = (t) => {
    const c = sim.counts(t);
    $('#kWait').textContent = fmtN(c.waiting);
    $('#kRun').textContent = fmtN(c.running);
    $('#kFin').textContent = fmtN(c.finished);
    $('#kDnf').textContent = fmtN(c.dnf);
    $('#kRate').innerHTML = `${((c.finished / c.total) * 100).toFixed(1)}<em>%</em>`;
    $('#simCourses').innerHTML = c.per.map((p) => {
      const w = (n) => `${(n / p.total) * 100}%`;
      const name = courses.find((x) => x.id === p.id).props.nominal_km + 'km';
      return `<div class="crow" style="--c:${colorOf[p.id]}">
        <div class="crow-h"><b>${name}</b><span>走行 ${fmtN(p.running)} ・ ゴール ${fmtN(p.finished)} ・ 超過 ${fmtN(p.dnf)} ・ 待機 ${fmtN(p.waiting)}</span></div>
        <div class="bar"><i class="f" style="width:${w(p.finished)}"></i><i class="r" style="width:${w(p.running)}"></i><i class="d" style="width:${w(p.dnf)}"></i></div>
      </div>`;
    }).join('');
    if (packStats) {
      $('#simPack').innerHTML = packStats().map((p, ci) => {
        const c = sim.courses[ci];
        const col = RUNNER_COLORS[c.id];
        const km = (v) => (v == null ? '—' : `${(v / 1000).toFixed(2)}<small>km</small>`);
        return `<div class="pack-row" style="--c:${col}"><span><b>${c.props.nominal_km}K</b><small>${p.running ? `走行 ${fmtN(p.running)}` : t < c.gun ? 'スタート前' : '走行者なし'}</small></span>
          <span class="ld">${km(p.lead)}</span><span class="tl">${km(p.tail)}</span><span>${p.running ? (p.length / 1000).toFixed(2) + '<small>km</small>' : '—'}</span></div>`;
      }).join('');
    }
    $('#simIx').querySelectorAll('.ix-row').forEach((row) => {
      const x = intersections[Number(row.dataset.k)];
      const n = x.passes.reduce((a, ps) => a + sim.passCount(ps.ci, ps.s, t), 0);
      row.querySelector('[data-n]').innerHTML = `${fmtN(n)}<small>/${fmtN(x.expected)}</small>`;
    });
  };
  bus.on('clock:tick', update);
}

// ---------------- regulation card ----------------
export function initRegulationPanel(layer, clock, bus) {
  const meta = layer.meta;
  $('#regBody').innerHTML = `
    <div class="legend">
      ${Object.entries(REGULATION_STYLE).map(([k, s]) => `<div><i class="lg-${k}" style="--c:${s.css}"></i>${s.label}</div>`).join('')}
    </div>
    <div class="kpi-grid">
      <div class="kpi"><span>規制中の通行止め区間</span><b id="rActive">—</b></div>
      <div class="kpi"><span>姫街道 片側規制</span><b id="rOne">—</b></div>
    </div>
    <div class="timebar">
      <div class="timebar-head"><span>規制タイムスライダー（9:00〜13:00）</span><b id="regClock">—</b></div>
      <input type="range" id="regTime" min="${toSec('09:00')}" max="${toSec('13:00')}" step="60">
      <div class="timebar-scale"><span>9:00</span><span>10:00</span><span>11:00</span><span>12:00</span><span>13:00</span></div>
      <div class="seg mini" id="regMode">
        <button data-m="official" class="on">公式予定で表示</button><button data-m="estimated">推定解除で表示</button>
      </div>
      <div class="reg-events">
        <span>10:00 交通規制開始</span><span>10:10 姫街道 片側規制開始</span><span>11:10 片側規制終了予定</span><span>12:00 交通規制終了予定</span>
      </div>
    </div>
    <p class="note" id="regModeNote"></p>
    <p class="note">出典：豊川市「<a href="${meta.source_page}" target="_blank" rel="noopener">交通規制のお知らせ</a>」／<a href="${meta.source}" target="_blank" rel="noopener"><b>公式交通規制図（PDF）</b></a>。規制の種類・時間・通行可能方向は公式情報、道路の座標は模式図をOSMと照合した<b>推定</b>です。2025年大会の情報に基づくプロトタイプです。</p>`;
  const range = $('#regTime');
  range.addEventListener('input', () => clock.set(Number(range.value)));
  document.querySelectorAll('#regMode button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#regMode button').forEach((x) => x.classList.toggle('on', x === b));
    bus.emit('regulation:releaseMode', b.dataset.m);
    noteMode(b.dataset.m);
  }));
  const noteMode = (m) => {
    $('#regModeNote').innerHTML = m === 'official'
      ? '<b class="tag-off">公式予定</b> 規制時間は公表された予定時刻（10:00〜12:00、姫街道片側 10:10〜11:10）による再現表示です。実際は最終ランナーの通過後に順次解除されますが、区間ごとの解除時刻は公表されていません。'
      : '<b class="tag-est">推定</b> 各区間の解除時刻を、ランナーシミュレーションの最終ランナー通過時刻から推定して表示しています（公式情報ではありません）。';
  };
  noteMode('official');
  const update = (t) => {
    range.value = t;
    $('#regClock').textContent = hm(t);
    const s = layer.summary(t);
    $('#rActive').innerHTML = `${s.closedActive}<em>/ ${s.closedTotal}区間</em>`;
    $('#rOne').innerHTML = s.oneLaneActive ? '<span class="st-on">規制中</span>' : (t < toSec('10:10') ? '<span class="st-pre">予定</span>' : '<span class="st-off">解除</span>');
  };
  bus.on('clock:tick', update);
}

// ---------------- selection (live) ----------------
export function renderRegulationSelection(layer, id) {
  const d = layer.describe(id);
  if (!d) return '';
  const stLabel = { scheduled: '<span class="st-pre">規制前（予定）</span>', active: '<span class="st-on">規制中</span>', released: '<span class="st-off">解除</span>' }[d.state];
  return `<div class="sel-kind" style="color:${REGULATION_STYLE[d.type].css}">TRAFFIC REGULATION · ${REGULATION_STYLE[d.type].short}</div>
    <div class="sel-name">${d.title}</div>
    <table class="kv">
      <tr><th>規制内容</th><td>${d.typeLabel}</td></tr>
      <tr><th>現在の状態</th><td>${stLabel}（表示時刻 ${hm(layer.time)}・${layer.releaseMode === 'official' ? '公式予定' : '推定解除'}モード）</td></tr>
      <tr><th>規制時間</th><td><b>${d.official}</b> <span class="tag-off">公式予定</span></td></tr>
      ${d.estimated ? `<tr><th>推定解除</th><td><b>${d.estimated}</b> <span class="tag-est">推定</span> ${d.covered ? '最終ランナー通過（シミュレーション）' : '隣接するコース地点の最終通過から推定'}</td></tr>` : ''}
      <tr><th>通行可能方向</th><td>${d.passable}</td></tr>
      <tr><th>位置情報</th><td>公式規制図（模式図）をOSM道路中心線と照合した推定座標</td></tr>
    </table>
    <small>${d.note || ''}</small>`;
}

export function renderPoiSelection(x, sim, t) {
  const rows = x.passes.map((ps) => {
    const c = sim.courses[ps.ci];
    const passed = sim.passCount(ps.ci, ps.s, t);
    const total = sim.passTotal(ps.ci, ps.s);
    return `<tr><th style="color:${c.props.color}">${c.props.nominal_km}km<br><small>${(ps.s / 1000).toFixed(2)}km地点</small></th>
      <td>通過 <b>${fmtN(passed)}</b> / ${fmtN(total)}人<br>先頭 ${hm(sim.firstPassTime(ps.ci, ps.s))} ・ 最後尾(推定) <b>${hm(sim.lastPassTime(ps.ci, ps.s))}</b></td></tr>`;
  }).join('');
  const allLast = x.passes.length ? `<tr><th>全コース<br>最終通過</th><td><b>${hm(x.lastPass)}</b> <span class="tag-est">推定</span>${t >= x.lastPass ? ' 通過済み' : ` あと ${mmss(x.lastPass - t)}`}</td></tr>` : '';
  const official = x.official ? `<tr><th>規制解除</th><td><b>${hm(x.official)}</b> <span class="tag-off">公式予定</span> ${x.regLabel || ''}</td></tr>` : '';
  return `<div class="sel-kind">INTERSECTION</div><div class="sel-name">${x.name}</div>
    <table class="kv">${rows || '<tr><td>コース外（交通規制図の交差点）</td></tr>'}${allLast}${official}
      <tr><th>名称</th><td>公式交通規制図（2025）</td></tr>
      <tr><th>座標</th><td>${x.coordSourceLabel}</td></tr></table>
    <small>通過人数・最後尾通過時刻はシミュレーション上の推定値、規制解除は公式発表の予定時刻です（区間ごとの実際の解除時刻は非公表）。表示時刻 ${hm(t)}。</small>`;
}
