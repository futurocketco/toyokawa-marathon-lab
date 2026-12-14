// Vehicle counts from edge-AI cameras (docs/ARCHITECTURE.md): JSON tml.traffic-counts/1, or CSV / JSON with the columns
// of Higashikurume Urban Lab. Anonymous interval counts only: no images, no number plates.
// Counts of normal days replace the census / assumption for the road they belong to; counts of an event day are
// never mixed into the normal traffic: they are kept apart to check the simulation against.
import { bearing, angleDiff } from './road-network.js';

export const SCHEMA = 'tml.traffic-counts/1';
export const DAY_LABEL = { weekday: '平日', holiday: '休日', event: '大会当日' };

function rowsOf(text) {
  if (/^\s*[[{]/.test(text)) {
    const j = JSON.parse(text); const rows = Array.isArray(j) ? j : j.records;
    if (!Array.isArray(rows)) throw new Error('records がありません');
    if (j.schema && j.schema !== SCHEMA && !/traffic-counts\/1$/.test(j.schema)) throw new Error(`schema が ${SCHEMA} ではありません`);
    return { rows, devices: j.devices || [], kind: j.source || j.data_kind, eventDates: j.event_dates || [] };
  }
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim()); const cell = (l) => l.split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
  const head = cell(lines.shift() || ''); const rows = lines.map((l) => { const c = cell(l); return Object.fromEntries(head.map((h, i) => [h, c[i]])); });
  return { rows, devices: [], kind: rows[0]?.data_kind, eventDates: [] };
}

/** spots: registered points (data/traffic-spots.json). A JSON file can also describe its own devices. */
export function parseCounts(text, net, spots) {
  const { rows, devices: own, kind, eventDates } = rowsOf(text); const devices = new Map(); const notes = [];
  for (const s of spots) { const e = net.edges[s.edge]; devices.set(s.id, { id: s.id, name: s.name, e, aDir: 0, days: new Map() }); }
  for (const d of own) {
    const near = net.nearest(Number(d.lon), Number(d.lat));
    if (!near || !(near.d <= 40)) { notes.push(`${d.id}: 主要道路から40m以内にありません`); continue; }
    if (!Number.isFinite(Number(d.bearing_a))) { notes.push(`${d.id}: bearing_a がありません`); continue; }
    const { e, seg } = near; // direction A of the device -> direction 0 / 1 of the road
    devices.set(String(d.id), { id: String(d.id), name: String(d.name || d.id), e, aDir: angleDiff(Number(d.bearing_a), bearing(e.g[seg], e.g[seg + 1])) <= 90 ? 0 : 1, days: new Map() });
  }
  let used = 0; const seen = new Set();
  for (const r of rows) {
    const d = devices.get(String(r.device_id)); const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?(?:\+09:00)?$/.exec(r.interval_start); // Japan time
    const n = r.vehicle ?? r.vehicles ?? (r.small != null || r.large != null ? Number(r.small || 0) + Number(r.large || 0) : NaN); const sec = Number(r.interval_sec);
    const key = `${r.device_id}|${r.interval_start}|${r.direction}`;
    if (!d || !m || n === '' || !(Number(n) >= 0) || !(sec > 0) || !['A', 'B'].includes(r.direction) || seen.has(key)) continue;
    const dir = r.direction === 'A' ? d.aDir : 1 - d.aDir; if (d.e.one && dir === 1) continue;
    seen.add(key); used++; const date = `${m[1]}-${m[2]}-${m[3]}`; const dow = new Date(Date.UTC(+m[1], m[2] - 1, +m[3])).getUTCDay();
    const type = DAY_LABEL[r.day_type] ? r.day_type : eventDates.includes(date) ? 'event' : dow === 0 || dow === 6 ? 'holiday' : 'weekday';
    const k = `${type}|${date}`; if (!d.days.has(k)) d.days.set(k, []);
    d.days.get(k).push({ from: +m[4] * 3600 + +m[5] * 60 + +(m[6] || 0), sec, dir, n: Number(n) });
  }
  if (!used) throw new Error('使える計測データがありません（device_id・interval_start・interval_sec・direction・vehicle を確認してください）');
  const list = [...devices.values()].filter((d) => d.days.size);
  // anything not explicitly declared as produced by cameras is shown as sample data, never as a measurement
  return { kind: ['device', 'sensor'].includes(kind) ? 'sensor' : 'sample', devices: list, used, skipped: rows.length - used, notes };
}

export async function loadCounts(name, net, spots) { // this site only, so a link cannot inject foreign "measurements"
  if (!/^[\w-]+$/.test(name)) throw new Error('invalid name');
  const res = await fetch(`data/traffic-counts.${name}.json`); if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseCounts(await res.text(), net, spots);
}

/** Vehicles / h of one direction per bin, averaged over all days of that type; null where nothing was measured. */
export function countSeries(device, type, dir, t0 = 0, t1 = 86400, step = 3600) {
  const days = [...device.days].filter(([k]) => k.startsWith(`${type}|`)).map(([, v]) => v);
  return Array.from({ length: Math.round((t1 - t0) / step) }, (_, i) => {
    const a = t0 + i * step; let n = 0; let cover = 0;
    for (const rs of days) for (const r of rs) { if (r.dir !== dir) continue; const s = Math.min(a + step, r.from + r.sec) - Math.max(a, r.from); if (s > 0) { n += (r.n * s) / r.sec; cover += s; } }
    return cover >= step * 0.9 ? (n * 3600) / cover : null;
  });
}
export const datesOf = (device, type) => [...device.days.keys()].filter((k) => k.startsWith(`${type}|`)).map((k) => k.split('|')[1]).sort();

/** Normal-day counts in the form RoadNetwork.setMeasured() takes. */
export function measuredHours(counts) {
  const hours = new Map();
  for (const d of counts.devices) for (const type of ['weekday', 'holiday']) for (const a of d.e.arcs) { const v = countSeries(d, type, a.dir); if (v.some((x) => x != null)) hours.set(`${a.key}|${type}`, v); }
  return { kind: counts.kind, hours };
}

const pad = (n) => String(n).padStart(2, '0');
/** The volumes currently shown at the points as a CSV in the import format (always declared as sample). */
export function exportCsv(net, spots, day) {
  const date = day === 'weekday' ? '2026-04-01' : '2026-04-05'; const out = ['device_id,interval_start,interval_sec,direction,day_type,vehicle,data_kind'];
  for (const s of spots) for (const a of net.edges[s.edge].arcs) a.e.demand[day][a.dir].forEach((v, h) => out.push(`${s.id},${date}T${pad(h)}:00:00+09:00,3600,${a.dir ? 'B' : 'A'},${day},${Math.round(v)},sample`));
  return `﻿${out.join('\n')}`;
}
