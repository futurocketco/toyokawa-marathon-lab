// Bottom bar: clock, play / pause / reset, jump, speed, weekday / holiday and a small day profile.
import { hm } from './charts.js';
const $ = (s) => document.querySelector(s);
export const SPEEDS = [1, 60, 300, 900, 1800];

export function initTimeline(clock, bus, { day, onDay }) {
  $('#tlScale').innerHTML = Array.from({ length: 9 }, (_, i) => `<span style="left:${(i / 8) * 100}%">${i * 3}:00</span>`).join('');
  $('#tlSpeed').innerHTML = SPEEDS.map((x) => `<button data-x="${x}" title="${x === 1 ? '実時間' : `実時間の${x}倍（1日を約${x >= 1440 ? `${Math.round(86400 / x)}秒` : `${(1440 / x).toFixed(x > 300 ? 1 : 0)}分`}で再生）`}">${x}×</button>`).join('');
  const play = $('#tlPlay'); const range = $('#tlRange');
  const sync = () => { play.textContent = clock.playing ? '❚❚' : '▶'; play.classList.toggle('on', clock.playing); document.querySelectorAll('#tlSpeed button').forEach((b) => b.classList.toggle('on', Number(b.dataset.x) === clock.speed)); };
  play.addEventListener('click', () => clock.play());
  $('#tlReset').addEventListener('click', () => { clock.play(false); clock.set(0); });
  document.querySelectorAll('#tlSpeed button').forEach((b) => b.addEventListener('click', () => clock.setSpeed(Number(b.dataset.x))));
  range.addEventListener('input', () => clock.set(Number(range.value)));
  const jump = () => { const v = $('#tlJump').value; if (v) { const [h, m] = v.split(':').map(Number); clock.set(h * 3600 + m * 60); } };
  $('#tlJumpBtn').addEventListener('click', jump); $('#tlJump').addEventListener('keydown', (e) => { if (e.key === 'Enter') jump(); });
  const setDay = (d) => document.querySelectorAll('#daySeg button').forEach((b) => b.classList.toggle('on', b.dataset.day === d));
  document.querySelectorAll('#daySeg button').forEach((b) => b.addEventListener('click', () => onDay(b.dataset.day)));
  setDay(day);
  bus.on('clock:frame', (t) => { const s = hm(t); if ($('#tlTime').textContent !== s) $('#tlTime').textContent = s; range.value = t; $('#tlProgress').style.width = `${(t / 86400) * 100}%`; });
  bus.on('clock:state', sync); sync();
  return { setDay, profile(values) { const m = Math.max(...values); const n = values.length; $('#tlSpark').innerHTML = `<path d="M0 24L${values.map((v, i) => `${((i + 0.5) / n) * 1000} ${(24 - (v / m) * 21).toFixed(1)}`).join('L')}L1000 24Z"/>`; } };
}
