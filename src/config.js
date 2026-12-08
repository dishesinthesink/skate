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
    version: 1,
    stance: 'regular',        // 'regular' | 'goofy'
    flipSign: -1,             // regular stance: sign(gamma) of a KICKFLIP
    yawBacksideSign: -1,      // regular stance: sign(alpha) of a BACKSIDE shove-it (pop shove-it)
    rateScale: 1,             // multiply rotationRate to get deg/s (iOS Safari already deg/s; use 57.2958 if rad/s)

    detect: {
      g: 9.80665,
      ffEnterG: 0.6,          // |a| below this ...
      ffEnterSamples: 3,      // ... for this many consecutive samples (~50 ms @60Hz) => takeoff
      backdateG: 0.9,         // walk takeoff back over preceding samples below this
      backdateMax: 4,
      preRollMs: 40,          // also integrate rotation this long before free-fall (flick during release)
      gravityWindowMs: [260, 60], // pre-takeoff window (ms before takeoff) used for the initial gravity/tilt
      ffExitG: 0.9,           // |a| back above this => maybe landing
      exitSamples: 3,         // ... for this many samples
      impactG: 1.7,           // peak |a| in the exit run that confirms a catch
      settleDps: 150,         // or: mean |rate| in exit run below this (rotation stopped) confirms a catch
      landMaxRun: 12,         // give up waiting for confirmation, treat as landed
      minAirMs: 250,          // shorter = tiny hop, ignored
      maxAirMs: 3000,         // longer = cancel
      postMs: 250,            // collect this long after the catch to read final orientation
      cooldownMs: 400,
      clipDps: 1950,          // gyro saturation guard (iPhone gyro full scale ~2000 deg/s)
      maxGapMs: 60            // flag gaps between samples above this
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

  if (typeof module !== 'undefined') module.exports = SG.DEFAULT_CONFIG;
})(typeof window !== 'undefined' ? window : globalThis);
