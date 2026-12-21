/* Tunable configuration + data-driven trick rule table.
 * Everything the classifier/engine uses lives here so thresholds can be tuned from recorded throws.
 *
 * SIGN CONVENTIONS (see README.md "Axes & signs"):
 *   phone flat, screen up, top edge = nose, long axis = phone Y.
 *   rotationRate AS REPORTED BY BROWSERS (confirmed by Dillon's real data, and by the W3C spec as updated in 2019):
 *                     alpha = about X (short axis),  beta = about Y (long axis, nose-tail),  gamma = about Z (screen normal).
 *   Regular stance: kickflip = positive beta (Dillon's throws: +330..+440 deg of beta per kickflip).
 *   Goofy mirrors both.  flipSign / yawBacksideSign flip these if the device disagrees (Calibrate buttons do it).
 *   Goofy mirrors both.  flipSign / yawBacksideSign flip these if the device disagrees (Calibrate buttons do it).
 */
(function (g) {
  const SG = g.SG || (g.SG = {});

  SG.DEFAULT_CONFIG = {
    version: 3,
    rateAxes: 'xyz',          // 'xyz': rotationRate alpha=X, beta=Y(long axis), gamma=Z  (real browsers). 'zxy' = old v0.2 assumption
    stance: 'regular',        // 'regular' | 'goofy'
    flipSign: 1,              // regular stance: sign of long-axis roll (rotationRate.beta) of a KICKFLIP. Dillon's 16 real kickflips: +beta.
    yawBacksideSign: -1,      // regular stance: sign of screen-normal spin (rotationRate.gamma) of a BACKSIDE shove-it (unverified)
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
      // --- v0.6.2 re-arm after a catch (palm wobble / settling / catch rebound used to re-enter 'air' and wipe the trick call)
      launchG: 1.5,           // a new takeoff needs a launch push before it: peak |a| >= this ... (Dillon's real tosses 1.83-6.3 g)
      launchArmedG: 1.3,      // ... relaxed to this once the phone has settled in the hand (palm wobble peaks <= 1.28 g)
      launchWindowMs: 400,    // ... within this long before free-fall starts
      rearmSettleMs: 250,     // 'settled in the hand' = |a| within rearmSettleG of 1 g and |rate| < rearmSettleDps for this long
      rearmSettleG: 0.15,
      rearmSettleDps: 80,
      airShowMs: 90,          // only report 'IN THE AIR' to the UI after this much uninterrupted free-fall
      clipDps: 1950,          // gyro saturation guard (iPhone gyro full scale ~2000 deg/s)
      maxGapMs: 60,           // flag gaps between samples above this
      // --- v0.8.4 flat-spin centrifugal immunity (fast 360/540/720 shove-its lift |axy| = w^2 r to 1.5-2.3 g while |az| ~ 0.02 g)
      flatSpinDps: 400,       // screen-normal |gamma| above this ...
      flatSpinRatio: 1.5,     // ... and dominating hypot(alpha, beta) by this factor => use |az|/g for free-fall
      flatSpinMinPreGz: 0.55, // pre-launch gravity |gz| required when entering free-fall via |az| (blocks vertical hand twists)
      // --- rotation-burst fallback detector (works even when free-fall is marginal)
      burstEnterDps: 300,     // |rate| above this starts a burst
      burstExitDps: 120,      // below this for burstQuietMs ends it
      burstQuietMs: 80,
      burstMaxMs: 2500,
      burstPreRollMs: 60,
      burstFallback: true,    // treat qualifying bursts as tosses when free-fall was not detected
      fallbackMinAG: 1.0,     // ... only if |a| dipped below this (some free-fall-ish dip)
      fallbackRunSamples: 3,  // ... for at least this many consecutive samples (v0.3: 4 -> 3)
      spinTossMinDeg: 200,    // (b) long-axis roll at least this much ...
      spinTossPeakDps: 600,   // ... and peak rotation rate at least this ...
      spinTossMaxMinAG: 0.8,  // (b) ... and min |a| during the spin below this
      fastSpinPeakDps: 1000,  // v0.4 (c) long-axis peak rate at least this ...
      fastSpinMinDeg: 250,    // ... and long-axis roll at least this => count as a toss even if |a| never dipped (off-centre sensor
                              //     reads centripetal acceleration: Dillon's uncounted heelflip, peak 1681 deg/s, min |a| 1.01 g)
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
      bailTiltDeg: 100,
      screenUpTiltDeg: 45,    // gravity-tilt below this = definitely screen-up, overrides the rotation-residual bail       // gravity direction changed by more than this between hold and catch = BAILED
      sloppyYawDeg: 55,       // yaw residual from nearest 180 above this = sketchy
      sloppyTiltDeg: 50
    },

    // v0.6.2: 360-flip signature. Dillon's real 360-flip throws integrate to ~720 deg of roll and ~0 deg of yaw (the phone
    // tumbles: its long axis swings +-70 deg, so a yaw read-out through Euler angles is ill-conditioned) and used to read as
    // Double Kickflip. What tells them apart from a true double kickflip is how much of the rotation is OFF the long axis:
    // pure double kickflips have 4-26 % off-axis path, the 360-flip throws 38-62 %.
    // v0.7.2: Dillon's Laser Flips are the exact mirror (roll -740, same 50 % off-axis share), so the rule works for both signs.
    tumble: { enabled: true, minDeg: 250, minFrac: 0.33 },

    // Rule table. flip: signed whole flips (+ kickflip, - heelflip). shove: signed 180-units (+ backside, - frontside).
    // name/sub are what is displayed. pts = base score. Anything not listed falls back to "<spin> <flip name>".
    rules: [
      { flip: 0, shove: 0,  name: 'Ollie',                  sub: 'no rotation',                   pts: 10 },
      { flip: 0, shove: 1,  name: 'Pop Shove-It',           sub: 'backside 180',                  pts: 25 },
      { flip: 0, shove: -1, name: 'Frontside Pop Shove-It', sub: 'frontside 180',                 pts: 25 },
      { flip: 0, shove: 2,  name: '360 Pop Shove-It',           sub: 'backside 360',                  pts: 45 },
      { flip: 0, shove: -2, name: 'Frontside 360 Pop Shove-It', sub: 'frontside 360',                 pts: 45 },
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

  /* v0.9.5: S.K.A.T.E. / S.K.8. multiplayer rotation cap (Pass & Play and Send Link). Single source of truth.
   * 1 flip = 360 deg, so maxFlips 3 = 1080 deg (Triple). 1 shove = 180 deg, so maxShoves 6 = 1080 deg (3 full spins).
   * Free Skate and the Lab are NOT capped. */
  SG.SKATE_CAP = { maxFlips: 3, maxShoves: 6, maxPitch: 1 };

  const capClamp = (n, mx) => (n > mx ? mx : n < -mx ? -mx : n);
  const FLIP_WORDS = { double: 2, triple: 3, quad: 4, quadruple: 4, quint: 5, quintuple: 5 };
  // trick name -> { flipN, shoveN, pitchN } (null if the name is not a rotation trick, e.g. BAILED)
  function countsFromName(name, cfg) {
    if (name == null) return null;
    const n = String(SG.canonicalTrickName(name)).replace(/\s+/g, ' ').trim();
    if (!n) return null;
    if (cfg.pitchRule && n.toLowerCase() === String(cfg.pitchRule.name).toLowerCase()) return { flipN: 0, shoveN: 0, pitchN: 1 };
    const rule = cfg.rules.find(r => r.name.toLowerCase() === n.toLowerCase());
    if (rule) return { flipN: rule.flip, shoveN: rule.shove, pitchN: 0 };
    let m = /^(frontside )?(\d+) pop shove-it$/i.exec(n);
    if (m) { const k = Math.round(+m[2] / 180); return { flipN: 0, shoveN: m[1] ? -k : k, pitchN: 0 }; }
    m = /^(?:(\d+) )?(?:(\d+)x |([a-z]+) )?(kickflip|heelflip)$/i.exec(n);
    if (m) {
      let k = 1;
      if (m[2]) k = +m[2];
      else if (m[3]) { k = FLIP_WORDS[m[3].toLowerCase()]; if (!k) return null; }
      const spin = m[1] ? Math.round(+m[1] / 180) : 0;
      return { flipN: /heel/i.test(m[4]) ? -k : k, shoveN: spin, pitchN: 0 };
    }
    return null;
  }
  /* capTrick(trick, cfg) -> { name, capped, original, flipN, shoveN }
   * trick: a classifier result ({ name, attempt, landing, flipN, shoveN, pitchN }) or a trick name string.
   * Over the cap -> counts clamped to +-maxFlips / +-maxShoves / +-maxPitch and renamed with the classifier's own naming. */
  SG.capTrick = function (trick, cfg) {
    cfg = cfg || SG.DEFAULT_CONFIG;
    const C = SG.SKATE_CAP;
    const isObj = trick && typeof trick === 'object';
    const bail = isObj && trick.landing === 'bail';
    const orig = isObj ? (bail ? trick.attempt : trick.name) : trick;
    const res = { name: orig, capped: false, original: orig, flipN: null, shoveN: null };
    let c = null;
    if (isObj && !bail && typeof trick.flipN === 'number' && typeof trick.shoveN === 'number') c = { flipN: trick.flipN, shoveN: trick.shoveN, pitchN: trick.pitchN | 0 };
    else c = countsFromName(orig, cfg);
    if (!c) return res;
    res.flipN = c.flipN; res.shoveN = c.shoveN;
    const f = capClamp(c.flipN, C.maxFlips), s = capClamp(c.shoveN, C.maxShoves), p = capClamp(c.pitchN || 0, C.maxPitch);
    if (f === c.flipN && s === c.shoveN && p === (c.pitchN || 0)) return res;
    const nm = SG.trickName ? SG.trickName(f, s, p, false, 0, cfg).name : orig;
    res.flipN = f; res.shoveN = s;
    res.name = SG.canonicalTrickName(nm);
    res.capped = String(res.name) !== String(SG.canonicalTrickName(orig));
    if (!res.capped) res.name = orig;
    return res;
  };
  SG.capTrickName = function (name, cfg) { const r = SG.capTrick(name, cfg); return r.capped ? r.name : name; };
  SG.skateCapLabel = function () { return 'MAX ' + SG.SKATE_CAP.maxFlips + '\u00d7 FLIPS / ' + (SG.SKATE_CAP.maxShoves * 180) + '\u00b0 SPINS'; };

  SG.TRICK_NAMES = SG.DEFAULT_CONFIG.rules.map(r => r.name).concat(['540 Pop Shove-It', 'Frontside 540 Pop Shove-It', '720 Pop Shove-It', 'Frontside 720 Pop Shove-It', '540 Kickflip', '720 Heelflip', 'Impossible', 'BAILED']);

  /* v0.8.4: one canonical name per trick everywhere (game banner, Trick Guide, Lab dropdown, S.K.A.T.E.).
   * Legacy names from older versions / saved data map onto the canonical spelling:
   *   "360 Shove-It" -> "360 Pop Shove-It", "Frontside Shove-It" -> "Frontside Pop Shove-It", "Shove-It" -> "Pop Shove-It",
   *   "Shove It" / "Shoveit" hyphenation, "FS" -> "Frontside", "BS" -> (backside is the default, dropped), "Tre Flip" -> "360 Flip". */
  SG.canonicalTrickName = function (name) {
    if (name == null) return name;
    let n = String(name).replace(/\s+/g, ' ').trim();
    if (!n || n === 'Other' || n === 'BAILED') return n;
    n = n.replace(/\bshove[ -]?it\b/ig, 'Shove-It');
    n = n.replace(/^F\.?S\.?\s+/i, 'Frontside ').replace(/^Front[- ]Side\s+/i, 'Frontside ');
    n = n.replace(/^B\.?S\.?\s+/i, '').replace(/^Back[- ]?side\s+/i, '');
    n = n.replace(/\s+/g, ' ').trim();
    if (/^(frontside )?(\d+ )?shove-it$/i.test(n)) n = n.replace(/shove-it$/i, 'Pop Shove-It');
    if (/^(tre|trey)[ -]?flip$/i.test(n) || /^360 tre[ -]?flip$/i.test(n)) n = '360 Flip';
    // use the canonical capitalization when it is a known trick
    const known = (SG.TRICK_NAMES || []).concat(SG.INTENDED_TRICKS || []);
    const hit = known.find(k => k.toLowerCase() === n.toLowerCase());
    return hit || n;
  };

  SG.VERSION = '0.9.7';
  SG.CAL_KEY = 'skatephone.cal.v2';   // v2: axis mapping fixed; v1 learned values are discarded

  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const median = a => { const b = a.slice().sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : NaN; };

  /* items: [{flipDeg (raw sensor sign), airMs|null, airP80G|null, minAG, peakGamma}]  from the user's 5 kickflips.
   * returns learned values or {error}. */
  /* intended: optional "Trick I'm attempting" during calibration. v0.4: the sign is learned relative to the intended trick, so
   * calibrating with 5 HEELFLIPS (Dillon, v0.3.1 upload: median -357 deg) no longer stores flipSign -1, which would have swapped
   * Kickflip and Heelflip labels. Without an intended trick, keep the sign already in use instead of flipping it. */
  SG.learnFromThrows = function (items, stance, intended, currentFlipSign) {
    const use = items.filter(i => Math.abs(i.flipDeg) >= 100);
    // v0.8.2: non-flip tricks (Shove-Its, Ollie) and "Other" can still calibrate free-fall thresholds without requiring 100 deg of flip roll.
    if (use.length < 3 && intended && SG.intendedFlipDir(intended) === 0) {
      const any = items.filter(i => i.airMs != null || Math.abs(i.yawDeg || 0) >= 90 || Math.abs(i.flipDeg || 0) >= 100);
      if (any.length < 3) return { error: 'Only ' + any.length + ' usable throws (need >= 3 detected tosses).' };
      const ff = any.filter(i => i.airP80G != null && i.airMs != null);
      const keepSign = (currentFlipSign === 1 || currentFlipSign === -1) ? currentFlipSign : 1;
      const L = { n: any.length, consistency: 1, flipSign: keepSign, stance, intendedTrick: intended,
        medianFlipDeg: Math.round(median(any.map(i => i.flipDeg || 0))), learnedAt: new Date().toISOString(),
        notes: ['Calibrated toss detection from ' + any.length + ' ' + intended + ' throws (flip direction/threshold unchanged — use Kickflip or Heelflip to calibrate flips).'] };
      const peaks = any.map(i => Math.max(Math.abs(i.peakRoll || i.peakBeta || 0), Math.abs(i.peakGamma || 0))).filter(x => x > 0);
      if (peaks.length >= 2) L.burstEnterDps = Math.round(clamp(0.35 * median(peaks), SG.LEARNED_LIMITS.burstEnterDps[0], 400));
      if (ff.length >= 2) {
        L.ffEnterG = +clamp(1.25 * Math.max.apply(null, ff.map(i => i.airP80G)) + 0.05, 0.65, SG.LEARNED_LIMITS.ffEnterG[1]).toFixed(2);
        L.ffExitG = +clamp(L.ffEnterG + 0.25, 0.9, SG.LEARNED_LIMITS.ffExitG[1]).toFixed(2);
        L.minAirMs = Math.round(clamp(0.6 * Math.min.apply(null, ff.map(i => i.airMs)), 100, 200));
      } else L.notes.push('Free-fall was detected on < 2 throws, so the free-fall thresholds were left unchanged (rotation fallback is catching your tosses).');
      return SG.sanitizeLearned(L).L;
    }
    if (use.length < 3) return { error: 'Only ' + use.length + ' usable throws (need >= 3 with at least 100 deg of roll).' };
    const pos = use.filter(i => i.flipDeg > 0).length, neg = use.length - pos;
    const dom = pos >= neg ? 1 : -1, consistency = Math.max(pos, neg) / use.length;
    const st = stance === 'goofy' ? -1 : 1;
    const mags = use.map(i => Math.abs(i.flipDeg));
    const ff = use.filter(i => i.airP80G != null && i.airMs != null);
    const dir = SG.intendedFlipDir(intended);
    let flipSignLearned;
    if (dir !== 0) flipSignLearned = dom * dir * st;          // intended kickflip-type: dom; intended heelflip-type: -dom
    else if (currentFlipSign === 1 || currentFlipSign === -1) flipSignLearned = currentFlipSign;   // unknown intent: keep current
    else flipSignLearned = dom * st;
    const L = { n: use.length, consistency: +consistency.toFixed(2), flipSign: flipSignLearned, stance, intendedTrick: intended || null,
      medianFlipDeg: Math.round(median(use.map(i => i.flipDeg))), learnedAt: new Date().toISOString(), notes: [] };
    if (dir === 0 && flipSignLearned !== dom * st) L.notes.push('Calibration rolls were in the ' + (dom > 0 ? '+' : '-') + ' direction but no intended trick was selected, so the flip sign was kept as it was. Pick the trick in "Trick I\'m attempting" before calibrating.');
    if (consistency < 0.8) L.notes.push('Roll direction was mixed (' + pos + ' + / ' + neg + ' -). Sign taken from the majority.');
    L.flipMin = +clamp(0.8 * Math.min.apply(null, mags) / 360, SG.LEARNED_LIMITS.flipMin[0], 0.62).toFixed(2);
    L.burstEnterDps = Math.round(clamp(0.35 * median(use.map(i => i.peakRoll || i.peakBeta || 0)), SG.LEARNED_LIMITS.burstEnterDps[0], 400));
    if (ff.length >= 2) {
      // v0.3.1: cap 0.95 -> 0.80. Dillon's v0.3 export: just handling the phone dips |a| to 0.81-0.84 g (two samples in a row at
      // 0.84 g), so a learned 0.95 g turned handling into phantom "Ollie" tosses that swallowed real kickflips.
      L.ffEnterG = +clamp(1.25 * Math.max.apply(null, ff.map(i => i.airP80G)) + 0.05, 0.65, SG.LEARNED_LIMITS.ffEnterG[1]).toFixed(2);
      L.ffExitG = +clamp(L.ffEnterG + 0.25, 0.9, SG.LEARNED_LIMITS.ffExitG[1]).toFixed(2);
      L.minAirMs = Math.round(clamp(0.6 * Math.min.apply(null, ff.map(i => i.airMs)), 100, 200));
    } else L.notes.push('Free-fall was detected on < 2 throws, so the free-fall thresholds were left unchanged (rotation fallback is catching your tosses).');
    return SG.sanitizeLearned(L).L;
  };
  /* v0.3.1: safe ranges for learned values. Chosen from Dillon's real data:
   *  - ffEnterG <= 0.80 g: handling dips reach 0.81 g (single) / 0.84 g (2 samples) in the v0.3 raw buffer; with 0.88-0.95 g the
   *    replay produced phantom Ollies. Real tosses dip to 0.03-0.4 g, and the rotation fallback covers marginal free-fall.
   *  - ffExitG  <= 1.10 g: with 1.15-1.2 g the free-fall state stayed open across the catch and produced phantom Ollies.
   *  - minAirMs <= 200 ms (default 150): longer would drop short real tosses from the free-fall detector.
   *  - burstEnterDps >= 200: handling rotation stays below ~145 deg/s; kickflip peaks are 980-2000 deg/s.
   *  - flipMin >= 0.5 (180 deg): below that a half-roll could count as a full flip. */
  /* v0.3.1: should the rotation-burst window replace the free-fall (air) window's long-axis roll?
   * airB / burstB = naive long-axis (beta) integrals, signed degrees.
   *  (1) v0.3 rule: same direction, burst >= 1.25x air and >= air + 60.
   *  (2) air window roll is tiny (|air| < 60 deg, e.g. a false early "landing" before the flip started) and the burst shows a real
   *      flip-sized roll (>= 200 deg): use the burst even if the tiny air roll has the opposite sign.
   *  (3) slower spin, same direction: burst is >= 30 deg larger AND clearly closer to a whole number of flips (by >= 20 deg),
   *      e.g. Dillon's v0.3 toss 4: air 293 deg vs burst 332 deg. */
  /* v0.4: "Trick I'm attempting" choices in the Kickflip Lab, and which long-axis roll direction each one implies.
   * +1 = kickflip direction, -1 = heelflip direction, 0 = no flip / unknown. */
  SG.INTENDED_TRICKS = ['Ollie', 'Kickflip', 'Heelflip', 'Pop Shove-It', 'Frontside Pop Shove-It', '360 Pop Shove-It',
    'Frontside 360 Pop Shove-It', '540 Pop Shove-It', 'Frontside 540 Pop Shove-It', '720 Pop Shove-It', 'Frontside 720 Pop Shove-It',
    'Varial Kickflip', 'Varial Heelflip', 'Hardflip', 'Inward Heelflip', '360 Flip', 'Laser Flip',
    'Double Kickflip', 'Double Heelflip', 'Other'];
  SG.intendedFlipDir = function (name) {
    if (!name) return 0;
    const n = String(name).toLowerCase();
    if (/heelflip|laser|inward/.test(n)) return -1;
    if (/kickflip|hardflip|360 flip/.test(n)) return 1;
    return 0;
  };

  // v0.5: does a detected trick name satisfy the intended one? ("Frontside Shove-It" is what the game calls "Frontside Pop Shove-It")
  const TRICK_ALIAS = { 'frontside pop shove-it': 'frontside shove-it', 'backside pop shove-it': 'pop shove-it' };
  SG.sameTrick = function (intended, got) {
    // v0.8.4: compare canonical names, so legacy labels ("360 Shove-It", "Frontside Shove-It", "Tre Flip") still match
    const a = String(SG.canonicalTrickName(intended) || '').toLowerCase(), b = String(SG.canonicalTrickName(got) || '').toLowerCase();
    return !!a && (a === b || (TRICK_ALIAS[b] || b) === (TRICK_ALIAS[a] || a));
  };
  // a "burst" record that is not a throw attempt at all: a sub-150 ms jolt or < 90 deg of total rotation (hand bump / catch / pocket)
  SG.isStrayBurst = function (rec) {
    if (!rec || rec.detected !== 'none') return false;
    const m = rec.measure || rec.burst || {}, nv = m.naive || {};
    const rot = m.rotTotal != null ? m.rotTotal : Math.hypot(nv.alpha || 0, nv.beta || 0, nv.gamma || 0);
    return (m.durationMs != null && m.durationMs < 150) || rot < 90;
  };
  // MATCH / MISS / null (nothing to check: no intended trick, "Other", or a stray blip that was never a throw attempt)
  SG.matchOf = function (rec) {
    if (!rec || !rec.intended || rec.intended === 'Other') return null;
    if (SG.isStrayBurst(rec)) return null;
    if (rec.detected === 'none') return 'MISS';
    if (rec.result && rec.result.landing === 'bail') return 'MISS';
    const got = (rec.result && (rec.result.attempt || rec.result.name)) || '';
    return SG.sameTrick(rec.intended, got) ? 'MATCH' : 'MISS';
  };

  SG.burstReplacesAir = function (airB, burstB) {
    if (airB == null || burstB == null || !isFinite(airB) || !isFinite(burstB)) return false;
    const af = Math.abs(airB), bf = Math.abs(burstB);
    const sameDir = Math.sign(burstB) === Math.sign(airB || burstB);
    if (sameDir && bf >= 1.25 * af && bf >= af + 60) return true;
    if (af < 60 && bf >= 200) return true;
    if (sameDir && bf >= af + 30 && bf >= 250) {
      const k = Math.max(1, Math.round(bf / 360)), target = 360 * k;
      // the burst must not jump a whole extra flip beyond what the air window saw
      if (bf <= target + 90 && af >= target - 150 && Math.abs(bf - target) <= Math.abs(af - target) - 20) return true;
    }
    return false;
  };

  SG.LEARNED_LIMITS = { ffEnterG: [0.6, 0.80], ffExitG: [0.85, 1.10], minAirMs: [80, 200], burstEnterDps: [200, 450], flipMin: [0.5, 0.7] };

  /* Clamp learned values (saved on the phone by v0.3 or computed now) into the safe ranges.
   * Returns { L, changed: [ "ffEnterG 0.95 -> 0.8", ... ] }. */
  SG.sanitizeLearned = function (L) {
    if (!L || L.error) return { L, changed: [] };
    const out = Object.assign({}, L), changed = [];
    Object.keys(SG.LEARNED_LIMITS).forEach(k => {
      if (out[k] == null || !isFinite(out[k])) return;
      const [lo, hi] = SG.LEARNED_LIMITS[k], v = clamp(out[k], lo, hi);
      if (v !== out[k]) { changed.push(k + ' ' + out[k] + ' -> ' + v); out[k] = v; }
    });
    if (out.ffEnterG != null && out.ffExitG != null && out.ffExitG < out.ffEnterG + 0.15) {
      const v = +Math.min(SG.LEARNED_LIMITS.ffExitG[1], out.ffEnterG + 0.25).toFixed(2);
      changed.push('ffExitG ' + out.ffExitG + ' -> ' + v); out.ffExitG = v;
    }
    // v0.4: a v0.3/v0.3.1 guided calibration assumed the 5 throws were kickflips. Dillon calibrated with 5 heelflips, so his phone
    // stored flipSign -1 (median -357 deg). Without an intended-trick stamp, a negative learned sign is ambiguous -> restore the
    // default convention (regular: kickflip = +beta). Goofy keeps its own mirroring through cfg.stance.
    const ver = String(out.learnedVersion || '');
    if ((out.flipSign === -1) && !out.intendedTrick && !(parseFloat(ver) >= 0.4) && (out.stance || 'regular') === 'regular') {
      changed.push('flipSign -1 -> 1 (v0.3.x calibration did not know which trick was thrown)');
      out.flipSign = 1;
    }
    out.learnedVersion = SG.VERSION;
    if (changed.length) out.sanitizedAt = new Date().toISOString();
    return { L: out, changed };
  };

  SG.applyLearned = function (cfg, L) {
    if (!L || L.error) return cfg;
    L = SG.sanitizeLearned(L).L;   // v0.3.1: never apply out-of-range learned thresholds
    if (L.flipSign) cfg.flipSign = L.flipSign;
    ['ffEnterG', 'ffExitG', 'minAirMs', 'burstEnterDps'].forEach(k => { if (L[k] != null) cfg.detect[k] = L[k]; });
    if (L.flipMin != null) cfg.quant.flipMin = L.flipMin;
    return cfg;
  };

  if (typeof module !== 'undefined') module.exports = SG.DEFAULT_CONFIG;
})(typeof window !== 'undefined' ? window : globalThis);
