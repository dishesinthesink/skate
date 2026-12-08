/* Kickflip Lab: live meters, plain-language per-toss verdict, guided 5-kickflip calibration, data export. */
(function () {
  const SG = window.SG, App = window.SGApp, $ = id => document.getElementById(id), cfg = App.cfg;
  const D = () => cfg.detect;
  let items = [];            // calibration items for the current run
  let calActive = false;
  const labThrows = [];      // summaries (no raw samples) of every toss / burst seen this session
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
      ['Peak rotation rate', 'γ roll ' + f0(m.peakGamma) + '   α spin ' + f0(m.peakAlpha) + '   β pitch ' + f0(m.peakBeta) + ' °/s'],
      ['Gyro saturated', m.clipped ? 'YES (' + m.clipped + ' samples ≥ ' + D().clipDps + ' °/s) - flip is UNDER-counted' : 'no'],
      ['Landed screen-up', r.landing === 'bail' ? 'NO (' + r.sub + (m.tiltDeg != null ? ', tilt ' + f0(m.tiltDeg) + '°' : '') + ')' : 'YES' + (m.tiltDeg != null ? ' (tilt ' + f0(m.tiltDeg) + '°)' : ' (not measured)')],
      ['Game would call it', r.name + (r.sub ? ' — ' + r.sub : '') + (detected ? '' : '   (but not counted: no toss)')]
    ];
    if (rec.reason) rows.push(['Why', rec.reason]);
    if (r.note) rows.push(['Note', r.note]);
    $('verdict').className = 'card verdict ' + (detected ? 'ok' : 'no');
    $('verdict').innerHTML = '<div class="vt">' + esc(title) + '</div><div class="vbig">' + esc(detected ? r.name : 'no toss') + '</div>' +
      rows.map(x => '<div class="vr"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b></div>').join('');
  }

  function summarize(rec) {
    const c = JSON.parse(JSON.stringify(rec)); delete c.samples; delete c.samplesCols;
    return c;
  }
  function onToss(rec) {
    labThrows.push(summarize(rec));
    App.recorder.event({ id: rec.id, kind: rec.kind, detected: rec.detected, tStart: rec.tStart, tEnd: rec.tEnd, name: rec.result.name });
    verdict(rec); showCal(rec);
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
    $('calOut').textContent = 'Throw KICKFLIP #1 of 5 now (stance: ' + cfg.stance + '). Any consistent kickflip-style roll counts.';
  });
  $('labStance').addEventListener('change', e => { cfg.stance = e.target.value; App.save(); });
  $('calUndo').addEventListener('click', () => { items.pop(); dots(); });
  function showCal(rec) {
    if (!calActive) return;
    const m = rec.measure;
    if (Math.abs(m.flipDeg) < 100) { $('calOut').textContent = 'That one only rolled ' + sgn(m.flipDeg) + '° - not counted. Flick it round its long axis harder and throw again.'; return; }
    items.push({ flipDeg: m.flipDeg, airMs: rec.detected === 'freefall' ? m.airMs : null, airP80G: rec.detected === 'freefall' ? m.airP80G : null, minAG: m.minAG, peakGamma: m.peakGamma });
    dots();
    if (items.length < 5) { $('calOut').textContent = 'Got it (' + sgn(m.flipDeg) + '°). Throw KICKFLIP #' + (items.length + 1) + ' of 5.'; return; }
    calActive = false;
    const L = SG.learnFromThrows(items, cfg.stance);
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
      '  flip counts from ' + Math.round(L.flipMin * 360) + '° of roll, rotation burst starts at ' + L.burstEnterDps + ' °/s' + (L.notes && L.notes.length ? '\n  ! ' + L.notes.join('\n  ! ') : '');
  }
  $('calReset').addEventListener('click', () => { App.resetCfg(); items = []; calActive = false; dots(); $('labStance').value = cfg.stance; showLearned(); });
  dots();

  // ---------- send data ----------
  async function send(trim) {
    const snap = App.recorder.snapshot(trim, 1000);
    const payload = Object.assign({ app: 'skatephone-toss', kind: 'kickflip-lab', version: SG.VERSION, exportedAt: new Date().toISOString(), userAgent: navigator.userAgent,
      platform: navigator.platform, measuredMotionHz: +App.evHz().toFixed(1), eventCounts: { motion: App.recorder.nm, orientation: App.recorder.no },
      trimmed: !!trim, learned: App.getLearned(), config: { stance: cfg.stance, flipSign: cfg.flipSign, yawBacksideSign: cfg.yawBacksideSign, detect: cfg.detect, quant: cfg.quant },
      throws: labThrows.slice(-40), calibrationItems: items }, snap);
    const json = JSON.stringify(payload);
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
  $('clearBuf').addEventListener('click', () => { App.recorder.clear(); labThrows.length = 0; $('sendOut').textContent = 'Buffer cleared.'; });
  window.SGLab = { openLab, closeLab, labThrows };
})();
