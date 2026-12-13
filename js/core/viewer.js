// Cesium viewer creation, basemaps, camera presets and 2D/3D switching (no Cesium ion).
import { CONFIG } from '../config.js';
import { createGsiTerrainProvider } from './terrain-gsi.js';

export function createViewer(Cesium, containerId) {
  Cesium.Ion.defaultAccessToken = ''; // never call Cesium ion

  const viewer = new Cesium.Viewer(containerId, {
    baseLayer: false,
    baseLayerPicker: false,
    geocoder: false,
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    animation: false,
    timeline: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
    terrainProvider: createGsiTerrainProvider(Cesium),
    msaaSamples: 4,
    contextOptions: { webgl: { preserveDrawingBuffer: true } }, // allow PNG export / screenshots
  });

  const { scene } = viewer;
  scene.globe.baseColor = Cesium.Color.fromCssColorString('#05080f');
  scene.backgroundColor = Cesium.Color.fromCssColorString('#03060c');
  scene.globe.depthTestAgainstTerrain = true;
  scene.globe.enableLighting = false;
  scene.globe.showGroundAtmosphere = false;
  scene.skyAtmosphere.show = false;
  scene.skyBox.show = false;
  scene.sun.show = false;
  scene.moon.show = false;
  scene.fog.enabled = true;
  scene.fog.density = 0.00018;
  scene.highDynamicRange = false;
  // Sharpness: edges are smoothed by MSAA only. FXAA and bloom are full-screen passes that also
  // smear the aerial photo, building edges and label text; the course lines have their own glow.
  scene.postProcessStages.fxaa.enabled = false;
  scene.postProcessStages.bloom.enabled = false;
  syncResolution(viewer);

  viewer.creditDisplay.addStaticCredit(new Cesium.Credit(CONFIG.sources.gsi.credit, true));
  return viewer;
}

/** Draw 1:1 in physical pixels (DPR capped at 2) and keep doing so after browser zoom / monitor changes. */
function syncResolution(viewer) {
  viewer.useBrowserRecommendedResolution = false; // Cesium then multiplies by devicePixelRatio on every resize
  const apply = () => {
    const dpr = window.devicePixelRatio || 1;
    viewer.resolutionScale = Math.min(1, 2 / dpr);
    // Cesium divides the LOD error by the pixel ratio, i.e. loads no extra detail on high-DPI
    // screens. Compensate (up to 1.5x) so the aerial photo is not magnified there.
    viewer.scene.globe.maximumScreenSpaceError = 1.33 / Math.min(Math.max(dpr, 1), 1.5);
    window.matchMedia(`(resolution: ${dpr}dppx)`).addEventListener('change', apply, { once: true });
  };
  apply();
}

// ---------- basemaps ----------
export function setBasemap(Cesium, viewer, id) {
  const def = CONFIG.basemaps.find((b) => b.id === id) || CONFIG.basemaps[0];
  const layers = viewer.imageryLayers;
  if (viewer._tmlBase) layers.remove(viewer._tmlBase, true);
  const provider = new Cesium.UrlTemplateImageryProvider({
    url: CONFIG.sources.gsi[def.url],
    minimumLevel: def.minZoom ?? 0,
    maximumLevel: def.maxZoom,
    rectangle: Cesium.Rectangle.fromDegrees(122, 20, 154, 46),
    credit: new Cesium.Credit('地理院タイル', false),
  });
  // a failed tile would otherwise stay as a magnified low-resolution parent for the whole session
  provider.errorEvent.addEventListener((err) => { if (err.timesRetried < 3 && err.error?.statusCode !== 404) err.retry = true; });
  const layer = layers.addImageryProvider(provider, 0);
  Object.assign(layer, def.adjust);
  viewer._tmlBase = layer;
  viewer.scene.requestRender();
  return def;
}

// ---------- camera ----------
export function flyToView(Cesium, viewer, key, { duration = 2.2 } = {}) {
  const v = CONFIG.views[key];
  if (!v) return;
  const target = Cesium.Cartesian3.fromDegrees(v.target[0], v.target[1], CONFIG.geoidHeight + 20);
  const pitch = viewer._tmlMode === '2d' ? -90 : v.pitch;
  const heading = viewer._tmlMode === '2d' ? 0 : v.heading;
  viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(target, 1), {
    offset: new Cesium.HeadingPitchRange(Cesium.Math.toRadians(heading), Cesium.Math.toRadians(pitch), v.range),
    duration,
  });
}

export function setViewImmediate(Cesium, viewer, key) {
  flyToView(Cesium, viewer, key, { duration: 0 });
}

/**
 * 2D mode = orthographic, straight-down camera over the same 3D scene (PLATEAU buildings
 * read as footprints, course stays on the road). Tilt/rotate are locked; pan & zoom remain.
 * 3D mode = perspective camera with full orbit control.
 */
export function setMode(Cesium, viewer, mode) {
  const ssc = viewer.scene.screenSpaceCameraController;
  const cam = viewer.camera;
  viewer._tmlMode = mode;

  // Current ground focus point (centre of screen) to keep context across switches.
  const canvas = viewer.scene.canvas;
  const center = new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
  let focus = viewer.scene.pickPosition(center);
  if (!Cesium.defined(focus)) focus = cam.pickEllipsoid(center);
  if (!Cesium.defined(focus)) {
    const v = CONFIG.views.overview;
    focus = Cesium.Cartesian3.fromDegrees(v.target[0], v.target[1], CONFIG.geoidHeight);
  }
  const range = Math.max(600, Cesium.Cartesian3.distance(cam.positionWC, focus));

  if (mode === '2d') {
    ssc.enableTilt = false;
    ssc.enableLook = false;
    ssc.enableRotate = true; // left-drag pans in top-down view
    cam.flyToBoundingSphere(new Cesium.BoundingSphere(focus, 1), {
      offset: new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-90), range * 1.1),
      duration: 1.2,
      complete: () => {
        cam.switchToOrthographicFrustum();
        cam.frustum.width = range * 1.1; // Cesium derives it by picking the ground, which is wrong until tiles are loaded
        viewer.scene.requestRender();
      },
    });
  } else {
    cam.switchToPerspectiveFrustum();
    ssc.enableTilt = true;
    ssc.enableLook = true;
    ssc.enableRotate = true;
    cam.flyToBoundingSphere(new Cesium.BoundingSphere(focus, 1), {
      offset: new Cesium.HeadingPitchRange(Cesium.Math.toRadians(-18), Cesium.Math.toRadians(-40), range),
      duration: 1.4,
    });
  }
}
