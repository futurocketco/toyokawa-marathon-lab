// GSI (国土地理院) DEM PNG tiles -> Cesium terrain, without Cesium ion.
// Encoding spec: https://maps.gsi.go.jp/development/demtile.html
//   x = 2^16 R + 2^8 G + B ;  x < 2^23 -> h = x * 0.01 ; x = 2^23 -> NA ; x > 2^23 -> h = (x - 2^24) * 0.01

import { CONFIG } from '../config.js';

const tileCache = new Map(); // key -> Promise<Float32Array|null>

function loadDemTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const url = CONFIG.sources.gsi.dem.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  const p = fetch(url)
    .then((r) => (r.ok ? r.blob() : null))
    .then((blob) => (blob ? createImageBitmap(blob) : null))
    .then((bmp) => {
      if (!bmp) return null;
      const canvas = new OffscreenCanvas(256, 256);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0);
      const px = ctx.getImageData(0, 0, 256, 256).data;
      const out = new Float32Array(256 * 256);
      for (let i = 0; i < out.length; i++) {
        const v = px[i * 4] * 65536 + px[i * 4 + 1] * 256 + px[i * 4 + 2];
        out[i] = v === 8388608 ? NaN : (v < 8388608 ? v : v - 16777216) * 0.01;
      }
      return out;
    })
    .catch(() => { tileCache.delete(key); return null; }); // network error: allow a later retry
  tileCache.set(key, p);
  return p;
}

function lonLatToTilePixel(lon, lat, z) {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return { tx: Math.floor(x), ty: Math.floor(y), px: (x - Math.floor(x)) * 256, py: (y - Math.floor(y)) * 256 };
}

/** Orthometric height (m) from GSI DEM, nearest-pixel. Returns 0 where no data (sea / outside Japan). */
export async function demHeight(lon, lat, z = CONFIG.sources.gsi.demMaxZoom) {
  const { tx, ty, px, py } = lonLatToTilePixel(lon, lat, z);
  const tile = await loadDemTile(z, tx, ty);
  if (!tile) return 0;
  const h = tile[Math.min(255, Math.floor(py)) * 256 + Math.min(255, Math.floor(px))];
  return Number.isNaN(h) ? 0 : h;
}

/** Ellipsoidal height (m), aligned with PLATEAU 3D Tiles. */
export async function ellipsoidHeight(lon, lat) {
  return (await demHeight(lon, lat)) + CONFIG.geoidHeight;
}

export function createGsiTerrainProvider(Cesium, { size = 33, minLevel = 9 } = {}) {
  const tilingScheme = new Cesium.GeographicTilingScheme();
  const geoid = CONFIG.geoidHeight;
  const flat = new Float32Array(size * size).fill(0);
  return new Cesium.CustomHeightmapTerrainProvider({
    width: size,
    height: size,
    tilingScheme,
    callback: (x, y, level) => {
      if (level < minLevel) return flat;
      const rect = tilingScheme.tileXYToRectangle(x, y, level);
      const west = Cesium.Math.toDegrees(rect.west);
      const north = Cesium.Math.toDegrees(rect.north);
      const dLon = Cesium.Math.toDegrees(rect.width) / (size - 1);
      const dLat = Cesium.Math.toDegrees(rect.height) / (size - 1);
      const z = Math.min(CONFIG.sources.gsi.demMaxZoom, level + 1);
      const jobs = [];
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          jobs.push(demHeight(west + i * dLon, north - j * dLat, z));
        }
      }
      return Promise.all(jobs).then((hs) => {
        const out = new Float32Array(size * size);
        for (let k = 0; k < hs.length; k++) out[k] = hs[k] === 0 ? 0 : hs[k] + geoid;
        return out;
      });
    },
  });
}
