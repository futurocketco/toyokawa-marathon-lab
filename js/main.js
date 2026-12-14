// Toyokawa Marathon Lab — entry point. Three independent screens share one 3D city, clock, panels and timeline:
//   MARATHON (tabs/marathon.js), TRAFFIC and SIMULATION (tabs/traffic.js).
// Each tab has its own layers, camera, basemap, time range and panels; this file only holds what they share.
import { CONFIG } from './config.js';
import { createViewer, setBasemap, flyToView, setViewImmediate, setMode } from './core/viewer.js';
import { LayerRegistry, createBus } from './core/layer-registry.js';
import { plateauBuildingsLayer } from './layers/plateau-buildings.js';
import { plannedLayers } from './layers/planned.js';
import { courseLayer } from './layers/course.js';
import { regulationLayer } from './layers/regulation.js';
import { SimClock } from './sim/clock.js';
import { toSec, hm } from './sim/runner-model.js';
import { marathonTab, marathonLayers } from './tabs/marathon.js';
import { trafficTab, trafficLayers, loadTraffic } from './tabs/traffic.js';
import { initTimeline } from './ui/timeline.js';
import * as ui from './ui/panels.js';

const Cesium = window.Cesium; const $ = (s) => document.querySelector(s); const $$ = (s) => [...document.querySelectorAll(s)];
const params = new URLSearchParams(location.search);
const bus = createBus();
const viewer = createViewer(Cesium, 'cesiumContainer');
const TABS = Object.keys(CONFIG.tabs);
const firstTab = TABS.includes(params.get('tab')) ? params.get('tab') : 'marathon';
const screenOf = (tab) => (tab === 'marathon' ? marathonTab : trafficTab);

// MARATHON and SIMULATION share the time of the event; TRAFFIC has its own.
const clock = new SimClock(bus, {});
const asked = /^\d\d?:\d\d$/.test(params.get('t') || '') ? toSec(params.get('t')) : null;
const times = { event: { time: toSec('10:25'), speed: 60, playing: !params.get('paused') }, traffic: { time: toSec('08:00'), speed: 300, playing: !params.get('paused') } };
const timeOf = (tab) => times[tab === 'traffic' ? 'traffic' : 'event'];
if (asked != null) timeOf(firstTab).time = asked;
if (Number(params.get('speed'))) timeOf(firstTab).speed = Number(params.get('speed'));

const tabState = Object.fromEntries(TABS.map((k) => [k, { on: Object.fromEntries(CONFIG.tabs[k].layers.map(([id, , , d]) => [id, d])), basemap: CONFIG.tabs[k].basemap, camera: null }]));
if (CONFIG.basemaps.some((b) => b.id === params.get('basemap'))) tabState[firstTab].basemap = params.get('basemap');
const state = { tab: '' };
const app = { Cesium, viewer, bus, clock, state, selection: null };
window.tml = app; // debug handle

setBasemap(Cesium, viewer, tabState[firstTab].basemap);
setViewImmediate(Cesium, viewer, params.get('view') in CONFIG.views ? params.get('view') : CONFIG.tabs[firstTab].views[0]);

// Road data of TRAFFIC / SIMULATION. If it cannot be loaded, the marathon screen still works.
const traffic = loadTraffic(); traffic.catch(() => {});
const registry = new LayerRegistry({ Cesium, viewer, config: CONFIG, bus, courseLayer, regulationLayer, traffic, state, clock, sim: () => app.sim });
[plateauBuildingsLayer, ...marathonLayers, ...trafficLayers, ...plannedLayers].forEach((l) => registry.register(l));
for (const id of registry.layers.keys()) registry.visible.set(id, false); // the first tab switches on what it shows
app.registry = registry;

// ---------- helpers ----------
app.toast = (text, ms = 5000) => { const el = $('#toast'); el.textContent = text; el.hidden = false; clearTimeout(app._toast); app._toast = setTimeout(() => { el.hidden = true; }, ms); };
app.save = (href, name) => { const a = document.createElement('a'); a.href = href; a.download = name; a.click(); };
app.flyView = (key, duration) => {
  let v = CONFIG.views[key]; if (state.tab === 'traffic' && state.pane === 'analysis') v = { ...v, target: [v.target[0] + 0.008, v.target[1]], range: v.range * 1.3 }; // keep the roads beside the wide panel
  flyToView(Cesium, viewer, v, { duration });
};
const currentScreen = () => screenOf(state.tab);

// ---------- top bar ----------
ui.bindMode((mode) => { setMode(Cesium, viewer, mode); registry.notifyMode(mode); });
ui.renderBasemapSelect((id) => { tabState[state.tab].basemap = id; setBasemap(Cesium, viewer, id); });
ui.renderPlanned(plannedLayers);
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && app.ready) setTab(b.dataset.tab); });
$('#btnPresent').addEventListener('click', () => document.body.classList.toggle('present'));
window.addEventListener('keydown', (e) => {
  if (['INPUT', 'SELECT'].includes(e.target.tagName)) return;
  if (e.key === 'p' || e.key === 'P') document.body.classList.toggle('present');
  if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); clock.play(); }
});
setTimeout(() => { $('#hint').style.opacity = '0'; }, 9000);

// ---------- clock and timeline ----------
viewer.scene.preRender.addEventListener(() => clock.tick(performance.now()));
app.tl = initTimeline(clock, bus, { onDay: (d) => app.setDay(d) });
app.setTimeline = () => {
  const c = currentScreen().timeline(CONFIG.tabs[state.tab].title, state.tab); Object.assign(clock, { min: c.min, max: c.max });
  app.tl.set(c); app.tl.profile(c.profile || null); app.tl.setDay(state.day);
};
bus.on('clock:tick', (t) => { if (state.tab) currentScreen().tick(t); });

/** Redraws what follows the clock; `force` also redraws what normally updates twice a second. */
app.refresh = (force = false) => {
  if (!state.tab) return; // still loading
  if (state.tab !== 'marathon') trafficTab.update(clock.time, force);
  if (force) $('#legend').innerHTML = state.tab === 'marathon' ? '' : trafficTab.legend(tabState[state.tab].on);
};

// ---------- layers ----------
app.applyLayer = (id, on) => {
  const flags = tabState[state.tab].on; if (!(id in flags)) return;
  flags[id] = on; registry.setVisible(id, on); const box = $(`#layerList [data-l="${id}"]`); if (box) box.checked = on;
  currentScreen().onLayer(id, on); app.refresh(true);
};

// ---------- selection ----------
app.renderSelection = () => {
  const sel = app.selection; marathonTab.marked(sel); trafficTab.marked(sel);
  ui.showSelection(sel ? currentScreen().render(sel) ?? sel.html : null);
  if (sel) { if (state.tab === 'marathon') { if (sel.kind === 'camera') marathonTab.tick(clock.time); } else trafficTab.live(); }
};
app.select = (sel, go = false) => {
  app.selection = sel; document.body.classList.toggle('picked', !!sel); app.renderSelection(); app.refresh(true); if (!sel) return;
  $('#rightPanel').scrollTo({ top: 0, behavior: 'smooth' }); if (go) trafficTab.fly(sel);
};
$('#selClose').addEventListener('click', () => app.select(null));

// ---------- tabs ----------
function setTab(tab, first = false) {
  if (tab === state.tab) return;
  if (tab !== 'marathon' && !app.net) { app.toast('交通データを読み込めませんでした。再読み込みしてください。'); return; }
  if (!first) {
    const old = state.tab; Object.assign(timeOf(old), { time: clock.time, speed: clock.speed, playing: clock.playing });
    const c = viewer.camera; tabState[old].camera = { destination: c.positionWC.clone(), orientation: { direction: c.directionWC.clone(), up: c.upWC.clone() } };
    app.select(null); if (old !== 'marathon') trafficTab.leave();
  }
  const def = CONFIG.tabs[tab]; const ts = tabState[tab];
  state.tab = tab; document.body.dataset.tab = tab;
  $$('#tabs button').forEach((b) => { b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-selected', b.dataset.tab === tab); });
  if (tab !== 'marathon') trafficTab.enter(tab);
  $('#layerIdx').textContent = tab === 'traffic' ? '01' : '02';
  ui.renderLayerList(def.layers.map(([id, label, sub]) => ({ id, label, sub })), ts.on, app.applyLayer);
  for (const id of registry.layers.keys()) if (!(id in ts.on)) registry.setVisible(id, false);
  for (const [id, on] of Object.entries(ts.on)) { registry.setVisible(id, on); currentScreen().onLayer(id, on); }
  ui.renderViewButtons(def.views, (k) => app.flyView(k)); plateauBuildingsLayer.setPalette(def.palette);
  $('#basemapSelect').value = ts.basemap;
  if (!first) {
    setBasemap(Cesium, viewer, ts.basemap);
    if (viewer._tmlMode !== '2d') { if (ts.camera) viewer.camera.flyTo({ ...ts.camera, duration: 1 }); else app.flyView(def.views[0], 1.2); }
  }
  app.setTimeline(); const c = timeOf(tab); clock.speed = c.speed; clock.playing = c.playing; clock.set(c.time);
  $('#leftPanel').scrollTop = 0; $('#rightPanel').scrollTop = 0; app.refresh(true);
}
app.setTab = setTab;

// ---------- PNG ----------
app.snapshot = () => { // TRAFFIC / SIMULATION: with a caption (screen, time, data note, required credits)
  viewer.render(); const src = viewer.canvas; if (state.tab === 'marathon') return src.toDataURL('image/png');
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const g = c.getContext('2d'); g.drawImage(src, 0, 0); const k = Math.max(0.7, c.width / 1920); const sans = '"Noto Sans JP", sans-serif'; const [title, note] = trafficTab.caption();
  const bar = (y, h) => { g.fillStyle = 'rgba(3,8,16,0.78)'; g.fillRect(0, y, c.width, h); }; bar(0, 64 * k); bar(c.height - 52 * k, 52 * k); g.textBaseline = 'middle';
  const text = (s, x, y, font, col, al = 'left') => { g.font = font; g.fillStyle = col; g.textAlign = al; g.fillText(s, x, y); };
  text('TOYOKAWA MARATHON LAB', 24 * k, 32 * k, `700 ${27 * k}px Rajdhani, ${sans}`, '#eaf6ff'); text(title, c.width - 24 * k, 32 * k, `700 ${24 * k}px ${sans}`, '#22e5ff', 'right');
  text(note, 24 * k, c.height - 34 * k, `500 ${13 * k}px ${sans}`, '#ffd9a8');
  text('出典: 国土交通省 Project PLATEAU（豊川市2022年度）・令和3年度道路交通センサスを加工 ／ 国土地理院 ／ 豊川市 ／ © OpenStreetMap contributors　　© 2026 FutuRocket Inc.', 24 * k, c.height - 15 * k, `400 ${11.5 * k}px ${sans}`, '#a9bbcf');
  return c.toDataURL('image/png');
};
$('#btnShot').addEventListener('click', () => app.save(app.snapshot(), `toyokawa-marathon-lab-${state.tab === 'marathon' ? '' : `${state.tab}-`}${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.png`));

// ---------- pointer ----------
const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
handler.setInputAction((m) => {
  const cart = viewer.scene.pickPosition(m.endPosition) || viewer.camera.pickEllipsoid(m.endPosition);
  if (!cart) return;
  const c = Cesium.Cartographic.fromCartesian(cart);
  ui.setStatus('stCursor', `LAT ${Cesium.Math.toDegrees(c.latitude).toFixed(5)}  LON ${Cesium.Math.toDegrees(c.longitude).toFixed(5)}`);
  ui.setStatus('stElev', `ELEV ${(c.height - CONFIG.geoidHeight).toFixed(1)} m`);
}, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

handler.setInputAction(({ position }) => {
  if (!app.ready) return;
  const own = currentScreen().click(position); if (own !== undefined) return app.select(own);
  const picked = viewer.scene.pick(position);
  if (picked instanceof Cesium.Cesium3DTileFeature) {
    const h = picked.getProperty('bldg:measuredHeight');
    return app.select({ kind: 'static', html: `<div class="sel-kind">PLATEAU BUILDING</div><div class="sel-name">${picked.getProperty('bldg:class') || '建物'}</div>
      計測高さ: <b>${h != null ? Number(h).toFixed(1) + ' m' : '—'}</b><br>建物ID: ${picked.getProperty('uro:BuildingIDAttribute_uro:buildingID') || '—'}` });
  }
  const p = picked?.id?.properties?.getValue?.(Cesium.JulianDate.now());
  return app.select(p && state.tab === 'marathon' ? marathonTab.feature(p) : null);
}, Cesium.ScreenSpaceEventType.LEFT_CLICK);

// ---------- status bar / FPS ----------
let frames = 0; let fpsT = performance.now();
viewer.scene.postRender.addEventListener(() => {
  frames++; const now = performance.now(); if (now - fpsT <= 1000) return;
  app.fps = (frames * 1000) / (now - fpsT); ui.setStatus('stFps', `${app.fps.toFixed(0)} FPS`); frames = 0; fpsT = now;
  const c = viewer.camera; ui.setStatus('stCam', `CAM ${Math.round(c.positionCartographic.height - CONFIG.geoidHeight)} m`);
  ui.setStatus('stHeading', `HDG ${Math.round(Cesium.Math.toDegrees(c.heading))}°  PITCH ${Math.round(Cesium.Math.toDegrees(c.pitch))}°`);
  ui.setStatus('stAgents', state.tab && state.tab !== 'marathon' ? trafficTab.status() : '');
});

// ---------- load ----------
marathonTab.init(app); trafficTab.init(app, params);
(async () => {
  ui.setStatus('stLoad', 'LOADING PLATEAU / COURSE DATA…', 'loading');
  await registry.initAll();
  await marathonTab.ready(params);
  try { Object.assign(app, await traffic); trafficTab.ready(params); } catch (err) { console.error('[traffic]', err); app.net = null; }
  app.ready = true;
  const tab = app.net ? firstTab : 'marathon'; setTab(tab, true); screenOf(tab).open(params);

  const showError = () => ui.setStatus('stLoad', `LOAD ERROR: ${registry.list().filter((l) => l.error).map((l) => l.id).join(', ')}`, 'loading');
  bus.on('layer:error', showError);
  if (registry.list().some((l) => l.error)) showError();
  else {
    // say what is still streaming in instead of "ready"
    let tiles = 0;
    viewer.scene.globe.tileLoadProgressEvent.addEventListener((n) => { tiles = n; });
    const showProgress = () => {
      const bldg = plateauBuildingsLayer;
      if (bldg.error) showError();
      else if (tiles) ui.setStatus('stLoad', `地図タイル読込中… 残り ${tiles}`, 'loading');
      else if (bldg.on !== false && !bldg.tileset?.tilesLoaded) ui.setStatus('stLoad', '3D建物 読込中…', 'loading');
      else ui.setStatus('stLoad', '● DATA READY', 'loading ok');
    };
    showProgress(); setInterval(showProgress, 500);
  }
  if (params.get('mode') === '2d') $('#modeSeg [data-mode="2d"]').click();
  if (params.get('present')) document.body.classList.add('present');
})().catch((err) => { console.error(err); ui.setStatus('stLoad', `起動エラー: ${err.message}`, 'loading'); });
