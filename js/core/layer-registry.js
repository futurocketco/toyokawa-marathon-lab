// Minimal layer registry. Every map layer (current and future) implements:
//   { id, label, group, phase, defaultVisible, init(ctx) -> Promise, setVisible(bool), onModeChange?(mode) }
// ctx = { Cesium, viewer, config, bus }
// Future layers (AI sensor sites, flow counts, heatmaps, time playback, course candidates,
// traffic-regulation segments) only need to add a module and call registry.register().

export class LayerRegistry {
  constructor(ctx) {
    this.ctx = ctx;
    this.layers = new Map();
    this.visible = new Map();
  }

  register(layer) {
    if (this.layers.has(layer.id)) throw new Error(`duplicate layer id: ${layer.id}`);
    this.layers.set(layer.id, layer);
    this.visible.set(layer.id, layer.defaultVisible !== false);
    return layer;
  }

  async initAll() {
    for (const layer of this.layers.values()) {
      if (layer.phase && layer.phase > 1) continue; // planned layers are listed but not loaded
      try {
        await layer.init(this.ctx);
        layer.setVisible?.(this.visible.get(layer.id));
        layer.ready = true;
      } catch (err) {
        console.error(`[layer:${layer.id}]`, err);
        layer.error = err;
      }
    }
  }

  setVisible(id, on) {
    const layer = this.layers.get(id);
    if (!layer || !layer.ready) return;
    this.visible.set(id, on);
    layer.setVisible?.(on);
    this.ctx.viewer.scene.requestRender();
  }

  notifyMode(mode) {
    for (const layer of this.layers.values()) if (layer.ready) layer.onModeChange?.(mode);
  }

  list(group) {
    return [...this.layers.values()].filter((l) => !group || l.group === group);
  }
}

/** Tiny event bus for decoupled UI <-> layer messages. */
export function createBus() {
  const handlers = new Map();
  return {
    on(type, fn) { (handlers.get(type) || handlers.set(type, []).get(type)).push(fn); },
    emit(type, payload) { (handlers.get(type) || []).forEach((fn) => fn(payload)); },
  };
}
