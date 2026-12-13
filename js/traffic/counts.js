// Vehicle counts from edge-AI cameras: schema tml.traffic-counts/1 (docs/ARCHITECTURE.md). Anonymous interval
// counts only: no images, no number plates. The file describes its own devices, so a new camera needs no code.
import { bearing, angleDiff } from './network.js';

export const SCHEMA = 'tml.traffic-counts/1';

/** Throws a message for the user when the file cannot be used. */
export function parseCounts(json, net) {
  if (json?.schema !== SCHEMA) throw new Error(`schema が ${SCHEMA} ではありません`);
  if (!Array.isArray(json.devices) || !Array.isArray(json.records)) throw new Error('devices と records が必要です');
  const devices = new Map(); const notes = [];
  for (const d of json.devices) {
    const near = net.nearest(Number(d.lon), Number(d.lat));
    if (!near || !(near.d <= 40)) { notes.push(`${d.id}: 主要道路から40m以内にありません`); continue; }
    const { e, seg } = near;
    // direction A of the device -> direction 0 / 1 of the road
    const aDir = angleDiff(Number(d.bearing_a), bearing(e.g[seg], e.g[seg + 1])) <= 90 ? 0 : 1;
    if (!Number.isFinite(Number(d.bearing_a))) { notes.push(`${d.id}: bearing_a がありません`); continue; }
    devices.set(String(d.id), { id: String(d.id), name: String(d.name || d.id), pos: [Number(d.lon), Number(d.lat)], e, aDir, days: new Map() });
  }
  let used = 0; const seen = new Set();
  for (const r of json.records) {
    const d = devices.get(String(r.device_id));
    const m = /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)(?::(\d\d))?(?:\+09:00)$/.exec(r.interval_start); // Japan time
    const n = (Number(r.small) || 0) + (Number(r.large) || 0) || Number(r.vehicles);
    const sec = Number(r.interval_sec);
    const key = `${r.device_id}|${r.interval_start}|${r.direction}`;
    if (!d || !m || !(n >= 0) || !(sec > 0) || !['A', 'B'].includes(r.direction) || seen.has(key)) continue;
    seen.add(key); used++;
    if (!d.days.has(m[1])) d.days.set(m[1], []);
    d.days.get(m[1]).push({ from: +m[2] * 3600 + +m[3] * 60 + +(m[4] || 0), sec, dir: r.direction === 'A' ? d.aDir : 1 - d.aDir, n });
  }
  if (!used) throw new Error('使える計測レコードがありません（device_id・interval_start・direction を確認してください）');
  // anything not explicitly produced by devices is shown as sample data, never as a measurement
  return { kind: json.source === 'device' ? 'measured' : 'sample', devices: [...devices.values()].filter((d) => d.days.size), used, skipped: json.records.length - used, notes };
}

/** Loads data/traffic-counts.<name>.json (this site only, so a link cannot inject foreign "measurements"). */
export async function loadCounts(name, net) {
  if (!/^[\w-]+$/.test(name)) throw new Error('invalid name');
  const res = await fetch(`data/traffic-counts.${name}.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseCounts(await res.json(), net);
}

/** Vehicles per hour in both directions per time bin of a day; null where nothing was measured. */
export function countSeries(device, date, t0, t1, step) {
  return Array.from({ length: Math.round((t1 - t0) / step) }, (_, i) => {
    const a = t0 + i * step; let n = 0; const cover = [0, 0];
    for (const r of device.days.get(date) || []) {
      const s = Math.min(a + step, r.from + r.sec) - Math.max(a, r.from);
      if (s > 0) { n += (r.n * s) / r.sec; cover[r.dir] += s; }
    }
    return Math.max(...cover) >= step * 0.9 ? (n * 3600) / step : null;
  });
}
