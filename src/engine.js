/* Throw detection + rotation integration.
 *
 * Why not just integrate alpha/beta/gamma separately?  A varial kickflip rolls the board about ITS OWN long axis while
 * it shoves about the WORLD vertical axis.  In body axes the shove rate leaks into body-X/Z as the board rolls
 * (omega_z_body = w_world * cos(roll)), so per-axis sums cancel (a 360 roll + 180 shove integrates to ~0 yaw!).
 * Instead we integrate Euler angles of an intrinsic Z(yaw) X(pitch) Y(roll) sequence where yaw is about the world
 * vertical and roll is about the board's long axis, seeded from the pre-toss gravity direction:
 *     R(body->world) = Rz(psi) Rx(theta) Ry(phi)
 *     psi'   = (cos(phi) wz - sin(phi) wx) / cos(theta)
 *     theta' = cos(phi) wx + sin(phi) wz
 *     phi'   = wy - sin(theta) psi'
 * with body rates wx=beta, wy=gamma, wz=alpha (deg/s -> rad/s). Naive per-axis sums are kept for debug.
 *
 * Input sample: { t: ms, a:[x,y,z] accelerationIncludingGravity (m/s^2), u:[x,y,z]|null, r:[alpha,beta,gamma] deg/s }
 */
(function (g) {
  const SG = g.SG || (g.SG = {});
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const hyp = v => Math.hypot(v[0], v[1], v[2]);

  function deriv(p, w) {
    const cph = Math.cos(p.ph), sph = Math.sin(p.ph);
    let cth = Math.cos(p.th);
    if (Math.abs(cth) < 0.15) cth = cth < 0 ? -0.15 : 0.15;     // gimbal guard (board pitched ~90deg)
    const psi = (cph * w[2] - sph * w[0]) / cth;
    const th = cph * w[0] + sph * w[2];
    const ph = w[1] - Math.sin(p.th) * psi;
    return { psi, th, ph };
  }
  function advance(p, w, h) {
    const k1 = deriv(p, w);
    const mid = { psi: p.psi + k1.psi * h / 2, th: p.th + k1.th * h / 2, ph: p.ph + k1.ph * h / 2 };
    const k2 = deriv(mid, w);
    p.psi += k2.psi * h; p.th += k2.th * h; p.ph += k2.ph * h;
  }

  class Engine {
    constructor(cfg, handlers) { this.cfg = cfg; this.h = handlers || {}; this.reset(); }
    setConfig(cfg) { this.cfg = cfg; }
    setOrientation(o) { this.lastOri = o; }
    reset() {
      this.buf = []; this.state = 'idle'; this.ffRun = 0; this.coolUntil = -1; this.lastOri = null;
      this.live = { aG: 1, w: 0, state: 'idle', airMs: 0 };
    }
    _setState(s) { if (s !== this.state) { this.state = s; this.live.state = s; if (this.h.onState) this.h.onState(s); } }

    push(raw) {
      const d = this.cfg.detect, k = this.cfg.rateScale || 1;
      const s = { t: raw.t, a: raw.a, u: raw.u || null,
                  r: [raw.r[0] * k, raw.r[1] * k, raw.r[2] * k], o: this.lastOri };
      s.aG = hyp(s.a) / d.g; s.w = hyp(s.r);
      this.buf.push(s);
      const idx = this.buf.length - 1;
      this.live.aG = s.aG; this.live.w = s.w;

      if (this.state === 'idle' || this.state === 'cooldown') {
        if (this.state === 'cooldown' && s.t >= this.coolUntil) this._setState('idle');
        while (this.buf.length > 1 && s.t - this.buf[0].t > 2000) this.buf.shift();
        if (this.state !== 'idle') return;
        this.ffRun = s.aG < d.ffEnterG ? this.ffRun + 1 : 0;
        if (this.ffRun >= d.ffEnterSamples) this._takeoff(this.buf.length - 1);
      } else if (this.state === 'air') {
        this._air(idx, s);
      } else if (this.state === 'post') {
        if (s.t >= this.snap.t + d.postMs) this._finalize(s);
      }
    }

    _takeoff(idx) {
      const d = this.cfg.detect, b = this.buf;
      let start = idx - (this.ffRun - 1), n = 0;
      while (start > 0 && n < d.backdateMax && b[start - 1].aG < d.backdateG) { start--; n++; }
      this.ffStart = start; this.ffT = b[start].t;
      let is = start;
      while (is > 0 && b[is - 1].t >= this.ffT - d.preRollMs) is--;
      // initial gravity direction from the hold just before takeoff
      const t0 = this.ffT - d.gravityWindowMs[0], t1 = this.ffT - d.gravityWindowMs[1];
      let sum = [0, 0, 0], cnt = 0;
      for (const s of b) if (s.t >= t0 && s.t <= t1 && s.aG > 0.6 && s.aG < 1.5) { sum[0] += s.a[0]; sum[1] += s.a[1]; sum[2] += s.a[2]; cnt++; }
      let up = [0, 0, 1];
      if (cnt >= 2) {
        const sg = sum[2] < 0 ? -1 : 1, m = hyp(sum) || 1;       // assume screen-up at the start => up.z > 0
        up = [sg * sum[0] / m, sg * sum[1] / m, sg * sum[2] / m];
        this.preG = [sum[0] / cnt, sum[1] / cnt, sum[2] / cnt];
      } else this.preG = null;
      const th0 = Math.asin(Math.max(-1, Math.min(1, up[1])));
      const ph0 = Math.atan2(-up[0], up[2]);
      this.st = { p: { psi: 0, th: th0, ph: ph0 }, th0, ph0, nA: 0, nB: 0, nG: 0, peakW: 0, clip: 0, gaps: 0 };
      this.outRun = 0; this.snap = null; this.integIdx = is; this.ffRun = 0;
      for (let i = is + 1; i <= idx; i++) this._integrate(b[i - 1], b[i], this.st);
      this._setState('air');
      this.live.airMs = b[idx].t - this.ffT;
    }

    _integrate(s0, s1, st) {
      const d = this.cfg.detect;
      let dt = (s1.t - s0.t) / 1000;
      if (dt <= 0) return;
      if (dt * 1000 > d.maxGapMs) st.gaps++;
      if (dt > 0.25) dt = 0.25;
      const w0 = [s0.r[1] * D2R, s0.r[2] * D2R, s0.r[0] * D2R];     // [wx=beta, wy=gamma, wz=alpha]
      const w1 = [s1.r[1] * D2R, s1.r[2] * D2R, s1.r[0] * D2R];
      st.nA += 0.5 * (s0.r[0] + s1.r[0]) * dt; st.nB += 0.5 * (s0.r[1] + s1.r[1]) * dt; st.nG += 0.5 * (s0.r[2] + s1.r[2]) * dt;
      for (const q of [s0, s1]) {
        const m = Math.max(Math.abs(q.r[0]), Math.abs(q.r[1]), Math.abs(q.r[2]));
        if (m > st.peakW) st.peakW = m;
      }
      if (Math.max(Math.abs(s1.r[0]), Math.abs(s1.r[1]), Math.abs(s1.r[2])) >= d.clipDps) st.clip++;
      const wmax = Math.max(Math.hypot(...w0), Math.hypot(...w1));
      const n = Math.max(1, Math.min(60, Math.ceil(wmax * dt / (3 * D2R))));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n;
        advance(st.p, [w0[0] + (w1[0] - w0[0]) * f, w0[1] + (w1[1] - w0[1]) * f, w0[2] + (w1[2] - w0[2]) * f], h);
      }
    }
    _copy(st) { return { p: Object.assign({}, st.p), th0: st.th0, ph0: st.ph0, nA: st.nA, nB: st.nB, nG: st.nG, peakW: st.peakW, clip: st.clip, gaps: st.gaps }; }

    _air(idx, s) {
      const d = this.cfg.detect, b = this.buf, prev = b[idx - 1];
      this.live.airMs = s.t - this.ffT;
      const exiting = s.aG >= d.ffExitG;
      if (exiting && this.outRun === 0) { this.snap = Object.assign(this._copy(this.st), { t: prev.t, idx: idx - 1 }); this.runPeak = 0; this.runW = 0; }
      if (!exiting) { this.outRun = 0; this.snap = null; }
      this._integrate(prev, s, this.st);
      if (exiting) {
        this.outRun++; this.runPeak = Math.max(this.runPeak, s.aG); this.runW += s.w;
        if (this.outRun >= d.exitSamples &&
            (this.runPeak >= d.impactG || this.runW / this.outRun < d.settleDps || this.outRun >= d.landMaxRun)) {
          return this._land();
        }
      }
      if (s.t - this.ffT > d.maxAirMs) { this._setState('cooldown'); this.coolUntil = s.t + d.cooldownMs; this.buf = []; if (this.h.onHop) this.h.onHop({ reason: 'timeout' }); }
    }

    _land() {
      const d = this.cfg.detect, sn = this.snap;
      const airMs = sn.t - this.ffT;
      if (airMs < d.minAirMs) {
        this._setState('cooldown'); this.coolUntil = sn.t + d.cooldownMs; this.buf = [];
        if (this.h.onHop) this.h.onHop({ reason: 'hop', airMs });
        return;
      }
      this.airMs = airMs; this._setState('post');
    }

    _finalize(s) {
      const d = this.cfg.detect, sn = this.snap, b = this.buf;
      let sum = [0, 0, 0], cnt = 0;
      for (const q of b) if (q.t >= sn.t + 100 && q.aG > 0.7 && q.aG < 1.3) { sum[0] += q.a[0]; sum[1] += q.a[1]; sum[2] += q.a[2]; cnt++; }
      let tilt = null;
      if (cnt >= 2 && this.preG) {
        const dot = (sum[0] / cnt * this.preG[0] + sum[1] / cnt * this.preG[1] + sum[2] / cnt * this.preG[2]) / ((hyp(sum) / cnt) * hyp(this.preG));
        tilt = Math.acos(Math.max(-1, Math.min(1, dot))) * R2D;
      }
      const measure = {
        yawDeg: sn.p.psi * R2D, flipDeg: (sn.p.ph - sn.ph0) * R2D, pitchDeg: (sn.p.th - sn.th0) * R2D,
        tiltDeg: tilt, airMs: this.airMs, peakW: sn.peakW, clipped: sn.clip, gaps: sn.gaps,
        naive: { alpha: sn.nA, beta: sn.nB, gamma: sn.nG },
        startTiltDeg: { pitch: sn.th0 * R2D, roll: sn.ph0 * R2D }
      };
      const result = SG.classify(measure, this.cfg);
      if (measure.clipped) result.note = 'gyro clipped (' + measure.clipped + ' samples) - spin may be under-counted';
      // raw samples: from 600 ms before takeoff to now
      const t0 = this.ffT - 600, t00 = this.ffT;
      const samples = [];
      for (const q of b) if (q.t >= t0) samples.push([+(q.t - t00).toFixed(1), +q.a[0].toFixed(3), +q.a[1].toFixed(3), +q.a[2].toFixed(3),
        q.u ? +q.u[0].toFixed(3) : null, q.u ? +q.u[1].toFixed(3) : null, q.u ? +q.u[2].toFixed(3) : null,
        +q.r[0].toFixed(2), +q.r[1].toFixed(2), +q.r[2].toFixed(2),
        q.o ? [+q.o[0].toFixed(1), +q.o[1].toFixed(1), +q.o[2].toFixed(1)] : null]);
      const rec = { id: Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), when: new Date().toISOString(),
        measure, result, landedAtMs: +(sn.t - t00).toFixed(1),
        samplesCols: ['t_ms(0=freefall start)', 'ax', 'ay', 'az (accelIncludingGravity m/s2)', 'ux', 'uy', 'uz (acceleration m/s2)', 'alpha', 'beta', 'gamma (rotationRate deg/s)', 'orientation[alpha,beta,gamma]'],
        samples };
      this.buf = []; this.coolUntil = s.t + d.cooldownMs; this._setState('cooldown');
      if (this.h.onThrow) this.h.onThrow(rec);
    }
  }

  SG.Engine = Engine;
  if (typeof module !== 'undefined') module.exports = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
