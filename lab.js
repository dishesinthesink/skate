/* Kickflip Lab: live meters, plain-language per-toss verdict, guided 5-kickflip calibration, data export. */
(function () {
  const SG = window.SG, App = window.SGApp, $ = id => document.getElementById(id), cfg = App.cfg;
  const D = () => cfg.detect;
  let items = [];            // calibration items for the current run
  let calActive = false;
  const labThrows = [];      // summaries (no raw samples) of every toss / burst seen this session
  // v0.4: "Trick I'm attempting" - stays selected across throws, persisted in localStorage
  const INTENT_KEY = 'skatephone.intended.v1';
  let intended = null;
  try { intended = localStorage.getItem(INTENT_KEY) || null; } catch (e) { /* ignore */ }
  if (intended && SG.INTENDED_TRICKS.indexOf(intended) < 0) intended = null;
  const f0 = x => (x == null || !isFinite(x) ? '-' : Math.round(x));
  const sgn = x => (x >= 0 ? '+' : '') + Math.round(x);
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  function openLab() { $('lab').hidden = false; document.body.classList.add('inlab'); $('labVer').textContent = 'v' + SG.VERSION; $('labStance').value = cfg.stance; updateStartBtn(); showLearned(); }
  function closeLab() { $('lab').hidden = true; document.body.classList.remove('inlab'); if (location.hash === '#lab') history.replaceState(null, '', location.pathname + location.search.replace(/[?&]lab\b/, '')); }
  function updateStartBtn() { $('labStart').hidden = App.isRunning(); }

  $('labBtn').addEventListener('click', () => { openLab(); if (!App.isRunning()) App.start(); });
  $('labBack').addEventListener('click', closeLab);
  $('labStart').addEventListener('click', () => { App.start(); });
  document.addEventListener('sg-started', () => { updateStartBtn(); $('labMsg').textContent = 'Motion is live. Toss the phone like a kickflip.'; });
  document.addEventListener('sg-start-failed', () => { $('labMsg').textContent = 'Motion permission was denied. Quit Safari fully, reopen, tap START and choose Allow (or Settings > Safari > Motion & Orientation Access).'; });
  setInterval(() => { const m = document.getElementById('msg'); if (!$('lab').hidden && !App.isRunning() && m && m.textContent) $('labMsg').textContent = m.textContent; }, 600);
  if (/[?&]lab\b/.test(location.search) || location.hash === '#lab') openLab();
  window.addEventListener('hashchange', () => { if (location.hash === '#lab') openLab(); });

  // ---------- live meters ----------
  setInterval(() => {
    if ($('lab').hidden) return;
    const L = App.engine.live, d = D();
    $('mA').textContent = L.aG.toFixed(2); $('mR').textContent = Math.round(L.roll);
    $('barA').style.width = Math.min(100, L.aG / 3 * 100) + '%';
    $('thrA').style.left = d.ffEnterG / 3 * 100 + '%'; $('thrB').style.left = d.ffExitG / 3 * 100 + '%';
    const r = Math.max(-1500, Math.min(1500, L.roll));
    $('barR').style.left = (r < 0 ? 50 + r / 1500 * 50 : 50) + '%'; $('barR').style.width = Math.abs(r) / 1500 * 50 + '%';
    $('liveState').textContent = 'state: ' + L.state + (L.burst ? ' · ROTATION BURST' : '') + ' · ' + App.evHz().toFixed(0) + ' Hz events · ' + (App.engine.live.state === 'air' ? Math.round(L.airMs) + ' ms in air' : '');
  }, 70);

  // ---------- verdict ----------
  function verdict(rec) {
    const m = rec.measure || rec.burst, r = rec.result, air = rec.airMeasure;
    const detected = rec.detected !== 'none';
    const title = detected ? (rec.detected === 'freefall' ? 'TOSS DETECTED: YES' : 'TOSS DETECTED: YES (rotation fallback)') : 'SPIN SEEN BUT TOSS NOT DETECTED';
    const roll = m.flipDeg, st = cfg.stance === 'goofy' ? -1 : 1, kickDir = roll * cfg.flipSign * st;
    const dirTxt = Math.abs(kickDir) < 90 ? '' : (kickDir > 0 ? ' = kickflip direction' : ' = heelflip direction');
    const rows = [
      ['Toss detected', detected ? 'YES' + (rec.detected === 'freefall' ? ' (free-fall)' : ' (found from the rotation, free-fall was marginal)') : 'NO'],
      ['Air time', rec.detected === 'freefall' ? Math.round(m.airMs) + ' ms' : (m.durationMs != null ? '~' + Math.round(m.runBelowMs || 0) + ' ms below threshold (spin lasted ' + Math.round(m.durationMs) + ' ms)' : '-')],
      ['Min |a| during ' + (rec.detected === 'freefall' ? 'air' : 'spin'), m.minAG == null ? '-' : m.minAG.toFixed(2) + ' g   (free-fall needs < ' + D().ffEnterG + ' g)'],
      ['Flip about long axis', sgn(roll) + '°' + dirTxt + (m.source === 'burst' && air ? '   [air window alone counted ' + sgn(air.flipDeg) + '°]' : '')],
      ['Spin (yaw)', sgn(m.yawDeg) + '°     pitch ' + sgn(m.pitchDeg) + '°'],
      ['Peak rotation rate', 'β roll (long axis) ' + f0(m.peakBeta) + '   α (short axis) ' + f0(m.peakAlpha) + '   γ (screen normal) ' + f0(m.peakGamma) + ' °/s'],
      ['Gyro saturated', m.clipped ? 'YES (' + m.clipped + ' samples ≥ ' + D().clipDps + ' °/s) - flip is UNDER-counted' : 'no'],
      ['Landed screen-up', r.landing === 'bail' ? 'NO (' + r.sub + (m.tiltDeg != null ? ', tilt ' + f0(m.tiltDeg) + '°' : '') + ')' : 'YES' + (m.tiltDeg != null ? ' (tilt ' + f0(m.tiltDeg) + '°)' : ' (not measured)')],
      ['Game would call it', r.name + (r.sub ? ' — ' + r.sub : '') + (detected ? '' : '   (but not counted: no toss)')]
    ];
    if (rec.reason) rows.push(['Why', rec.reason]);
    if (r.note) rows.push(['Note', r.note]);
    let matchHtml = '';
    if (rec.intended) {
      const mt = rec.match !== undefined ? rec.match : matchOf(rec);
      const cls = mt === 'MATCH' ? 'yes' : mt === 'MISS' ? 'no' : 'na';
      const bailedSame = mt === 'MISS' && detected && r.landing === 'bail' && r.attempt === rec.intended;
      const txt = mt ? (bailedSame ? 'MISS (right trick, bailed)' : mt) : 'no check';
      matchHtml = '<div class="match ' + cls + '">' + esc(txt) + '</div>';
      const detTxt = !detected ? 'spin seen, toss not detected' : (r.landing === 'bail' ? 'BAILED' + (r.attempt ? ' (tried ' + r.attempt + ')' : '') : r.name);
      rows.unshift(['Attempting', rec.intended + (mt ? '   → detected: ' + detTxt : '')]);
    }
    $('verdict').className = 'card verdict ' + (detected ? 'ok' : 'no');
    $('verdict').innerHTML = '<div class="vt">' + esc(title) + '</div><div class="vbig">' + esc(detected ? r.name : 'no toss') + '</div>' + matchHtml +
      rows.map(x => '<div class="vr"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b></div>').join('');
  }

  // ---------- intended trick selector + tally ----------
  function markIntended(reason) {
    const t = +performance.now().toFixed(1);   // same clock as devicemotion event.timeStamp
    App.recorder.event({ kind: 'intended', t, tStart: t, tEnd: t, intended, reason, wallClock: new Date().toISOString() });
  }
  function initIntent() {
    const sel = $('intentSel');
    sel.innerHTML = '<option value="">(not set)</option>' + SG.INTENDED_TRICKS.map(t => '<option>' + esc(t) + '</option>').join('');
    sel.value = intended || '';
    sel.addEventListener('change', () => {
      intended = sel.value || null;
      try { if (intended) localStorage.setItem(INTENT_KEY, intended); else localStorage.removeItem(INTENT_KEY); } catch (e) { /* ignore */ }
      markIntended('changed');
      showTally();
    });
    markIntended('session start');
  }
  function tallyRows() {
    const by = {};
    labThrows.forEach(t => {
      const k = t.intended || '(not set)';
      const b = by[k] || (by[k] = { n: 0, match: 0, detected: 0, names: {} });
      b.n++;
      if (t.detected !== 'none') b.detected++;
      if (t.match === 'MATCH') b.match++;
      const nm = t.detected === 'none' ? 'not counted' : t.result.name;
      b.names[nm] = (b.names[nm] || 0) + 1;
    });
    return by;
  }
  function showTally() {
    const by = tallyRows();
    const keys = Object.keys(by);
    if (!keys.length) { $('tally').innerHTML = intended ? '<div class="tl cur"><span>Attempting: ' + esc(intended) + '</span><span>0 throws</span></div>' : ''; return; }
    // current intended first
    keys.sort((a, b) => (a === intended ? -1 : b === intended ? 1 : 0));
    $('tally').innerHTML = keys.map(k => {
      const b = by[k];
      const score = (k === '(not set)' || k === 'Other') ? b.detected + '/' + b.n + ' detected' : b.match + '/' + b.n + ' match';
      const det = Object.keys(b.names).map(nm => nm + ' ×' + b.names[nm]).join(', ');
      return '<div class="tl' + (k === intended ? ' cur' : '') + '"><span>' + esc(k) + '</span><span>' + esc(score) + ' <small>(' + esc(det) + ')</small></span></div>';
    }).join('');
  }
  initIntent();

  function summarize(rec) {
    const c = JSON.parse(JSON.stringify(rec)); delete c.samples; delete c.samplesCols;
    return c;
  }
  // MATCH / MISS: detected trick vs intended. Uses result.attempt so a bailed heelflip still shows which trick was attempted.
  function matchOf(rec) {
    if (!rec.intended || rec.intended === 'Other') return null;
    if (rec.detected === 'none') return 'MISS';
    if (rec.result && rec.result.landing === 'bail') return 'MISS';
    const got = (rec.result && (rec.result.attempt || rec.result.name)) || '';
    return got === rec.intended ? 'MATCH' : 'MISS';
  }
  function onToss(rec) {
    rec.intended = intended;                       // stamped at detection time
    rec.match = matchOf(rec);
    labThrows.push(summarize(rec));
    App.recorder.event({ id: rec.id, kind: rec.kind, detected: rec.detected, tStart: rec.tStart, tEnd: rec.tEnd, name: rec.result.name,
      intended: rec.intended, match: rec.match });
    verdict(rec); showCal(rec); showTally();
    $('labMsg').textContent = rec.detected === 'none' ? 'Spin seen but no toss. ' + rec.reason : 'Toss recorded.';
  }
  App.hooks.throw.push(onToss);
  App.hooks.burst.push(onToss);
  App.hooks.hop.push(h => { $('labMsg').textContent = h.reason === 'hop' ? 'Free-fall seen but only ' + Math.round(h.airMs) + ' ms (min ' + D().minAirMs + ' ms).' : 'Air time over the limit - cancelled.'; });

  // ---------- calibration ----------
  function dots() {
    $('calProg').innerHTML = [0, 1, 2, 3, 4].map(i => '<span class="' + (items[i] ? 'on' : '') + '">' + (items[i] ? sgn(items[i].flipDeg) + '°' : (i + 1)) + '</span>').join('');
  }
  $('calStart').addEventListener('click', () => {
    if (!App.isRunning()) App.start();
    items = []; calActive = true; cfg.stance = $('labStance').value; App.save(); dots();
    $('calOut').textContent = 'Throw ' + (SG.intendedFlipDir(intended) !== 0 ? intended.toUpperCase() : 'KICKFLIP') + ' #1 of 5 now (stance: ' + cfg.stance + ').' +
      (SG.intendedFlipDir(intended) === 0 ? ' Tip: pick Kickflip or Heelflip in "Trick I\'m attempting" first so the flip direction is learned correctly.' : '');
  });
  $('labStance').addEventListener('change', e => { cfg.stance = e.target.value; App.save(); });
  $('calUndo').addEventListener('click', () => { items.pop(); dots(); });
  function showCal(rec) {
    if (!calActive) return;
    const m = rec.measure;
    if (Math.abs(m.flipDeg) < 100) { $('calOut').textContent = 'That one only rolled ' + sgn(m.flipDeg) + '° - not counted. Flick it round its long axis harder and throw again.'; return; }
    items.push({ flipDeg: m.flipDeg, airMs: rec.detected === 'freefall' ? m.airMs : null, airP80G: rec.detected === 'freefall' ? m.airP80G : null, minAG: m.minAG, peakGamma: m.peakGamma, peakRoll: m.peakBeta });
    dots();
    if (items.length < 5) { $('calOut').textContent = 'Got it (' + sgn(m.flipDeg) + '°). Throw ' + (SG.intendedFlipDir(intended) !== 0 ? intended.toUpperCase() : 'KICKFLIP') + ' #' + (items.length + 1) + ' of 5.'; return; }
    calActive = false;
    const L = SG.learnFromThrows(items, cfg.stance, intended, cfg.flipSign);
    if (L.error) { $('calOut').textContent = L.error; return; }
    SG.applyLearned(cfg, L); App.setLearned(L); App.save(); showLearned();
  }
  function showLearned() {
    const L = App.getLearned();
    if (!L) { $('calOut').textContent = calActive ? $('calOut').textContent : 'Nothing learned yet - using defaults (free-fall < ' + D().ffEnterG + ' g, min air ' + D().minAirMs + ' ms, flip counts from ' + Math.round(cfg.quant.flipMin * 360) + '°).'; return; }
    $('calOut').textContent = 'LEARNED (' + L.n + ' throws, saved on this phone and used by the game):\n' +
      '  kickflip = roll sensor sign ' + (L.flipSign * (L.stance === 'goofy' ? -1 : 1) > 0 ? '+' : '-') + '  (median ' + L.medianFlipDeg + '°, ' + Math.round(L.consistency * 100) + '% same direction)\n' +
      '  free-fall enter < ' + (L.ffEnterG != null ? L.ffEnterG : D().ffEnterG + ' (unchanged)') + ' g, exit > ' + (L.ffExitG != null ? L.ffExitG : D().ffExitG + ' (unchanged)') + ' g\n' +
      '  minimum air time ' + (L.minAirMs != null ? L.minAirMs : D().minAirMs + ' (unchanged)') + ' ms\n' +
      '  flip counts from ' + Math.round(L.flipMin * 360) + '° of roll, rotation burst starts at ' + L.burstEnterDps + ' °/s' + (L.notes && L.notes.length ? '\n  ! ' + L.notes.join('\n  ! ') : '')
      + (App.learnedFix && App.learnedFix.length ? '\n  v0.3.1 safety fix applied to saved calibration: ' + App.learnedFix.join(', ') : '');
  }
  $('calReset').addEventListener('click', () => { App.resetCfg(); items = []; calActive = false; dots(); $('labStance').value = cfg.stance; showLearned(); });
  dots();

  // ---------- data export: upload / copy / share ----------
  const UPLOADERS = [
    { name: 'pastes.dev', url: 'https://api.pastes.dev/post',
      parse: async r => { const j = await r.json(); const k = j.key || j.id; return k ? 'https://api.pastes.dev/' + k : null; } }
    // paste.rs was tested from the box and returned HTTP 400 / no CORS headers, so it is not used.
  ];
  let prevSession = null;   // buffer restored from IndexedDB (previous page load)
  const rn = (x, n) => { if (x == null || !isFinite(x)) return null; const k = Math.pow(10, n); return Math.round(x * k) / k; };
  // v0.3.1: per-column precision. v0.3 rounded every value to 2 decimals, which turned event.interval 0.0167 s into 0.02 s
  // (offline replay with dtMode 'auto' then over-counted rotation by ~20%). Timestamps keep 0.1 ms.
  const MOTION_DECIMALS = [1, 4, 3, 3, 3, 3, 3, 3, 2, 2, 2];   // t, interval, ax ay az, ux uy uz, alpha beta gamma (rotationRate)
  const ORI_DECIMALS = [1, 2, 2, 2, 0];                        // t, alpha beta gamma (orientation), absolute
  function compactRows(rows, dec) { return rows.map(r => r.map((v, i) => Array.isArray(v) ? v.map(x => rn(x, 2)) : (typeof v === 'number' ? rn(v, dec[i] == null ? 2 : dec[i]) : v))); }
  function buildPayload(trim) {
    const snap = App.recorder.snapshot(trim, 1000);
    const p = { app: 'skatephone-toss', kind: 'kickflip-lab', version: SG.VERSION, exportedAt: new Date().toISOString(), userAgent: navigator.userAgent,
      measuredMotionHz: +App.evHz().toFixed(1), eventCounts: { motion: App.recorder.nm, orientation: App.recorder.no }, trimmed: !!trim,
      learned: App.getLearned(), config: { stance: cfg.stance, flipSign: cfg.flipSign, yawBacksideSign: cfg.yawBacksideSign, rateAxes: cfg.rateAxes, detect: cfg.detect, quant: cfg.quant },
      throws: labThrows.slice(-40), calibrationItems: items,
      intendedNow: intended, intendedMarkers: snap.events.filter(e => e.kind === 'intended'), tally: tallyRows(),
      motionCols: snap.motionCols, motion: compactRows(snap.motion, MOTION_DECIMALS), oriCols: snap.oriCols, orientation: compactRows(snap.orientation, ORI_DECIMALS), events: snap.events };
    if (prevSession) p.previousSession = prevSession;
    return p;
  }
  async function upload() {
    const json = JSON.stringify(buildPayload(true));
    const kb = Math.round(json.length / 1024);
    $('sendOut').textContent = 'Uploading ' + kb + ' KB ...';
    let lastErr = '';
    for (const u of UPLOADERS) {
      try {
        const r = await fetch(u.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: json });
        if (!r.ok) { lastErr = u.name + ' HTTP ' + r.status; continue; }
        const link = await u.parse(r);
        if (!link) { lastErr = u.name + ': no key in response'; continue; }
        $('uploadResult').hidden = false; $('uploadUrl').value = link;
        $('sendOut').textContent = 'Uploaded ' + kb + ' KB to ' + u.name + '.';
        return link;
      } catch (e) { lastErr = u.name + ': ' + e.message; }
    }
    $('sendOut').textContent = 'Upload failed (' + lastErr + '). Use "Copy data as text" instead.';
    return null;
  }
  async function copyText(text, okMsg) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } ta.remove(); return ok;
    }
  }
  $('uploadBtn').addEventListener('click', upload);
  $('copyUrl').addEventListener('click', async () => {
    const inp = $('uploadUrl'); inp.focus(); inp.select(); inp.setSelectionRange(0, 999);
    const ok = await copyText(inp.value); $('sendOut').textContent = ok ? 'Link copied.' : 'Could not auto-copy: long-press the link and choose Copy.';
  });
  $('copyData').addEventListener('click', async () => {
    const json = JSON.stringify(buildPayload(true));
    const ok = await copyText(json);
    $('sendOut').textContent = (ok ? 'Copied ' : 'Could not copy ') + Math.round(json.length / 1024) + ' KB of data as text.' + (ok ? ' Paste it in chat.' : '');
  });

  async function send(trim) {
    const json = JSON.stringify(buildPayload(trim));
    const name = 'skate-lab-v' + SG.VERSION + '-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + (trim ? '-trim' : '') + '.json';
    const file = new File([json], name, { type: 'application/json' });
    const kb = Math.round(json.length / 1024);
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); $('sendOut').textContent = 'Shared ' + name + ' (' + kb + ' KB).'; return; }
    } catch (e) { if (e && e.name === 'AbortError') { $('sendOut').textContent = 'Share cancelled.'; return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    $('sendOut').textContent = 'Downloaded ' + name + ' (' + kb + ' KB) - check Files / Downloads.';
  }
  $('sendAll').addEventListener('click', () => send(false));
  $('sendTrim').addEventListener('click', () => send(true));
  $('clearBuf').addEventListener('click', () => { App.recorder.clear(); labThrows.length = 0; prevSession = null; if (SG.persist) SG.persist.save(null); $('sendOut').textContent = 'Buffer cleared.'; });

  // ---------- persist buffer across reloads ----------
  function persistNow() {
    if (!SG.persist) return;
    const snap = App.recorder.snapshot(false);
    if (!snap.motion.length && !labThrows.length) return;
    SG.persist.save({ savedAt: new Date().toISOString(), version: SG.VERSION, motionCols: snap.motionCols, motion: compactRows(snap.motion, MOTION_DECIMALS),
      oriCols: snap.oriCols, orientation: compactRows(snap.orientation, ORI_DECIMALS), events: snap.events, throws: labThrows.slice(-40) });
  }
  if (SG.persist) SG.persist.load().then(p => {
    if (p && ((p.motion && p.motion.length) || (p.throws && p.throws.length))) {
      prevSession = p;
      $('sendOut').textContent = 'Restored previous session from ' + new Date(p.savedAt).toLocaleTimeString() + ': ' + (p.motion ? p.motion.length : 0) + ' samples, ' + (p.throws ? p.throws.length : 0) + ' tosses. It is included in Upload / Copy.';
    }
  });
  setInterval(persistNow, 5000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) persistNow(); });
  window.addEventListener('pagehide', persistNow);
  window.SGLab = { openLab, closeLab, labThrows, buildPayload, upload };
})();
