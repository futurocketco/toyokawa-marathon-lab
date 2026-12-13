// Terrain from GSI (国土地理院) elevation tiles, baked into one small file so that the ground does not
// have to wait for ~60 DEM tiles (about 6 MB) before it can be refined. No Cesium ion.
// Rebuild with tools/build_terrain.mjs.
import { CONFIG } from '../config.js';
import { GRIDS } from './terrain-grids.js';

const BLEND = 0.006; // deg: the fine grid fades into the coarse one near its border

const ready = (async () => {
  const res = await fetch('data/terrain.bin.gz');
  if (!res.ok) throw new Error(`terrain: HTTP ${res.status}`);
  const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  let offset = 0;
  return GRIDS.map((g) => {
    const data = new Int16Array(buf, offset, g.nx * g.ny);
    offset += data.byteLength;
    for (let j = 0; j < g.ny; j++) for (let i = 1; i < g.nx; i++) data[j * g.nx + i] += data[j * g.nx + i - 1]; // undo row deltas
    return { ...g, data };
  });
})();
ready.catch((err) => console.error('[terrain] using flat ground:', err));

/** Bilinear height (m), clamped to the grid edge. */
function sample(g, lon, lat) {
  const x = Math.max(0, Math.min(g.nx - 1.001, (lon - g.west) / g.step));
  const y = Math.max(0, Math.min(g.ny - 1.001, (g.north - lat) / g.step));
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = x - i;
  const v = y - j;
  const k = j * g.nx + i;
  const d = g.data;
  return ((d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + g.nx] * (1 - u) + d[k + g.nx + 1] * u) * v) / 10;
}

function heightAt([fine, coarse], lon, lat) {
  const inside = Math.min(lon - fine.west, fine.west + (fine.nx - 1) * fine.step - lon, fine.north - lat, lat - (fine.north - (fine.ny - 1) * fine.step));
  if (inside >= BLEND) return sample(fine, lon, lat);
  const c = sample(coarse, lon, lat);
  return inside <= 0 ? c : c + (sample(fine, lon, lat) - c) * (inside / BLEND);
}

/** Ellipsoidal height (m), aligned with PLATEAU 3D Tiles. */
export async function ellipsoidHeight(lon, lat) {
  const grids = await ready.catch(() => null);
  return (grids ? heightAt(grids, lon, lat) : 0) + CONFIG.geoidHeight;
}

export function createGsiTerrainProvider(Cesium, { size = 33 } = {}) {
  const tilingScheme = new Cesium.GeographicTilingScheme();
  return new Cesium.CustomHeightmapTerrainProvider({
    width: size,
    height: size,
    tilingScheme,
    callback: async (x, y, level) => {
      const grids = await ready.catch(() => null);
      const rect = tilingScheme.tileXYToRectangle(x, y, level);
      const west = Cesium.Math.toDegrees(rect.west);
      const north = Cesium.Math.toDegrees(rect.north);
      const dLon = Cesium.Math.toDegrees(rect.width) / (size - 1);
      const dLat = Cesium.Math.toDegrees(rect.height) / (size - 1);
      const out = new Float32Array(size * size).fill(CONFIG.geoidHeight);
      if (grids) {
        for (let j = 0; j < size; j++) {
          for (let i = 0; i < size; i++) out[j * size + i] += heightAt(grids, west + i * dLon, north - j * dLat);
        }
      }
      return out;
    },
  });
}

/** Synchronous (lon, lat) -> ellipsoidal height, for layers that drape many lines at once. */
export async function heightSampler() {
  const grids = await ready.catch(() => null);
  return (lon, lat) => (grids ? heightAt(grids, lon, lat) : 0) + CONFIG.geoidHeight;
}
