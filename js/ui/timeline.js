// Bottom bar: clock, play / pause / reset, jump, speed. Every tab has its own range, marks and speeds.
import { hm } from './charts.js';
const $ = (s) => document.querySelector(s);
const hms = (t) => `${hm(t)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function initTimeline(clock, bus, { onDay }) {
  let cfg = null; let dragging = false; const range = $('#tlRange'); const play = $('#tlPlay');
  const pct = (t) => ((t - cfg.from) / (cfg.to - cfg.from)) * 100;
  const sync = () => {
    play.textContent = clock.playing ? '❚❚' : '▶'; play.classList.toggle('on', clock.playing);
    document.querySelectorAll('#tlSpeed button').forEach((b) => b.classList.toggle('on', Number(b.dataset.x) === clock.speed));
  };
  play.addEventListener('click', () => clock.play());
  $('#tlReset').addEventListener('click', () => { clock.play(false); clock.set(cfg.from); });
  $('#tlSpeed').addEventListener('click', (e) => { if (e.target.dataset.x) clock.setSpeed(Number(e.target.dataset.x)); });
  range.addEventListener('input', () => { dragging = true; clock.set(Number(range.value)); }); range.addEventListener('change', () => { dragging = false; });
  const jump = () => { const v = $('#tlJump').value; if (v) { const [h, m] = v.split(':').map(Number); clock.set(h * 3600 + m * 60); } };
  $('#tlJumpBtn').addEventListener('click', jump); $('#tlJump').addEventListener('keydown', (e) => { if (e.key === 'Enter') jump(); });
  $('#daySeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) onDay(b.dataset.day); });
  bus.on('clock:frame', (t) => { if (!cfg) return; const s = cfg.seconds ? hms(t) : hm(t); const el = $('#tlTime'); if (el.textContent !== s) el.textContent = s; if (!dragging) range.value = t; $('#tlProgress').style.width = `${Math.max(0, Math.min(100, pct(t)))}%`; });
  bus.on('clock:state', sync);

  return {
    /** { from, to, every (h), title, marks: [[sec, label, class, title]], speeds, seconds, day } */
    set(next) {
      cfg = next; const { from, to, every } = cfg; range.min = from; range.max = to; range.step = cfg.seconds ? 1 : 60;
      $('#tlTitle').textContent = cfg.title; $('#tlReset').title = `リセット（${hm(from)}）`; $('#tlScale').innerHTML = Array.from({ length: Math.round((to - from) / 3600 / every) + 1 }, (_, i) => from + i * every * 3600).map((t) => `<span style="left:${pct(t)}%">${hm(t)}</span>`).join('');
      $('#tlMarks').innerHTML = (cfg.marks || []).filter(([t]) => t >= from && t <= to).map(([t, l, c, tip]) => `<span class="mk ${c}" style="left:${pct(t)}%" title="${tip || ''}"><i></i><b>${l}</b></span>`).join('');
      $('#tlSpeed').innerHTML = cfg.speeds.map((x) => `<button data-x="${x}" title="${x === 1 ? '実時間' : `実時間の${x}倍`}">${x}×</button>`).join('');
      $('#tlJump').min = hm(from); $('#tlJump').max = hm(Math.min(to, 86340)); $('#daySeg').hidden = !cfg.day; sync();
    },
    setDay(d) { document.querySelectorAll('#daySeg button').forEach((b) => b.classList.toggle('on', b.dataset.day === d)); },
    /** Small day profile behind the rail. */
    profile(values) { if (!values) { $('#tlSpark').innerHTML = ''; return; } const m = Math.max(1, ...values); const n = values.length; $('#tlSpark').innerHTML = `<path d="M0 24L${values.map((v, i) => `${((i + 0.5) / n) * 1000} ${(24 - (v / m) * 21).toFixed(1)}`).join('L')}L1000 24Z"/>`; },
  };
}
