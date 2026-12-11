// Simulation clock (seconds since 00:00 local event time). Independent of Cesium's clock so the
// same time can drive runners, regulation state and — later — measured AI-device data playback.

export class SimClock {
  constructor(bus, { time = 10 * 3600 + 25 * 60, min = 9 * 3600, max = 13 * 3600, speed = 60, playing = true } = {}) {
    Object.assign(this, { bus, time, min, max, speed, playing });
    this._last = null;
    this._lastEmit = 0;
  }

  /** Advance by real elapsed time; call once per rendered frame. */
  tick(nowMs) {
    if (this._last == null) this._last = nowMs;
    const dt = Math.min(0.25, (nowMs - this._last) / 1000);
    this._last = nowMs;
    if (this.playing) {
      this.time += dt * this.speed;
      if (this.time >= this.max) { this.time = this.max; this.playing = false; this.bus.emit('clock:state', this); }
    }
    this.bus.emit('clock:frame', this.time);
    if (nowMs - this._lastEmit > 200) { this._lastEmit = nowMs; this.bus.emit('clock:tick', this.time); }
  }

  set(time) {
    this.time = Math.max(this.min, Math.min(this.max, time));
    this.bus.emit('clock:tick', this.time);
    this.bus.emit('clock:state', this);
  }

  play(on = !this.playing) {
    if (on && this.time >= this.max) this.time = this.min;
    this.playing = on;
    this.bus.emit('clock:state', this);
  }

  setSpeed(x) { this.speed = x; this.bus.emit('clock:state', this); }
}
