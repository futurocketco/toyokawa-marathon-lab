// Writes data/traffic-counts.sample.json: a FORMAT EXAMPLE generated from the assumptions with random noise. Not a measurement.
// Four registered points, one weekday, one Sunday and the event day (9-13 h in 15-minute intervals).
import fs from 'node:fs';
import { RoadNetwork } from '../js/data/road-network.js';
import { runDetour } from '../js/sim/detour.js';
import { officialRules } from '../js/sim/scenario.js';
import { rng } from '../js/data/assumptions.js';

const dir = new URL('../data/', import.meta.url);
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, dir)));
const net = new RoadNetwork(read('traffic.json'));
const sec = (s) => { const [h, m] = s.split(':').map(Number); return h * 3600 + m * 60; };
const pad = (n) => String(n).padStart(2, '0');
const items = read('regulation.geojson').features.map(({ properties: p }) => ({ props: p, start: sec(p.start), officialEnd: sec(p.end) }));
const rules = officialRules(net, { items, endOf: (i) => i.officialEnd });
const rand = rng('sample');
const points = read('traffic-spots.json').spots.filter((s) => ['TRF-03', 'TRF-05', 'TRF-09', 'TRF-15'].includes(s.id));
const records = [];
for (const s of points) {
  const { e } = net.nearest(s.lon, s.lat, (x) => (s.ref ? x.ref.split(';').includes(s.ref) : !x.ref));
  const bias = 0.85 + 0.3 * rand();
  const put = (date, type, t, len, flow) => {
    for (const a of e.arcs) {
      const vehicle = Math.round(((flow(a) * len) / 3600) * bias * (0.94 + 0.12 * rand()));
      records.push({ device_id: s.id, interval_start: `${date}T${pad(Math.floor(t / 3600))}:${pad((t % 3600) / 60)}:00+09:00`, interval_sec: len, direction: a.dir ? 'B' : 'A', day_type: type, vehicle });
    }
  };
  for (let h = 0; h < 24; h++) {
    put('2025-11-12', 'weekday', h * 3600, 3600, (a) => net.flow(e, a.dir, (h + 0.5) * 3600, 'weekday'));
    put('2025-11-09', 'holiday', h * 3600, 3600, (a) => net.flow(e, a.dir, (h + 0.5) * 3600, 'holiday'));
  }
  for (let t = 9 * 3600; t < 13 * 3600; t += 900) {
    const r = runDetour(net, t + 450, 'holiday', rules.filter((x) => x.start <= t + 450 && t + 450 < x.end));
    put('2025-11-16', 'event', t, 900, (a) => r.flow[a.key]);
  }
}
const note = '形式確認用のサンプル。仮定値とシミュレーション値に乱数を加えて生成したもので、実測ではありません。';
fs.writeFileSync(new URL('traffic-counts.sample.json', dir), `{"schema":"tml.traffic-counts/1","source":"sample","note":"${note}",\n"records":[\n${records.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`);
console.log(records.length, 'records');
