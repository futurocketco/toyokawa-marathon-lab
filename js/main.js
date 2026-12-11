// Toyokawa Marathon Lab — entry point.
import { CONFIG } from './config.js';
import { createViewer, setBasemap, flyToView, setViewImmediate, setMode } from './core/viewer.js';
import { LayerRegistry, createBus } from './core/layer-registry.js';
import { plateauBuildingsLayer } from './layers/plateau-buildings.js';
import { courseLayer } from './layers/course.js';
import { poiLayer } from './layers/poi.js';
import { regulationLayer, REGULATION_STYLE } from './layers/regulation.js';
import { plannedLayers } from './layers/planned.js';
import * as ui from './ui/panels.js';

const Cesium = window.Cesium;
const bus = createBus();
const viewer = createViewer(Cesium, 'cesiumContainer');
window.tml = { Cesium, viewer, bus }; // debug handle

const params = new URLSearchParams(location.search);
let basemap = params.get('basemap') || CONFIG.basemaps[0].id;
setBasemap(Cesium, viewer, basemap);
setViewImmediate(Cesium, viewer, params.get('view') || CONFIG.defaultView);

const registry = new LayerRegistry({ Cesium, viewer, config: CONFIG, bus });
registry.register(plateauBuildingsLayer);
registry.register(regulationLayer);
registry.register(courseLayer);
registry.register(poiLayer);
plannedLayers.forEach((l) => registry.register(l));
window.tml.registry = registry;

// ---- UI ----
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
  { id: 'poi', label: 'スタート / 主要交差点', on: true },
  { id: 'regulation', label: '交通規制区間（2025年大会）', on: params.get('reg') === '1' },
  { id: 'runners', label: 'ランナー動線アニメーション', on: true },
];
ui.renderLayerList(toggles, (id, on) => {
  if (id === 'runners') bus.emit('runners:toggle', on);
  else registry.setVisible(id, on);
  if (id === 'regulation') document.getElementById('regCard').hidden = !on;
});

document.getElementById('btnPresent').addEventListener('click', () => document.body.classList.toggle('present'));
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'p' || e.key === 'P') document.body.classList.toggle('present');
});
document.getElementById('btnShot').addEventListener('click', () => {
  viewer.render();
  const a = document.createElement('a');
  a.download = `toyokawa-marathon-lab-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.png`;
  a.href = viewer.canvas.toDataURL('image/png');
  a.click();
});
setTimeout(() => { const h = document.getElementById('hint'); if (h) h.style.opacity = '0'; }, 9000);

// ---- status bar ----
const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
handler.setInputAction((m) => {
  const cart = viewer.scene.pickPosition(m.endPosition) || viewer.camera.pickEllipsoid(m.endPosition);
  if (!cart) return;
  const c = Cesium.Cartographic.fromCartesian(cart);
  ui.setStatus('stCursor', `LAT ${Cesium.Math.toDegrees(c.latitude).toFixed(5)}  LON ${Cesium.Math.toDegrees(c.longitude).toFixed(5)}`);
  ui.setStatus('stElev', `ELEV ${(c.height - CONFIG.geoidHeight).toFixed(1)} m`);
}, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

handler.setInputAction((click) => {
  const picked = viewer.scene.pick(click.position);
  if (picked instanceof Cesium.Cesium3DTileFeature) {
    const h = picked.getProperty('bldg:measuredHeight');
    const cls = picked.getProperty('bldg:class');
    const id = picked.getProperty('uro:BuildingIDAttribute_uro:buildingID');
    ui.showSelection(`<div class="sel-kind">PLATEAU BUILDING</div><div class="sel-name">${cls || '建物'}</div>
      計測高さ: <b>${h != null ? Number(h).toFixed(1) + ' m' : '—'}</b><br>建物ID: ${id || '—'}`);
    return;
  }
  const ent = picked?.id;
  if (ent?.properties) {
    const p = ent.properties.getValue(Cesium.JulianDate.now());
    if (p.kind === 'regulation') {
      ui.showSelection(`<div class="sel-kind">TRAFFIC REGULATION</div><div class="sel-name">${p.label}</div>
        ${REGULATION_STYLE[p.type].label}<br>規制時間: <b>${p.start}〜${p.end}</b>（予定）<br><small>${p.note}</small>`);
    } else if (p.kind === 'km') {
      ui.showSelection(`<div class="sel-kind">KM MARKER · ${p.course.toUpperCase()}</div><div class="sel-name">${p.km} km 地点</div>
        途中制限時刻: <b>${p.cutoff || '—'}</b><br><small>位置は再現ルート上の推定</small>`);
    } else {
      ui.showSelection(`<div class="sel-kind">${(p.kind || '').toUpperCase()}</div><div class="sel-name">${p.name_ja || p.name}</div>
        対象コース: ${(p.courses || []).join(' / ')}${p.note ? `<br>${p.note}` : ''}`);
    }
    return;
  }
  ui.showSelection(null);
}, Cesium.ScreenSpaceEventType.LEFT_CLICK);

viewer.scene.postRender.addEventListener(() => {
  const c = viewer.camera.positionCartographic;
  ui.setStatus('stCam', `CAM ${Math.round(c.height - CONFIG.geoidHeight)} m`);
  ui.setStatus('stHeading', `HDG ${Math.round(Cesium.Math.toDegrees(viewer.camera.heading))}°  PITCH ${Math.round(Cesium.Math.toDegrees(viewer.camera.pitch))}°`);
});

// ---- load layers ----
(async () => {
  ui.setStatus('stLoad', 'LOADING PLATEAU / COURSE DATA…', 'loading');
  await registry.initAll();
  ui.renderCourseList(courseLayer.courses, bus);
  if (regulationLayer.ready) {
    ui.renderRegulation(regulationLayer, REGULATION_STYLE, bus);
    if (params.get('reg') === '1') { registry.setVisible('regulation', true); document.getElementById('regCard').hidden = false; }
  }
  const failed = registry.list().filter((l) => l.error);
  if (failed.length) ui.setStatus('stLoad', `LOAD ERROR: ${failed.map((l) => l.id).join(', ')}`, 'loading');
  else ui.setStatus('stLoad', '● DATA READY', 'loading ok');
  if (params.get('mode') === '2d') document.querySelector('#modeSeg [data-mode="2d"]').click();
  if (params.get('present')) document.body.classList.add('present');
  window.tml.ready = true;
})();
