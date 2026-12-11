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
  scene.globe.maximumScreenSpaceError = 1.5;
  scene.highDynamicRange = false;
  scene.postProcessStages.fxaa.enabled = true;
  viewer.resolutionScale = Math.min(window.devicePixelRatio || 1, 2);

  // Soft bloom gives the course lines a neon "control room" glow.
  const bloom = scene.postProcessStages.bloom;
  bloom.enabled = true;
  bloom.uniforms.glowOnly = false;
  bloom.uniforms.contrast = 128;
  bloom.uniforms.brightness = -0.42;
  bloom.uniforms.delta = 1.0;
  bloom.uniforms.sigma = 2.2;
  bloom.uniforms.stepSize = 1.0;

  viewer.creditDisplay.addStaticCredit(new Cesium.Credit(CONFIG.sources.gsi.credit, true));
  return viewer;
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
