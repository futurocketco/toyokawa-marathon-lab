// MARATHON tab: course, 3,200 runners, regulation and people-counting cameras of the 2025 event.
import { courseLayer } from '../layers/course.js';
import { poiLayer } from '../layers/poi.js';
import { regulationLayer } from '../layers/regulation.js';
import { runnersLayer } from '../layers/runners.js';
import { camerasLayer } from '../layers/cameras.js';
import { SimCameraFeed, loadRecordFeed } from '../sim/camera-feed.js';
import { initCameraPanel, renderCameraSelection, updateCameraSelection } from '../ui/camera-ui.js';
import * as ui from '../ui/panels.js';
import * as simui from '../ui/sim-ui.js';

const H = 3600; const $ = (s) => document.querySelector(s);
export const marathonLayers = [regulationLayer, courseLayer, runnersLayer, poiLayer, camerasLayer]; // runners use the geometry of the course layer

export const marathonTab = {
  id: 'marathon',

  init(app) {
    this.app = app;
    $('#displaySeg').addEventListener('click', (e) => { if (e.target.dataset.display) this.setDisplay(e.target.dataset.display); });
  },

  /** Course / regulation / both */
  setDisplay(mode) {
    document.querySelectorAll('#displaySeg button').forEach((b) => b.classList.toggle('on', b.dataset.display === mode));
    this.app.applyLayer('courses', mode !== 'regulation'); this.app.applyLayer('regulation', mode !== 'course');
    poiLayer.setFilter?.(mode === 'course' ? 'course' : 'all');
  },
  onLayer(id, on) {
    if (id === 'regulation') $('#regCard').hidden = !on;
    if (id === 'cameras') { $('#camCard').hidden = !on || !camerasLayer.feed; if (!on && this.app.selection?.kind === 'camera') this.app.select(null); }
  },
  timeline: (title) => ({ min: 9 * H, max: 13 * H, from: 9.5 * H, to: 12.5 * H, every: 0.5, title, marks: simui.MARKS, speeds: [1, 10, 30, 60, 120], seconds: true }),

  /** After all layers are loaded. */
  async ready(params) {
    const { app } = this; const { bus, clock } = app;
    ui.renderCourseList(courseLayer.courses, bus);
    const sim = runnersLayer.sim; app.runnerSim = sim;
    if (sim) {
      // intersections on the course: passes, expected counts and last-runner estimate
      const geoms = runnersLayer.geoms;
      const xs = poiLayer.features.filter((f) => f.properties.kind === 'intersection').map((f) => {
        const [lon, lat] = f.geometry.coordinates;
        const passes = [];
        geoms.forEach((g, ci) => g.passesNear(lon, lat, 30).forEach((s) => passes.push({ ci, s })));
        const expected = passes.reduce((a, ps) => a + sim.passTotal(ps.ci, ps.s), 0);
        const lastPass = passes.length ? Math.max(...passes.map((ps) => sim.lastPassTime(ps.ci, ps.s))) : NaN;
        const perCourse = [...new Set(passes.map((ps) => ps.ci))].map((ci) => ({
          name: `${sim.courses[ci].props.nominal_km}K`,
          last: Math.max(...passes.filter((ps) => ps.ci === ci).map((ps) => sim.lastPassTime(ci, ps.s))),
        }));
        // official release = latest scheduled end of the closures touching this junction
        const kx = 111320 * Math.cos((lat * Math.PI) / 180);
        const regs = regulationLayer.items.filter((it) => it.props.type !== 'open'
          && it.base.some(([a, b]) => Math.hypot((a - lon) * kx, (b - lat) * 110540) < 30));
        const official = regs.length ? Math.max(...regs.map((r) => r.officialEnd)) : null;
        const regLabel = regs.length ? [...new Set(regs.map((r) => (r.props.type === 'one-lane' ? '片側規制' : '通行止め')))].join('・') : '';
        return { id: f.properties.id, name: f.properties.name, coordSourceLabel: f.properties.coordSourceLabel, passes, expected, lastPass, perCourse, official, regLabel };
      });
      app.intersections = xs;
      regulationLayer.computeEstimates(sim, geoms);
      simui.initSimPanel({
        sim, intersections: xs.filter((x) => x.passes.length), courses: courseLayer.courses, bus,
        onSelectPoi: (x) => app.select({ kind: 'poi', x }),
        packStats: () => runnersLayer.stats,
      });
    }
    if (sim && camerasLayer.ready) {
      // Camera counts come from a feed: simulated passes by default, or a record file (?feed=<name>)
      let feed = new SimCameraFeed(camerasLayer.cameras, sim, app.intersections);
      if (params.get('feed')) {
        try { feed = await loadRecordFeed(params.get('feed'), camerasLayer.cameras, sim.courses.map((c) => c.id)); }
        catch (err) { console.warn('[camera feed] using simulation:', err.message); }
      }
      camerasLayer.setFeed(feed);
      runnersLayer.labelObstacles = () => camerasLayer.boxes();
      initCameraPanel(camerasLayer, bus, (id) => app.select({ kind: 'camera', id }));
      app.cameras = camerasLayer;
    }
    if (regulationLayer.ready) simui.initRegulationPanel(regulationLayer, clock, bus);
  },
  open(params) { // once, when the page starts on this tab
    const asked = params.get('display');
    this.setDisplay(params.get('reg') === '1' ? 'both' : ['course', 'regulation', 'both'].includes(asked) ? asked : 'course');
    if (camerasLayer.byId?.(params.get('cam'))) this.app.select({ kind: 'camera', id: params.get('cam') });
  },

  // ---------- selection ----------
  render(sel) {
    if (sel.kind === 'camera') return renderCameraSelection(camerasLayer, sel.id);
    if (sel.kind === 'regulation') return simui.renderRegulationSelection(regulationLayer, sel.id);
    if (sel.kind === 'poi') return simui.renderPoiSelection(sel.x, runnersLayer.sim, this.app.clock.time);
    return null;
  },
  marked(sel) { if (camerasLayer.ready) camerasLayer.select(sel?.kind === 'camera' ? sel.id : null); },
  tick(t) {
    const { selection } = this.app;
    if (selection?.kind === 'camera') updateCameraSelection(camerasLayer, selection.id, t); // in place: keeps hover / open table
    else if (['regulation', 'poi'].includes(selection?.kind)) this.app.renderSelection();
  },
  click(position) {
    const cam = camerasLayer.hitTest(position); // before scene.pick: runners may cover the chip
    return cam ? { kind: 'camera', id: cam } : undefined;
  },
  /** A picked map feature (course point, regulation line, intersection). */
  feature(p) {
    if (p.kind === 'regulation') return { kind: 'regulation', id: p.id };
    if (p.kind === 'intersection' && this.app.intersections) { const x = this.app.intersections.find((i) => i.id === p.id); return x ? { kind: 'poi', x } : null; }
    if (p.kind === 'km') {
      return { kind: 'static', html: `<div class="sel-kind">KM MARKER · ${p.course.toUpperCase()}</div><div class="sel-name">${p.km} km 地点</div>
        途中制限時刻: <b>${p.cutoff || '—'}</b> <span class="tag-off">公式</span><br><small>位置は再現ルート上の推定</small>` };
    }
    return { kind: 'static', html: `<div class="sel-kind">${(p.kind || '').toUpperCase()}</div><div class="sel-name">${p.name_ja || p.name}</div>
      対象コース: ${(p.courses || []).join(' / ')}${p.note ? `<br>${p.note}` : ''}<br><small>座標: ${p.coordSourceLabel || '—'}</small>` };
  },
};
