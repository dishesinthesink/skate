/* Trick Guide UI (v0.6): guidebook grid -> 3D animation (CSS 3D transforms + 2D canvas overlay for the rotation arrows).
 * Everything comes from SG.guide (src/guide.js) which derives rotations/thresholds from the live config. No libraries, works offline. */
(function () {
  const SG = window.SG, G = SG.guide, App = window.SGApp, $ = id => document.getElementById(id);
  const cfg = App ? App.cfg : SG.DEFAULT_CONFIG;
  const W = 84, L = 172, T = 14;                       // phone slab, css px at scale 1 (iPhone 14 Pro is 71.5 x 147.5 x 7.85 mm; thickness exaggerated)
  const GROUND = 118, PERSP = 900, BASE = -30;     // BASE: world y of the phone at rest (css px, negative = below the stage centre)
  const sgn = x => (x > 0 ? '+' : x < 0 ? '\u2212' : '') + Math.abs(Math.round(x));
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const st = { id: null, t: 0, playing: true, slow: false, yaw: -28, pitch: -26, last: 0, raf: 0, scale: 1, cw: 0, ch: 0, dpr: 1 };
  let phoneEl, worldEl, shadowEl, canvas, ctx;

  // ---------- phone model ----------
  function face(cls, w, h, tf, html) {
    const f = document.createElement('div'); f.className = 'pf ' + cls;
    f.style.cssText = 'width:' + w + 'px;height:' + h + 'px;margin:' + (-h / 2) + 'px 0 0 ' + (-w / 2) + 'px;transform:' + tf;
    if (html) f.innerHTML = html; return f;
  }
  function buildPhone() {
    phoneEl = $('gPhone'); phoneEl.innerHTML = '';
    phoneEl.appendChild(face('screen', W, L, 'translateZ(' + T / 2 + 'px)',
      '<i class="island"></i><b class="topmark">\u25B2<br>TOP</b><span class="ui u1"></span><span class="ui u2"></span><span class="ui u3"></span><span class="home"></span>'));
    phoneEl.appendChild(face('back', W, L, 'rotateY(180deg) translateZ(' + T / 2 + 'px)',
      '<i class="bump"><s></s><s></s><s></s><u></u></i><em class="logo"></em>'));
    phoneEl.appendChild(face('edge top', W - 10, T, 'translateY(' + -L / 2 + 'px) rotateX(90deg) translateZ(0px)'));
    phoneEl.appendChild(face('edge bottom', W - 10, T, 'translateY(' + L / 2 + 'px) rotateX(-90deg)'));
    phoneEl.appendChild(face('edge right', T, L - 10, 'translateX(' + W / 2 + 'px) rotateY(90deg)'));
    phoneEl.appendChild(face('edge left', T, L - 10, 'translateX(' + -W / 2 + 'px) rotateY(-90deg)'));
  }

  // ---------- projection that mirrors the CSS transform on #gWorld (rotateX(pitch) rotateY(yaw) scale3d(S)), perspective PERSP at the stage centre ----------
  function project(p, c) {                            // p = right-handed world point (x right, y up, z toward viewer), c = unused origin shift
    const S = st.scale, M = G.math, a = st.pitch * Math.PI / 180, b = st.yaw * Math.PI / 180;
    const q = M.mv(M.mm(M.Rx(a), M.Ry(b)), [p[0] * S, -p[1] * S, p[2] * S]);       // css y is down
    const k = PERSP / (PERSP - q[2]);
    return [st.cw / 2 + q[0] * k, st.ch / 2 + q[1] * k, q[2]];
  }
  const add = (a, b, k) => [a[0] + b[0] * (k == null ? 1 : k), a[1] + b[1] * (k == null ? 1 : k), a[2] + b[2] * (k == null ? 1 : k)];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  function line(a, b, col, w, dash) {
    const A = project(a), B = project(b);
    ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]);
  }
  function head(from, to, col, size) {                // arrow head at "to" (screen space)
    const A = project(from), B = project(to), ang = Math.atan2(B[1] - A[1], B[0] - A[0]);
    ctx.beginPath(); ctx.moveTo(B[0], B[1]); ctx.lineTo(B[0] - size * Math.cos(ang - 0.42), B[1] - size * Math.sin(ang - 0.42)); ctx.lineTo(B[0] - size * Math.cos(ang + 0.42), B[1] - size * Math.sin(ang + 0.42)); ctx.closePath();
    ctx.fillStyle = col; ctx.fill();
  }
  function label(p, txt, col, dx, dy) {
    const P = project(p); ctx.font = '800 ' + Math.round(12 * Math.max(0.9, st.scale)) + 'px "Helvetica Neue",Arial,sans-serif'; ctx.fillStyle = col; ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,10,50,.9)'; ctx.shadowBlur = 5; ctx.fillText(txt, Math.max(70, Math.min(st.cw - 70, P[0] + (dx || 0))), Math.max(48, P[1] + (dy || 0))); ctx.shadowBlur = 0;
  }
  // arc around an axis: angles in degrees (signed, right-hand rule about `axis`), e1 = start vector
  function ring(center, axis, e1, r, fromDeg, toDeg, col, w, dash) {
    const e2 = cross(axis, e1), n = Math.max(2, Math.ceil(Math.abs(toDeg - fromDeg) / 6)), pts = [];
    for (let i = 0; i <= n; i++) {
      const a = (fromDeg + (toDeg - fromDeg) * i / n) * Math.PI / 180, ca = Math.cos(a) * r, sa = Math.sin(a) * r;
      pts.push(project([center[0] + e1[0] * ca + e2[0] * sa, center[1] + e1[1] * ca + e2[1] * sa, center[2] + e1[2] * ca + e2[2] * sa]));
    }
    ctx.beginPath(); pts.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]);
    return pts;
  }
  function tipHead(pts, col, size) {
    if (pts.length < 2) return;
    const B = pts[pts.length - 1], A = pts[Math.max(0, pts.length - 3)], ang = Math.atan2(B[1] - A[1], B[0] - A[0]);
    ctx.beginPath(); ctx.moveTo(B[0] + Math.cos(ang) * size * 0.5, B[1] + Math.sin(ang) * size * 0.5); ctx.lineTo(B[0] - size * 0.7 * Math.cos(ang - 0.7), B[1] - size * 0.7 * Math.sin(ang - 0.7)); ctx.lineTo(B[0] - size * 0.7 * Math.cos(ang + 0.7), B[1] - size * 0.7 * Math.sin(ang + 0.7)); ctx.closePath();
    ctx.fillStyle = col; ctx.fill();
  }

  const FLIP_COL = '#ff9a3c', SPIN_COL = '#7fe3ff', PITCH_COL = '#c9a2ff';   // v0.9.4: purple = end-over-end pitch
  function drawOverlay(trick, pose, R) {
    ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0); ctx.clearRect(0, 0, st.cw, st.ch);
    const c = [0, pose.y + BASE, 0], up = [0, 1, 0];
    if (trick.flip) {                                   // roll about the long axis (device Y): ring in the plane perpendicular to it
      const a = G.deviceAxis(R, 1), tgt = pose.targetFlipDeg, cur = pose.flipDeg, r = 108;
      line(add(c, a, -r * 1.35), add(c, a, r * 1.35), 'rgba(255,154,60,.55)', 2, [5, 5]);
      ring(c, a, up, r, 0, tgt, 'rgba(255,154,60,.35)', 3, [4, 7]);
      if (Math.abs(cur) > 1) { const pts = ring(c, a, up, r, 0, cur, FLIP_COL, 6); tipHead(pts, FLIP_COL, 15); }
      head(add(c, a, r * 1.05), add(c, a, r * 1.4), FLIP_COL, 11);
      label(add(c, a, r * 1.5), 'FLIP \u03B2', FLIP_COL, 0, -6);
    }
    if (trick.shove) {                                  // spin about the vertical (screen normal when flat): horizontal ring
      const tgt = pose.targetYawDeg, cur = pose.yawDeg, r = 92, fwd = [0, 0, -1];
      line(add(c, up, -r * 0.9), add(c, up, r * 1.45), 'rgba(127,227,255,.55)', 2, [5, 5]);
      ring(c, up, fwd, r, 0, tgt, 'rgba(127,227,255,.35)', 3, [4, 7]);
      if (Math.abs(cur) > 1) { const pts = ring(c, up, fwd, r, 0, cur, SPIN_COL, 6); tipHead(pts, SPIN_COL, 15); }
      head(add(c, up, r * 0.95), add(c, up, r * 1.45), SPIN_COL, 11);
      label(add(c, up, r * 1.55), 'SPIN \u03B3', SPIN_COL, 0, -4);
    }
    if (trick.pitch) {                                  // v0.9.4: end-over-end about the SHORT axis (device X): ring in the plane perpendicular to it
      const a = G.deviceAxis(R, 0), tgt = pose.targetPitchDeg, cur = pose.pitchDeg, r = 118, back = [0, 0, -1];
      line(add(c, a, -r * 1.3), add(c, a, r * 1.3), 'rgba(201,162,255,.55)', 2, [5, 5]);
      ring(c, a, back, r, 0, tgt, 'rgba(201,162,255,.35)', 3, [4, 7]);
      if (Math.abs(cur) > 1) { const pts = ring(c, a, back, r, 0, cur, PITCH_COL, 6); tipHead(pts, PITCH_COL, 15); }
      head(add(c, a, r * 1.02), add(c, a, r * 1.32), PITCH_COL, 11);
      label(add(c, a, r * 1.42), 'PITCH \u03B1', PITCH_COL, 0, -6);
    }
    if (!trick.flip && !trick.shove && !trick.pitch) {  // plain toss
      line(add(c, up, 70), add(c, up, 125), 'rgba(255,255,255,.7)', 4, [6, 6]); head(add(c, up, 110), add(c, up, 150), '#fff', 12);
      label(add(c, up, 160), 'straight up, no spin', '#fff', 0, -2);
    }
  }

  // ---------- frame ----------
  function frame(now) {
    st.raf = requestAnimationFrame(frame);
    const dt = st.last ? Math.min(0.05, (now - st.last) / 1000) : 0; st.last = now;
    if (st.playing) st.t += dt * (st.slow ? 0.25 : 1);
    render();
  }
  function render() {
    const trick = G.find(st.id); if (!trick) return;
    const pose = G.poseAt(trick, cfg, st.t), R = G.orientation(pose.flipDeg, pose.yawDeg, pose.pitchDeg);
    worldEl.style.transform = 'rotateX(' + st.pitch + 'deg) rotateY(' + st.yaw + 'deg) scale3d(' + st.scale + ',' + st.scale + ',' + st.scale + ')';
    phoneEl.style.transform = 'translate3d(0px,' + (-(pose.y + BASE)).toFixed(1) + 'px,0px) ' + G.cssMatrix(R);
    phoneEl.style.opacity = pose.fade.toFixed(2);
    const hk = Math.max(0, Math.min(1, pose.y / G.PHASE.peakPx));
    shadowEl.style.transform = 'translate3d(0px,' + GROUND + 'px,0px) rotateX(90deg) scale(' + (1 - 0.35 * hk).toFixed(3) + ')'; shadowEl.style.opacity = (0.55 - 0.3 * hk).toFixed(2);
    drawOverlay(trick, pose, R);
    $('gPhase').textContent = pose.label;
    $('gPhase').className = 'gphase ' + pose.phase;
    $('gFlipVal').textContent = trick.flip || pose.phase !== 'hold' ? sgn(pose.flipDeg) + '\u00B0' : '0\u00B0';
    $('gYawVal').textContent = sgn(pose.yawDeg) + '\u00B0';
    $('gFlipTgt').textContent = 'target ' + sgn(pose.targetFlipDeg) + '\u00B0';
    $('gYawTgt').textContent = 'target ' + sgn(pose.targetYawDeg) + '\u00B0';
    $('gFlipBox').classList.toggle('on', !!trick.flip); $('gYawBox').classList.toggle('on', !!trick.shove);
    // v0.9.4: Impossible swaps the flip readout for the pitch (short axis) readout
    const pb = $('gPitchBox'); if (pb) { pb.hidden = !trick.pitch; pb.classList.toggle('on', !!trick.pitch); $('gFlipBox').hidden = !!trick.pitch;
      if (trick.pitch) { $('gPitchVal').textContent = sgn(pose.pitchDeg) + '\u00B0'; $('gPitchTgt').textContent = 'target ' + sgn(pose.targetPitchDeg) + '\u00B0'; } }
    $('gBar').style.width = (pose.t / pose.total * 100) + '%';
  }
  function resize() {
    const s = $('gStage'); if (!s || !s.clientWidth) return;
    st.cw = s.clientWidth; st.ch = s.clientHeight; st.dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(st.cw * st.dpr); canvas.height = Math.round(st.ch * st.dpr);
    st.scale = Math.max(0.65, Math.min(st.cw / 350, st.ch / 420, 1.3));
  }

  // ---------- list / detail ----------
  const stars = n => '\u25CF'.repeat(n) + '<span class="off">' + '\u25CF'.repeat(5 - n) + '</span>';
  function badge(trick) {
    const r = G.rotationFor(trick, cfg), b = [];
    if (r.flipDeg) b.push('<span class="bf">FLIP ' + sgn(r.flipDeg) + '\u00B0</span>'); if (r.yawDeg) b.push('<span class="bs">SPIN ' + sgn(r.yawDeg) + '\u00B0</span>');
    if (r.pitchDeg) b.push('<span class="bp">PITCH ' + Math.abs(Math.round(r.pitchDeg)) + '\u00B0</span>');
    return b.length ? b.join('') : '<span class="bn">NO ROTATION</span>';
  }
  function buildList() {
    const groups = ['Basics', 'Shove-its', 'Flips', 'Combos', 'Spins'], el = $('guideList'); el.innerHTML = '';
    groups.forEach(gp => {
      const tr = G.tricks.filter(t => t.group === gp); if (!tr.length) return;
      tr.sort((a, b) => G.difficulty(a, cfg).points - G.difficulty(b, cfg).points);
      el.insertAdjacentHTML('beforeend', '<div class="gh">' + gp + '</div>');
      tr.forEach((t, i) => {
        const d = G.difficulty(t, cfg), sp = G.spinLabels[t.id];
        const pts = G.basePoints(t, cfg);
        el.insertAdjacentHTML('beforeend', '<button class="gcard' + (tr.length % 2 === 1 && i === tr.length - 1 ? ' gwide' : '') + '" data-id="' + t.id + '" data-pts="' + pts + '">' +
          '<div class="gtl"><div class="gn">' + esc(t.display) + '</div><div class="gpts" aria-label="' + pts + ' points">' + G.fmtPts(pts) + ' <small>PTS</small></div></div>' +
          '<div class="gb">' + esc(t.blurb) + '</div>' +
          '<div class="gmeta"><div class="gd" title="' + d.label + '">' + stars(d.level) + ' <small>' + d.label + '</small></div><div class="gr">' + badge(t) + (sp ? '<span class="bn">' + sp + '</span>' : '') + '</div></div></button>');
      });
    });
    const sc = G.scoringInfo(cfg);
    el.insertAdjacentHTML('beforeend', '<div class="gscore" id="guideScoring"><b>HOW SCORING WORKS</b>' + esc(sc.summary) + (sc.extra ? '<span class="gextra">' + esc(sc.extra) + '</span>' : '') + '</div>');
    el.querySelectorAll('.gcard').forEach(b => b.addEventListener('click', () => showTrick(b.dataset.id)));
  }
  function howTo(trick) {
    const e = G.expects(cfg), steps = G.describe(trick, cfg), r = G.rotationFor(trick, cfg);
    const grip = 'Lay the phone flat on your open palm, <b>screen up</b>, <b>orange top edge pointing away</b> from you (blue edge on your right). Fingers loose, thumb off the screen. Do it over a bed or sofa.';
    const toss = 'Toss it about 12 inches (1 ft) straight up. The game needs at least <b>' + e.minAirMs + ' ms</b> in the air (|a| under ' + e.freeFallBelowG + ' g) and a spin faster than <b>' + e.spinFasterThanDps + '\u00B0/s</b>.';
    const flick = steps.map(s => esc(s.text)).join('<br>');
    const catchTxt = 'Catch it <b>screen-up</b> with a soft hand (within ' + e.screenUpWithinDeg + '\u00B0; a clean landing is under ' + e.cleanLandingTiltDeg + '\u00B0 of tilt and within ' + e.cleanLandingYawDeg + '\u00B0 of a whole half-turn).';
    const counts = (trick.flip ? 'Each flip counts from <b>' + e.flipCountsFromDeg + '\u00B0</b> of roll. ' : '') + (trick.shove ? 'Each 180 counts from <b>' + e.shoveCountsFromDeg + '\u00B0</b> of spin. ' : '') +
      (trick.pitch ? 'An end-over-end counts from <b>' + e.pitchCountsFromDeg + '\u00B0</b> of pitch. ' : '');
    $('gHow').innerHTML = '<ol><li><b>Grip</b> \u2014 ' + grip + '</li><li><b>Toss &amp; flick</b> \u2014 ' + toss + '<br>' + flick + '</li><li><b>Catch</b> \u2014 ' + catchTxt + '</li></ol><div class="gnote">' + counts +
      'Sensor values you should see in the Lab: flip \u03B2 <b>' + sgn(r.flipDeg) + '\u00B0</b>, spin \u03B3 <b>' + sgn(r.yawDeg) + '\u00B0</b>' + (trick.pitch ? ', pitch \u03B1 <b>' + sgn(r.pitchDeg) + '\u00B0</b>' : '') + ' (' + cfg.stance + ' stance).</div>';
  }
  function showTrick(id) {
    const trick = G.find(id); if (!trick) return; st.id = id; st.t = 0; st.playing = true; $('gPlay').textContent = 'Pause';
    const d = G.difficulty(trick, cfg);
    $('gName').textContent = trick.display; $('gDiff').innerHTML = stars(d.level) + ' <small>' + d.label + ' \u00B7 ' + d.points + ' pts</small>'; $('gBlurb').textContent = trick.blurb;
    const bp = G.basePoints(trick, cfg);
    $('gPts').innerHTML = '<small>BASE POINTS</small><b>' + G.fmtPts(bp) + ' PTS</b>'; $('gPts').dataset.pts = bp;
    $('gScoreNote').textContent = G.scoringInfo().detail;
    howTo(trick); $('guideList').hidden = true; $('guideDetail').hidden = false; $('guide').scrollTop = 0; $('guideBackBtn').textContent = '\u2190 All tricks';
    resize(); st.last = 0; cancelAnimationFrame(st.raf); st.raf = requestAnimationFrame(frame); render();
  }
  let pendingId = null;
  function updateBackLabel() { const under = SG.nav.stack().filter(n => n !== 'guide'); $('guideBackBtn').textContent = under[under.length - 1] === 'lab' ? '\u2190 Lab' : '\u2190 Game'; }
  function showList() { st.id = null; cancelAnimationFrame(st.raf); $('guideDetail').hidden = true; $('guideList').hidden = false; updateBackLabel(); $('guide').scrollTop = 0; }
  function showGuide(id) { $('guide').hidden = false; document.body.classList.add('inguide'); if (id && G.find(id)) showTrick(id); else showList(); }
  function hideGuide() { showList(); $('guide').hidden = true; document.body.classList.remove('inguide'); }
  function open(id) { pendingId = id || null; if (SG.nav.stack().indexOf('guide') >= 0) { if (pendingId) showTrick(pendingId); return; } SG.nav.push('guide'); }
  function close() { if (SG.nav.stack().indexOf('guide') >= 0) SG.nav.closeTop(); else hideGuide(); }
  function step(dir) { const i = G.tricks.findIndex(t => t.id === st.id), n = G.tricks.length; showTrick(G.tricks[(i + dir + n) % n].id); }

  // ---------- init ----------
  phoneEl = $('gPhone'); worldEl = $('gWorld'); shadowEl = $('gShadow'); canvas = $('gCanvas'); ctx = canvas.getContext('2d');
  buildPhone(); buildList();
  SG.nav.register('guide', { show: () => showGuide(pendingId), hide: hideGuide });
  // v0.7.8: accidental-tap guard for the small GUIDE tag on the main screen.
  //  (1) deliberate tap only: press shorter than 600 ms and finger movement under 12 px (a palm slap / swipe / long press is ignored)
  //  (2) while a session is running (after Start), taps within 1.5 s of any detected toss / catch / spin are ignored.
  const GUARD = { windowMs: 1500, maxPressMs: 600, maxMovePx: 12 };
  let lastTossAt = -Infinity, press = null, suppressClick = false;
  const now = () => performance.now();
  const markToss = () => { lastTossAt = now(); };
  if (App && App.hooks) { ['throw', 'burst', 'hop'].forEach(k => App.hooks[k] && App.hooks[k].unshift(markToss)); }
  document.addEventListener('sg-air-shown', markToss);
  // also while the engine is tracking a toss (in the air / waiting for the catch to settle), even if it lasts longer than 1.5 s
  const inToss = () => !!(App && App.engine && (App.engine.state === 'air' || App.engine.state === 'post'));
  function guarded() { return !!(App && App.isRunning && App.isRunning()) && (now() - lastTossAt < GUARD.windowMs || inToss()); }
  const gb = $('guideBtn');
  gb.addEventListener('pointerdown', e => { suppressClick = false; press = { x: e.clientX, y: e.clientY, t: now(), id: e.pointerId, moved: 0 }; });
  gb.addEventListener('pointermove', e => { if (press && e.pointerId === press.id) press.moved = Math.max(press.moved, Math.hypot(e.clientX - press.x, e.clientY - press.y)); });
  gb.addEventListener('pointercancel', () => { press = null; suppressClick = true; });
  gb.addEventListener('click', e => {
    const p = press; press = null;
    const deliberate = !suppressClick && (!p || (now() - p.t <= GUARD.maxPressMs && p.moved <= GUARD.maxMovePx));
    suppressClick = false;
    // keyboard / assistive activation has no pointer press (detail 0): allow it unless the toss guard applies
    if (!deliberate || guarded()) { e.preventDefault(); e.stopPropagation(); return; }
    open();
  });
  if (typeof SG !== "undefined") SG.guideTapGuard = { isGuarded: guarded, lastTossAt: () => lastTossAt };
  const lb = $('labGuide'); if (lb) lb.addEventListener('click', () => open());
  $('guideBackBtn').addEventListener('click', () => { if (st.id) showList(); else close(); });   // detail -> list; list -> the screen underneath (Lab or Game)
  $('gPrev').addEventListener('click', () => step(-1)); $('gNext').addEventListener('click', () => step(1));
  $('gPlay').addEventListener('click', () => { st.playing = !st.playing; $('gPlay').textContent = st.playing ? 'Pause' : 'Play'; });
  $('gSlow').addEventListener('click', () => { st.slow = !st.slow; $('gSlow').classList.toggle('on', st.slow); $('gSlow').textContent = st.slow ? 'Slow-mo ON (0.25\u00D7)' : 'Slow-mo'; });
  $('gReplay').addEventListener('click', () => { st.t = 0; st.playing = true; $('gPlay').textContent = 'Pause'; });
  // drag to orbit, double tap to reset the view
  (() => {
    const s = $('gStage'); let drag = null, lastTap = 0;
    s.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; s.setPointerCapture(e.pointerId); const n = Date.now(); if (n - lastTap < 320) { st.yaw = -28; st.pitch = -26; } lastTap = n; });
    s.addEventListener('pointermove', e => { if (!drag) return; st.yaw += (e.clientX - drag.x) * 0.5; st.pitch = Math.max(-80, Math.min(-2, st.pitch + (e.clientY - drag.y) * 0.4)); drag = { x: e.clientX, y: e.clientY }; if (!st.playing) render(); });
    const end = () => { drag = null; }; s.addEventListener('pointerup', end); s.addEventListener('pointercancel', end);
  })();
  window.addEventListener('resize', () => { if (st.id) { resize(); render(); } });
  window.addEventListener('orientationchange', () => setTimeout(() => { if (st.id) { resize(); render(); } }, 250));
  // test / deep-link hooks: ?guide=kickflip&t=0.9 freezes the animation at t seconds
  window.SGGuide = { open, close, showTrick, state: st, render,
    seek(id, t, play) { open(id); st.t = t; st.playing = !!play; $('gPlay').textContent = st.playing ? 'Pause' : 'Play'; render(); } };
  const m = /[?&]guide(?:=([\w-]*))?/.exec(location.search);
  if (m) { const tm = /[?&]t=([\d.]+)/.exec(location.search); if (m[1] && tm) window.SGGuide.seek(m[1], parseFloat(tm[1]), false); else open(m[1] || null); }
})();
