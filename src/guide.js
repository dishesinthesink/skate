/* Trick guide data + animation maths (v0.6). Pure: no DOM, so node tests can drive it through the real classifier / engine.
 *
 * ONE table (GUIDE_TRICKS) describes each trick as SIGNED WHOLE UNITS in the classifier's own terms:
 *     flip  = whole flips about the long axis (rotationRate.beta, device Y):  + kickflip, - heelflip
 *     shove = 180-degree units about the screen normal (rotationRate.gamma, device Z): + backside, - frontside
 * Degrees are never typed in here: rotationFor(trick, cfg) turns the units into raw sensor-sign degrees exactly like the classifier
 * reads them back (flipDeg*flipSign*stance = flips, yawDeg*yawBacksideSign*stance = shoves), so the sign conventions, stance and every
 * threshold come from cfg (src/config.js) - nothing is duplicated.
 *
 * Verified physical meaning of the signs: rotationRate follows the right-hand rule about the device axes (x right, y top edge, z out of the
 * screen). On Dillon's v0.3 kickflips the orientation-derived body rate about y correlated +0.94 (ratio 0.96) with rotationRate.beta.
 * So: +beta = right edge dips first; -gamma (backside, regular stance) = clockwise seen from above with the screen up.
 */
(function (g) {
  const SG = g.SG || (g.SG = {});
  const D2R = Math.PI / 180;

  // id, display name, classifier name (must equal what SG.classify returns), whole units, group, one-liner
  const GUIDE_TRICKS = [
    { id: 'ollie',         display: 'Ollie',            name: 'Ollie',                  flip: 0,  shove: 0,  group: 'Basics',  blurb: 'Just the toss: straight up, no rotation, catch it screen-up.' },
    { id: 'kickflip',      display: 'Kickflip',         name: 'Kickflip',               flip: 1,  shove: 0,  group: 'Flips',   blurb: 'One full roll about the long axis, kickflip direction.' },
    { id: 'heelflip',      display: 'Heelflip',         name: 'Heelflip',               flip: -1, shove: 0,  group: 'Flips',   blurb: 'One full roll about the long axis the other way.' },
    { id: 'pop-shove-it',  display: 'Pop Shove-It',     name: 'Pop Shove-It',           flip: 0,  shove: 1,  group: 'Shove-its', blurb: 'Backside 180: spin flat like a record, no flip.' },
    { id: 'fs-shove-it',   display: 'Frontside Pop Shove-It', name: 'Frontside Pop Shove-It', flip: 0,  shove: -1, group: 'Shove-its', blurb: 'Frontside 180: the same flat spin in the other direction.' },
    { id: '360-shove-it',  display: '360 Pop Shove-It', name: '360 Pop Shove-It',           flip: 0,  shove: 2,  group: 'Shove-its', blurb: 'Two backside half-turns in one toss, flat.' },
    { id: 'double-kickflip', display: 'Double Kickflip', name: 'Double Kickflip',       flip: 2,  shove: 0,  group: 'Flips',   blurb: 'Two full kickflip rolls: needs a higher, harder flick.' },
    { id: 'double-heelflip', display: 'Double Heelflip', name: 'Double Heelflip',       flip: -2, shove: 0,  group: 'Flips',   blurb: 'Two full heelflip rolls.' },
    { id: 'varial-kickflip', display: 'Varial Kickflip', name: 'Varial Kickflip',       flip: 1,  shove: 1,  group: 'Combos',  blurb: 'Kickflip roll plus a backside 180 spin.' },
    { id: 'varial-heelflip', display: 'Varial Heelflip', name: 'Varial Heelflip',       flip: -1, shove: 1,  group: 'Combos',  blurb: 'Heelflip roll plus a backside 180 spin.' },
    { id: 'hardflip',      display: 'Hardflip',         name: 'Hardflip',               flip: 1,  shove: -1, group: 'Combos',  blurb: 'Kickflip roll plus a frontside 180 spin.' },
    { id: 'inward-heelflip', display: 'Inward Heelflip', name: 'Inward Heelflip',       flip: -1, shove: -1, group: 'Combos',  blurb: 'Heelflip roll plus a frontside 180 spin.' },
    { id: 'laser-flip',    display: 'Laser Flip',       name: 'Laser Flip',             flip: -1, shove: -2, group: 'Combos',  blurb: 'Inward-heel style: heelflip roll plus a frontside 360 spin.' },
    { id: '360-flip',      display: '360 Flip',               name: '360 Flip',               flip: 1,  shove: 2,  group: 'Combos',  blurb: 'The tre: kickflip roll plus a backside 360 spin.' },
    { id: '540-shove-it',  display: '540 Pop Shove-It',         name: '540 Pop Shove-It',           flip: 0,  shove: 3,  group: 'Spins',   blurb: 'Three backside half-turns, flat. Needs a big flick.' },
    { id: '720-shove-it',  display: '720 Pop Shove-It',         name: '720 Pop Shove-It',           flip: 0,  shove: 4,  group: 'Spins',   blurb: 'Two full backside turns, flat. Expert level.' },
    // v0.9.3: the frontside mirrors and the triples, so the guide covers every flat trick the classifier can name
    { id: 'fs-360-shove-it', display: 'Frontside 360 Pop Shove-It', name: 'Frontside 360 Pop Shove-It', flip: 0, shove: -2, group: 'Shove-its', blurb: 'Two frontside half-turns in one toss, flat.' },
    { id: 'fs-540-shove-it', display: 'Frontside 540 Pop Shove-It', name: 'Frontside 540 Pop Shove-It', flip: 0, shove: -3, group: 'Spins',   blurb: 'Three frontside half-turns, flat. Needs a big flick.' },
    { id: 'fs-720-shove-it', display: 'Frontside 720 Pop Shove-It', name: 'Frontside 720 Pop Shove-It', flip: 0, shove: -4, group: 'Spins',   blurb: 'Two full frontside turns, flat. Expert level.' },
    { id: 'triple-kickflip', display: 'Triple Kickflip',  name: 'Triple Kickflip',             flip: 3,  shove: 0,  group: 'Flips',   blurb: 'Three full kickflip rolls in one toss.' },
    { id: 'triple-heelflip', display: 'Triple Heelflip',  name: 'Triple Heelflip',             flip: -3, shove: 0,  group: 'Flips',   blurb: 'Three full heelflip rolls in one toss.' },
    // v0.9.4: Impossible - end-over-end pitch about the SHORT axis (rotationRate.alpha, device X). pitch = whole 360-degree end-over-end turns.
    { id: 'impossible',    display: 'Impossible',         name: 'Impossible',                   flip: 0,  shove: 0,  pitch: 1, group: 'Flips', blurb: '360\u00B0 end-over-end flip over the short axis (nose over tail).' }
  ];
  // spin entries the brief calls "180 / 360 / 540 / 720": 180 = Pop Shove-It, 360 = 360 Pop Shove-It, 540 and 720 above
  const SPIN_LABELS = { 'pop-shove-it': '180 spin', '360-shove-it': '360 spin', '540-shove-it': '540 spin', '720-shove-it': '720 spin',
    'fs-shove-it': '180 spin', 'fs-360-shove-it': '360 spin', 'fs-540-shove-it': '540 spin', 'fs-720-shove-it': '720 spin' };

  // Coaching air time (ms) per trick: base + extra per flip / per shove. Guide-owned numbers (not detector thresholds): the test suite
  // replays each trick at this air time through the real engine and requires it to be detected as that trick.
  const AIR = { base: 520, perFlip: 170, perShove: 110, perPitch: 170 };
  // animation phases (seconds, at 1x): hold before the toss and settle after the catch
  const PHASE = { hold: 0.55, settle: 0.75, crouchPx: 8, dipPx: 10, peakPx: 105, flipStart: 0.06, flipEnd: 0.94 };

  const smooth = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
  const stanceOf = cfg => (cfg && cfg.stance === 'goofy' ? -1 : 1);
  const cfgOrDefault = cfg => cfg || SG.DEFAULT_CONFIG;

  function find(id) { return GUIDE_TRICKS.find(t => t.id === id) || null; }

  /* raw sensor-sign degrees the phone must accumulate (what the lab prints as "Flip about long axis" / "Spin (yaw)") */
  function rotationFor(trick, cfg) {
    cfg = cfgOrDefault(cfg); const st = stanceOf(cfg);
    // pitch (end-over-end) is read raw by the classifier (P = quantize(m.pitchDeg, 360)), so no sign / stance factor
    return { flipDeg: trick.flip * 360 * cfg.flipSign * st, yawDeg: trick.shove * 180 * cfg.yawBacksideSign * st, pitchDeg: (trick.pitch || 0) * 360 };
  }
  function airMsFor(trick) { return AIR.base + AIR.perFlip * Math.abs(trick.flip) + AIR.perShove * Math.abs(trick.shove) + AIR.perPitch * Math.abs(trick.pitch || 0); }

  /* total rotation -> SG.classify, exactly as the engine would hand it over after a clean, screen-up catch */
  function classifyTrick(trick, cfg) {
    cfg = cfgOrDefault(cfg); const r = rotationFor(trick, cfg);
    return SG.classify({ yawDeg: r.yawDeg, flipDeg: r.flipDeg, pitchDeg: r.pitchDeg, tiltDeg: 0, airMs: airMsFor(trick), clipped: 0 }, cfg);
  }
  function pointsOf(trick, cfg) { return classifyTrick(trick, cfg).points; }

  /* difficulty from the classifier's own point values (rule table / fallbackPts), so a re-tuned rule table re-tunes the guide */
  const TIERS = [[10, 1, 'Beginner'], [30, 2, 'Easy'], [50, 3, 'Medium'], [75, 4, 'Hard'], [Infinity, 5, 'Expert']];
  function difficulty(trick, cfg) {
    const pts = pointsOf(trick, cfg), t = TIERS.find(x => pts <= x[0]);
    return { level: t[1], label: t[2], points: pts };
  }

  /* what the detector actually needs, read from cfg (the learned values are already applied to cfg by the app) */
  function expects(cfg) {
    cfg = cfgOrDefault(cfg); const d = cfg.detect, q = cfg.quant;
    return {
      flipCountsFromDeg: Math.round(q.flipMin * 360), shoveCountsFromDeg: Math.round(q.shoveMin * 180),
      minAirMs: d.minAirMs, maxAirMs: d.maxAirMs, freeFallBelowG: d.ffEnterG, spinFasterThanDps: d.burstEnterDps,
      pitchCountsFromDeg: Math.round(q.pitchMin * 360), screenUpWithinDeg: q.screenUpTiltDeg, cleanLandingYawDeg: q.sloppyYawDeg, cleanLandingTiltDeg: q.sloppyTiltDeg, gyroClipDps: d.clipDps
    };
  }

  /* plain-language motion of the phone for this trick, derived from the SIGNS above (right-hand rule, see header) */
  function describe(trick, cfg) {
    cfg = cfgOrDefault(cfg); const r = rotationFor(trick, cfg), out = [];
    const flipTurns = Math.abs(trick.flip), spinDeg = Math.abs(trick.shove) * 180;
    if (trick.flip) out.push({ axis: 'flip', text: (flipTurns > 1 ? flipTurns + ' full rolls' : 'One full roll') + ' about the LONG axis (top edge to bottom edge). The ' +
      (r.flipDeg > 0 ? 'RIGHT (blue) edge' : 'LEFT edge') + ' dips first and the screen keeps rolling ' + (flipTurns * 360) + '° back to screen-up.' });
    if (trick.shove) out.push({ axis: 'spin', text: 'Turn flat like a record ' + spinDeg + '° ' + (r.yawDeg < 0 ? 'CLOCKWISE' : 'COUNTER-CLOCKWISE') +
      ' as seen from above, screen up' + (trick.flip ? ', while it rolls' : '') + '. The top (orange) edge ends up pointing ' + (trick.shove % 2 ? 'back at you' : 'forward again') + '.' });
    if (trick.pitch) out.push({ axis: 'pitch', text: 'Flip it END-OVER-END about the SHORT axis (left edge to right edge): the ' +
      (trick.pitch > 0 ? 'top (orange) edge lifts up toward you and goes over' : 'bottom edge lifts up toward you and goes over') + ', and the phone tumbles nose-over-tail ' +
      (Math.abs(trick.pitch) * 360) + '\u00B0 back to screen-up. No sideways roll and no flat spin \u2014 just the tumble.' });
    if (!trick.flip && !trick.shove && !trick.pitch) out.push({ axis: 'none', text: 'No rotation. Toss it straight up and let it come straight down.' });
    return out;
  }

  /* ---------------- animation ---------------- */
  function timeline(trick) {
    const air = airMsFor(trick) / 1000;
    return { hold: PHASE.hold, air, settle: PHASE.settle, total: PHASE.hold + air + PHASE.settle };
  }

  /* state at time t (s, loops). rotation is the target (raw sensor-sign deg). returns everything the renderer needs. */
  function poseAt(trick, cfg, t) {
    const tl = timeline(trick), rot = rotationFor(trick, cfg);
    t = ((t % tl.total) + tl.total) % tl.total;
    let phase, y = 0, prog = 0, u = null, label;
    if (t < tl.hold) {                                   // in the palm, small crouch before the toss
      const w = t / tl.hold; phase = 'hold'; label = 'HOLD'; y = -PHASE.crouchPx * smooth(w < 0.6 ? w / 0.6 : 1) * (w < 0.85 ? 1 : (1 - (w - 0.85) / 0.15));
    } else if (t < tl.hold + tl.air) {                   // free flight
      u = (t - tl.hold) / tl.air; phase = 'air'; y = PHASE.peakPx * 4 * u * (1 - u);
      prog = smooth((u - PHASE.flipStart) / (PHASE.flipEnd - PHASE.flipStart));
      label = u < PHASE.flipStart + 0.1 ? 'TOSS' : (u < PHASE.flipEnd - 0.02 && (trick.flip || trick.shove || trick.pitch) ? 'ROTATE' : (u < 0.6 ? 'UP' : 'CATCH'));
      if (u > 0.9) label = 'CATCH';
    } else {                                             // caught: small dip, then settle
      const w = (t - tl.hold - tl.air) / tl.settle; phase = 'settle'; prog = 1;
      y = -PHASE.dipPx * Math.sin(Math.PI * Math.min(1, w * 2.2)) * (w < 0.45 ? 1 : 0); label = w < 0.5 ? 'CATCH' : 'STUCK';
    }
    const fade = t > tl.total - 0.12 ? (tl.total - t) / 0.12 : (t < 0.1 ? t / 0.1 : 1);   // snap back to the start pose hidden by a quick blink
    return { t, total: tl.total, phase, label, u, prog, y, fade: Math.max(0.15, fade), flipDeg: rot.flipDeg * prog, yawDeg: rot.yawDeg * prog, pitchDeg: rot.pitchDeg * prog,
      targetFlipDeg: rot.flipDeg, targetYawDeg: rot.yawDeg, targetPitchDeg: rot.pitchDeg, liftPx: y };
  }

  // ---- 3x3 maths, right-handed world: X right, Y up, Z toward the viewer.  Device frame: x short axis (right), y long axis (top edge), z out of the screen.
  const mm = (A, B) => A.map((r, i) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const mv = (A, v) => [A[0][0] * v[0] + A[0][1] * v[1] + A[0][2] * v[2], A[1][0] * v[0] + A[1][1] * v[1] + A[1][2] * v[2], A[2][0] * v[0] + A[2][1] * v[1] + A[2][2] * v[2]];
  const Rx = a => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
  const Ry = a => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
  const FLAT = Rx(-90 * D2R);          // phone flat in the palm, screen up, top edge pointing away from the viewer
  /* device -> world.  Same composition as the engine: yaw about the WORLD vertical applied after the roll about the BODY long axis.
   * rawFlipDeg / rawYawDeg are raw sensor-sign degrees (right-hand rule about device Y and about world up). */
  /* v0.9.4: rawPitchDeg = end-over-end rotation about the BODY short axis (device X), applied in the body frame like the roll.
   * +pitch lifts the top edge up toward the viewer (same sense as the synth / engine pitchDeg). */
  function orientation(rawFlipDeg, rawYawDeg, rawPitchDeg) { return mm(Ry(rawYawDeg * D2R), mm(FLAT, mm(Rx((rawPitchDeg || 0) * D2R), Ry(rawFlipDeg * D2R)))); }
  // CSS world has y DOWN: C = F R F with F = diag(1,-1,1); returns a CSS matrix3d() string (column-major)
  function cssMatrix(R) {
    const f = [1, -1, 1], c = (i, j) => (f[i] * f[j] * R[i][j]).toFixed(5);
    return 'matrix3d(' + [c(0, 0), c(1, 0), c(2, 0), 0, c(0, 1), c(1, 1), c(2, 1), 0, c(0, 2), c(1, 2), c(2, 2), 0, 0, 0, 0, 1].join(',') + ')';
  }
  // world direction of a device axis for the current pose (axis 0 = x short, 1 = y long/top edge, 2 = z screen normal)
  function deviceAxis(R, axis) { return mv(R, [axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0]); }

  /* v0.9.3: points shown in the Trick Guide. basePoints() is the clean-landing value the classifier gives this trick, read through
   * SG.classify (rule table pts / fallbackPts), so the guide can never drift from the game. scoringInfo() describes the real free-skate
   * scoring in app.js: score += points * min(streak, MAX_STREAK_MULT); sketchy landing = half points; bail = 0. There is no height bonus. */
  const MAX_STREAK_MULT = 5;
  function basePoints(trick, cfg) { const c = classifyTrick(trick, cfg); return c.landing === 'bail' ? 0 : c.points; }
  function fmtPts(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function scoringInfo(cfg) {
    cfg = cfgOrDefault(cfg); const f = cfg.fallbackPts;
    return { maxStreakMult: MAX_STREAK_MULT, sloppyFactor: 0.5, perFlip: f.perFlip, perShove: f.perShove,
      summary: 'Points shown are base points for a clean catch. A sketchy landing scores half, a bail 0. In free skate each landed trick in a row raises your streak, and the trick scores base \u00D7 streak (up to \u00D7' + MAX_STREAK_MULT + ').',
      extra: 'Bigger combos not listed here scale up: +' + f.perShove + ' pts per extra 180\u00B0 of spin and +' + f.perFlip + ' pts per flip (e.g. 900 Pop Shove-It ' +
        fmtPts(f.base + 5 * f.perShove) + ', 540 Kickflip ' + fmtPts(f.base + f.perFlip + 3 * f.perShove) + ', 720 Kickflip ' + fmtPts(f.base + f.perFlip + 4 * f.perShove) + ').',
      detail: 'Clean catch = full base points \u00B7 sketchy landing = half \u00B7 bail = 0. Free skate: base \u00D7 streak, up to \u00D7' + MAX_STREAK_MULT + '.' };
  }

  SG.guide = { tricks: GUIDE_TRICKS, find, basePoints, fmtPts, scoringInfo, MAX_STREAK_MULT, spinLabels: SPIN_LABELS, AIR, PHASE, rotationFor, airMsFor, classifyTrick, difficulty, expects, describe, timeline, poseAt,
    orientation, cssMatrix, deviceAxis, FLAT, math: { mm, mv, Rx, Ry } };
  if (typeof module !== 'undefined') module.exports = SG.guide;
})(typeof window !== 'undefined' ? window : globalThis);
