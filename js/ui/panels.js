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
  for (const it of items) {
    const row = document.createElement('label');
    row.className = 'toggle';
    row.innerHTML = `<span>${it.label}</span><input type="checkbox" ${it.on ? 'checked' : ''}><span class="sw"></span>`;
    row.querySelector('input').addEventListener('change', (e) => onToggle(it.id, e.target.checked));
    box.appendChild(row);
  }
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

export function renderRegulation(layer, styles, bus) {
  const st = layer.stats();
  const meta = layer.meta;
  const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  $('#regBody').innerHTML = `
    <div class="legend">
      ${Object.entries(styles).map(([, s]) => `<div><i style="--c:${s.css}"></i>${s.label}</div>`).join('')}
    </div>
    <div class="kpi-grid">
      <div class="kpi"><span>通行止め 延長（概算）</span><b>${st.closedKm.toFixed(1)}<em>km</em></b></div>
      <div class="kpi"><span>片側規制 延長（概算）</span><b>${st.oneLaneKm.toFixed(1)}<em>km</em></b></div>
    </div>
    <div class="timebar">
      <div class="timebar-head"><span>規制タイムライン</span><b id="regClock">ALL</b></div>
      <input type="range" id="regTime" min="570" max="750" step="5" value="570">
      <div class="timebar-scale"><span>09:30</span><span>10:00</span><span>11:00</span><span>12:00</span><span>12:30</span></div>
      <label class="toggle"><span>時刻で絞り込む</span><input type="checkbox" id="regFilter"><span class="sw"></span></label>
      <div class="reg-active" id="regActive"></div>
    </div>
    <p class="note">豊川市「<a href="${meta.source_page}" target="_blank" rel="noopener">交通規制のお知らせ</a>」の<a href="${meta.source}" target="_blank" rel="noopener">交通規制図</a>（模式図）の赤線区間を、道路中心線上に置いた概略です。最終ランナーの通過後、順次規制が解除されます（区間ごとの解除時刻は公表されていません）。</p>`;
  const range = $('#regTime');
  const filter = $('#regFilter');
  const update = () => {
    const m = Number(range.value);
    const on = filter.checked;
    $('#regClock').textContent = on ? fmt(m) : 'ALL';
    const act = layer.activeAt(m);
    $('#regActive').textContent = on
      ? (act.length ? `${fmt(m)} 時点: 規制中 ${act.length} 区間${act.some((a) => a.props.type === 'one-lane') ? '（姫街道 片側規制を含む）' : ''}` : `${fmt(m)} 時点: 規制なし`)
      : '';
    bus.emit('regulation:time', on ? m : null);
  };
  range.addEventListener('input', () => { if (!filter.checked) filter.checked = true; update(); });
  filter.addEventListener('change', update);
  update();
}
