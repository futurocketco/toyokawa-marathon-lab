// Writes data/traffic-counts.sample.json: a FORMAT EXAMPLE generated from the simulation with random noise. Not a measurement.
import fs from 'node:fs';
import { RoadNetwork } from '../js/traffic/network.js';
import { runDetour } from '../js/traffic/detour.js';

const dir = new URL('../data/', import.meta.url);
const net = new RoadNetwork(JSON.parse(fs.readFileSync(new URL('traffic.json', dir))));
const reg = JSON.parse(fs.readFileSync(new URL('regulation.geojson', dir))).features.map((f) => f.properties).filter((p) => p.type !== 'open');
const sec = (s) => { const [h, m] = s.split(':').map(Number); return h * 3600 + m * 60; };
let a = 20251116;
const rand = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pad = (n) => String(n).padStart(2, '0');
const devices = [
  { id: 'TRF-S1', name: '姫街道', lon: 137.3600, lat: 34.8296, bearing_a: 105 },
  { id: 'TRF-S2', name: '豊川新城線', lon: 137.36412, lat: 34.8375, bearing_a: 0 },
];
const records = [];
for (const d of devices) {
  const { e } = net.nearest(d.lon, d.lat);
  for (let t = 9 * 3600; t < 13 * 3600; t += 900) {
    const r = runDetour(net, t + 450, new Set(reg.filter((p) => sec(p.start) <= t + 450 && t + 450 < sec(p.end)).map((p) => p.id)));
    for (const arc of e.arcs) {
      const n = Math.round((r.flow.get(arc.key) / 4) * (0.85 + 0.3 * rand())); const large = Math.round(n * 0.06);
      const A = (Math.abs(((arc.start - d.bearing_a + 540) % 360) - 180) <= 90);
      records.push({ device_id: d.id, interval_start: `2025-11-16T${pad(Math.floor(t / 3600))}:${pad((t % 3600) / 60)}:00+09:00`, interval_sec: 900, direction: A ? 'A' : 'B', small: n - large, large });
    }
  }
}
const note = '形式確認用のサンプル。シミュレーション値に乱数を加えて生成したもので、実測ではありません。';
fs.writeFileSync(new URL('traffic-counts.sample.json', dir), `{"schema":"tml.traffic-counts/1","source":"sample","note":"${note}",\n"devices":${JSON.stringify(devices)},\n"records":[\n${records.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`);
console.log(records.length, 'records');
