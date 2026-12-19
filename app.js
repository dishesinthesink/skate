(function () {
  const SG = window.SG, $ = id => document.getElementById(id);
  const LS = 'skatephone.v1';
  const DEF = SG.DEFAULT_CONFIG;
  const cfg = JSON.parse(JSON.stringify(DEF));
  const hooks = { throw: [], burst: [], hop: [] };
  const recorder = new SG.Recorder(60000);
  // v0.5: whole-session raw capture for every throw / burst (persisted by lab.js); one 'epoch' per page load (timeStamp restarts)
  const session = new SG.SessionStore();
  session.epochs[0].perfOrigin = Math.round(Date.now() - performance.now()); session.epochs[0].version = SG.VERSION; session.epochs[0].userAgent = navigator.userAgent;
  let learned = null;
  try { learned = JSON.parse(localStorage.getItem(SG.CAL_KEY)); } catch (e) { learned = null; }
  // v0.3.1: clamp learned thresholds saved by v0.3 (e.g. free-fall 0.95 g) into safe ranges and save the clamped copy back,
  // so the phone is fixed on the next load without resetting calibration.
  let learnedFix = [];
  if (learned && !learned.error) {
    const s = SG.sanitizeLearned(learned); learned = s.L; learnedFix = s.changed;
    if (learnedFix.length) { try { localStorage.setItem(SG.CAL_KEY, JSON.stringify(learned)); } catch (e) { /* ignore */ } }
  }
  if (learned && !learned.error) { SG.applyLearned(cfg, learned); if (learned.stance) cfg.stance = learned.stance; }
  const store = (() => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } })();
  // v0.3 fixed the rotationRate axis mapping, so sign settings saved by v0.1/v0.2 are meaningless: only restore them if saved by v0.3+.
  const signsValid = (store.axesVer || 0) >= 3;
  ['stance', 'flipSign', 'yawBacksideSign'].forEach(k => { if (k === 'stance' || signsValid) if (store[k] != null && !(learned && k !== 'yawBacksideSign')) cfg[k] = store[k]; });
  let throws = store.throws || [], score = store.score || 0, streak = 0, best = store.best || 0;
  const RESULT_HOLD_MS = 1600;      // v0.6.1: minimum time a trick call stays on screen as the headline
  let lastShown = null;
  let pendingCal = null, lastRec = null, evCount = 0, evRate = 0, running = false, wake = null;

  function save() {
    try { localStorage.setItem(LS, JSON.stringify({ axesVer: 3, stance: cfg.stance, flipSign: cfg.flipSign, yawBacksideSign: cfg.yawBacksideSign, score, best, throws: throws.slice(-25).map(t => Object.assign({}, t, { samples: [] })) })); } catch (e) { /* quota */ }
  }

  // ---------- engine ----------
  const handlers = {
    // v0.6.1: the screen only says IN THE AIR once the toss is confirmed
    // (onAirShown: >= airShowMs of uninterrupted free-fall). Unconfirmed dips (palm wobble) never touch the screen.
    onState(s) { if ((s !== 'air' && s !== 'post') || engine.shown) setScreen(s); },
    onAirShown() { setScreen('air'); document.dispatchEvent(new Event('sg-air-shown')); },   // v0.7.8: GUIDE-tag tap guard
    onHop(h) {
      if (h.shown) msg(h.reason === 'hop' ? 'Tiny hop ignored (' + Math.round(h.airMs) + ' ms in the air). Toss it higher.' : 'Air time too long - cancelled.');
      // v0.7.12: ALWAYS clear a pending IN THE AIR / CATCH IT call on a rejected toss (it used to stay up when there was no
      // previous trick to restore, e.g. the first toss after a reload)
      setScreen('idle'); clearAirCall(); if (throwSink && throwSink.onHop) { try { throwSink.onHop(h); } catch (e) { /* ignore */ } } hooks.hop.forEach(f => f(h));
    },
    onThrow(rec) { handleThrow(rec); hooks.throw.forEach(f => f(rec)); },
    onBurst(rec) { if (!rec.palm) msg('Spin seen but no toss: ' + rec.reason); if (engine.state !== 'air' && engine.state !== 'post') clearAirCall(); hooks.burst.forEach(f => f(rec)); }
  };
  const engine = new SG.Engine(cfg, handlers);

  function setScreen(state) {
    const el = $('screen');
    el.classList.remove('idle', 'air', 'post', 'cooldown');
    el.classList.add(state);
    // v0.6.1: keep a fresh trick call on screen for RESULT_HOLD_MS; a confirmed next toss inside that window (rapid-fire)
    // shows as the sub-line instead of replacing the name
    const holding = lastShown && (performance.now() - lastShown.at < RESULT_HOLD_MS || !!(engine.live && engine.live.burst));
    if (state === 'air') { if (holding) $('sub').textContent = 'in the air\u2026'; else show('IN THE AIR', '', false); }
    if (state === 'post') { if (holding) $('sub').textContent = 'catch it\u2026'; else show('CATCH IT', '', false); }
  }
  function restoreLast() { if (lastShown) show(lastShown.name, lastShown.sub, lastShown.bail); else showReady(); }
  // v0.7.12: the resting text (before Start: TOSS IT; after Start: READY)
  function showReady() {
    if (running) show('READY', 'lay it flat in your palm, screen up, nose (top) forward - then toss', false);
    else { $('trick').innerHTML = 'TOSS<br>IT'; $('sub').textContent = 'flat in your palm, screen up'; fit(); $('screen').classList.remove('bail'); }
  }
  const AIR_CALLS = ['IN THE AIR', 'CATCH IT'];
  function showingAirCall() { return AIR_CALLS.indexOf($('trick').textContent.trim()) >= 0 || /^(in the air|catch it)\u2026$/.test($('sub').textContent); }
  // v0.7.12: if the screen still shows an in-flight call but the engine is no longer tracking a toss, put back the last trick / READY
  function clearAirCall() {
    if (!showingAirCall()) return false;
    const el = $('screen'); el.classList.remove('air', 'post');
    if (AIR_CALLS.indexOf($('trick').textContent.trim()) >= 0) restoreLast();
    else if (lastShown) $('sub').textContent = lastShown.sub || '';
    return true;
  }
  function fit() {
    const t = $('trick'), words = t.textContent.split(/\s+/);
    const longest = Math.max.apply(null, words.map(w => w.length)), lines = words.length;
    let vw = Math.min(19, 88 / (longest * 0.74));
    if (lines > 3) vw = Math.min(vw, 13);
    t.style.fontSize = vw + 'vw';
  }
  function show(name, sub, bail) {
    $('trick').textContent = name; $('sub').textContent = sub || ''; fit();
    $('screen').classList.toggle('bail', !!bail);
  }
  function msg(m) { $('msg').textContent = m || ''; }

  // v0.8.0: while the S.K.A.T.E. overlay is open it takes the detected tosses / hops (SGApp.setThrowSink), so free-skate
  // score, streak, best and history are untouched. The Lab's session capture still records every throw.
  let throwSink = null;
  function setThrowSink(sink) { throwSink = sink || null; }
  function handleThrow(rec) {
    rec.config = { stance: cfg.stance, flipSign: cfg.flipSign, yawBacksideSign: cfg.yawBacksideSign };
    if (pendingCal) { calibrate(rec); }
    const r = rec.result;
    lastRec = rec;
    if (throwSink) {
      if (!$('rec').checked) rec.samples = [];
      throws.push(rec); if (throws.length > 60) throws.shift();
      try { throwSink.onThrow(rec); } catch (e) { /* ignore */ }
      populateCount(); drawPlot(rec);
      return;
    }
    if (!$('rec').checked) rec.samples = [];
    throws.push(rec); if (throws.length > 60) throws.shift();
    const sub = [r.sub, r.landing === 'sloppy' ? 'sketchy landing' : ''].filter(Boolean).join(' · ');
    show(r.name, sub, r.landing === 'bail'); lastShown = { name: r.name, sub, bail: r.landing === 'bail', at: performance.now() };
    if (r.landing === 'bail') { streak = 0; if (r.attempt) msg('Tried: ' + r.attempt + '. ' + r.sub); }
    else { streak++; score += r.points * Math.max(1, Math.min(streak, 5)); best = Math.max(best, streak); msg(r.note || ('+' + r.points + (streak > 1 ? ' x' + Math.min(streak, 5) + ' streak' : ''))); }
    const li = document.createElement('li'); li.textContent = r.name; li.className = r.landing;
    $('history').prepend(li); while ($('history').children.length > 12) $('history').lastChild.remove();
    $('score').textContent = score; $('streak').textContent = streak;
    save(); updateDebugLast(); populateCount(); drawPlot(rec);
    setTimeout(() => { if (!$('screen').classList.contains('air') && !$('screen').classList.contains('post')) $('screen').classList.remove('cooldown'); }, 50);
  }

  // ---------- calibration ----------
  function calibrate(rec) {
    const m = rec.measure, st = cfg.stance === 'goofy' ? -1 : 1, cm = $('calMsg');
    if (pendingCal === 'flip') {
      if (Math.abs(m.flipDeg) < 90) cm.textContent = 'Not enough roll detected (' + m.flipDeg.toFixed(0) + '°). Try again.';
      else { cfg.flipSign = Math.sign(m.flipDeg) * st; cm.textContent = 'Flip calibrated: roll ' + (m.flipDeg > 0 ? '+' : '') + m.flipDeg.toFixed(0) + '° = kickflip (' + cfg.stance + ').'; }
    } else if (pendingCal === 'yaw') {
      if (Math.abs(m.yawDeg) < 90) cm.textContent = 'Not enough spin detected (' + m.yawDeg.toFixed(0) + '°). Try again.';
      else { cfg.yawBacksideSign = Math.sign(m.yawDeg) * st; cm.textContent = 'Spin calibrated: yaw ' + (m.yawDeg > 0 ? '+' : '') + m.yawDeg.toFixed(0) + '° = backside (' + cfg.stance + ').'; }
    }
    pendingCal = null; rec.result = SG.classify(m, cfg); syncInv(); save();
  }
  function syncInv() { $('invFlip').checked = cfg.flipSign !== DEF.flipSign; $('invYaw').checked = cfg.yawBacksideSign !== DEF.yawBacksideSign; $('stance').value = cfg.stance; }

  // ---------- sensors ----------
  function onMotion(e) {
    const a = e.accelerationIncludingGravity, r = e.rotationRate, u = e.acceleration;
    if (!a || !r || a.x == null || r.alpha == null) return;
    evCount++;
    const t = isFinite(e.timeStamp) && e.timeStamp > 0 ? e.timeStamp : performance.now();
    const uu = u && u.x != null ? [u.x, u.y, u.z] : null;
    recorder.motion(t, e.interval, [a.x, a.y, a.z], uu, [r.alpha, r.beta, r.gamma]);
    session.tick(t, recorder);
    engine.push({ t, iv: e.interval, a: [a.x, a.y, a.z], u: uu, r: [r.alpha, r.beta, r.gamma] });
  }
  function onOri(e) {
    engine.setOrientation([e.alpha || 0, e.beta || 0, e.gamma || 0]);
    const t = isFinite(e.timeStamp) && e.timeStamp > 0 ? e.timeStamp : performance.now();
    recorder.orientation(t, e.alpha, e.beta, e.gamma, e.absolute);
  }

  async function start() {
    msg('');
    if (!window.isSecureContext) { msg('Needs HTTPS - open the https:// link.'); return; }
    if (typeof DeviceMotionEvent === 'undefined') { msg('This browser has no motion sensors. Open on your iPhone in Safari.'); return; }
    try {
      const reqs = [];   // call both requests synchronously inside the tap, then await
      if (typeof DeviceMotionEvent.requestPermission === 'function') reqs.push(DeviceMotionEvent.requestPermission());
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') reqs.push(DeviceOrientationEvent.requestPermission());
      const res = await Promise.all(reqs.map(p => p.catch(err => 'error:' + err.message)));
      if (res.some(x => x !== 'granted')) {
        document.dispatchEvent(new CustomEvent('sg-start-failed', { detail: 'denied' }));
        msg('Motion access ' + (res.indexOf('denied') >= 0 ? 'denied. Quit Safari fully / reload, tap Start and choose Allow (or Settings > Safari > Motion & Orientation Access).' : 'failed: ' + res.join(', ')));
        return;
      }
    } catch (err) { msg('Permission error: ' + err.message); return; }
    window.addEventListener('devicemotion', onMotion);
    window.addEventListener('deviceorientation', onOri);
    running = true; $('start').hidden = true; document.dispatchEvent(new Event('sg-started')); $('trick').textContent = 'READY'; $('sub').textContent = 'lay it flat in your palm, screen up, nose (top) forward - then toss'; fit();
    msg('Toss it ~12+ inches (1 ft) and catch it screen-up. Keep a bed or sofa below!');
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(w => { wake = w; }).catch(() => {}); } catch (e) { /* ignore */ }
    setTimeout(() => { if (evCount === 0) { $('start').hidden = false; $('start').textContent = 'RETRY'; msg('No motion data arriving. On a desktop use Debug > Simulate. On iPhone: Settings > Safari > Motion & Orientation Access, then reload.'); } }, 2000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && running && navigator.wakeLock) navigator.wakeLock.request('screen').then(w => { wake = w; }).catch(() => {}); });
  $('start').addEventListener('click', start);
  $('ver').textContent = 'v' + SG.VERSION;

  // ---------- debug panel ----------
  $('gear').addEventListener('click', () => { const d = $('debug'); d.hidden = !d.hidden; if (!d.hidden) { updateDebugLast(); if (lastRec) drawPlot(lastRec); } });
  $('simSel').innerHTML = DEF.rules.map((r, i) => '<option value="' + i + '">' + r.name + '</option>').join('') + '<option value="k540">540 Kickflip</option><option value="h720">720 Heelflip</option>';
  $('stance').addEventListener('change', e => { cfg.stance = e.target.value; save(); });
  $('invFlip').addEventListener('change', e => { cfg.flipSign = e.target.checked ? -DEF.flipSign : DEF.flipSign; save(); });
  $('invYaw').addEventListener('change', e => { cfg.yawBacksideSign = e.target.checked ? -DEF.yawBacksideSign : DEF.yawBacksideSign; save(); });
  $('resetCfg').addEventListener('click', () => { cfg.flipSign = DEF.flipSign; cfg.yawBacksideSign = DEF.yawBacksideSign; cfg.stance = 'regular'; syncInv(); save(); $('calMsg').textContent = 'Reset to defaults.'; });
  $('calFlip').addEventListener('click', () => { pendingCal = 'flip'; $('calMsg').textContent = 'Armed: throw a KICKFLIP now (your stance: ' + cfg.stance + ').'; });
  $('calYaw').addEventListener('click', () => { pendingCal = 'yaw'; $('calMsg').textContent = 'Armed: throw a POP SHOVE-IT (backside) now, no flip.'; });
  $('clearAll').addEventListener('click', () => { throws = []; lastRec = null; save(); populateCount(); updateDebugLast(); });
  function populateCount() { $('count').textContent = throws.length; }
  function payload(list) { return { app: 'skatephone-toss', version: 1, exportedAt: new Date().toISOString(), userAgent: navigator.userAgent, config: cfg, throws: list }; }
  async function out(list, name) {
    const json = JSON.stringify(payload(list), null, 1);
    const file = new File([json], name, { type: 'application/json' });
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    try { await navigator.clipboard.writeText(json); msg('Downloaded + copied JSON to clipboard'); } catch (e) { /* ignore */ }
  }
  $('share').addEventListener('click', () => lastRec ? out([lastRec], 'throw-' + lastRec.id + '.json') : msg('No throw yet'));
  $('exportAll').addEventListener('click', () => throws.length ? out(throws, 'skatephone-throws-' + Date.now() + '.json') : msg('No throws yet'));

  function updateDebugLast() {
    if (!lastRec) { $('last').textContent = 'no throw yet'; return; }
    const m = lastRec.measure, r = lastRec.result, f = x => (x == null ? '-' : x.toFixed(0));
    $('last').textContent =
      r.name + ' [' + r.landing + ']' + '\n' +
      'air ' + f(m.airMs) + ' ms   peak ' + f(m.peakW) + '°/s   clipped ' + m.clipped + '   gaps ' + m.gaps + '\n' +
      'FLIP(roll) ' + f(m.flipDeg) + '°   YAW(world) ' + f(m.yawDeg) + '°   PITCH ' + f(m.pitchDeg) + '°   tilt ' + f(m.tiltDeg) + '°\n' +
      'naive Σα ' + f(m.naive.alpha) + '  Σβ ' + f(m.naive.beta) + '  Σγ ' + f(m.naive.gamma) + '   samples ' + lastRec.samples.length;
  }
  function drawPlot(rec) {
    const c = $('plot'), g = c.getContext('2d'), W = c.width, H = c.height, S = rec.samples;
    g.clearRect(0, 0, W, H); if (!S || !S.length) return;
    const t0 = S[0][0], t1 = S[S.length - 1][0], X = t => (t - t0) / (t1 - t0) * W;
    const line = (fn, col, lo, hi) => { g.beginPath(); S.forEach((s, i) => { const y = H - (fn(s) - lo) / (hi - lo) * H; i ? g.lineTo(X(s[0]), y) : g.moveTo(X(s[0]), y); }); g.strokeStyle = col; g.lineWidth = 2; g.stroke(); };
    g.strokeStyle = '#345'; g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
    line(s => Math.hypot(s[1], s[2], s[3]) / 9.80665, '#ffffff', 0, 4);
    line(s => s[7], '#ffd24a', -2000, 2000); line(s => s[8], '#5fff9a', -2000, 2000); line(s => s[9], '#ff6b9a', -2000, 2000);
    g.strokeStyle = '#f66'; [0, rec.landedAtMs].forEach(t => { g.beginPath(); g.moveTo(X(t), 0); g.lineTo(X(t), H); g.stroke(); });
    g.fillStyle = '#fff'; g.font = '14px sans-serif'; g.fillText('white |a|/g(0-4)  yellow α(short axis)  green β(roll, long axis)  pink γ(screen normal)  ±2000°/s', 6, 14);
  }
  // v0.7.12 watchdog: an in-flight call (IN THE AIR / CATCH IT) must never outlive the toss. Clears it when the engine is not tracking a
  // toss any more, and resets the engine if it has been 'in the air' far longer than any real toss (e.g. motion events stopped
  // arriving mid-toss because Safari paused them during a zoom / tab switch).
  let airSeenAt = null, lastEvAt = performance.now(), lastEvCount = 0;
  function airWatchdog(now) {
    if (evCount !== lastEvCount) { lastEvCount = evCount; lastEvAt = now; }
    const inToss = engine.state === 'air' || engine.state === 'post';
    if (!inToss) { airSeenAt = null; clearAirCall(); return; }
    if (airSeenAt == null) airSeenAt = now;
    const limit = (cfg.detect.maxAirMs || 3000) + (cfg.detect.postMs || 250) + (cfg.detect.burstMaxMs || 0) + 1000;
    if (now - airSeenAt > limit || now - lastEvAt > 1500) {
      engine.reset(); airSeenAt = null; setScreen('idle'); clearAirCall();
      msg('Lost track of that toss - try again.');
    }
  }
  let lastC = 0, lastT = performance.now();
  setInterval(() => {
    const now = performance.now(); evRate = (evCount - lastC) / ((now - lastT) / 1000); lastC = evCount; lastT = now;
    airWatchdog(now);
    if (!$('debug').hidden) $('live').textContent = engine.state + '  |a| ' + engine.live.aG.toFixed(2) + ' g  |ω| ' + engine.live.w.toFixed(0) + '°/s  rate ' + evRate.toFixed(0) + ' Hz  stance ' + cfg.stance + '  flipSign ' + cfg.flipSign + ' yawSign ' + cfg.yawBacksideSign;
  }, 250);

  // ---------- simulate ----------
  $('simGo').addEventListener('click', () => {
    const v = $('simSel').value; let f, s;
    if (v === 'k540') { f = 1; s = 3; } else if (v === 'h720') { f = -1; s = -4; } else { const r = DEF.rules[+v]; f = r.flip; s = r.shove; }
    const sim = new SG.Engine(cfg, handlers);
    sim.state = 'idle';
    for (const x of SG.synth.makeStream(SG.synth.specForTrick(f, s, cfg, { seed: Math.floor(Math.random() * 1e6) }))) sim.push(x);
  });

  // v0.7.13: tell the header how many digits the score / streak have, so long scores step down in size and the gear stays on screen
  function fitHeader() {
    const hd = document.querySelector('header'); if (!hd) return;
    hd.dataset.scoreDigits = String($('score').textContent).replace(/\D/g, '').length || 1;
    hd.dataset.streakDigits = String($('streak').textContent).replace(/\D/g, '').length || 1;
  }
  if (window.MutationObserver) ['score', 'streak'].forEach(id => new MutationObserver(fitHeader).observe($(id), { childList: true, characterData: true, subtree: true }));

  syncInv(); populateCount(); fit(); $('score').textContent = score; fitHeader();
  function resetCfg() {
    cfg.detect = JSON.parse(JSON.stringify(DEF.detect)); cfg.quant = JSON.parse(JSON.stringify(DEF.quant));
    cfg.flipSign = DEF.flipSign; cfg.yawBacksideSign = DEF.yawBacksideSign; cfg.stance = 'regular'; learned = null;
    try { localStorage.removeItem(SG.CAL_KEY); } catch (e) { /* ignore */ }
    syncInv(); save();
  }
  window.SGApp = { cfg, engine, hooks, setThrowSink, getThrowSink: () => throwSink, fitHeader, clearAirCall, airWatchdog, showReady, recorder, session, start, resetCfg, save, msg, isRunning: () => running, evHz: () => recorder.hz(), getLearned: () => learned, learnedFix, setLearned: L => { learned = L; try { localStorage.setItem(SG.CAL_KEY, JSON.stringify(L)); } catch (e) { /* ignore */ } } };
  window.__SG = window.SGApp;
})();
