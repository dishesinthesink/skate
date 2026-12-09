/* v0.7.7 "Recalibrate: flat & forward" - the user's neutral phone pose (Settings gear).
 *
 * Separate from the Lab's guided calibration (SG.CAL_KEY), which learns toss-detection THRESHOLDS (free-fall / burst).
 * This one stores a reference POSE: the gravity vector while the phone lies flat in the palm, screen up, top edge pointing
 * straight away from the user, plus the "forward" (nose) direction.
 *
 * Pure math + validation here (no DOM), so node tests can use it. UI / countdown lives in flatcal-ui.js.
 *
 * Sensor convention (iPhone / Safari, confirmed from Dillon's uploads): accelerationIncludingGravity reads about
 * (0, 0, -9.8) m/s^2 when the phone lies screen-up. So the "up" direction in the device frame is MINUS the reading.
 */
(function (g) {
  'use strict';
  const SG = g.SG || (g.SG = {});
  const R2D = 180 / Math.PI, D2R = Math.PI / 180;
  const KEY = 'skatephone.flatforward.v1';
  const P = {
    captureMs: 1200,          // capture length after the 3-2-1 countdown
    countdownStepMs: 1000,
    maxStillDps: 25,          // any gyro axis above this during the capture = the phone was moving
    maxGravitySpreadDeg: 3,   // gravity direction wobble (max angle of a sample from the mean) above this = moving
    maxTiltFromScreenUpDeg: 35, // reject a reference tilted more than this from screen-up (also rejects screen-down)
    minSamples: 15,
    g: 9.80665
  };
  const hyp = v => Math.hypot(v[0], v[1], v[2]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = v => { const n = hyp(v) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
  const angleBetween = (p, q) => { const d = dot(p, q) / (hyp(p) * hyp(q) || 1); return Math.acos(Math.max(-1, Math.min(1, d))) * R2D; };

  // angle between the phone's screen normal (+z) and straight up, from a gravity READING (iOS: screen-up => reading.z < 0)
  function tiltFromScreenUp(gv) { const u = unit(gv); return Math.acos(Math.max(-1, Math.min(1, -u[2]))) * R2D; }

  // Rotation that carries the reference "up" (in the device frame) onto the device +z axis: the smallest rotation that
  // makes the calibrated flat pose read as perfectly flat. Identity when there is no calibration.
  function alignRotation(upRef) {
    const a = unit(upRef), b = [0, 0, 1];
    let v = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const s = hyp(v), c = dot(a, b);
    if (s < 1e-9) return c > 0 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : [[1, 0, 0], [0, -1, 0], [0, 0, -1]];   // parallel / anti-parallel
    const k = v.map(x => x / s), K = [[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]];
    const K2 = mul(K, K);
    return [0, 1, 2].map(i => [0, 1, 2].map(j => (i === j ? 1 : 0) + s * K[i][j] + (1 - c) * K2[i][j]));
  }
  const mul = (A, B) => [0, 1, 2].map(i => [0, 1, 2].map(j => A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j]));
  const apply = (R, v) => [0, 1, 2].map(i => R[i][0] * v[0] + R[i][1] * v[1] + R[i][2] * v[2]);

  // Validate a stored / candidate calibration. Returns { ok, reason, cal } with cal = cleaned copy.
  function validate(c) {
    if (!c || typeof c !== 'object') return { ok: false, reason: 'none' };
    const gv = c.gravity;
    if (!Array.isArray(gv) || gv.length !== 3 || !gv.every(x => typeof x === 'number' && isFinite(x))) return { ok: false, reason: 'bad gravity vector' };
    const mag = hyp(gv) / P.g;
    if (mag < 0.7 || mag > 1.3) return { ok: false, reason: 'gravity magnitude ' + mag.toFixed(2) + ' g is not a resting reading' };
    const tilt = tiltFromScreenUp(gv);
    if (tilt > P.maxTiltFromScreenUpDeg) return { ok: false, reason: 'reference is ' + Math.round(tilt) + ' deg from screen-up (limit ' + P.maxTiltFromScreenUpDeg + ' deg)' };
    return { ok: true, cal: c, tiltFromScreenUpDeg: tilt };
  }

  // Build a calibration from captured samples. samples: [{ t, a:[x,y,z] gravity reading, r:[alpha,beta,gamma] deg/s, heading? }]
  // returns { ok:true, cal } or { ok:false, reason:'moving'|'not-flat'|'no-data', message }
  function fromSamples(samples, opts) {
    opts = opts || {};
    const S = (samples || []).filter(s => s && Array.isArray(s.a) && s.a.every(x => typeof x === 'number' && isFinite(x)));
    if (S.length < P.minSamples) return { ok: false, reason: 'no-data', message: 'No motion data arrived. Allow motion access and try again.' };
    const mean = [0, 1, 2].map(i => S.reduce((q, s) => q + s.a[i], 0) / S.length);
    let peak = 0, spread = 0;
    for (const s of S) {
      if (Array.isArray(s.r)) peak = Math.max(peak, Math.abs(s.r[0] || 0), Math.abs(s.r[1] || 0), Math.abs(s.r[2] || 0));
      spread = Math.max(spread, angleBetween(s.a, mean));
    }
    const tilt = tiltFromScreenUp(mean);
    const mag = hyp(mean) / P.g;
    const stats = { samples: S.length, peakDps: +peak.toFixed(1), gravitySpreadDeg: +spread.toFixed(2), tiltFromScreenUpDeg: +tilt.toFixed(1), magnitudeG: +mag.toFixed(3) };
    if (peak > P.maxStillDps || spread > P.maxGravitySpreadDeg) {
      return { ok: false, reason: 'moving', stats, message: 'The phone was moving (rotation up to ' + Math.round(peak) + ' deg/s). Hold it still and try again.' };
    }
    if (mag < 0.7 || mag > 1.3) return { ok: false, reason: 'moving', stats, message: 'The phone was being moved (not resting). Hold it still and try again.' };
    if (tilt > P.maxTiltFromScreenUpDeg) {
      return { ok: false, reason: 'not-flat', stats, message: 'The phone was tilted ' + Math.round(tilt) + ' deg from flat / screen-up (limit ' + P.maxTiltFromScreenUpDeg + ' deg). Lay it flat, screen up, and try again.' };
    }
    // forward = the device long axis (+y, top edge), which the user pointed straight away from them. Gravity fixes pitch and
    // roll only (rotation about the vertical is invisible to it), so the forward reference records the nose axis in the
    // levelled device frame: +y with the calibrated tilt removed, projected onto the horizontal plane.
    const up = unit(mean).map(x => -x);                  // device-frame "up"
    const R = alignRotation(up);
    let fwd = apply(R, [0, 1, 0]);
    fwd = [fwd[0], fwd[1], 0];                           // horizontal part (levelled frame: horizontal = z 0)
    const fn = Math.hypot(fwd[0], fwd[1]) || 1; fwd = [fwd[0] / fn, fwd[1] / fn, 0];
    const headings = S.map(s => s.heading).filter(h => typeof h === 'number' && isFinite(h));
    let heading = null;
    if (headings.length) {   // circular mean
      const sx = headings.reduce((q, h) => q + Math.cos(h * D2R), 0), sy = headings.reduce((q, h) => q + Math.sin(h * D2R), 0);
      heading = (Math.atan2(sy, sx) * R2D + 360) % 360;
    }
    const cal = {
      v: 1, kind: 'flat-forward-pose',
      calibratedAt: opts.now || new Date().toISOString(),
      gravity: mean.map(x => +x.toFixed(4)),
      up: up.map(x => +x.toFixed(5)),
      tiltFromScreenUpDeg: +tilt.toFixed(2),
      forward: { deviceAxis: [0, 1, 0], levelled: fwd.map(x => +x.toFixed(5)), headingDeg: heading == null ? null : +heading.toFixed(1), headingSource: heading == null ? null : (opts.headingSource || 'unknown') },
      stats
    };
    return { ok: true, cal, stats };
  }

  function load(storage) {
    try { const c = JSON.parse((storage || g.localStorage).getItem(KEY)); return validate(c).ok ? c : null; } catch (e) { return null; }
  }
  function save(c, storage) { try { (storage || g.localStorage).setItem(KEY, JSON.stringify(c)); return true; } catch (e) { return false; } }
  function clear(storage) { try { (storage || g.localStorage).removeItem(KEY); return true; } catch (e) { return false; } }

  // Levelling rotation for a calibration (or null if unusable).
  function levelRotation(c) {
    const v = validate(c);
    if (!v.ok) return null;
    const up = unit(c.gravity).map(x => -x);
    return { R: alignRotation(up), gravity: c.gravity.slice(), tiltDeg: v.tiltFromScreenUpDeg };
  }

  SG.flatCal = { KEY, P, tiltFromScreenUp, alignRotation, validate, fromSamples, load, save, clear, levelRotation, angleBetween, apply };
  if (typeof module !== 'undefined') module.exports = SG.flatCal;
})(typeof window !== 'undefined' ? window : globalThis);
