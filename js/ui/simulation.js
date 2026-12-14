// SIMULATION tab (layout after Higashikurume Urban Lab): scenario, custom closures, before / after comparison, ranking, detours, check against counts.
import { tag } from '../config.js';
import { fmtN, hm, esc, hit } from './charts.js';
import { SCENARIOS } from '../sim/scenario.js';
import { edgeState, junctionState, isOver } from '../sim/detour.js';
import { metres, CLASS_LABEL } from '../data/road-network.js';
import { DETOUR, LOAD, ROAD_DEFAULT } from '../data/assumptions.js';
import { countSeries, datesOf } from '../data/counts.js';
import { loadMark, signed, signedPct, deltaText } from './road-ui.js';
const $ = (s) => document.querySelector(s); const sec = (v) => { const [h, m] = v.split(':').map(Number); return h * 3600 + m * 60; };
const slider = (k, label, min, max, v) => `<label class="tr-slider"><span>${label}</span><b id="o-${k}">${Math.round(v * 100)}%</b><input type="range" id="p-${k}" min="${min}" max="${max}" step="5" value="${Math.round(v * 100)}"></label>`;
let rank = 'road';

export function initSimulation(app) {
  const { net, sim, bus } = app; const p = net.params;
  $('#smScenarios').innerHTML = Object.entries(SCENARIOS).map(([k, s]) => `<button data-s="${k}"><b>${s.label}</b><small>${s.sub}</small></button>`).join('');
  $('#smScenarios').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) app.setScenario(b.dataset.s); });
  $('#smAssume').innerHTML = `${slider('holiday', '休日の交通量（平日比）', 50, 120, p.holiday)}${slider('other', '公表値のない道路の仮定交通量', 25, 200, p.other)}${slider('avoid', '片側規制を避ける車の割合', 0, 60, p.avoid)}${slider('cancel', '移動をやめる・時間を変える割合', 0, 50, p.cancel)}
    <ul class="tr-list"><li>通行止め区間を通る車は、規制の手前${DETOUR.lookAhead}m以内で別の道へ分かれ、規制の先で元の道に戻ると仮定。</li>
      <li>通れる道路のつながり・一方通行・距離・道路種別・車線数・容量・通常の交通量から、所要時間の短い経路を最大${DETOUR.routes}本探し、速い経路ほど多く配分。${DETOUR.slices}回に分けて割り当て、混んだ道路には後の車が流れにくくなります。</li>
      <li>公表値のない道路は種別ごとの仮定値（平日・両方向：${ROAD_DEFAULT.slice(1).map((v, i) => `${CLASS_LABEL[i + 1]} ${fmtN(v)}台`).join('、')}）。通行止め区間の大半がこれに当たります。</li>
      <li>解除後は${DETOUR.recover / 60}分かけて通常に戻ると仮定。</li><li>信号、右左折待ち、行列、実際の出発地・目的地、誘導員、地図にない細い道は考慮していません。</li><li>負荷＝交通量÷想定容量。${LOAD.warn * 100}%以上「やや高い」、${LOAD.over * 100}%以上「想定容量超」。渋滞の発生を断定するものではありません。</li></ul>`;
  for (const k of ['holiday', 'other', 'avoid', 'cancel']) { const x = $(`#p-${k}`); x.addEventListener('input', () => { $(`#o-${k}`).textContent = `${x.value}%`; }); x.addEventListener('change', () => { p[k] = Number(x.value) / 100; net.rebuild(); app.paramsChanged(); }); }

  $('#pane-simulation').innerHTML = `
    <section><h3><span class="h-idx">CMP</span>IMPACT<small id="smWhen"></small></h3><div class="tagrow">${tag('sim', '仮定に基づく迂回・負荷の推計（公式の渋滞予測ではありません）')}</div>
      <div id="smState" class="sm-state"></div><div class="kpis" id="smKpi"></div><div id="smWarn"></div></section>
    <section id="smPatterns"></section>
    <section><h3><span class="h-idx">TOP</span>BIGGEST INCREASE<small>クリックで移動</small></h3><div class="mini" id="smRankSeg"><button data-k="road">道路</button><button data-k="junction">交差点</button><button data-k="down">減る道路</button></div><table class="tbl" id="smRank"></table></section>
    <section><h3><span class="h-idx">RTE</span>DETOURS<small>主な迂回と代替経路</small></h3><table class="tbl" id="smMoves"></table></section>
    <section><h3><span class="h-idx">CHK</span>VALIDATION<small>AIカメラとの比較</small></h3><div id="smCheck"></div></section>`;
  $('#smRankSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { rank = b.dataset.k; app.refresh(true); } });
  $('#smRank').addEventListener('click', (e) => { const r = hit(e, '[data-id]'); if (r) app.select({ kind: r.dataset.kind, id: Number(r.dataset.id) }, true); });
  $('#smMoves').addEventListener('click', (e) => { const r = hit(e, '[data-i]'); if (r) app.select({ kind: 'move', move: moves[r.dataset.i] }, true); });

  $('#smCheck').addEventListener('click', (e) => { if (hit(e, '#smSample')) return void app.useCounts('sample'); const r = hit(e, 'tr.go'); if (r) app.select({ kind: 'spot', id: r.dataset.id }, true); });

  $('#smPatterns').addEventListener('click', (e) => { const b = hit(e, '[data-full]'); if (b) return void sim.setFull(b.dataset.full === '1'); const r = hit(e, '[data-id]'); if (r) app.select({ kind: 'road', id: Number(r.dataset.id) }, true); });

  // ---------- scenario options: release time, himekaido, custom editor ----------
  $('#smOptions').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const a = b.dataset.act;
    if (a === 'release') bus.emit('regulation:releaseMode', b.dataset.m); else if (a === 'full') sim.setFull(b.dataset.m === '1'); else if (a === 'copy') sim.copyOfficial(); else if (a === 'clear') sim.clear(); else if (a === 'del') sim.removeRow(b.dataset.id); else if (a === 'go') app.flyEdge(net.edges[b.dataset.id]);
  });
  $('#smOptions').addEventListener('change', (e) => { const row = e.target.closest('[data-row]'); if (!row) return; const f = e.target.dataset.f; if (f === 'type') sim.setRow(row.dataset.row, { type: e.target.value }); else if (e.target.value) { const cur = sim.rows.find((r) => r.id === row.dataset.row); const v = { start: cur.start, end: cur.end, [f]: sec(e.target.value) }; if (v.end <= v.start) { app.toast('終了時刻は開始時刻より後にしてください'); renderOptions(app); } else sim.setRow(row.dataset.row, v); } });
}

export function renderOptions(app) {
  const { sim, net } = app; const id = sim.scenario; document.querySelectorAll('#smScenarios button').forEach((b) => b.classList.toggle('on', b.dataset.s === id));
  const est = app.regulation.releaseMode === 'estimated'; const rules = sim.rules(); const seg = (act, list, on) => `<div class="mini">${list.map(([m, l]) => `<button data-act="${act}" data-m="${m}" class="${m === on ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  let h = `<p class="note">${SCENARIOS[id].desc}</p>`;
  if (sim.hasChoice) h += `<div class="ttl"><span>姫街道 市役所前の規制</span></div>${seg('full', [['0', '片側1車線（2025年）'], ['1', '全面通行止め（仮想）']], sim.himeFull ? '1' : '0')}${sim.himeFull ? '<p class="note warn-note">体育館前〜市役所前〜中央通5丁目を、両方向とも通行止めにした仮想の試算です。公式の規制ではありません。時刻は片側規制と同じと仮定し、交差点での南北の横断はできるものとして計算しています。</p>' : ''}`;
  if (id === 'event2025' || id === 'himekaido') {
    const ends = rules.map((r) => r.end); const span = (a, b) => (hm(a) === hm(b) ? hm(a) : `${hm(a)}〜${hm(b)}`);
    h += `<div class="ttl"><span>解除時刻の扱い</span></div>${seg('release', [['official', '公式の予定時刻'], ['estimated', '最終ランナーから推定']], est ? 'estimated' : 'official')}
      <dl class="meta2"><dt>規制開始</dt><dd>${span(Math.min(...rules.map((r) => r.start)), Math.max(...rules.map((r) => r.start)))}（公式の予定）</dd><dt>公式の解除予定</dt><dd>${span(Math.min(...rules.map((r) => r.officialEnd)), Math.max(...rules.map((r) => r.officialEnd)))}</dd><dt>この試算での解除</dt><dd>${span(Math.min(...ends), Math.max(...ends))}${est ? ' <b>（推定）</b>' : ''}</dd></dl><p class="note warn-note">実際の規制解除は、警察・大会運営者の判断によります。この試算の解除時刻は、実際の解除時刻ではありません。</p>`;
  }
  if (id === 'custom') {
    h += `<div class="edit-tip">${sim.rows.length ? '地図の道路をクリックすると追加、もう一度クリックすると解除します。' : '<b>地図の道路をクリックしてください。</b>選んだ区間が赤い破線になり、すぐに迂回を計算します。複数の区間を選べます。'}</div>
      <div class="cr-list">${sim.rows.map((r) => `<div class="cr" data-row="${r.id}"><div class="cr-h"><button data-act="go" data-id="${r.edges[0]}" title="地図で見る">${esc(r.label)}<small>${esc(r.where)}</small></button><button data-act="del" data-id="${r.id}" class="x" title="この規制を削除">×</button></div>
        <div class="cr-f"><select data-f="type" aria-label="規制の種類">${[...(r.type === 'asis' || r.asis ? [['asis', '公式図どおり']] : []), ['closed', '全面通行止め'], ['lane', '片側車線規制'], ...(net.edges[r.edges[0]].one && r.edges.length < 2 ? [] : [['dir0', `${r.dirs[0]}行きのみ通行止め`], ['dir1', `${r.dirs[1]}行きのみ通行止め`]])].map(([v, l]) => `<option value="${v}" ${v === r.type ? 'selected' : ''}>${l}</option>`).join('')}</select><input type="time" data-f="start" value="${hm(r.start)}" aria-label="規制開始"><i>〜</i><input type="time" data-f="end" value="${hm(Math.min(r.end, 86340))}" aria-label="規制終了"></div></div>`).join('')}</div>
      <div class="tr-btns"><button data-act="copy">2025年の規制を取り込む</button><button data-act="clear" ${sim.rows.length ? '' : 'disabled'}>すべて消す</button></div><p class="note">時刻は、この試算のための仮の設定です。</p>`;
  }
  $('#smOptions').innerHTML = h;
}

let moves = [];
export function updateSimulation(app, t) {
  const { net, sim, state } = app; const { day } = state; const r = sim.at(t, day); const rules = sim.rules(); const active = rules.filter((x) => t >= x.start && t < x.end); const on = r.moves.length > 0;
  $('#smWhen').textContent = `${day === 'weekday' ? '平日' : '休日（推定）'} ${hm(t)}`;
  const next = rules.filter((x) => x.start > t).sort((a, b) => a.start - b.start)[0];
  $('#smState').innerHTML = !rules.length ? (sim.scenario === 'custom' ? '<i class="pre"></i>規制する道路が選ばれていません' : '<i class="ok"></i>規制なし：通常時の交通量を表示しています') : active.length ? `<i class="on"></i><b>規制中</b>　通行止め ${active.filter((x) => x.closed.size).length}区間・片側規制 ${active.filter((x) => x.lane.size).length}区間` : r.fading ? `<i class="pre"></i><b>解除後</b>　通常に戻る途中（あと約${Math.round((r.fading.left * DETOUR.recover) / 60)}分と仮定）` : next ? `<i class="pre"></i><b>規制前</b>　${hm(next.start)}に開始` : '<i class="ok"></i><b>解除済み</b>　通常時と同じ交通量';
  const st = net.edges.map((e) => ({ e, ...edgeState(r, e) })); const len = (f) => st.filter(f).reduce((s, x) => s + x.e.len, 0) / 1000; const newOver = st.filter((x) => isOver(x.r1) && !isOver(x.r0) && !x.closed);
  $('#smKpi').innerHTML = `<div><span>影響する交通</span><b>${fmtN(r.total)}<em>台/h</em></b><small>規制区間の通常交通（延べ）</small></div><div><span>迂回する交通</span><b>${fmtN(r.moved)}<em>台/h</em></b><small>${on && r.moved ? `平均 ${deltaText(r.dKm, r.dSec)}` : '—'}</small></div><div><span>容量超の道路</span><b>${len((x) => isOver(x.r0)).toFixed(1)}→${len((x) => isOver(x.r1)).toFixed(1)}<em>km</em></b><small>新たに ${newOver.length}区間</small></div>`;
  const warn = []; if (r.stuck > 1) warn.push(`<b>迂回路が見つからない交通 約${fmtN(r.stuck)}台/h</b><br>規制区域の中の出入り（住民・事業所など）で、つながる別の道がありません。許可車両の通行など別の対応が必要です。多くは交通量の公表がない道路の仮定値によるものです。`);
  if (newOver.length) warn.push(`<b>想定容量を超える道路</b><br>${[...new Map(newOver.sort((a, b) => a.r1 - b.r1).map((x) => [net.roadName(x.e), x.r1])).entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, v]) => `${esc(n)} ${Math.round(v * 100)}%`).join('、')}<br>これ以上の迂回は受けきれない可能性があります。`);
  $('#smWarn').innerHTML = warn.map((w) => `<div class="warn-note">${w}</div>`).join('');
  renderPatterns(app, t);

  document.querySelectorAll('#smRankSeg button').forEach((b) => b.classList.toggle('on', b.dataset.k === rank));
  const rows = rank === 'junction' ? net.junctions.map((j) => ({ kind: 'junction', id: j.id, name: j.name, sub: '流入計', pos: j.pos, ...junctionState(r, j) })) : st.filter((x) => !x.closed && !x.partly && !x.lane).map((x) => ({ kind: 'road', id: x.e.id, name: net.roadName(x.e), sub: net.ends(x.e), pos: x.e.mid, ...x }));
  const s = rank === 'down' ? -1 : 1; const top = []; for (const x of rows.filter((q) => s * q.add >= 20).sort((a, b) => s * (b.add - a.add))) { if (top.some((q) => q.name === x.name && (rank !== 'junction') && metres(q.pos, x.pos) < 900)) continue; top.push(x); if (top.length === 8) break; }
  $('#smRank').innerHTML = `<tr><th>${rank === 'junction' ? '交差点' : '道路'}</th><th>通常→規制後</th><th>変化</th><th>負荷</th></tr>${top.map((x) => `<tr class="go" data-kind="${x.kind}" data-id="${x.id}"><td>${esc(x.name)}<br><small>${esc(x.sub)}</small></td><td>${fmtN(x.base)}→${fmtN(x.after)}</td><td class="${x.add > 0 ? 'up' : 'dn'}">${signed(x.add)}<br>${signedPct(x)}</td><td>${Math.round(x.r0 * 100)}→<br>${loadMark(x.r1)}</td></tr>`).join('') || '<tr><td colspan="4">この時刻に20台/h以上変わるところはありません</td></tr>'}`;

  moves = [...r.moves].sort((a, b) => b.n - a.n).slice(0, 8);
  $('#smMoves').innerHTML = moves.length ? `<tr><th>通常の経路</th><th>台/h</th><th>代替経路・変化（平均）</th></tr>${moves.map((m, i) => { const n = m.routes.reduce((q, x) => q + x.n, 0); const a = (k) => m.routes.reduce((q, x) => q + x.n * (x[k] - m[k]), 0) / (n || 1); return `<tr class="go" data-i="${i}"><td>${esc(net.nodeName(m.from))} → ${esc(net.nodeName(m.to))}</td><td>${fmtN(m.n)}</td><td>${m.stuck ? '<span class="st-on">経路なし</span>' : `${m.routes.length}経路<br>${deltaText(a('km'), a('sec'))}`}</td></tr>`; }).join('')}` : '<tr><td>この時刻に迂回は発生していません</td></tr>';
  renderCheck(app, t, r);
}

/** Himekaido in front of the city hall: one lane and fully closed, side by side. */
function renderPatterns(app, t) {
  const { net, sim, state } = app; const box = $('#smPatterns'); box.hidden = !sim.hasChoice; if (box.hidden) return;
  const r = sim.patterns.map((m) => m.at(t, state.day)); const key = `${r[0].slot}|${state.day}|${net.version}|${sim.patterns.map((m) => m.sig).join()}|${sim.himeFull}`; if (key === box.dataset.key) return; box.dataset.key = key;
  const km = (x) => net.edges.reduce((s, e) => { const q = edgeState(x, e); return s + (!q.closed && isOver(q.r1) ? e.len : 0); }, 0) / 1000;
  const on = (i) => (Number(sim.himeFull) === i ? 'on' : ''); const line = (label, v) => `<tr><td>${label}</td><td class="${on(0)}">${v[0]}</td><td class="${on(1)}">${v[1]}</td></tr>`;
  const roads = net.edges.map((e) => { const [a, b] = r.map((x) => edgeState(x, e)); return { e, a, b, d: b.after - a.after }; }).filter((x) => !x.a.closed && !x.b.closed && x.d >= 20).sort((x, y) => y.d - x.d); const top = [];
  for (const x of roads) { if (top.length < 6 && !top.some((q) => net.roadName(q.e) === net.roadName(x.e) || metres(q.e.mid, x.e.mid) < 150)) top.push(x); }
  box.innerHTML = `<h3><span class="h-idx">2PT</span>姫街道 市役所前の比較<small>${hm(r[0].slot)}〜${hm(r[0].slot + DETOUR.step)}の試算</small></h3>
    <table class="tbl pat"><tr><th></th>${['片側1車線<br>（2025年）', '全面通行止め<br>（仮想）'].map((l, i) => `<th><button data-full="${i}" class="${on(i)}" title="この条件を地図に表示">${l}</button></th>`).join('')}</tr>
    ${line('市役所前を通る車 <small>台/h</small>', r.map((x) => { const q = edgeState(x, net.edges[app.spotById('TRF-01').edge]); return q.closed ? '通行止め' : fmtN(q.after); }))}${line('迂回する交通 <small>台/h</small>', r.map((x) => fmtN(x.moved)))}${line('迂回路なし <small>台/h</small>', r.map((x) => fmtN(x.stuck)))}${line('容量超の道路 <small>km</small>', r.map((x) => km(x).toFixed(1)))}</table>
    ${top.length ? `<div class="ttl"><span>全面通行止めで、さらに増える道路</span></div><table class="tbl pat"><tr><th>道路（台/h）</th><th>片側</th><th>全面</th><th>負荷</th></tr>${top.map((x) => `<tr class="go" data-id="${x.e.id}"><td>${esc(net.roadName(x.e))}<br><small>${esc(net.ends(x.e))}</small></td><td class="${on(0)}">${fmtN(x.a.after)}</td><td class="${on(1)}">${fmtN(x.b.after)}</td><td>${loadMark(x.b.r1)}</td></tr>`).join('')}</table>` : '<p class="note">この時刻は、2つの条件の差がほとんどありません。</p>'}`;
}

/** Normal measured / simulated / measured on the event day, side by side. */
function renderCheck(app, t, r) {
  const { net, spots, counts, state } = app; const h = Math.floor(t / 3600);
  const at = (d, type) => { const v = d && d.e.arcs.map((a) => countSeries(d, type, a.dir)[h]); return !v || v.some((x) => x == null) ? null : v.reduce((a, b) => a + b, 0); };
  const list = spots.filter((s) => s.role !== 'wide').map((s) => { const e = net.edges[s.edge]; const d = counts?.devices.find((x) => x.id === s.id); const x = edgeState(r, e); return { s, x, n: at(d, state.day), ev: at(d, 'event') }; }).sort((a, b) => (b.ev != null) - (a.ev != null) || Math.abs(b.x.add) - Math.abs(a.x.add));
  const num = (v) => (v == null ? '—' : fmtN(v)); const has = list.filter((x) => x.ev != null); const err = has.length ? (has.reduce((q, x) => q + Math.abs(x.x.after - x.ev), 0) / has.reduce((q, x) => q + x.ev, 0)) * 100 : null;
  $('#smCheck').innerHTML = `${counts ? `<div class="tagrow">${tag(counts.kind)}${counts.kind === 'sample' ? '<span class="note">形式確認用で、精度の評価には使えません</span>' : ''}</div>` : '<p class="note">今後、AIカメラで通常日と大会当日を計測すると、この表で試算と比べて検証できます。<button class="link" id="smSample">サンプルデータで表示を確認</button></p>'}
    <table class="tbl"><tr><th>計測候補地点</th><th>通常<br>計測</th><th>規制後<br>試算</th><th>当日<br>計測</th></tr>${list.slice(0, 10).map((x) => `<tr class="go" data-id="${x.s.id}"><td>${esc(x.s.name)}<br><small>${app.roles[x.s.role]}</small></td><td>${num(x.n)}</td><td>${x.x.closed ? '通行止め' : fmtN(x.x.after)}</td><td>${num(x.ev)}</td></tr>`).join('')}</table>${counts?.kind === 'sample' ? '<p class="note">「通常計測」「当日計測」は見本の値です（実測ではありません）。実測データを読み込むと、ここに試算との差を表示します。</p>' : err != null ? `<p class="note">試算と当日計測の差（${h}時台・${has.length}地点の絶対誤差の合計÷計測値）：<b>${err.toFixed(0)}%</b></p>` : ''}`;
  }
