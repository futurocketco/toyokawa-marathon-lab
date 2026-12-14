// PLATEAU 3D Tiles (Toyokawa-shi, 2022, LOD2 untextured) streamed directly from the PLATEAU CDN.
import { CONFIG } from '../config.js';

function heightStyle(Cesium, palette) {
  const { alpha } = CONFIG.buildingStyle; const stops = palette === 'light' ? CONFIG.buildingStyle.light : CONFIG.buildingStyle.stops;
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

  /** Streams in the background: the course, runners and panels do not wait for the buildings. */
  async init(ctx) {
    this.pending = this._load(ctx).catch((err) => {
      console.error('[layer:plateau-bldg]', err);
      this.error = err;
      ctx.bus.emit('layer:error', this);
    });
  },

  async _load({ Cesium, viewer }) {
    // Ground first (for at most 12 s): building tiles are 1-2 MB each and starve the small aerial-photo
    // tiles when both load together, which kept the map blurred several times longer.
    await Promise.race([viewer.tmlGroundLoaded, new Promise((r) => { setTimeout(r, 12000); })]);
    const tileset = await Cesium.Cesium3DTileset.fromUrl(CONFIG.sources.plateau.lod2, {
      maximumScreenSpaceError: 8,
      dynamicScreenSpaceError: true,
      skipLevelOfDetail: true,
      cacheBytes: 768 * 1024 * 1024,
      credit: CONFIG.sources.plateau.credit,
    });
    this.C = Cesium; tileset.style = heightStyle(Cesium, this.palette);
    tileset.shadows = Cesium.ShadowMode.DISABLED;
    viewer.scene.primitives.add(tileset);
    tileset.show = this.on !== false;
    this.tileset = tileset;
  },

  /** 'dark' (MARATHON, SIMULATION) or 'light' (TRAFFIC). */
  setPalette(p) { if (p === (this.palette || 'dark')) return; this.palette = p; if (this.tileset) this.tileset.style = heightStyle(this.C, p); },

  setVisible(on) {
    this.on = on;
    if (this.tileset) this.tileset.show = on;
  },
};
