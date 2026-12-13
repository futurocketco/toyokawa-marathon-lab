// Bakes GSI DEM PNG tiles into data/terrain.bin.gz so the app needs no DEM requests at runtime.
//   node tools/build_terrain.mjs
// File (gzip): per grid int16 row deltas in 0.1 m, rows north -> south. Grid definitions are in js/core/terrain-gsi.js.
import { inflateSync, gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { GRIDS } from '../js/core/terrain-grids.js';

/** Minimal decoder for the 8-bit RGB(A) PNGs served by GSI. */
function decodePng(buf) {
  let p = 8; let w = 0; let h = 0; let ch = 3; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p); const type = buf.toString('latin1', p + 4, p + 8); const d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || (d[9] !== 2 && d[9] !== 6) || d[12]) throw new Error('unsupported PNG'); ch = d[9] === 6 ? 4 : 3; }
    if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)); const st = w * ch; const out = Buffer.alloc(st * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)];
    for (let x = 0; x < st; x++) {
      const a = x >= ch ? out[y * st + x - ch] : 0; const b = y ? out[(y - 1) * st + x] : 0; const c = x >= ch && y ? out[(y - 1) * st + x - ch] : 0;
      let pr = 0;
      if (f === 1) pr = a; else if (f === 2) pr = b; else if (f === 3) pr = (a + b) >> 1;
      else if (f === 4) { const q = a + b - c; const pa = Math.abs(q - a); const pb = Math.abs(q - b); const pc = Math.abs(q - c); pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * st + x] = raw[y * (st + 1) + 1 + x] + pr;
    }
  }
  return { w, ch, out };
}
const cache = new Map();
async function tile(z, x, y) {
  const r = await fetch(`https://cyberjapandata.gsi.go.jp/xyz/dem_png/${z}/${x}/${y}.png`);
  if (r.status === 404) return null; // sea
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return decodePng(Buffer.from(await r.arrayBuffer()));
}
async function height(lon, lat, z) {
  const n = 2 ** z * 256; const s = Math.sin((lat * Math.PI) / 180);
  const px = Math.floor(((lon + 180) / 360) * n); const py = Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n);
  const key = `${px >> 8}/${py >> 8}`;
  if (!cache.has(z + key)) cache.set(z + key, await tile(z, px >> 8, py >> 8));
  const t = cache.get(z + key); if (!t) return 0;
  const i = ((py & 255) * t.w + (px & 255)) * t.ch; const v = t.out[i] * 65536 + t.out[i + 1] * 256 + t.out[i + 2];
  return v === 8388608 ? 0 : (v < 8388608 ? v : v - 16777216) * 0.01;
}
const parts = [];
for (const g of GRIDS) {
  const a = new Int16Array(g.nx * g.ny);
  for (let j = 0; j < g.ny; j++) { let prev = 0; for (let i = 0; i < g.nx; i++) { const v = Math.round((await height(g.west + i * g.step, g.north - j * g.step, g.z)) * 10); a[j * g.nx + i] = v - prev; prev = v; } }
  parts.push(Buffer.from(a.buffer));
}
const gz = gzipSync(Buffer.concat(parts), { level: 9 });
writeFileSync(new URL('../data/terrain.bin.gz', import.meta.url), gz);
console.log('tiles', cache.size, 'bytes', gz.length);
