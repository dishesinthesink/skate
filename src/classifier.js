/* Pure classifier: integrated rotations -> trick name. No sensor / DOM access. */
(function (g) {
  const SG = g.SG || (g.SG = {});

  function quantize(deg, unit, minFrac) {
    const x = Math.abs(deg) / unit;
    const n = x < minFrac ? 0 : Math.max(1, Math.round(x));
    return { n: n * (deg < 0 ? -1 : 1) || 0, resid: Math.abs(deg) - n * unit };
  }

  function flipBase(fn) {
    const k = Math.abs(fn), kick = fn > 0;
    const w = kick ? 'Kickflip' : 'Heelflip';
    if (k === 1) return w;
    if (k === 2) return 'Double ' + w;
    if (k === 3) return 'Triple ' + w;
    return k + 'x ' + w;
  }

  /* v0.9.5: the trick name for quantized rotation counts (flipN = 360 deg flips, shoveN = 180 deg shoves, pitchN = end-over-end).
   * Shared by classify() and the S.K.A.T.E. rotation cap (SG.skateCap), so a capped trick is named exactly like a thrown one. */
  function trickName(fn, sn, pn, tumbling, tumbleFrac, cfg) {
    let name, sub = '', pts;
    if (tumbling) {
      const dir = fn > 0 ? 1 : -1;                                         // + kickflip -> 360 Flip, - heelflip -> Laser Flip
      const rTum = cfg.rules.find(r => r.flip === dir && r.shove === 2 * dir);
      name = rTum.name; sub = 'tumbling roll: off-axis ' + Math.round(100 * tumbleFrac) + '% of the rotation'; pts = rTum.pts;
    } else if (pn !== 0) {
      name = cfg.pitchRule.name; sub = cfg.pitchRule.sub; pts = cfg.pitchRule.pts;
    } else {
      const rule = cfg.rules.find(r => r.flip === fn && r.shove === sn);
      if (rule) { name = rule.name; sub = rule.sub || ''; pts = rule.pts; }
      else {
        const spin = Math.abs(sn) * 180, dir = sn > 0 ? 'backside' : 'frontside';
        if (fn === 0) name = (sn < 0 ? 'Frontside ' : '') + spin + ' Pop Shove-It';   // v0.8.4: always "Pop Shove-It"
        else name = (sn ? spin + ' ' : '') + flipBase(fn);
        sub = sn ? dir + ' ' + spin : '';
        const f = cfg.fallbackPts;
        pts = f.base + f.perFlip * Math.abs(fn) + f.perShove * Math.abs(sn);
      }
    }
    return { name, sub, pts };
  }

  /* m = { yawDeg, flipDeg, pitchDeg, tiltDeg, airMs, clipped }  (raw sensor-sign degrees)
   * returns { name, sub, flipN, shoveN, spinDeg, landing:'clean'|'sloppy'|'bail', points, ... } */
  function classify(m, cfg) {
    const q = cfg.quant;
    const st = cfg.stance === 'goofy' ? -1 : 1;
    const flipSigned = m.flipDeg * cfg.flipSign * st;           // + = kickflip direction
    const shoveSigned = m.yawDeg * cfg.yawBacksideSign * st;    // + = backside
    const F = quantize(flipSigned, 360, q.flipMin);
    const S = quantize(shoveSigned, 180, q.shoveMin);
    const P = quantize(m.pitchDeg, 360, q.pitchMin);
    const tilt = m.tiltDeg == null ? 0 : m.tiltDeg;

    // v0.6.2: a double-kickflip-sized roll with a big off-axis (tumble) share is a 360 flip, not a pure double kickflip.
    // v0.7.2: the same holds mirrored: two HEELflip rolls with that tumble share is a Laser Flip (heelflip + frontside 360),
    // not a pure Double Heelflip.
    const tu = cfg.tumble;
    const tumbling = !!(tu && tu.enabled && Math.abs(F.n) === 2 && S.n === 0 && P.n === 0 && m.tumbleDeg != null &&
                        m.tumbleDeg >= tu.minDeg && m.tumbleFrac >= tu.minFrac);
    const out = { tumble: tumbling, tumbleDeg: m.tumbleDeg == null ? null : m.tumbleDeg, tumbleFrac: m.tumbleFrac == null ? null : m.tumbleFrac, flipN: F.n, shoveN: S.n, pitchN: P.n, spinDeg: Math.abs(S.n) * 180,
                  flipDeg: flipSigned, shoveDeg: shoveSigned, tiltDeg: tilt, clipped: !!m.clipped };

    // name lookup
    const nm = trickName(F.n, S.n, P.n, tumbling, m.tumbleFrac, cfg);
    let name = nm.name, sub = nm.sub, pts = nm.pts;

    // v0.3: if the gravity check says the phone ended screen-up (tilt small), trust it over the integrated-rotation residual.
    // (Dillon's real kickflips ended screen-up, tilt 3-14 deg, but were called BAILED because the axis mix-up made the
    // integrated "flip" look like ~180 deg.)
    const tiltKnown = m.tiltDeg != null;
    const screenUp = tiltKnown && tilt <= q.screenUpTiltDeg;
    const bail = tilt > q.bailTiltDeg || (!screenUp && (Math.abs(F.resid) > q.bailFlipDeg || Math.abs(P.resid) > q.bailPitchDeg));
    const sloppy = !bail && (tilt > q.sloppyTiltDeg || (S.n !== 0 || Math.abs(shoveSigned) > 20) && Math.abs(S.resid) > q.sloppyYawDeg);
    // v0.5: say so when a spin fell just short of a whole shove unit (Dillon's v0.4 session: a 98 deg yaw read as "Ollie")
    if (S.n === 0 && P.n === 0 && F.n === 0 && Math.abs(shoveSigned) >= 60) {
      out.note = 'under-rotated: only ' + Math.round(Math.abs(shoveSigned)) + '° of yaw (a 180 counts from ' + Math.round(q.shoveMin * 180) + '°)';
    }
    out.attempt = name;
    if (bail) {
      out.landing = 'bail'; out.name = 'BAILED';
      out.sub = tilt > q.bailTiltDeg ? 'landed upside down' : 'half-rotated: not screen-up';
      out.points = 0;
    } else {
      out.landing = sloppy ? 'sloppy' : 'clean';
      out.name = name; out.sub = sub;
      out.points = Math.round(pts * (sloppy ? 0.5 : 1));
    }
    return out;
  }

  SG.classify = classify;
  SG.quantize = quantize;
  SG.trickName = trickName;
  if (typeof module !== 'undefined') module.exports = { classify, quantize, trickName };
})(typeof window !== 'undefined' ? window : globalThis);
