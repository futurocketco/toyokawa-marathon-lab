// DOM wiring for the side panels, top bar and status bar.
import { CONFIG } from '../config.js';

const $ = (sel) => document.querySelector(sel);

export function renderCourseList(courses, bus) {
  const box = $('#courseList');
  box.innerHTML = '';
  for (const c of courses) {
    const p = c.props;
    const card = document.createElement('div');
    card.className = 'course-card';
    card.style.setProperty('--c', p.color);
    card.innerHTML = `
      <div class="nm"><button class="eye" title="表示/非表示">●</button>${p.name}</div>
      <div class="dist">${p.nominal_km}<small>km</small></div>
      <div class="meta">START <b>${p.start}</b> · 制限 <b>${p.limit_min}分</b> · 定員 <b>${p.capacity.toLocaleString()}</b></div>
      <div class="div">${p.divisions}<br>再現ルート長 約${(p.routed_length_m / 1000).toFixed(2)} km（OSM道路中心線ベース）</div>`;
    card.dataset.id = p.id;
    card.querySelector('.eye').addEventListener('click', (e) => {
      e.stopPropagation();
      c.visible = !c.visible;
      card.classList.toggle('off', !c.visible);
      bus.emit('course:toggle', { id: p.id, on: c.visible });
    });
    card.addEventListener('click', () => {
      const next = box.dataset.focus === p.id ? '' : p.id;
      box.dataset.focus = next;
      box.querySelectorAll('.course-card').forEach((el) => el.classList.toggle('focus', el.dataset.id === next));
      bus.emit('course:focus', next || null);
    });
    box.appendChild(card);
  }
  box.dataset.focus = '10k';
  box.querySelector('[data-id="10k"]')?.classList.add('focus');
  const p0 = courses[0]?.props;
  if (p0) {
    $('#courseProvenance').innerHTML =
      `<b>■ コースデータについて</b><br>豊川市公表の<a href="${p0.source}" target="_blank" rel="noopener">2025年大会 開催要項のコース図</a>と` +
      `<a href="${p0.source_regulation}" target="_blank" rel="noopener">交通規制図</a>をもとに、` +
      `経路・交差点をOpenStreetMapの道路中心線上に再現しました。測量に基づく公式な線形データではありません。位置は概略で、競技場内のトラック部分は模式図です。km地点と関門時刻は公式図の値を、再現ルート上の推定位置に置いています。`;
  }
}

export function renderLayerList(items, onToggle) {
  const box = $('#layerList');
  box.innerHTML = '';
  const inputs = {};
  for (const it of items) {
    const row = document.createElement('label');
    row.className = 'toggle';
    row.innerHTML = `<span>${it.label}</span><input type="checkbox" ${it.on ? 'checked' : ''}><span class="sw"></span>`;
    inputs[it.id] = row.querySelector('input');
    inputs[it.id].addEventListener('change', (e) => onToggle(it.id, e.target.checked));
    box.appendChild(row);
  }
  return { set: (id, on) => { if (inputs[id]) inputs[id].checked = on; } };
}

export function renderBasemapSelect(current, onChange) {
  const sel = $('#basemapSelect');
  sel.innerHTML = CONFIG.basemaps.map((b) => `<option value="${b.id}" ${b.id === current ? 'selected' : ''}>${b.label}</option>`).join('');
  sel.addEventListener('change', () => onChange(sel.value));
}

export function renderPlanned(planned) {
  $('#plannedList').innerHTML = planned
    .map((l) => `<li><span class="tag">P2</span><div>${l.label}<small>${l.desc}</small></div></li>`)
    .join('');
}

export function renderViewButtons(onView) {
  const box = $('#viewButtons');
  box.innerHTML = '';
  for (const [key, v] of Object.entries(CONFIG.views)) {
    const b = document.createElement('button');
    b.textContent = v.label;
    b.addEventListener('click', () => onView(key));
    box.appendChild(b);
  }
}

export function bindMode(onMode) {
  const seg = $('#modeSeg');
  seg.querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', () => {
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      onMode(b.dataset.mode);
    }),
  );
}

export function showSelection(html) {
  const card = $('#selectionCard');
  if (!html) { card.hidden = true; return; }
  $('#selectionBody').innerHTML = html;
  card.hidden = false;
}

export function setStatus(id, text, cls) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  if (cls !== undefined) el.className = cls;
}

