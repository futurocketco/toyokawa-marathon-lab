// Toyokawa Marathon Lab — entry point.
import { CONFIG } from './config.js';
import { createViewer, setBasemap, flyToView, setViewImmediate, setMode } from './core/viewer.js';
import { LayerRegistry, createBus } from './core/layer-registry.js';
import { plateauBuildingsLayer } from './layers/plateau-buildings.js';
import { courseLayer } from './layers/course.js';
import { poiLayer } from './layers/poi.js';
import { regulationLayer } from './layers/regulation.js';
import { runnersLayer } from './layers/runners.js';
import { camerasLayer } from './layers/cameras.js';
import { trafficLayer, EVENT_VIEWS } from './layers/traffic.js';
import { plannedLayers } from './layers/planned.js';
import { SimClock } from './sim/clock.js';
import { toSec, hm } from './sim/runner-model.js';
import * as ui from './ui/panels.js';
import * as simui from './ui/sim-ui.js';
import { SimCameraFeed, loadRecordFeed } from './sim/camera-feed.js';
import { initTrafficPanel, renderRoad, updateRoad, renderCandidate } from './ui/traffic-ui.js';
import { initCameraPanel, renderCameraSelection, updateCameraSelection } from './ui/camera-ui.js';

const Cesium = window.Cesium;
const bus = createBus();
const viewer = createViewer(Cesium, 'cesiumContainer');
const params = new URLSearchParams(location.search);
const clock = new SimClock(bus, {
  time: params.get('t') ? toSec(params.get('t')) : toSec('10:25'),
  speed: Number(params.get('speed')) || 60,
  playing: params.get('paused') ? false : true,
});
window.tml = { Cesium, viewer, bus, clock }; // debug handle

let basemap = params.get('basemap') || CONFIG.basemaps[0].id;
setBasemap(Cesium, viewer, basemap);
setViewImmediate(Cesium, viewer, params.get('view') || CONFIG.defaultView);

const registry = new LayerRegistry({ Cesium, viewer, config: CONFIG, bus, courseLayer, regulationLayer });
registry.register(plateauBuildingsLayer);
registry.register(regulationLayer);
registry.register(trafficLayer); // after regulationLayer (uses its closures)
registry.register(courseLayer);
registry.register(runnersLayer); // after courseLayer (uses its geometry)
registry.register(poiLayer);
registry.register(camerasLayer);
plannedLayers.forEach((l) => registry.register(l));
window.tml.registry = registry;

// ---- UI: top bar ----
ui.renderViewButtons((key) => flyToView(Cesium, viewer, key));
ui.bindMode((mode) => {
  setMode(Cesium, viewer, mode);
  registry.notifyMode(mode);
});
ui.renderBasemapSelect(basemap, (id) => { basemap = id; setBasemap(Cesium, viewer, id); });
ui.renderPlanned(plannedLayers);

const toggles = [
  { id: 'plateau-bldg', label: 'PLATEAU 建築物モデル（LOD2）', on: true },
  { id: 'courses', label: 'マラソンコース', on: true },
  { id: 'runners', label: 'ランナー（3,200人シミュレーション）', on: true },
  { id: 'regulation', label: '交通規制（2025年大会）', on: true },
  { id: 'traffic', label: '道路交通量（センサス・試算）', on: false },
  { id: 'poi', label: 'スタート / 主要交差点', on: true },
  { id: 'cameras', label: 'AIカメラ（仮想・8地点）', on: true },
];
let trafficUi = null;
const layerUi = ui.renderLayerList(toggles, (id, on) => applyLayer(id, on));
function applyLayer(id, on) {
  registry.setVisible(id, on);
  layerUi.set(id, on);
  if (id === 'regulation') document.getElementById('regCard').hidden = !on;
  if (id === 'traffic') {
    if (regulationLayer.ready) regulationLayer.setArrowsOnly(on);
    document.getElementById('trCard').hidden = !on || !trafficUi;
    if (!on && ['road', 'candidate'].includes(selection?.kind)) { selection = null; renderSelection(); }
  }
  if (id === 'cameras') {
    document.getElementById('camCard').hidden = !on || !camerasLayer.feed;
    if (!on && selection?.kind === 'camera') { selection = null; renderSelection(); }
  }
}

// Display mode: course / regulation / both / traffic (road traffic with the regulation on top)
function setDisplay(mode) {
  document.querySelectorAll('#displaySeg button').forEach((b) => b.classList.toggle('on', b.dataset.display === mode));
  applyLayer('courses', mode !== 'regulation');
  applyLayer('regulation', mode !== 'course');
  applyLayer('traffic', mode === 'traffic');
  poiLayer.setFilter?.(mode === 'course' ? 'course' : 'all');
  document.body.dataset.display = mode;
}
document.querySelectorAll('#displaySeg button').forEach((b) => b.addEventListener('click', () => setDisplay(b.dataset.display)));

document.getElementById('btnPresent').addEventListener('click', () => document.body.classList.toggle('present'));
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'p' || e.key === 'P') document.body.classList.toggle('present');
  if (e.key === ' ') { e.preventDefault(); clock.play(); }
});
document.getElementById('btnShot').addEventListener('click', () => {
  viewer.render();
  const a = document.createElement('a');
  a.download = `toyokawa-marathon-lab-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.png`;
  a.href = viewer.canvas.toDataURL('image/png');
  a.click();
});
setTimeout(() => { const h = document.getElementById('hint'); if (h) h.style.opacity = '0'; }, 9000);

// ---- clock drives everything time-dependent ----
viewer.scene.preRender.addEventListener(() => clock.tick(performance.now()));
simui.initTimeline(clock, bus);

// ---- status bar / FPS ----
const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
handler.setInputAction((m) => {
  const cart = viewer.scene.pickPosition(m.endPosition) || viewer.camera.pickEllipsoid(m.endPosition);
  if (!cart) return;
  const c = Cesium.Cartographic.fromCartesian(cart);
  ui.setStatus('stCursor', `LAT ${Cesium.Math.toDegrees(c.latitude).toFixed(5)}  LON ${Cesium.Math.toDegrees(c.longitude).toFixed(5)}`);
  ui.setStatus('stElev', `ELEV ${(c.height - CONFIG.geoidHeight).toFixed(1)} m`);
}, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

let frames = 0;
let fpsT = performance.now();
viewer.scene.postRender.addEventListener(() => {
  frames++;
  const now = performance.now();
  if (now - fpsT > 1000) {
    window.tml.fps = (frames * 1000) / (now - fpsT);
    ui.setStatus('stFps', `${window.tml.fps.toFixed(0)} FPS`);
    frames = 0; fpsT = now;
    const c = viewer.camera.positionCartographic;
    ui.setStatus('stCam', `CAM ${Math.round(c.height - CONFIG.geoidHeight)} m`);
    ui.setStatus('stHeading', `HDG ${Math.round(Cesium.Math.toDegrees(viewer.camera.heading))}°  PITCH ${Math.round(Cesium.Math.toDegrees(viewer.camera.pitch))}°`);
  }
});

// ---- selection (refreshes live while the clock runs) ----
let selection = null; // { kind, ... }
function renderSelection() {
  camerasLayer.select(selection?.kind === 'camera' ? selection.id : null);
  trafficLayer.select(selection?.kind === 'road' ? selection.id : null);
  if (selection?.kind === 'road') { ui.showSelection(renderRoad(selection.id)); return updateRoad(selection.id); }
  if (selection?.kind === 'candidate') return ui.showSelection(renderCandidate(selection.index));
  if (selection?.kind === 'camera') {
    ui.showSelection(renderCameraSelection(camerasLayer, selection.id));
    return updateCameraSelection(camerasLayer, selection.id, clock.time);
  }
  if (!selection) return ui.showSelection(null);
  if (selection.kind === 'regulation') return ui.showSelection(simui.renderRegulationSelection(regulationLayer, selection.id));
  if (selection.kind === 'poi') return ui.showSelection(simui.renderPoiSelection(selection.x, runnersLayer.sim, clock.time));
  return ui.showSelection(selection.html);
}
bus.on('clock:tick', () => {
  if (selection?.kind === 'camera') updateCameraSelection(camerasLayer, selection.id, clock.time); // in place: keeps hover / open table
  else if (selection?.kind === 'road') updateRoad(selection.id);
  else if (selection && !['static', 'candidate'].includes(selection.kind)) renderSelection();
});
const selectCamera = (id) => {
  selection = { kind: 'camera', id };
  renderSelection();
  document.getElementById('rightPanel').scrollTo({ top: 0, behavior: 'smooth' });
};

handler.setInputAction((click) => {
  const cam = camerasLayer.hitTest(click.position); // before scene.pick: runners may cover the chip
  if (cam) return selectCamera(cam);
  const road = trafficLayer.pick(click.position); // roads lie under buildings, runners and the regulation lines
  if (road) { selection = road; return renderSelection(); }
  const picked = viewer.scene.pick(click.position);
  if (picked instanceof Cesium.Cesium3DTileFeature) {
    const h = picked.getProperty('bldg:measuredHeight');
    const cls = picked.getProperty('bldg:class');
    const id = picked.getProperty('uro:BuildingIDAttribute_uro:buildingID');
    selection = { kind: 'static', html: `<div class="sel-kind">PLATEAU BUILDING</div><div class="sel-name">${cls || '建物'}</div>
      計測高さ: <b>${h != null ? Number(h).toFixed(1) + ' m' : '—'}</b><br>建物ID: ${id || '—'}` };
    return renderSelection();
  }
  const ent = picked?.id;
  if (ent?.properties) {
    const p = ent.properties.getValue(Cesium.JulianDate.now());
    if (p.kind === 'regulation') selection = { kind: 'regulation', id: p.id };
    else if (p.kind === 'intersection' && window.tml.intersections) {
      const x = window.tml.intersections.find((i) => i.id === p.id);
      selection = x ? { kind: 'poi', x } : null;
    } else if (p.kind === 'km') {
      selection = { kind: 'static', html: `<div class="sel-kind">KM MARKER · ${p.course.toUpperCase()}</div><div class="sel-name">${p.km} km 地点</div>
        途中制限時刻: <b>${p.cutoff || '—'}</b> <span class="tag-off">公式</span><br><small>位置は再現ルート上の推定</small>` };
    } else {
      selection = { kind: 'static', html: `<div class="sel-kind">${(p.kind || '').toUpperCase()}</div><div class="sel-name">${p.name_ja || p.name}</div>
        対象コース: ${(p.courses || []).join(' / ')}${p.note ? `<br>${p.note}` : ''}<br><small>座標: ${p.coordSourceLabel || '—'}</small>` };
    }
    return renderSelection();
  }
  selection = null;
  renderSelection();
}, Cesium.ScreenSpaceEventType.LEFT_CLICK);

// ---- load layers ----
(async () => {
  ui.setStatus('stLoad', 'LOADING PLATEAU / COURSE DATA…', 'loading');
  await registry.initAll();
  ui.renderCourseList(courseLayer.courses, bus);

  const sim = runnersLayer.sim;
  window.tml.sim = sim;
  if (sim) {
    // intersections on the course: passes, expected counts and last-runner estimate
    const geoms = runnersLayer.geoms;
    const xs = poiLayer.features.filter((f) => f.properties.kind === 'intersection').map((f) => {
      const [lon, lat] = f.geometry.coordinates;
      const passes = [];
      geoms.forEach((g, ci) => g.passesNear(lon, lat, 30).forEach((s) => passes.push({ ci, s })));
      const expected = passes.reduce((a, ps) => a + sim.passTotal(ps.ci, ps.s), 0);
      const lastPass = passes.length ? Math.max(...passes.map((ps) => sim.lastPassTime(ps.ci, ps.s))) : NaN;
      const perCourse = [...new Set(passes.map((ps) => ps.ci))].map((ci) => ({
        name: `${sim.courses[ci].props.nominal_km}K`,
        last: Math.max(...passes.filter((ps) => ps.ci === ci).map((ps) => sim.lastPassTime(ci, ps.s))),
      }));
      // official release = latest scheduled end of the closures touching this junction
      const kx = 111320 * Math.cos((lat * Math.PI) / 180);
      const regs = regulationLayer.items.filter((it) => it.props.type !== 'open'
        && it.base.some(([a, b]) => Math.hypot((a - lon) * kx, (b - lat) * 110540) < 30));
      const official = regs.length ? Math.max(...regs.map((r) => r.officialEnd)) : null;
      const regLabel = regs.length ? [...new Set(regs.map((r) => (r.props.type === 'one-lane' ? '片側規制' : '通行止め')))].join('・') : '';
      return { id: f.properties.id, name: f.properties.name, coordSourceLabel: f.properties.coordSourceLabel, passes, expected, lastPass, perCourse, official, regLabel };
    });
    window.tml.intersections = xs;
    regulationLayer.computeEstimates(sim, geoms);
    simui.initSimPanel({
      sim, intersections: xs.filter((x) => x.passes.length), courses: courseLayer.courses, bus,
      onSelectPoi: (x) => { selection = { kind: 'poi', x }; renderSelection(); },
      packStats: () => runnersLayer.stats,
    });
  }
  if (sim && camerasLayer.ready) {
    // Camera counts come from a feed: simulated passes by default, or a record file (?feed=<name>)
    let feed = new SimCameraFeed(camerasLayer.cameras, sim, window.tml.intersections);
    if (params.get('feed')) {
      try { feed = await loadRecordFeed(params.get('feed'), camerasLayer.cameras, sim.courses.map((c) => c.id)); }
      catch (err) { console.warn('[camera feed] using simulation:', err.message); }
    }
    camerasLayer.setFeed(feed);
    runnersLayer.labelObstacles = () => camerasLayer.boxes();
    initCameraPanel(camerasLayer, bus, selectCamera);
    window.tml.cameras = camerasLayer;
    applyLayer('cameras', true);
    if (camerasLayer.byId(params.get('cam'))) selectCamera(params.get('cam'));
  }
  if (trafficLayer.ready) {
    const pos = new Map(poiLayer.features.map((f) => [f.properties.id, f.geometry.coordinates]));
    trafficLayer.setCameras(camerasLayer.cameras.map((c) => ({ id: c.id, name: c.name, pos: pos.get(c.intersection_id) })).filter((c) => c.pos));
    trafficUi = initTrafficPanel({
      trafficLayer, clock, bus,
      onSelect: (id, index) => { selection = index != null ? { kind: 'candidate', index } : { kind: 'road', id }; renderSelection(); document.getElementById('rightPanel').scrollTo({ top: 0, behavior: 'smooth' }); },
      fly: (p) => viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(Cesium.Cartesian3.fromDegrees(p[0], p[1], CONFIG.geoidHeight + 15), 1), { duration: 1.2, offset: new Cesium.HeadingPitchRange(viewer.camera.heading, Math.max(-Math.PI / 2, viewer.camera.pitch), 1800) }),
      onView: (v) => { if (trafficLayer.on && EVENT_VIEWS.includes(v)) applyLayer('regulation', true); },
    });
    trafficUi.setView(params.get('traffic') || 'weekday');
    bus.on('traffic:params', () => { if (['road', 'candidate'].includes(selection?.kind)) { if (selection.kind === 'candidate') selection = null; renderSelection(); } });
    window.tml.traffic = trafficLayer;
  }
  if (regulationLayer.ready) simui.initRegulationPanel(regulationLayer, clock, bus);
  setDisplay(params.get('display') || (params.get('traffic') ? 'traffic' : 'course'));
  if (params.get('reg') === '1') setDisplay('both');
  clock.set(clock.time);
  if (trafficUi && params.get('counts')) trafficUi.useCounts(params.get('counts'));

  const showError = () => ui.setStatus('stLoad', `LOAD ERROR: ${registry.list().filter((l) => l.error).map((l) => l.id).join(', ')}`, 'loading');
  bus.on('layer:error', showError);
  const failed = registry.list().filter((l) => l.error);
  if (failed.length) showError();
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
    showProgress();
    setInterval(showProgress, 500);
  }
  if (params.get('mode') === '2d') document.querySelector('#modeSeg [data-mode="2d"]').click();
  if (params.get('present')) document.body.classList.add('present');
  window.tml.ready = true;
  window.tml.hm = hm;
})();
