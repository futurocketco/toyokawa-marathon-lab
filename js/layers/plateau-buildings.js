// PLATEAU 3D Tiles (Toyokawa-shi, 2022, LOD2 untextured) streamed directly from the PLATEAU CDN.
import { CONFIG } from '../config.js';

function heightStyle(Cesium) {
  const { stops, alpha } = CONFIG.buildingStyle;
  const h = "Number(${feature['bldg:measuredHeight']})";
  const conditions = [...stops]
    .reverse()
    .map(([min, css]) => {
      const c = Cesium.Color.fromCssColorString(css);
      return [`${h} >= ${min}`, `rgba(${Math.round(c.red * 255)}, ${Math.round(c.green * 255)}, ${Math.round(c.blue * 255)}, ${alpha})`];
    });
  conditions.push(['true', `rgba(30, 50, 80, ${alpha})`]);
  return new Cesium.Cesium3DTileStyle({ color: { conditions } });
}

export const plateauBuildingsLayer = {
  id: 'plateau-bldg',
  label: 'PLATEAU 建築物 (LOD2)',
  group: 'base',
  defaultVisible: true,
  tileset: null,

  async init({ Cesium, viewer }) {
    const tileset = await Cesium.Cesium3DTileset.fromUrl(CONFIG.sources.plateau.lod2, {
      maximumScreenSpaceError: 12,
      dynamicScreenSpaceError: true,
      skipLevelOfDetail: true,
      cacheBytes: 768 * 1024 * 1024,
      credit: CONFIG.sources.plateau.credit,
    });
    tileset.style = heightStyle(Cesium);
    tileset.shadows = Cesium.ShadowMode.DISABLED;
    viewer.scene.primitives.add(tileset);
    this.tileset = tileset;
  },

  setVisible(on) {
    if (this.tileset) this.tileset.show = on;
  },
};
