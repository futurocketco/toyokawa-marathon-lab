// Camera count feeds. The UI only talks to this interface, so a simulated feed can be swapped for
// real edge-AI devices without touching the layer or the panel:
//
//   kind                     'simulation' | 'sample' | 'measured'
//   courseIds                ids matching `per` below
//   countAt(camId, t)        -> { total, per: number[] | null }   cumulative passes up to t (s of day)
//   toRecords(tMax)          -> { schema, source, ..., records[] }  (docs/ARCHITECTURE.md)
//
// Devices report anonymous interval counts only: no images, no faces, no bib numbers.

export const SCHEMA = 'tml.camera-counts/1';
export const EVENT_DATE = '2025-11-16';
const INTERVAL = 60;

const upperBound = (arr, t) => {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= t) lo = m + 1; else hi = m; }
  return lo;
};
const pad = (n) => String(n).padStart(2, '0');
const toIso = (sec) => `${EVENT_DATE}T${pad(Math.floor(sec / 3600))}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}+09:00`;
/** ISO timestamp -> seconds of day in Japan time; NaN when it is not on the event date. */
const fromIso = (iso) => {
  const t = (Date.parse(iso) - Date.parse(`${EVENT_DATE}T00:00:00+09:00`)) / 1000;
  return t >= 0 && t < 86400 ? t : NaN;
};

/** Passes computed from the runner simulation (every pass is detected: no miss / double count model). */
export class SimCameraFeed {
  constructor(cameras, sim, intersections) {
    this.kind = 'simulation';
    this.courseIds = sim.courses.map((c) => c.id);
    this.times = new Map();
    for (const cam of cameras) {
      const passes = intersections.find((x) => x.id === cam.intersection_id)?.passes || [];
      const per = sim.courses.map(() => []);
      for (const { ci, s } of passes) {
        for (let i = 0; i < sim.n; i++) {
          if (sim.course[i] === ci && sim.dnfS[i] >= s) per[ci].push(sim.timeAt(i, s));
        }
      }
      this.times.set(cam.id, per.map((a) => Float64Array.from(a).sort()));
    }
  }

  countAt(camId, t) {
    const per = (this.times.get(camId) || []).map((a) => upperBound(a, t));
    return { total: per.reduce((a, b) => a + b, 0), per };
  }

  /** Export in the format a device would send: one record per camera and minute, up to tMax. */
  toRecords(tMax) {
    const records = [];
    for (const id of this.times.keys()) {
      let prev = this.countAt(id, 10 * 3600 - 1);
      for (let t = 10 * 3600; t + INTERVAL <= tMax; t += INTERVAL) {
        const cur = this.countAt(id, t + INTERVAL);
        const count = cur.total - prev.total;
        if (count) {
          const by = {};
          this.courseIds.forEach((c, k) => { const d = cur.per[k] - prev.per[k]; if (d) by[c] = d; });
          records.push({ camera_id: id, ts: toIso(t), interval_sec: INTERVAL, count, by_course: by });
        }
        prev = cur;
      }
    }
    return { schema: SCHEMA, source: 'simulation', event_date: EVENT_DATE, records };
  }
}

/** Interval records from devices (or a recorded sample). `ts` is the interval start. */
export class RecordCameraFeed {
  constructor(json, cameras, courseIds) {
    if (json?.schema !== SCHEMA || !Array.isArray(json.records)) throw new Error(`expected schema ${SCHEMA}`);
    this.json = json;
    // anything not explicitly produced by devices is shown as sample data, never as a measurement
    this.kind = json.source === 'device' ? 'measured' : 'sample';
    this.courseIds = courseIds;
    this.rows = new Map(cameras.map((c) => [c.id, []]));
    const seen = new Set();
    for (const r of json.records) {
      const rows = this.rows.get(r.camera_id);
      const end = fromIso(r.ts) + Number(r.interval_sec);
      const key = `${r.camera_id}|${r.ts}`;
      if (!rows || !Number.isFinite(end) || !(r.count >= 0) || seen.has(key)) continue; // unknown camera, bad row or re-sent record
      seen.add(key);
      rows.push({ end, count: Number(r.count), by: r.by_course });
    }
    this.hasCourse = [...this.rows.values()].flat().every((r) => r.by);
    for (const rows of this.rows.values()) {
      rows.sort((a, b) => a.end - b.end);
      let total = 0;
      const per = courseIds.map(() => 0);
      for (const r of rows) {
        total += r.count;
        courseIds.forEach((c, k) => { per[k] += Number(r.by?.[c]) || 0; });
        r.cum = total;
        r.per = per.slice();
      }
      rows.ends = rows.map((r) => r.end);
    }
  }

  countAt(camId, t) {
    const rows = this.rows.get(camId);
    const k = rows ? upperBound(rows.ends, t) : 0;
    const zero = this.courseIds.map(() => 0);
    if (!k) return { total: 0, per: this.hasCourse ? zero : null };
    return { total: rows[k - 1].cum, per: this.hasCourse ? rows[k - 1].per : null };
  }

  toRecords() { return this.json; }
}

/** Loads data/camera-counts.<name>.json (this site only, so a link cannot inject foreign "measurements"). */
export async function loadRecordFeed(name, cameras, courseIds) {
  if (!/^[\w-]+$/.test(name)) throw new Error('invalid feed name');
  const res = await fetch(`data/camera-counts.${name}.json`);
  if (!res.ok) throw new Error(`feed ${name}: HTTP ${res.status}`);
  return new RecordCameraFeed(await res.json(), cameras, courseIds);
}
