/* Rolling raw-sample recorder: keeps the last maxMs of devicemotion + deviceorientation, regardless of detections. */
(function (g) {
  const SG = g.SG || (g.SG = {});
  class Recorder {
    constructor(maxMs) { this.maxMs = maxMs || 60000; this.m = []; this.o = []; this.events = []; this.nm = 0; this.no = 0; this.hzHist = []; }
    motion(t, iv, a, u, r) {
      this.nm++;
      this.m.push([+t.toFixed(1), iv == null ? null : +iv.toFixed(4), +a[0].toFixed(3), +a[1].toFixed(3), +a[2].toFixed(3),
        u ? +u[0].toFixed(3) : null, u ? +u[1].toFixed(3) : null, u ? +u[2].toFixed(3) : null, +r[0].toFixed(1), +r[1].toFixed(1), +r[2].toFixed(1)]);
      const cut = t - this.maxMs;
      while (this.m.length && this.m[0][0] < cut) this.m.shift();
      while (this.o.length && this.o[0][0] < cut) this.o.shift();
      while (this.events.length && this.events[0].tEnd < cut) this.events.shift();
    }
    orientation(t, al, be, ga, abs) { this.no++; this.o.push([+t.toFixed(1), al == null ? null : +al.toFixed(1), be == null ? null : +be.toFixed(1), ga == null ? null : +ga.toFixed(1), abs ? 1 : 0]); }
    event(ev) { this.events.push(ev); }
    clear() { this.m = []; this.o = []; this.events = []; }
    hz() { const n = this.m.length; if (n < 10) return 0; const dt = (this.m[n - 1][0] - this.m[Math.max(0, n - 301)][0]) / 1000; return dt > 0 ? (Math.min(n, 301) - 1) / dt : 0; }
    // trim: keep only rows within +-padMs of recorded events
    snapshot(trim, padMs) {
      const pad = padMs == null ? 1000 : padMs;
      let m = this.m, o = this.o;
      if (trim && this.events.length) {
        const keep = t => this.events.some(e => t >= e.tStart - pad && t <= e.tEnd + pad);
        m = m.filter(r => keep(r[0])); o = o.filter(r => keep(r[0]));
      }
      return { motionCols: ['t_ms(event.timeStamp)', 'interval(raw as reported)', 'ax', 'ay', 'az (accelerationIncludingGravity m/s2)', 'ux', 'uy', 'uz (acceleration m/s2)', 'alpha (rotationRate about X, short axis)', 'beta (rotationRate about Y, long axis nose-tail)', 'gamma (rotationRate about Z, screen normal)'],
        motion: m, oriCols: ['t_ms', 'alpha (orientation, compass)', 'beta (orientation, front-back tilt)', 'gamma (orientation, left-right tilt)', 'absolute'], orientation: o, events: this.events };
    }
  }
  SG.Recorder = Recorder;
  if (typeof module !== 'undefined') module.exports = Recorder;
})(typeof window !== 'undefined' ? window : globalThis);
