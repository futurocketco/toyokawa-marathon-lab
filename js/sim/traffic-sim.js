// State of the SIMULATION tab: the chosen scenario, the rows of the custom editor and the detour model behind them.
import { DetourModel } from './detour.js';
import { officialRules, eventRules, himekaidoRules, HIME_CHOICE, customRow, customRule, rowsFrom, SCENARIOS } from './scenario.js';

export class Simulation {
  constructor(net, regulation, bus) {
    Object.assign(this, { net, regulation, bus, scenario: 'event2025', himeFull: false, rows: [] });
    this.model = new DetourModel(net, () => this.rules());
    this.patterns = [false, true].map((full) => new DetourModel(net, () => this.rulesFor(full))); // Himekaido one lane / fully closed, for the comparison
    const drop = () => { if (this.releaseMode !== regulation.releaseMode) this.changed(); };
    this.releaseMode = regulation.releaseMode; bus.on('regulation:changed', drop);
  }
  rules() {
    return (this._rules ??= this.scenario === 'custom' ? this.rows.map((r) => customRule(this.net, r)) : this.rulesFor(this.himeFull));
  }
  rulesFor(full) {
    const { net, regulation, scenario } = this; const make = { event2025: eventRules, himekaido: himekaidoRules }[scenario];
    return make ? ((this._pattern ??= [])[+full] ??= make(net, regulation, full)) : [];
  }
  get hasChoice() { return HIME_CHOICE.includes(this.scenario); }
  changed() { this.releaseMode = this.regulation.releaseMode; this._rules = this._pattern = null; this.bus.emit('sim:changed', this); }
  at(t, day) { return this.model.at(t, day); }

  setScenario(id) { if (SCENARIOS[id]) { this.scenario = id; this.changed(); } }
  setFull(on) { this.himeFull = on; this.changed(); }
  /** Clicking a road in the editor adds it; clicking it again removes it. */
  toggleEdge(e) {
    const i = this.rows.findIndex((r) => r.type !== 'asis' && r.edges.includes(e.id));
    if (i >= 0) this.rows.splice(i, 1);
    else { const last = this.rows.at(-1); this.rows.push(customRow(this.net, e, last && { start: last.start, end: last.end })); }
    this.changed(); return i < 0;
  }
  copyOfficial() { this.rows = rowsFrom(this.net, officialRules(this.net, this.regulation)); this.changed(); }
  setRow(id, patch) { const r = this.rows.find((x) => x.id === id); if (r) { Object.assign(r, patch); this.changed(); } }
  removeRow(id) { this.rows = this.rows.filter((r) => r.id !== id); this.changed(); }
  clear() { this.rows = []; this.changed(); }
}
