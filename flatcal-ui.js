/* v0.7.7 Settings UI for "Recalibrate: flat & forward" (math in src/flatcal.js).
 * Flow: tap button -> (iOS) motion permission from that tap -> instructions -> countdown 3-2-1 -> capture ~1.2 s ->
 * stillness / flatness checks -> save to localStorage (SG.flatCal.KEY) and hand to the engine via cfg.flatForward. */
(function () {
  'use strict';
  const SG = window.SG, F = SG.flatCal, $ = id => document.getElementById(id);
  const App = window.SGApp;
  if (!F || !App || !$('flatCalBtn')) return;
  const cfg = App.cfg;
  let cal = F.load();
  let timers = [], capturing = false, buf = [], lastOri = null, listening = false;

  function applyToEngine() { if (cal) cfg.flatForward = cal; else delete cfg.flatForward; }
  applyToEngine();

  function fmtDate(iso) {
    const d = new Date(iso); if (isNaN(d)) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  function showStatus() {
    const el = $('flatStatus');
    if (cal) {
      el.textContent = 'Calibrated ' + fmtDate(cal.calibratedAt);
      el.classList.add('cal');
      const t = F.tiltFromScreenUp(cal.gravity);
      el.title = 'Reference tilt ' + t.toFixed(1) + ' deg from screen-up';
    } else { el.textContent = 'Default'; el.classList.remove('cal'); }
    // status: "Default" or "Calibrated <date>"; the reset link only matters once calibrated
  }
  showStatus();

  // ---------- sensor capture (own listeners; they do not feed the trick engine) ----------
  function onMotion(e) {
    if (!capturing) return;
    const a = e.accelerationIncludingGravity, r = e.rotationRate;
    if (!a || a.x == null) return;
    const t = isFinite(e.timeStamp) && e.timeStamp > 0 ? e.timeStamp : performance.now();
    buf.push({ t, a: [a.x, a.y, a.z], r: r && r.alpha != null ? [r.alpha, r.beta, r.gamma] : null, heading: lastOri });
  }
  let headingSource = null;
  function onOri(e) {
    if (typeof e.webkitCompassHeading === 'number' && isFinite(e.webkitCompassHeading)) { lastOri = e.webkitCompassHeading; headingSource = 'webkitCompassHeading'; }
    else if (typeof e.alpha === 'number' && isFinite(e.alpha)) { lastOri = e.alpha; headingSource = e.absolute ? 'deviceorientation-absolute-alpha' : 'deviceorientation-alpha (relative)'; }
  }
  function listen() {
    if (listening) return; listening = true;
    window.addEventListener('devicemotion', onMotion);
    window.addEventListener('deviceorientation', onOri);
  }
  async function ensurePermission() {
    if (App.isRunning()) return true;   // Start already got permission and events are flowing
    if (typeof DeviceMotionEvent === 'undefined') return false;
    try {
      const reqs = [];
      if (typeof DeviceMotionEvent.requestPermission === 'function') reqs.push(DeviceMotionEvent.requestPermission());
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') reqs.push(DeviceOrientationEvent.requestPermission());
      const res = await Promise.all(reqs.map(p => p.catch(err => 'error:' + err.message)));
      if (res.some(x => x !== 'granted')) return false;
    } catch (e) { return false; }
    listen();
    return true;
  }
  // if the game is started later, its own listeners run; ours are harmless duplicates only while capturing
  document.addEventListener('sg-started', listen);

  // ---------- countdown flow ----------
  function clearTimers() { timers.forEach(t => clearTimeout(t)); timers = []; }
  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
  function setCount(txt, small) { const c = $('flatCount'); c.textContent = txt; c.classList.toggle('small', !!small); }
  function setResult(txt, cls) { const r = $('flatResult'); r.textContent = txt || ''; r.className = 'fc-result' + (cls ? ' ' + cls : ''); }

  function runFlow() {
    clearTimers();
    $('flatFlow').hidden = false; $('flatRetry').hidden = true; $('flatCancel').textContent = 'Cancel';
    $('flatInstr').textContent = 'Hold the phone flat in your palm, screen up, top edge pointing straight away from you. Hold still.';
    setResult('');
    const step = F.P.countdownStepMs;
    setCount('3');
    later(() => setCount('2'), step);
    later(() => setCount('1'), 2 * step);
    later(() => { buf = []; capturing = true; setCount('Hold still\u2026', true); }, 3 * step);
    later(() => { capturing = false; finish(); }, 3 * step + F.P.captureMs);
  }

  function finish() {
    const r = F.fromSamples(buf, { headingSource });
    if (!r.ok) {
      setCount('');
      setResult(r.message, 'bad');
      $('flatRetry').hidden = false;
      return;
    }
    cal = r.cal; F.save(cal); applyToEngine(); showStatus();
    setCount('\u2713', true);
    const t = r.cal.tiltFromScreenUpDeg;
    setResult('Saved. Your flat is ' + t.toFixed(1) + '\u00b0 from perfectly screen-up; landings are now judged against this pose.', 'ok');
    $('flatRetry').hidden = true;
    $('flatCancel').textContent = 'Done';
    later(() => { $('flatFlow').hidden = true; $('flatCancel').textContent = 'Cancel'; }, 3500);
  }

  $('flatCalBtn').addEventListener('click', async () => {
    $('flatFlow').hidden = false; setCount(''); setResult('Checking motion access\u2026');
    const ok = await ensurePermission();
    if (!ok) { setResult('Motion access is needed to calibrate. Tap Start on the main screen and allow motion, then try again.', 'bad'); $('flatRetry').hidden = false; return; }
    listen();
    runFlow();
  });
  $('flatRetry').addEventListener('click', async () => { if (await ensurePermission()) { listen(); runFlow(); } });
  $('flatCancel').addEventListener('click', () => { clearTimers(); capturing = false; $('flatFlow').hidden = true; $('flatCancel').textContent = 'Cancel'; });
  $('flatReset').addEventListener('click', () => {
    clearTimers(); capturing = false; cal = null; F.clear(); applyToEngine(); showStatus();
    $('flatFlow').hidden = true;
  });

  SG.flatCalUI = { get: () => cal, status: showStatus };
})();
