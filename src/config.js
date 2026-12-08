/* Tunable configuration + data-driven trick rule table.
 * Everything the classifier/engine uses lives here so thresholds can be tuned from recorded throws.
 *
 * SIGN CONVENTIONS (see README.md "Axes & signs"):
 *   phone flat, screen up, top edge = nose, long axis = phone Y.
 *   iOS rotationRate: alpha = about Z (screen normal, + = CCW seen from above),
 *                     beta  = about X (short axis),  gamma = about Y (long axis, + = right edge goes down
 *                     as seen from the tail looking at the nose).   [W3C right-hand convention; verify on device]
 *   Regular stance: kickflip = board turns CCW seen from the tail (heel edge down first)  => gamma NEGATIVE
 *                   backside shove-it = CLOCKWISE seen from above                          => alpha NEGATIVE
 *   Goofy mirrors both.  flipSign / yawBacksideSign flip these if the device disagrees (Calibrate buttons do it).
 */
(function (g) {
  const SG = g.SG || (g.SG = {});

  SG.DEFAULT_CONFIG = {
    version: 2,
    stance: 'regular',        // 'regular' | 'goofy'
    flipSign: -1,             // regular stance: sign(gamma) of a KICKFLIP
    yawBacksideSign: -1,      // regular stance: sign(alpha) of a BACKSIDE shove-it (pop shove-it)
    rateScale: 1,             // multiply rotationRate to get deg/s (iOS Safari already deg/s; use 57.2958 if rad/s)

    detect: {
      g: 9.80665,
      dtMode: 'auto',         // 'auto' = smooth virtual clock from event.interval (robust to bunched delivery); 'timestamp' = raw event.timeStamp deltas
      // --- free-fall (primary) detector. Loosened in v0.2: real phones read 0.1-0.4 g in the air, more when spinning off-centre.
      ffEnterG: 0.75,         // |a| below this ...
      ffEnterSamples: 2,      // ... for this many consecutive samples (~33 ms @60Hz) => takeoff
      backdateG: 1.0,         // walk takeoff back over preceding samples below this
      backdateMax: 4,
      preRollMs: 50,          // also integrate rotation this long before free-fall (flick during release)
      gravityWindowMs: [260, 60], // pre-takeoff window (ms before takeoff) used for the initial gravity/tilt
      ffExitG: 1.05,          // |a| back above this => maybe landing
      exitSamples: 2,         // ... for this many samples
      impactG: 1.5,           // peak |a| in the exit run that confirms a catch
      settleDps: 120,         // or: mean |rate| in exit run below this (rotation stopped) confirms a catch
      landMaxRun: 10,         // give up waiting for confirmation, treat as landed
      minAirMs: 150,          // shorter = tiny hop, ignored (a real palm toss is ~250-500 ms)
      maxAirMs: 3000,         // longer = cancel
      postMs: 250,            // collect this long after the catch to read final orientation
      cooldownMs: 400,
      clipDps: 1950,          // gyro saturation guard (iPhone gyro full scale ~2000 deg/s)
      maxGapMs: 60,           // flag gaps between samples above this
      // --- rotation-burst fallback detector (works even when free-fall is marginal)
      burstEnterDps: 300,     // |rate| above this starts a burst
      burstExitDps: 120,      // below this for burstQuietMs ends it
      burstQuietMs: 80,
      burstMaxMs: 2500,
      burstPreRollMs: 60,
      burstFallback: true,    // treat qualifying bursts as tosses when free-fall was not detected
      fallbackMinAG: 1.0,     // ... only if |a| dipped below this (some free-fall-ish dip)
      fallbackRunSamples: 4,  // ... for at least this many consecutive samples
      fallbackMinDeg: 150,    // ... and some axis rotated at least this much
      fallbackMinMs: 120, fallbackMaxMs: 1800,
      mergeBurst: true        // if the air window under-counts flip vs. the rotation burst, use the burst's numbers
    },

    quant: {
      flipMin: 0.62,          // fraction of 360 needed to count as one flip
      shoveMin: 0.55,         // fraction of 180 needed to count as one shove unit
      pitchMin: 0.75,         // fraction of 360 of end-over-end rotation => "Impossible"
      bailFlipDeg: 140,       // roll residual (from nearest whole flip) above this = landed wrong side up
      bailPitchDeg: 140,
      bailTiltDeg: 100,       // gravity direction changed by more than this between hold and catch = BAILED
      sloppyYawDeg: 55,       // yaw residual from nearest 180 above this = sketchy
      sloppyTiltDeg: 50
    },

    // Rule table. flip: signed whole flips (+ kickflip, - heelflip). shove: signed 180-units (+ backside, - frontside).
    // name/sub are what is displayed. pts = base score. Anything not listed falls back to "<spin> <flip name>".
    rules: [
      { flip: 0, shove: 0,  name: 'Ollie',                  sub: 'no rotation',                   pts: 10 },
      { flip: 0, shove: 1,  name: 'Pop Shove-It',           sub: 'backside 180',                  pts: 25 },
      { flip: 0, shove: -1, name: 'Frontside Pop Shove-It', sub: 'frontside 180',                 pts: 25 },
      { flip: 0, shove: 2,  name: '360 Shove-It',           sub: 'backside 360',                  pts: 45 },
      { flip: 0, shove: -2, name: 'Frontside 360 Shove-It', sub: 'frontside 360',                 pts: 45 },
      { flip: 1, shove: 0,  name: 'Kickflip',               sub: '',                              pts: 40 },
      { flip: -1, shove: 0, name: 'Heelflip',               sub: '',                              pts: 40 },
      { flip: 1, shove: 1,  name: 'Varial Kickflip',        sub: 'kickflip + backside 180',       pts: 65 },
      { flip: -1, shove: 1, name: 'Varial Heelflip',        sub: 'heelflip + backside 180',       pts: 65 },
      { flip: 1, shove: -1, name: 'Hardflip',               sub: 'kickflip + frontside 180',      pts: 70 },
      { flip: -1, shove: -1, name: 'Inward Heelflip',       sub: 'heelflip + frontside 180',      pts: 70 },
      { flip: 1, shove: 2,  name: '360 Flip',               sub: 'tre flip: kickflip + bs 360',   pts: 95 },
      { flip: -1, shove: -2, name: 'Laser Flip',            sub: 'heelflip + frontside 360',      pts: 100 },
      { flip: 2, shove: 0,  name: 'Double Kickflip',        sub: '',                              pts: 85 },
      { flip: -2, shove: 0, name: 'Double Heelflip',        sub: '',                              pts: 85 },
      { flip: 3, shove: 0,  name: 'Triple Kickflip',        sub: '',                              pts: 140 },
      { flip: -3, shove: 0, name: 'Triple Heelflip',        sub: '',                              pts: 140 }
    ],
    pitchRule: { name: 'Impossible', sub: 'end-over-end', pts: 80 },
    fallbackPts: { base: 10, perFlip: 30, perShove: 20 }
  };

  SG.TRICK_NAMES = SG.DEFAULT_CONFIG.rules.map(r => r.name).concat(['540 Kickflip', '540 Shove-It', '720 Heelflip', 'Impossible', 'BAILED']);

  SG.VERSION = '0.2';
  SG.CAL_KEY = 'skatephone.cal.v1';

  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const median = a => { const b = a.slice().sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : NaN; };

  /* items: [{flipDeg (raw sensor sign), airMs|null, airP80G|null, minAG, peakGamma}]  from the user's 5 kickflips.
   * returns learned values or {error}. */
  SG.learnFromThrows = function (items, stance) {
    const use = items.filter(i => Math.abs(i.flipDeg) >= 100);
    if (use.length < 3) return { error: 'Only ' + use.length + ' usable throws (need >= 3 with at least 100 deg of roll).' };
    const pos = use.filter(i => i.flipDeg > 0).length, neg = use.length - pos;
    const dom = pos >= neg ? 1 : -1, consistency = Math.max(pos, neg) / use.length;
    const st = stance === 'goofy' ? -1 : 1;
    const mags = use.map(i => Math.abs(i.flipDeg));
    const ff = use.filter(i => i.airP80G != null && i.airMs != null);
    const L = { n: use.length, consistency: +consistency.toFixed(2), flipSign: dom * st, stance,
      medianFlipDeg: Math.round(median(use.map(i => i.flipDeg))), learnedAt: new Date().toISOString(), notes: [] };
    if (consistency < 0.8) L.notes.push('Roll direction was mixed (' + pos + ' + / ' + neg + ' -). Sign taken from the majority.');
    L.flipMin = +clamp(0.8 * Math.min.apply(null, mags) / 360, 0.35, 0.62).toFixed(2);
    L.burstEnterDps = Math.round(clamp(0.35 * median(use.map(i => i.peakGamma || 0)), 150, 400));
    if (ff.length >= 2) {
      L.ffEnterG = +clamp(1.25 * Math.max.apply(null, ff.map(i => i.airP80G)) + 0.05, 0.65, 0.95).toFixed(2);
      L.ffExitG = +clamp(L.ffEnterG + 0.25, 0.9, 1.25).toFixed(2);
      L.minAirMs = Math.round(clamp(0.6 * Math.min.apply(null, ff.map(i => i.airMs)), 100, 200));
    } else L.notes.push('Free-fall was detected on < 2 throws, so the free-fall thresholds were left unchanged (rotation fallback is catching your tosses).');
    return L;
  };
  SG.applyLearned = function (cfg, L) {
    if (!L || L.error) return cfg;
    if (L.flipSign) cfg.flipSign = L.flipSign;
    ['ffEnterG', 'ffExitG', 'minAirMs', 'burstEnterDps'].forEach(k => { if (L[k] != null) cfg.detect[k] = L[k]; });
    if (L.flipMin != null) cfg.quant.flipMin = L.flipMin;
    return cfg;
  };

  if (typeof module !== 'undefined') module.exports = SG.DEFAULT_CONFIG;
})(typeof window !== 'undefined' ? window : globalThis);
