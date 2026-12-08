/* Synthetic sensor-stream generator (used by the node test and by the in-app "Simulate" buttons).
 * Poses come from rotation MATRICES (independent of the engine's Euler-rate equations); body angular velocity is
 * obtained numerically from R^T dR/dt, then sampled at ~60 Hz with jitter/noise/clipping like iOS Safari.
 */
(function (g) {
  const SG = g.SG || (g.SG = {});
  const D2R = Math.PI / 180, G = 9.80665;

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const mm = (A, B) => A.map((r, i) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const tr = A => [[A[0][0], A[1][0], A[2][0]], [A[0][1], A[1][1], A[2][1]], [A[0][2], A[1][2], A[2][2]]];
  const Rz = a => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
  const Rx = a => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
  const Ry = a => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
  const smooth = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);

  /* spec: { yaw, flip, pitch  (TOTAL raw sensor-sign degrees: alpha/gamma/beta sense), airMs, tilt:{pitch,roll} deg,
   *         scale (multiplier on rotation, for under/over-rotation), gravSign (+1 android-like, -1 iOS-like),
   *         noise, dropRate, clip, hz, seed, r (sensor offset metres for centripetal accel), finalFlip (extra roll residual) } */
  function makeStream(spec) {
    const o = Object.assign({ yaw: 0, flip: 0, pitch: 0, airMs: 600, tilt: { pitch: 0, roll: 0 }, scale: 1, gravSign: -1,
      noise: 1, dropRate: 0, clip: 2000, hz: 60, seed: 1, r: 0.012, lead: 700, tail: 600, airG: 0, glitchFrac: 0, interval: false, deliveryJitter: 0 }, spec);
    const rnd = mulberry32(o.seed);
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
    const th0 = o.tilt.pitch * D2R, ph0 = o.tilt.roll * D2R;
    const T0 = o.lead, T1 = o.lead + o.airMs;                   // air window (ms)
    const progress = t => { const u = (t - T0) / o.airMs; return smooth((u - 0.04) / 0.9); };
    const pose = t => { const p = progress(t) * o.scale;
      return mm(mm(Rz(o.yaw * D2R * p), Rx(th0 + o.pitch * D2R * p)), Ry(ph0 + o.flip * D2R * p)); };
    const omega = t => {                                          // body rates rad/s: vee(R^T dR/dt)
      const e = 0.25, A = pose(t - e), B = pose(t + e);
      const M = mm(tr(A), B), k = 1 / (2 * e / 1000);
      return [(M[2][1] - M[1][2]) / 2 * k, (M[0][2] - M[2][0]) / 2 * k, (M[1][0] - M[0][1]) / 2 * k]; // wx, wy, wz
    };
    const upB = t => { const R = pose(t); return [R[2][0], R[2][1], R[2][2]]; };   // R^T ez = row 3 of R
    const out = []; const dt = 1000 / o.hz; let t = 0;
    const end = T1 + o.tail;
    while (t < end) {
      const tj = o.deliveryJitter ? t : t + (rnd() - 0.5) * 3;
      if (rnd() >= o.dropRate) {
        let a, w = [0, 0, 0];
        const up = upB(Math.min(Math.max(tj, 0), end));
        const rest = k => [o.gravSign * G * k * up[0], o.gravSign * G * k * up[1], o.gravSign * G * k * up[2]];
        if (tj < T0 - 100) a = rest(1);
        else if (tj < T0) a = rest(1.5);                         // push before release
        else if (tj <= T1) {
          if (tj >= T0 && tj <= T1) w = omega(tj);
          const wm = Math.hypot(...w), c = o.r * wm * wm;        // centripetal leak from sensor offset
          a = [c * 0.6 + o.airG * G * 0.55, c * 0.1, c * 0.8 + o.airG * G * 0.8];
          if (o.glitchFrac && tj >= T0 + o.airMs * o.glitchFrac && tj < T0 + o.airMs * o.glitchFrac + 3.5 * dt) a = [0, 0, 2.2 * G]; // spurious bump (hand jerk) mid-air
        } else if (tj < T1 + 2 * dt + 3) { a = rest(3.2); }      // catch impact
        else if (tj < T1 + 5 * dt) a = rest(1.4);
        else a = rest(1);
        const rate = [w[0] / D2R, w[1] / D2R, w[2] / D2R];       // browser rotationRate: alpha(x), beta(y = long axis), gamma(z)
        const rr = rate.map(v => Math.max(-o.clip, Math.min(o.clip, v + gauss() * 0.4 * o.noise)));
        let tr = +(tj).toFixed(2) + 5000;
        if (o.deliveryJitter) { tr = +(t + 5000 + (rnd() - 0.5) * 2 * o.deliveryJitter).toFixed(2); if (out.length && tr <= out[out.length - 1].t) tr = out[out.length - 1].t + 0.5; }
        out.push({ t: tr, iv: o.interval ? 1 / o.hz : undefined, a: a.map(v => v + gauss() * 0.08 * o.noise), u: null, r: rr });
      }
      t += dt;
    }
    return out;
  }

  /* trick -> raw degrees using the config's sign conventions. flipN: + kickflip; shoveN: +backside (180 units). */
  function specForTrick(flipN, shoveN, cfg, extra) {
    const st = cfg.stance === 'goofy' ? -1 : 1;
    const dur = 520 + 170 * Math.abs(flipN) + 110 * Math.abs(shoveN);
    return Object.assign({ flip: flipN * 360 * cfg.flipSign * st, yaw: shoveN * 180 * cfg.yawBacksideSign * st, airMs: dur }, extra || {});
  }

  SG.synth = { makeStream, specForTrick, mulberry32 };
  if (typeof module !== 'undefined') module.exports = SG.synth;
})(typeof window !== 'undefined' ? window : globalThis);
