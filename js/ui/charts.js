// Small SVG line chart (no library) with crosshair and tooltip. Adapted from Higashikurume Urban Lab.
// Series: [{ label, color, values, dash }]; a null value is a gap.
export const fmtN = (n) => Math.round(n).toLocaleString('ja-JP');
export const hm = (t) => `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function ticks(max) {
  const raw = Math.max(max, 1) / 3.2; const p = 10 ** Math.floor(Math.log10(raw)); const step = Math.max(1, [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw));
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => i * step);
}

/** Bins are equal slices of [from, to] (s of day). Redrawing keeps the hover position. */
export function lineChart(el, opt) {
  const { series, unit = '', t = null, from = 0, to = 86400, every = 6, width: W = 318, height: H = 128 } = opt;
  const L = 34; const R = 6; const T = 8; const B = 17; const n = series[0].values.length; const bin = (to - from) / n;
  const tk = ticks(Math.max(...series.flatMap((s) => s.values.map((v) => v ?? 0)))); const top = tk[tk.length - 1];
  const xt = (s) => L + ((s - from) / (to - from)) * (W - L - R); const x = (i) => xt(from + (i + 0.5) * bin); const y = (v) => T + (1 - v / top) * (H - T - B);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map((q) => q.label).join('・'))}の時間帯別グラフ">`;
  for (const v of tk) s += `<line class="${v ? 'grid' : 'base'}" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 5}" y="${y(v) + 3}" text-anchor="end">${fmtN(v)}</text>`;
  for (let h = from / 3600; h <= to / 3600; h += every) s += `<text x="${xt(h * 3600)}" y="${H - 3}" text-anchor="${h === to / 3600 ? 'end' : h === from / 3600 ? 'start' : 'middle'}">${h}時</text>`;
  for (const q of series) {
    let d = ''; let pen = false;
    q.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; });
    s += `<path d="${d}" fill="none" stroke="${q.color}" stroke-width="2" stroke-linejoin="round"${q.dash ? ` stroke-dasharray="${q.dash}"` : ''}/>`;
    q.values.forEach((v, i) => { if (v != null && q.values[i - 1] == null && q.values[i + 1] == null) s += `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${q.color}"/>`; });
  }
  if (t != null && t >= from && t <= to) s += `<line class="now" x1="${xt(t)}" x2="${xt(t)}" y1="${T}" y2="${H - B}"/>`;
  const i = el._hover; const on = i != null && i < n;
  if (on) { s += `<line class="cur" x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${H - B}"/>`; for (const q of series) if (q.values[i] != null) s += `<circle cx="${x(i)}" cy="${y(q.values[i])}" r="4" fill="${q.color}" stroke="#0a1220" stroke-width="2"/>`; }
  s += '</svg>';
  if (on) s += `<div class="tip" style="${i < n / 2 ? `left:${((x(i) + 8) / W) * 100}%` : `right:${((W - x(i) + 8) / W) * 100}%`}"><b>${hm(from + i * bin)}〜${hm(from + (i + 1) * bin)}</b>${series.map((q) => `<br><i class="ck" style="--c:${q.color}"></i>${esc(q.label)} ${q.values[i] == null ? '—' : fmtN(q.values[i]) + unit}`).join('')}</div>`;
  el.classList.add('chart'); el.innerHTML = s; el._opt = opt;
  el.onpointermove = (e) => { const r = el.getBoundingClientRect(); const k = Math.floor((((e.clientX - r.left) / r.width) * W - L) / ((W - L - R) / n)); const v = k >= 0 && k < n ? k : null; if (v !== el._hover) { el._hover = v; lineChart(el, el._opt); } };
  el.onpointerleave = () => { el._hover = null; lineChart(el, el._opt); };
}
export const keys = (series) => `<div class="ckeys">${series.map((s) => `<span><i class="ck" style="--c:${s.color}"></i>${esc(s.label)}</span>`).join('')}</div>`;
export const seqColor = (v) => `rgba(57,135,229,${(0.07 + 0.93 * Math.min(1, v)).toFixed(3)})`;
/** The element matching `sel` under a click. Live tables are redrawn several times a second: when that happens
 *  between press and release, the click lands on the container, so look at the pointer position instead. */
export const hit = (e, sel) => e.target.closest(sel) || document.elementFromPoint(e.clientX, e.clientY)?.closest(sel);
