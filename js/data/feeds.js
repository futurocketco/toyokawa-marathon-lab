// Count feeds. The map, the panels and the charts only talk to this interface, so demo data can be
// replaced by real AI-camera data without touching them:
//   has(id, day)                     -> does this feed cover the device on this kind of day?
//   cumulative(id, mode, t, day)     -> [dirA, dirB] counted since 00:00
//   kind(id, mode, day)              -> 'public' | 'sensor' | 'sample' | 'estimate'
//   status(id, t, day)               -> { online, virtual, last } (last = time of the newest interval, s)
import { SPOT_TYPES, SHAPE, rng } from './assumptions.js';

export const MODES = ['ped', 'bike', 'car'];
export const SCHEMA = 'hul.traffic-counts/1';
const DAY = 86400;

/** Splits an hourly series into 1440 whole numbers whose hourly sums stay exactly the same; returns running totals. */
function toMinutes(hourly, key) {
  const rand = rng(key);
  const out = new Float64Array(1441);
  let sum = 0;
  for (let h = 0; h < 24; h++) {
    const prev = hourly[(h + 23) % 24]; const cur = hourly[h]; const next = hourly[(h + 1) % 24];
    const w = [];
    for (let m = 0; m < 60; m++) {
      const x = (m + 0.5) / 60;
      const base = x < 0.5 ? (prev + cur) / 2 + (cur - (prev + cur) / 2) * 2 * x : cur + ((cur + next) / 2 - cur) * 2 * (x - 0.5);
      w.push((base + 1e-6) * (0.55 + 0.9 * rand()));
    }
    const total = w.reduce((a, b) => a + b, 0);
    const n = Math.round(cur);
    let acc = 0;
    for (let m = 0; m < 60; m++) { acc += w[m]; out[h * 60 + m + 1] = sum + Math.round((n * acc) / total); }
    sum += n;
  }
  return out;
}

/** Reproducible demo data. Vehicles follow the road network (census values where they exist). */
export class DemoFeed {
  constructor(spots, net) {
    this.spots = new Map(spots.map((s) => [s.id, s]));
    this.net = net;
    this.cache = new Map();
  }

  has(id) { return this.spots.has(id); }

  hourly(id, mode, day) {
    const s = this.spots.get(id);
    if (mode === 'car') return s.edge == null ? [0, 1].map(() => new Array(24).fill(0)) : this.net.edges[s.edge].demand[day];
    const t = SPOT_TYPES[s.type];
    const total = t[mode] * (day === 'holiday' ? t.holiday : 1);
    // commuting places: more people towards the station in the morning, away from it in the evening
    return [0, 1].map((dir) => SHAPE[day][t.shape].map((w, h) => {
      const bias = day === 'weekday' && t.shape === 'commute' ? (h < 11 ? 0.12 : h >= 16 ? -0.1 : 0) : 0;
      return total * w * (0.5 + (dir ? -bias : bias));
    }));
  }

  minutes(id, mode, dir, day) {
    const key = `${id}/${mode}/${dir}/${day}`;
    let m = this.cache.get(key);
    if (!m) this.cache.set(key, (m = toMinutes(this.hourly(id, mode, day)[dir], key)));
    return m;
  }

  cumulative(id, mode, t, day) {
    const x = Math.max(0, Math.min(1440, t / 60)); const i = Math.floor(x);
    return [0, 1].map((dir) => { const m = this.minutes(id, mode, dir, day); return i >= 1440 ? m[1440] : Math.floor(m[i] + (m[i + 1] - m[i]) * (x - i)); });
  }

  kind(id, mode, day) {
    const s = this.spots.get(id);
    return mode === 'car' && s.edge != null ? this.net.hasDemandKind(this.net.edges[s.edge], day) : 'sample';
  }

  status(id, t) { return { online: true, virtual: true, last: Math.floor(t / 60) * 60 }; }
}

/** Counts from records (CSV / JSON / API), one row per device, interval and direction. */
export class RecordFeed {
  constructor(records, { name = '', kind = 'sample' } = {}) {
    this.name = name;
    this.fileKind = kind;
    this.count = records.length;
    const days = new Map(); // id|day -> date -> rows
    for (const r of records) {
      const k = `${r.id}|${r.day}`;
      if (!days.has(k)) days.set(k, new Map());
      const d = days.get(k);
      if (!d.has(r.date)) d.set(r.date, []);
      d.get(r.date).push(r);
    }
    this.data = new Map();
    for (const [k, dates] of days) {
      const date = [...dates.keys()].sort().pop(); // newest day of its kind
      const diff = Object.fromEntries(MODES.map((m) => [m, [new Float64Array(1441), new Float64Array(1441)]]));
      let last = 0; let step = 0;
      for (const r of dates.get(date)) {
        const from = r.start / 60; const n = Math.max(1, Math.round(r.sec / 60));
        for (const m of MODES) for (let i = 0; i < n; i++) { const q = Math.floor(from) + i + 1; if (q <= 1440) diff[m][r.dir][q] += r[m] / n; }
        last = Math.max(last, Math.min(DAY, r.start + r.sec)); step = Math.max(step, r.sec);
      }
      for (const m of MODES) for (const a of diff[m]) for (let i = 1; i <= 1440; i++) a[i] += a[i - 1];
      this.data.set(k, { date, last, step, cum: diff });
    }
    this.devices = new Set(records.map((r) => r.id));
  }

  has(id, day) { return this.data.has(`${id}|${day}`); }
  cumulative(id, mode, t, day) {
    const x = Math.max(0, Math.min(1440, t / 60)); const i = Math.min(1439, Math.floor(x));
    return this.data.get(`${id}|${day}`).cum[mode].map((a) => Math.round(a[i] + (a[i + 1] - a[i]) * (x - i)));
  }
  kind() { return this.fileKind; }
  status(id, t, day) {
    const d = this.data.get(`${id}|${day}`);
    const last = Math.min(d.last, Math.floor(t / d.step) * d.step);
    return { online: t - last <= Math.max(600, 2 * d.step), virtual: this.fileKind !== 'sensor', last, date: d.date };
  }
}

/** Demo data underneath, imported records on top for the devices they cover. */
export class FeedStack {
  constructor(base) { this.base = base; this.top = null; }
  pick(id, day) { return this.top?.has(id, day) ? this.top : this.base; }
  cumulative(id, mode, t, day) { return this.pick(id, day).cumulative(id, mode, t, day); }
  kind(id, mode, day) { return this.pick(id, day).kind(id, mode, day); }
  status(id, t, day) { return this.pick(id, day).status(id, t, day); }

  /** Counted in the last `sec` seconds (reaches back over midnight into a day of the same kind). */
  last(id, mode, sec, t, day) {
    const now = this.cumulative(id, mode, t, day);
    const from = t - sec;
    if (from >= 0) { const p = this.cumulative(id, mode, from, day); return [now[0] - p[0], now[1] - p[1]]; }
    const end = this.cumulative(id, mode, DAY, day); const p = this.cumulative(id, mode, DAY + from, day);
    return [now[0] + end[0] - p[0], now[1] + end[1] - p[1]];
  }

  /** Totals per bin over the whole day: [{from, a, b, n}]. */
  bins(id, mode, sec, day) {
    const out = []; let p = [0, 0];
    for (let s = 0; s < DAY; s += sec) { const c = this.cumulative(id, mode, s + sec, day); out.push({ from: s, a: c[0] - p[0], b: c[1] - p[1], n: c[0] + c[1] - p[0] - p[1] }); p = c; }
    return out;
  }
}

// ---------- import / export ----------
const FIELD = { ped: 'pedestrian', bike: 'bicycle', car: 'vehicle' };

/** Accepts { schema, data_kind, records: [...] }, a bare array, or CSV text with the same column names. */
export function parseRecords(text, spots) {
  const byId = new Map(spots.flatMap((s) => [[s.id, s.id], [s.cam, s.id]]));
  let rows; let dataKind;
  if (/^\s*[[{]/.test(text)) {
    const j = JSON.parse(text);
    rows = Array.isArray(j) ? j : j.records; dataKind = j.data_kind;
    if (!Array.isArray(rows)) throw new Error('records がありません');
  } else {
    const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
    const head = lines.shift().split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
    rows = lines.map((l) => { const c = l.split(',').map((s) => s.trim().replace(/^"|"$/g, '')); return Object.fromEntries(head.map((h, i) => [h, c[i]])); });
    dataKind = rows[0]?.data_kind;
  }
  for (const k of ['device_id', 'interval_start', ...Object.values(FIELD)]) if (rows.length && !(k in rows[0])) throw new Error(`列 ${k} がありません`);
  const records = []; let unknown = 0;
  for (const [i, r] of rows.entries()) {
    const id = byId.get(String(r.device_id));
    if (!id) { unknown++; continue; }
    const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?/.exec(r.interval_start); // local (JST) wall time
    if (!m) throw new Error(`${i + 1}件目: interval_start は 2026-04-01T08:00:00+09:00 の形式で指定してください`);
    const dow = new Date(Date.UTC(+m[1], m[2] - 1, +m[3])).getUTCDay();
    const day = ['weekday', 'holiday'].includes(r.day_type) ? r.day_type : dow === 0 || dow === 6 ? 'holiday' : 'weekday';
    const rec = { id, date: `${m[1]}-${m[2]}-${m[3]}`, day, start: +m[4] * 3600 + +m[5] * 60 + +(m[6] || 0), sec: Number(r.interval_sec) || 60, dir: String(r.direction) === 'B' ? 1 : 0 };
    for (const k of MODES) { const v = Number(r[FIELD[k]] || 0); if (!(v >= 0)) throw new Error(`${i + 1}件目: ${FIELD[k]} が数値ではありません`); rec[k] = v; }
    records.push(rec);
  }
  if (!records.length) throw new Error('対応するデバイスIDのデータがありません');
  return { records, unknown, kind: dataKind === 'sensor' ? 'sensor' : 'sample', declared: dataKind === 'sensor' || dataKind === 'sample' };
}

export function exportRecords(feed, spots, day, date, sec = 900, until = DAY) {
  const pad = (n) => String(n).padStart(2, '0');
  const records = [];
  for (const s of spots) {
    const b = Object.fromEntries(MODES.map((m) => [m, feed.bins(s.id, m, sec, day)]));
    b.ped.forEach((x, i) => {
      if (x.from + sec > until) return;
      for (const [d, k] of [['A', 'a'], ['B', 'b']]) {
        records.push({ device_id: s.cam, interval_start: `${date}T${pad(Math.floor(x.from / 3600))}:${pad((x.from % 3600) / 60)}:00+09:00`, interval_sec: sec, direction: d, day_type: day, pedestrian: b.ped[i][k], bicycle: b.bike[i][k], vehicle: b.car[i][k] });
      }
    });
  }
  return records;
}
export function toCsv(records, dataKind) {
  const cols = [...Object.keys(records[0]), 'data_kind'];
  return [cols.join(','), ...records.map((r) => cols.map((c) => (c === 'data_kind' ? dataKind : r[c])).join(','))].join('\n');
}
