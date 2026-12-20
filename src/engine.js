/* Throw detection + rotation integration (v0.2).
 *
 * Two independent detectors run on every sample:
 *   A) free-fall state machine (|a| drops => takeoff, |a| rises / rotation stops => catch)
 *   B) rotation-burst detector (|rate| > burstEnterDps ... quiet again), which does not depend on |a| at all.
 * A burst with no matching free-fall throw is reported as "spin seen but toss not detected" (with a reason) or, if
 * it looks toss-like (|a| dipped, enough rotation), promoted to a throw via the fallback.
 *
 * Rotation is integrated as Euler angles of R = Rz(psi) Rx(theta) Ry(phi)  (yaw about WORLD vertical, roll about the
 * board's long axis) seeded from the pre-toss gravity direction, because per-axis sums of alpha/beta/gamma cancel for
 * combined tricks.  Body rates: wx=beta, wy=gamma, wz=alpha (deg/s).
 *     psi'   = (cos(phi) wz - sin(phi) wx) / cos(theta)
 *     theta' = cos(phi) wx + sin(phi) wz
 *     phi'   = wy - sin(theta) psi'
 *
 * Input sample: { t: ms (event.timeStamp), iv: event.interval (s or ms) | undefined,
 *                 a:[x,y,z] accelerationIncludingGravity m/s^2, u:[x,y,z]|null, r:[alpha,beta,gamma] deg/s }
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

  // v0.7.5: pole-free orientation tracking. The Euler ODE above has a coordinate singularity when the board's long axis
  // points straight up/down (|theta| ~ 90 deg). Dillon's varial throws swing the nose up through that pole, and the ODE
  // (clamped) then ends in one of two equivalent-looking branches (flip 377 / yaw -147  OR  flip 210 / yaw +37, pitch ~183),
  // so the same toss read Varial Kickflip or "Ollie". We also integrate the rotation MATRIX (no singularity) and take yaw and
  // roll from its z-x-y decomposition, unwrapped every <= 1.5 deg of rotation. A pole pass makes yaw and roll jump ~180 deg
  // together; the pair is kept consistent (phi + sin(theta) psi is continuous).
  const mmul = (A, B) => [0, 1, 2].map(i => [0, 1, 2].map(j => A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j]));
  function expm(w, dt) {
    const th = Math.hypot(w[0], w[1], w[2]) * dt;
    if (th < 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const k = [w[0] * dt / th, w[1] * dt / th, w[2] * dt / th], c = Math.cos(th), s = Math.sin(th), C = 1 - c;
    return [[c + k[0] * k[0] * C, k[0] * k[1] * C - k[2] * s, k[0] * k[2] * C + k[1] * s],
            [k[1] * k[0] * C + k[2] * s, c + k[1] * k[1] * C, k[1] * k[2] * C - k[0] * s],
            [k[2] * k[0] * C - k[1] * s, k[2] * k[1] * C + k[0] * s, c + k[2] * k[2] * C]];
  }
  function zxy(R) {   // R = Rz(psi) Rx(theta) Ry(phi)
    return { th: Math.asin(Math.max(-1, Math.min(1, R[2][1]))), psi: Math.atan2(-R[0][1], R[1][1]), phi: Math.atan2(-R[2][0], R[2][2]) };
  }
  const wrapPi = d => { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  function mInit(th0, ph0) {
    const cx = Math.cos(th0), sx = Math.sin(th0), cy = Math.cos(ph0), sy = Math.sin(ph0);
    const R = mmul([[1, 0, 0], [0, cx, -sx], [0, sx, cx]], [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]);
    const c = zxy(R);
    return { R, last: c, psi: 0, phi: ph0, th: c.th, steps: 0, jumps: 0, maxTh: Math.abs(c.th), poleSign: c.th >= 0 ? 1 : -1 };
  }
  function mAdvance(m, w, h) {
    m.R = mmul(m.R, expm(w, h));
    if ((++m.steps & 63) === 0) {   // keep R orthonormal (cheap Gram-Schmidt on rows)
      const R = m.R; const n = v => Math.hypot(v[0], v[1], v[2]);
      let a = R[0], b = R[1]; let na = n(a); a = a.map(v => v / na);
      const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; b = b.map((v, i) => v - d * a[i]); const nb = n(b); b = b.map(v => v / nb);
      m.R = [a, b, [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]];
    }
    const c = zxy(m.R);
    let dp = wrapPi(c.psi - m.last.psi), df = wrapPi(c.phi - m.last.phi);
    if (Math.abs(dp) > 2.2 && Math.abs(df) > 2.2) {          // pole pass: roll jump is tied to the yaw jump
      m.jumps++; const sn = Math.sin((c.th + m.last.th) / 2) >= 0 ? 1 : -1; df = -sn * dp;
    }
    m.psi += dp; m.phi += df; m.th = c.th; m.last = c;
    if (Math.abs(c.th) > m.maxTh) { m.maxTh = Math.abs(c.th); m.poleSign = c.th >= 0 ? 1 : -1; }
  }
  function mCopy(m) { return { R: m.R.map(r => r.slice()), last: Object.assign({}, m.last), psi: m.psi, phi: m.phi, th: m.th, steps: m.steps, jumps: m.jumps, maxTh: m.maxTh, poleSign: m.poleSign }; }
  const mean3 = (arr) => { let s = [0, 0, 0]; arr.forEach(q => { s[0] += q.a[0]; s[1] += q.a[1]; s[2] += q.a[2]; }); return [s[0] / arr.length, s[1] / arr.length, s[2] / arr.length]; };
  const angleBetween = (p, q) => { const d = (p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / (hyp(p) * hyp(q) || 1); return Math.acos(Math.max(-1, Math.min(1, d))) * R2D; };

  class Engine {
    constructor(cfg, handlers) { this.cfg = cfg; this.h = handlers || {}; this.reset(); }
    setConfig(cfg) { this.cfg = cfg; }
    setOrientation(o) { this.lastOri = o; }
    // Map the raw rotationRate triple [alpha, beta, gamma] to physical body rates [wx (device X, short axis),
    // wy (device Y, long axis = kickflip axis), wz (device Z, screen normal)].
    // v0.3: browsers (Safari iOS, Chrome Android) report rotationRate with alpha=X, beta=Y, gamma=Z (W3C spec updated to match
    // in 2019), NOT the alpha=Z/beta=X/gamma=Y that v0.1/v0.2 assumed. Dillon's real kickflips rotate about beta => long axis.
    _body(r) {
      return this.cfg.rateAxes === 'zxy' ? [r[1], r[2], r[0]] : [r[0], r[1], r[2]];
    }
    reset() {
      this.buf = []; this.state = 'idle'; this.ffRun = 0; this.coolUntil = -1; this.lastOri = null;
      this.prev = null; this.vt = null; this.burst = null; this.pending = null; this.claimed = null; this.lastThrowSpan = null; this.burstCool = -1;
      this.armed = true; this.settleMs = 0; this.ffBlock = false; this.shown = false; this.suppressed = 0;
      this.live = { aG: 1, w: 0, roll: 0, state: 'idle', airMs: 0, burst: false, armed: true, shown: false, suppressed: 0 };
    }
    _setState(s) { if (s !== this.state) { this.state = s; this.live.state = s; if (this.h.onState) this.h.onState(s); } }

    // dt for integration. 'auto': virtual clock advanced by event.interval each event, re-synced to timeStamp on gaps/drift,
    // so bunched delivery (two events 1 ms apart, then one 33 ms later) still integrates as 16.7 ms steps.
    _dt(s) {
      const p = this.prev;
      if (!p) return 0;
      const tsDt = (s.t - p.t) / 1000;
      let iv = s.iv;
      if (this.cfg.detect.dtMode === 'timestamp' || iv == null || !isFinite(iv) || iv <= 0) { this.vt = null; return Math.max(0, tsDt); }
      iv = iv > 1 ? iv / 1000 : iv;           // iOS Safari has reported interval in seconds, Chrome in ms
      const ivMs = iv * 1000;
      if (this.vt == null) this.vt = p.t;
      const pred = this.vt + ivMs, err = s.t - pred;
      let dt;
      if (err > 1.5 * ivMs) { dt = (s.t - this.vt) / 1000; this.vt = s.t; }          // dropped event(s): trust the clock
      else if (err < -3 * ivMs) { dt = iv; this.vt = s.t; }                            // virtual clock ran ahead
      else { dt = iv; this.vt = pred + 0.05 * err; }                                   // normal: nominal step, gentle re-sync
      return dt;
    }

    push(raw) {
      const d = this.cfg.detect, k = this.cfg.rateScale || 1;
      const s = { t: raw.t, iv: raw.iv, a: raw.a, u: raw.u || null, r: [raw.r[0] * k, raw.r[1] * k, raw.r[2] * k], o: this.lastOri };
      s.aG = hyp(s.a) / d.g; s.w = hyp(s.r); s.ffG = this._ffG(s);
      s.dt = this._dt(s); this.prev = s;
      this.buf.push(s);
      const idx = this.buf.length - 1;
      this.live.aG = s.aG; this.live.w = s.w; this.live.roll = this._body(s.r)[1];

      this._burstStep(s);

      if (this.state === 'idle' || this.state === 'cooldown') {
        if (this.state === 'cooldown' && s.t >= this.coolUntil) this._setState('idle');
        if (!this.burst && !this.pending) while (this.buf.length > 1 && s.t - this.buf[0].t > 2000) this.buf.shift();
        this._settleStep(s);
        if (this.state === 'idle') {
          if (s.ffG >= d.ffEnterG) this.ffBlock = false;
          this.ffRun = s.ffG < d.ffEnterG && !this.ffBlock ? this.ffRun + 1 : 0;
          if (this.ffRun >= d.ffEnterSamples) {
            // v0.6.1: a free-fall dip counts as a takeoff only when a launch push preceded it. Stricter (launchG) after a catch
            // until the phone has settled in the hand; relaxed (launchArmedG) once settled. Palm wobble / catch rebound / hand
            // drift dips below 0.75 g without a push are ignored.
            const tDip = this.buf[this.buf.length - this.ffRun].t;
            let flatOk = true;
            if (s.aG >= d.ffEnterG) { const gv = this._gravityBefore(tDip); flatOk = Math.abs(gv.up[2]) >= (d.flatSpinMinPreGz || 0.55); }
            const need = (this.armed ? d.launchArmedG : d.launchG) || 0;
            if (flatOk && this._launchBefore(tDip) >= need) this._takeoff(this.buf.length - 1);
            else { this.ffRun = 0; this.ffBlock = true; this.suppressed++; this.live.suppressed = this.suppressed; if (this.h.onSuppressed) this.h.onSuppressed({ t: s.t, reason: flatOk ? 'no launch push' : 'not flat pre-launch', armed: this.armed }); }
          }
        }
      } else if (this.state === 'air') {
        this._air(idx, s);
      } else if (this.state === 'post') {
        // wait for the catch to settle, and for any rotation burst that is still going (an early false "landing" would
        // otherwise cut the flip short) - but never longer than burstMaxMs
        // v0.5: only wait for bursts that belong to THIS throw (started before ~200 ms after the catch). In rapid-fire throwing the
        // next toss's spin often starts while we are still in 'post'; waiting for it used to hold this throw open for ~1 s.
        const rel = b => !!b && b.startT <= this.snap.t + 200;
        const settled = s.t >= this.snap.t + d.postMs && !rel(this.burst) && (!rel(this.pending) || s.t >= this.pending.finalizeAt);
        if (settled || s.t >= this.snap.t + d.postMs + d.burstMaxMs) this._finalize(s);
      }
      if (this.pending && s.t >= this.pending.finalizeAt) this._resolvePending(s);
    }

    // ---------- v0.6.1 re-arm helpers ----------
    _disarm() { this.armed = false; this.settleMs = 0; this.live.armed = false; }
    _settleStep(s) {
      const d = this.cfg.detect;
      if (this.armed) return;
      if (Math.abs(s.aG - 1) <= (d.rearmSettleG || 0.15) && s.w <= (d.rearmSettleDps || 80)) this.settleMs += (s.dt || 0) * 1000; else this.settleMs = 0;
      if (this.settleMs >= (d.rearmSettleMs || 250)) { this.armed = true; this.live.armed = true; }
    }
    // peak |a| (g) in the launch window before t
    _launchBefore(t) {
      const w = this.cfg.detect.launchWindowMs || 400; let pk = 0;
      for (let i = this.buf.length - 1; i >= 0; i--) { const q = this.buf[i]; if (q.t < t - w) break; if (q.t <= t && q.aG > pk) pk = q.aG; }
      return pk;
    }
    _showAir() { if (!this.shown) { this.shown = true; this.live.shown = true; if (this.h.onAirShown) this.h.onAirShown({ airMs: this.live.airMs }); } }

    // ---------- shared helpers ----------
    _gravityBefore(t0) {
      const d = this.cfg.detect, b = this.buf;
      const sel = b.filter(s => s.t >= t0 - d.gravityWindowMs[0] && s.t <= t0 - d.gravityWindowMs[1] && s.aG > 0.6 && s.aG < 1.5);
      let up = [0, 0, 1], preG = null;
      if (sel.length >= 2) {
        const m = mean3(sel), sg = m[2] < 0 ? -1 : 1, n = hyp(m) || 1;   // assume screen-up at the start => up.z > 0
        up = [sg * m[0] / n, sg * m[1] / n, sg * m[2] / n]; preG = m;
      }
      return { up, preG };
    }
    // v0.7.7: levelling rotation from the Settings "flat & forward" calibration (null when uncalibrated / invalid)
    _level() {
      const c = this.cfg.flatForward;
      if (!c || !SG.flatCal) return null;
      if (this._lvCache && this._lvCache.c === c) return this._lvCache.lv;
      const lv = SG.flatCal.levelRotation(c);
      this._lvCache = { c, lv };
      return lv;
    }

    _newState(up) {
      const th0 = Math.asin(Math.max(-1, Math.min(1, up[1]))), ph0 = Math.atan2(-up[0], up[2]);
      return { p: { psi: 0, th: th0, ph: ph0 }, m: mInit(th0, ph0), th0, ph0, nA: 0, nB: 0, nG: 0, peakW: 0, pk: [0, 0, 0], clip: 0, gaps: 0, pT: 0, pY: 0, pAll: 0 };
    }
    _integrate(s0, s1, st) {
      const d = this.cfg.detect;
      let dt = s1.dt;
      if (!(dt > 0)) return;
      if ((s1.t - s0.t) > d.maxGapMs) st.gaps++;
      if (dt > 0.25) dt = 0.25;
      const w0 = this._body(s0.r).map(v => v * D2R);     // [wx, wy, wz] physical body rates (rad/s)
      const w1 = this._body(s1.r).map(v => v * D2R);
      st.nA += 0.5 * (s0.r[0] + s1.r[0]) * dt; st.nB += 0.5 * (s0.r[1] + s1.r[1]) * dt; st.nG += 0.5 * (s0.r[2] + s1.r[2]) * dt;
      for (let i = 0; i < 3; i++) st.pk[i] = Math.max(st.pk[i], Math.abs(s0.r[i]), Math.abs(s1.r[i]));
      st.peakW = Math.max(st.pk[0], st.pk[1], st.pk[2]);
      if (Math.max(Math.abs(s1.r[0]), Math.abs(s1.r[1]), Math.abs(s1.r[2])) >= d.clipDps) st.clip++;
      // v0.6.2 path lengths (deg): total |w|, about the long axis |wy|, and off-axis sqrt(wx^2+wz^2). A pure roll (kickflip,
      // double kickflip) is all long-axis; a tumbling 360-flip-style throw carries a large off-axis share.
      { const r0 = s0.r, r1 = s1.r, b0 = this._body(r0), b1 = this._body(r1);
        st.pAll += 0.5 * (Math.hypot(b0[0], b0[1], b0[2]) + Math.hypot(b1[0], b1[1], b1[2])) * dt;
        st.pY += 0.5 * (Math.abs(b0[1]) + Math.abs(b1[1])) * dt;
        st.pT += 0.5 * (Math.hypot(b0[0], b0[2]) + Math.hypot(b1[0], b1[2])) * dt; }
      const wmax = Math.max(Math.hypot(...w0), Math.hypot(...w1));
      const n = Math.max(1, Math.min(60, Math.ceil(wmax * dt / (3 * D2R))));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n;
        advance(st.p, [w0[0] + (w1[0] - w0[0]) * f, w0[1] + (w1[1] - w0[1]) * f, w0[2] + (w1[2] - w0[2]) * f], h);
      }
      { const nm = Math.max(1, Math.ceil(wmax * dt / (1.5 * D2R))), hm = dt / nm;
        for (let i = 0; i < nm; i++) { const f = (i + 0.5) / nm; mAdvance(st.m, [w0[0] + (w1[0] - w0[0]) * f, w0[1] + (w1[1] - w0[1]) * f, w0[2] + (w1[2] - w0[2]) * f], hm); } }
    }
    _copy(st) { return { p: Object.assign({}, st.p), m: mCopy(st.m), th0: st.th0, ph0: st.ph0, nA: st.nA, nB: st.nB, nG: st.nG, peakW: st.peakW, pk: st.pk.slice(), clip: st.clip, gaps: st.gaps, pT: st.pT, pY: st.pY, pAll: st.pAll }; }
    _measureOf(st) {
      // v0.7.5: yaw / roll from the pole-free matrix track; pitch from the ODE unless the ODE is on the far side of the pole
      // (then it disagrees with the matrix pitch) - in that case report the matrix pitch.
      const m = st.m, pitchOde = (st.p.th - st.th0), pitchMat = m.th - st.th0;
      // When the long axis swings up near vertical (|theta| > 70 deg) yaw and roll are only defined together: (psi, phi) and
      // (psi -/+ 360, phi +/- 360) are the same motion, and which one the integrator lands on depends on which side of the pole the
      // nose passed. Resolve it with the plain beta (long-axis) sum, which has no pole problem: the roll should have beta's sign
      // and about 1.5x its size (the tilted board spreads the roll over two axes).
      let yawR = m.psi, rollR = m.phi - st.ph0, resolved = 0;
      if (m.maxTh > 70 * D2R && Math.abs(st.nB) >= 150 && Math.abs(rollR * R2D) < 200) {
        // the matrix landed on the "no roll" winding although beta says there was one: try the tied winding (one roll further)
        const sig = m.poleSign, k = st.nB > 0 ? 1 : -1;
        const y = m.psi - 2 * Math.PI * k * sig, f = rollR + 2 * Math.PI * k;
        if (Math.abs(y * R2D) <= 200 && Math.abs(f * R2D) >= 250 && Math.abs(f * R2D) <= 500) { yawR = y; rollR = f; resolved = k; }
      }
      const pitch = Math.abs(wrapPi(pitchOde - pitchMat)) < 30 * D2R ? pitchOde : pitchMat;
      return { yawDeg: yawR * R2D, flipDeg: rollR * R2D, pitchDeg: pitch * R2D,
        peakW: st.peakW, peakAlpha: st.pk[0], peakBeta: st.pk[1], peakGamma: st.pk[2], clipped: st.clip, gaps: st.gaps,
        naive: { alpha: st.nA, beta: st.nB, gamma: st.nG },
        tumbleDeg: st.pT, rollPathDeg: st.pY, pathDeg: st.pAll, tumbleFrac: st.pAll > 0 ? st.pT / st.pAll : 0, startTiltDeg: { pitch: st.th0 * R2D, roll: st.ph0 * R2D } };
    }
    // |a| statistics over buffer samples with t in [t0,t1]
    _aStats(t0, t1) {
      const d = this.cfg.detect, w = this.buf.filter(s => s.t >= t0 && s.t <= t1);
      if (!w.length) return { minAG: null, airP80G: null, runSamples: 0, runMs: 0 };
      const vals = w.map(s => s.aG), minAG = Math.min.apply(null, vals);
      const inner = vals.slice(Math.min(2, vals.length >> 2), vals.length - Math.min(2, vals.length >> 2)).sort((x, y) => x - y);
      const p80 = inner.length ? inner[Math.min(inner.length - 1, Math.floor(0.8 * inner.length))] : minAG;
      let best = 0, run = 0, bestMs = 0, runStart = 0;
      for (let i = 0; i < w.length; i++) {
        if (w[i].aG < d.ffEnterG) { if (!run) runStart = w[i].t; run++; if (run > best) { best = run; bestMs = w[i].t - runStart; } } else run = 0;
      }
      return { minAG, airP80G: p80, runSamples: best, runMs: bestMs };
    }
    _tiltAfter(tEnd, preG) {
      const post = this.buf.filter(q => q.t >= tEnd + 100 && q.aG > 0.7 && q.aG < 1.3);
      if (post.length < 2) return null;
      const lv = this._level();
      if (lv) {
        // v0.7.7: landing tilt = how far the phone ended from the CALIBRATED flat pose (not from however it was held before the toss)
        return angleBetween(lv.gravity, mean3(post));
      }
      if (!preG) return null;
      return angleBetween(preG, mean3(post));
    }

    // v0.8.3: during a fast flat spin about Z, off-centre centrifugal accel (w^2 r) lies in XY and can lift |a| to 1.5-2.3 g
    // even in true free fall, while |az| drops to ~0.02 g. Use |az|/g when Z-spin dominates so fast shove-its trigger free-fall
    // without firing on flat palm twists (where |az| stays ~1 g).
    _ffG(s) {
      const d = this.cfg.detect;
      if (!d.flatSpinDps) return s.aG;
      const wb = this._body(s.r), gz = Math.abs(wb[2]), gxy = Math.hypot(wb[0], wb[1]);
      return (gz >= d.flatSpinDps && gz >= (d.flatSpinRatio || 1.5) * gxy) ? Math.abs(s.a[2]) / d.g : s.aG;
    }

    // ---------- A) free-fall detector ----------
    _takeoff(idx) {
      const d = this.cfg.detect, b = this.buf;
      let start = idx - (this.ffRun - 1), n = 0;
      while (start > 0 && n < d.backdateMax && b[start - 1].ffG < d.backdateG) { start--; n++; }
      this.ffStart = start; this.ffT = b[start].t;
      let is = start;
      while (is > 0 && b[is - 1].t >= this.ffT - d.preRollMs) is--;
      const gv = this._gravityBefore(this.ffT);
      this.preG = gv.preG; this.st = this._newState(gv.up);
      this.outRun = 0; this.snap = null; this.ffRun = 0; this.shown = false; this.live.shown = false;
      for (let i = is + 1; i <= idx; i++) this._integrate(b[i - 1], b[i], this.st);
      this._setState('air');
      this.live.airMs = b[idx].t - this.ffT;
    }

    _air(idx, s) {
      const d = this.cfg.detect, b = this.buf, prev = b[idx - 1];
      this.live.airMs = s.t - this.ffT;
      // v0.6.1: confirm the toss before telling the UI: >= airShowMs of uninterrupted free-fall (|a| still below ffExitG)
      if (!this.shown && s.ffG < d.ffExitG && this.live.airMs >= (d.airShowMs || 0)) this._showAir();
      const exiting = s.ffG >= d.ffExitG;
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
      if (s.t - this.ffT > d.maxAirMs) { this._setState('cooldown'); this.coolUntil = s.t + d.cooldownMs; this._disarm(); if (this.h.onHop) this.h.onHop({ reason: 'timeout', airMs: s.t - this.ffT, shown: this.shown }); }
    }

    _land() {
      const d = this.cfg.detect, sn = this.snap;
      const airMs = sn.t - this.ffT;
      if (airMs < d.minAirMs) {
        this._setState('cooldown'); this.coolUntil = sn.t + d.cooldownMs;
        this._disarm();
        if (this.h.onHop) this.h.onHop({ reason: 'hop', airMs, shown: this.shown });
        return;
      }
      this.airMs = airMs; this._showAir(); this._setState('post');
    }

    _finalize(s) {
      const d = this.cfg.detect, sn = this.snap, b = this.buf;
      const tilt = this._tiltAfter(sn.t, this.preG);
      const air = this._aStats(this.ffT, sn.t);
      const measure = Object.assign(this._measureOf(sn), { tiltDeg: tilt, airMs: this.airMs, minAG: air.minAG, airP80G: air.airP80G, source: 'air' });
      const airMeasure = Object.assign({}, measure);
      // attach / merge a rotation burst covering this throw
      let burstSummary = null;
      const span = { t0: this.ffT, t1: sn.t };
      this.lastThrowSpan = span;
      let pb = null;
      if (this.claimed && this._overlaps(this.claimed, span)) { pb = this.claimed; this.claimed = null; }       // v0.5: held for this throw
      else if (this.pending && this._overlaps(this.pending, span)) { pb = this.pending; this.pending = null; }
      if (this.claimed) { const c = this.claimed; this.claimed = null; this._resolvePendingNow(c, s); }   // not ours after all
      if (pb) burstSummary = this._burstMeasure(pb);
      let note = null;
      if (burstSummary && d.mergeBurst) {
        // v0.3: decide on the LONG-AXIS roll. (v0.2 compared euler flip; with the old wrong axis mapping a real kickflip showed
        // up as yaw, so a truncated air window was never repaired by the burst window.)
        const af = Math.abs(measure.naive.beta), bf = Math.abs(burstSummary.naive.beta);
        if (SG.burstReplacesAir(measure.naive.beta, burstSummary.naive.beta)) {
          measure.flipDeg = burstSummary.flipDeg; measure.yawDeg = burstSummary.yawDeg; measure.pitchDeg = burstSummary.pitchDeg;
          measure.naive = Object.assign({}, burstSummary.naive); measure.window = 'burst';
          measure.tumbleDeg = burstSummary.tumbleDeg; measure.rollPathDeg = burstSummary.rollPathDeg; measure.pathDeg = burstSummary.pathDeg; measure.tumbleFrac = burstSummary.tumbleFrac;
          if (burstSummary.tiltDeg != null) measure.tiltDeg = burstSummary.tiltDeg;
          measure.source = 'burst'; note = 'rotation taken from the rotation burst (air window counted only ' + af.toFixed(0) + ' deg of roll)';
        }
      }
      const result = SG.classify(measure, this.cfg);
      if (measure.clipped) result.note = (result.note ? result.note + '; ' : '') + 'gyro clipped (' + measure.clipped + ' samples) - spin may be under-counted';
      if (note) result.note = (result.note ? result.note + '; ' : '') + note;
      const t0 = this.ffT - 600, t00 = this.ffT, samples = [];
      for (const q of b) if (q.t >= t0) samples.push([+(q.t - t00).toFixed(1), +q.a[0].toFixed(3), +q.a[1].toFixed(3), +q.a[2].toFixed(3),
        q.u ? +q.u[0].toFixed(3) : null, q.u ? +q.u[1].toFixed(3) : null, q.u ? +q.u[2].toFixed(3) : null,
        +q.r[0].toFixed(2), +q.r[1].toFixed(2), +q.r[2].toFixed(2), q.o ? [+q.o[0].toFixed(1), +q.o[1].toFixed(1), +q.o[2].toFixed(1)] : null]);
      const rec = { id: Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), when: new Date().toISOString(),
        kind: 'throw', detected: 'freefall', measure, airMeasure, burst: burstSummary, result, landedAtMs: +(sn.t - t00).toFixed(1),
        tStart: this.ffT - 600, tEnd: sn.t + d.postMs,
        samplesCols: ['t_ms(0=freefall start)', 'ax', 'ay', 'az (accelIncludingGravity m/s2)', 'ux', 'uy', 'uz (acceleration m/s2)', 'alpha', 'beta', 'gamma (rotationRate deg/s)', 'orientation[alpha,beta,gamma]'],
        samples };
      this.coolUntil = s.t + d.cooldownMs; this._setState('cooldown'); this._disarm();
      if (this.h.onThrow) this.h.onThrow(rec);
    }

    // ---------- B) rotation-burst detector ----------
    _burstStep(s) {
      const d = this.cfg.detect;
      if (!this.burst) {
        if (s.w >= d.burstEnterDps && s.t >= this.burstCool) { this.burst = { startT: s.t, lastActiveT: s.t, peakW: s.w, quiet: 0, armed: this.armed && this.state !== 'cooldown' }; this.live.burst = true; }
        return;
      }
      const b = this.burst; b.peakW = Math.max(b.peakW, s.w);
      if (s.w >= d.burstExitDps) { b.lastActiveT = s.t; b.quiet = 0; } else b.quiet += s.dt * 1000;
      if (b.quiet >= d.burstQuietMs || s.t - b.startT > d.burstMaxMs) {
        b.endT = b.lastActiveT; b.finalizeAt = b.endT + d.postMs;
        this.burst = null; this.live.burst = false; this.burstCool = s.t;
        if (this.pending) {
          // v0.5: if the older burst belongs to the throw that is in flight (air/post), keep it for that throw instead of
          // emitting it as a separate burst-fallback toss. (v0.4 rapid-fire bug: the same spin was counted twice.)
          if (!this.claimed && this._inflightOwns(this.pending, s)) this.claimed = this.pending;
          else this._resolvePending(s, true);               // previous one still waiting: close it out
        }
        this.pending = b;
      }
    }
    _inflightOwns(b, s) {
      if (this.state !== 'air' && this.state !== 'post') return false;
      const t1 = this.state === 'post' && this.snap ? this.snap.t : s.t;
      return b.startT <= t1 + 200 && b.endT >= this.ffT - 200;
    }
    _resolvePendingNow(b, s) { const keep = this.pending; this.pending = b; this._resolvePending(s, true); this.pending = keep; }
    _overlaps(b, span) { return b.startT <= span.t1 + 200 && b.endT >= span.t0 - 200; }

    _burstMeasure(b) {
      const d = this.cfg.detect, buf = this.buf;
      const t0 = b.startT - d.burstPreRollMs;
      const win = buf.filter(s => s.t >= t0 && s.t <= b.endT);
      const gv = this._gravityBefore(b.startT);
      const st = this._newState(gv.up);
      for (let i = 1; i < win.length; i++) this._integrate(win[i - 1], win[i], st);
      const a = this._aStats(b.startT, b.endT);
      const tilt = this._tiltAfter(b.endT, gv.preG);
      return Object.assign(this._measureOf(st), { tiltDeg: tilt, airMs: null, durationMs: b.endT - b.startT,
        minAG: a.minAG, airP80G: a.airP80G, runBelowSamples: a.runSamples, runBelowMs: a.runMs, source: 'burst' });
    }

    // why a burst did not become a toss
    explain(m) {
      const d = this.cfg.detect, f = x => (x == null ? '?' : x.toFixed(2));
      if (m.minAG != null && m.minAG >= d.ffEnterG) return '|a| never dropped below ' + d.ffEnterG + ' g (minimum was ' + f(m.minAG) + ' g), so no free-fall';
      if (m.runBelowSamples < d.ffEnterSamples) return 'free-fall lasted only ' + m.runBelowSamples + ' sample(s) below ' + d.ffEnterG + ' g (need ' + d.ffEnterSamples + ')';
      if (m.runBelowMs < d.minAirMs) return 'air too short: ~' + Math.round(m.runBelowMs) + ' ms of free-fall (minimum ' + d.minAirMs + ' ms)';
      return 'free-fall seen but no catch impact / landing was found';
    }
    _fallbackOk(m) {
      const d = this.cfg.detect;
      // how much did the phone rotate in total (body-rate integrals; robust to the euler decomposition)
      const nv = m.naive || { alpha: 0, beta: 0, gamma: 0 };
      const rotNaive = Math.hypot(nv.alpha, nv.beta, nv.gamma);
      const rotEuler = Math.max(Math.abs(m.flipDeg), Math.abs(m.yawDeg), Math.abs(m.pitchDeg));
      m.rotTotal = Math.max(rotNaive, rotEuler);
      if (!d.burstFallback || m.durationMs < d.fallbackMinMs || m.durationMs > d.fallbackMaxMs) return false;
      // (a) some free-fall-ish dip, sustained a few samples
      if (m.minAG != null && m.minAG < d.fallbackMinAG && this._belowRun(m) && m.rotTotal >= d.fallbackMinDeg) return true;
      // (b) v0.3: a big, fast rotation about the board's long axis is a toss even if |a| barely dipped (spinning/held phone in
      //     the hand rarely exceeds ~600 deg/s; Dillon's missed kickflip: peak 2098 deg/s, ~388 deg of roll, min |a| 0.44 g)
      const longAxis = Math.abs(nv.beta);
      if (longAxis >= d.spinTossMinDeg && m.peakGamma !== undefined && Math.max(m.peakAlpha || 0, m.peakBeta || 0, m.peakGamma || 0) >= d.spinTossPeakDps && (m.minAG == null || m.minAG < d.spinTossMaxMinAG)) return true;
      // (c) v0.4: very fast long-axis spin of ~a full flip, even with no |a| dip at all
      if (d.fastSpinPeakDps && longAxis >= d.fastSpinMinDeg && Math.abs(m.peakBeta || 0) >= d.fastSpinPeakDps) return true;
      // (d) v0.8.3: fast flat spin (360/540/720 shove-it) whose centrifugal |axy| kept total |a| high while |az| dropped in free fall
      if (d.flatSpinDps && m.flatPreOk && m.minFFG != null && m.minFFG < d.fallbackMinAG && m.fallbackFFRun >= d.fallbackRunSamples && Math.abs(nv.gamma) >= d.fallbackMinDeg) return true;
      return false;
    }
    _belowRun(m) { return m.fallbackRun >= this.cfg.detect.fallbackRunSamples; }

    _resolvePending(s, force) {
      const d = this.cfg.detect, b = this.pending;
      if (!b) return;
      if (!force && (this.state === 'air' || this.state === 'post') && this.ffT <= b.endT + 200 && s.t < b.finalizeAt + d.maxAirMs) return; // let the throw claim it
      this.pending = null;
      if (this.lastThrowSpan && this._overlaps(b, this.lastThrowSpan)) return;        // already reported as part of a throw
      const m = this._burstMeasure(b);
      // run of |a| below the (looser) fallback level, in samples
      const win = this.buf.filter(q => q.t >= b.startT && q.t <= b.endT);
      let best = 0, run = 0, bestFF = 0, runFF = 0, minFFG = null;
      win.forEach(q => {
        if (q.aG < d.fallbackMinAG) { run++; best = Math.max(best, run); } else run = 0;
        const fg = q.ffG != null ? q.ffG : q.aG;
        if (minFFG == null || fg < minFFG) minFFG = fg;
        if (fg < d.fallbackMinAG) { runFF++; bestFF = Math.max(bestFF, runFF); } else runFF = 0;
      });
      m.fallbackRun = best; m.fallbackFFRun = bestFF; m.minFFG = minFFG;
      m.flatPreOk = Math.abs(this._gravityBefore(b.startT).up[2]) >= (d.flatSpinMinPreGz || 0.55);
      let ok = this._fallbackOk(m);
      // v0.6.1: a spin in the hand right after a catch (not yet settled) needs a launch push like a free-fall takeoff does
      let palm = false;
      if (ok && b.armed === false) { m.launchG = this._launchBefore(b.startT + 150); if (m.launchG < (this.cfg.detect.launchG || 0)) { ok = false; palm = true; } }
      const result = SG.classify(m, this.cfg);
      if (m.clipped) result.note = (result.note ? result.note + '; ' : '') + 'gyro clipped (' + m.clipped + ' samples) - spin may be under-counted';
      const rec = { id: Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), when: new Date().toISOString(),
        kind: ok ? 'throw' : 'burst', detected: ok ? 'burst-fallback' : 'none', measure: m, airMeasure: null, burst: m, result,
        palm, reason: palm ? 'hand movement right after a catch (no launch push: peak ' + m.launchG.toFixed(2) + ' g)' : ok ? 'free-fall was marginal (min |a| ' + (m.minAG).toFixed(2) + ' g); toss found from the rotation burst' : this.explain(m),
        landedAtMs: null, tStart: b.startT - 600, tEnd: b.endT + d.postMs, samples: [] };
      if (ok) { this.lastThrowSpan = { t0: b.startT, t1: b.endT }; this._disarm(); if (this.h.onThrow) this.h.onThrow(rec); }
      else if (this.h.onBurst) this.h.onBurst(rec);
    }
  }

  SG.Engine = Engine;
  if (typeof module !== 'undefined') module.exports = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
