// TRAFFIC tab: kinds of data, import / export of AI-camera counts, and the places where data is missing.
import { tag } from '../config.js';
import { fmtN, esc } from './charts.js';
import { coverage, WEIGHTS } from '../data/candidates.js';
import { parseCounts, loadCounts, exportCsv } from '../data/counts.js';
import { reasons } from './road-ui.js';
const $ = (s) => document.querySelector(s);

export function initDataPanel(app) {
  const { net, spots } = app;
  $('#pane-data').innerHTML = `<section><h3><span class="h-idx">DAT</span>DATA STATUS<small>データ区分</small></h3>
    <ul class="kinds"><li>${tag('observed')}令和3年度 道路交通センサスの観測値（平日・7〜19時の時間値）</li><li>${tag('estimated')}同調査の非観測区間など。国が公表した推定値（平日）</li><li>${tag('holiday', '仮定に基づく推定値')}休日の値、公表値のない道路の値</li><li>${tag('sensor')}将来連携。<b id="sensorState">現在は未接続</b></li><li>${tag('sample')}形式確認用のデータ</li><li>${tag('sim')}車両の動き、規制後の交通量</li></ul>
    <p class="note">AIカメラ${spots.length}台は提案用の<b>仮想デバイス</b>です（実機は未設置）。地図の車両は、交通量に応じて台数と密度を決めた表現で、実在の車両ではありません。</p>
    <div class="import"><button id="btnImport">CSV / JSON を読み込む</button><button id="btnSample">サンプル</button><button id="btnExport">CSV 書き出し</button><input type="file" id="fileInput" accept=".csv,.json,text/csv,application/json" hidden><div id="importState" class="note">AIカメラの計測値を読み込むと、その道路の通常交通量を置き換えます。大会当日の計測値は、SIMULATIONの試算との比較に使います。ファイルはこのブラウザの中だけで処理します。</div></div></section>`;
  const help = $('#importState').innerHTML;
  const use = async (get) => {
    try {
      const c = await get(); app.setCounts(c); $('#sensorState').textContent = c.kind === 'sensor' ? `${c.devices.length}台のデータを表示中` : '現在は未接続';
      $('#importState').innerHTML = `${tag(c.kind)} ${c.devices.length}地点・${fmtN(c.used)}件を表示中。${c.kind === 'sample' ? '<b>実測ではありません。</b>' : ''}${c.skipped ? `${fmtN(c.skipped)}件は形式が合わず除外。` : ''}${c.notes.map(esc).join('、')} <button id="btnClear">解除</button>`;
      $('#btnClear').addEventListener('click', () => { app.setCounts(null); $('#sensorState').textContent = '現在は未接続'; $('#importState').innerHTML = help; });
    } catch (err) { app.toast(`読み込めませんでした: ${err.message}`, 8000); }
  };
  app.useCounts = (name) => use(() => loadCounts(name, net, spots));
  $('#btnImport').addEventListener('click', () => $('#fileInput').click()); $('#btnSample').addEventListener('click', () => app.useCounts('sample'));
  $('#fileInput').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) use(async () => parseCounts(await f.text(), net, spots)); });
  $('#btnExport').addEventListener('click', () => { const url = URL.createObjectURL(new Blob([exportCsv(net, spots, app.state.day)], { type: 'text/csv' })); app.save(url, `toyokawa-traffic-sample-${app.state.day}.csv`); setTimeout(() => URL.revokeObjectURL(url), 2000); });
}

export function renderGap(app) {
  const { net, candidates } = app; const col = { observed: '#5b6b7e', estimated: '#8fa3ba', none: '#ff8f3d', 'no-census': '#ffd84d' };
  const bar = (c, label) => { const sum = Object.values(c).reduce((a, b) => a + b, 0); return `<div class="crow"><div class="crow-h"><span>${label}</span><span>${sum.toFixed(1)}km中 実測値あり ${c.observed.toFixed(1)}km</span></div><div class="bar">${Object.entries(c).map(([k, v]) => `<i style="width:${(100 * v) / sum}%;background:${col[k]}"></i>`).join('')}</div></div>`; };
  $('#tfGap').innerHTML = `<h3><span class="h-idx">GAP</span>DATA GAPS<small>AIカメラの候補地点</small></h3>${bar(coverage(net), '分析範囲の主要道路')}${bar(coverage(net, (e) => e.reg), '大会で規制がかかる道路')}
    <div class="tr-cands">${candidates.map((c, i) => `<button data-i="${i}"><b>${i + 1}</b><span>${esc(c.name)}<small>${reasons(c).join('・')}</small></span><em>${Math.round(c.score)}</em></button>`).join('')}</div>
    <p class="note">点数＝調査の空白 ${WEIGHTS.gap * 100}点＋大会時に増える交通量 ${WEIGHTS.detour * 100}点＋規制区域の境目 ${WEIGHTS.regulation * 100}点。話し合いの目安で、設置の可否は調べていません。</p>`;
  $('#tfGap').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => app.select({ kind: 'candidate', id: Number(b.dataset.i) }, true)));
}
