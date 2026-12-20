/* Kickflip Lab: live meters, plain-language per-toss verdict, guided 5-kickflip calibration, data export. */
(function () {
  const SG = window.SG, App = window.SGApp, $ = id => document.getElementById(id), cfg = App.cfg;
  const D = () => cfg.detect;
  let items = [];            // calibration items for the current run
  let calActive = false;
  const session = App.session;
  const labThrows = session.throws;   // v0.5: summaries (no raw samples) of EVERY toss / burst of the session (persisted; exported in full)
  // v0.4: "Trick I'm attempting" - stays selected across throws, persisted in localStorage
  const INTENT_KEY = 'skatephone.intended.v1';
  let intended = null;
  try { intended = localStorage.getItem(INTENT_KEY) || null; } catch (e) { /* ignore */ }
  if (intended && SG.canonicalTrickName) intended = SG.canonicalTrickName(intended);   // v0.8.4: legacy "720 Shove-It" -> "720 Pop Shove-It"
  if (intended && SG.INTENDED_TRICKS.indexOf(intended) < 0) intended = null;
  const f0 = x => (x == null || !isFinite(x) ? '-' : Math.round(x));
  const sgn = x => (x >= 0 ? '+' : '') + Math.round(x);
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  function showLab() { $('lab').hidden = false; document.body.classList.add('inlab'); $('labVer').textContent = 'v' + SG.VERSION; $('labStance').value = cfg.stance; updateStartBtn(); showLearned(); }
  function hideLab() { $('lab').hidden = true; document.body.classList.remove('inlab'); }
  // v0.7.3: open / close go through SG.nav so the browser back gesture and the back button share one history stack
  function openLab() { SG.nav.push('lab'); }
  function closeLab() { if (SG.nav.stack().indexOf('lab') >= 0) SG.nav.closeTop(); else hideLab(); }
  function updateStartBtn() { $('labStart').hidden = App.isRunning(); }

  $('labBtn').addEventListener('click', () => { openLab(); if (!App.isRunning()) App.start(); });
  $('labBack').addEventListener('click', () => SG.nav.toGame());   // "<- Game": always back to the main game, even if the Guide is above
  $('labStart').addEventListener('click', () => { App.start(); });
  document.addEventListener('sg-started', () => { updateStartBtn(); $('labMsg').textContent = 'Motion is live. Toss the phone like a kickflip.'; });
  document.addEventListener('sg-start-failed', () => { $('labMsg').textContent = 'Motion permission was denied. Quit Safari fully, reopen, tap START and choose Allow (or Settings > Safari > Motion & Orientation Access).'; });
  setInterval(() => { const m = document.getElementById('msg'); if (!$('lab').hidden && !App.isRunning() && m && m.textContent) $('labMsg').textContent = m.textContent; }, 600);
  SG.nav.register('lab', { show: showLab, hide: hideLab });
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
      ['Plain per-axis sums', m.naive ? 'α ' + sgn(m.naive.alpha) + '°   β ' + sgn(m.naive.beta) + '°   γ ' + sgn(m.naive.gamma) + '°   (straight ∫rate, no coupling)' : '-'],
      ['Off-axis tumble', m.tumbleDeg == null ? '-' : f0(m.tumbleDeg) + '° of ' + f0(m.pathDeg) + '° total = ' + f0(100 * m.tumbleFrac) + '%' + (r.tumble ? '   → read as 360 Flip (a pure double kickflip is < ' + Math.round(100 * (cfg.tumble ? cfg.tumble.minFrac : 0.33)) + '%)' : '')],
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
      const txt = rec.stray ? 'stray blip - not a throw'
        : mt === 'MISS' ? (bailedSame ? 'MISS (right trick, bailed) — recorded' : 'MISS — recorded')
        : mt === 'MATCH' ? (r.landing === 'sloppy' ? 'MATCH (sloppy landing)' : 'MATCH')
        : 'RECORDED';
      matchHtml = '<div class="match ' + cls + '">' + esc(txt) + '</div>';
      const detTxt = !detected ? 'spin seen, toss not detected' : (r.landing === 'bail' ? 'BAILED' + (r.attempt ? ' (tried ' + r.attempt + ')' : '') : r.name);
      rows.unshift(['Attempting', rec.intended + '   → detected: ' + detTxt]);
    }
    $('verdict').className = 'card verdict ' + (detected ? 'ok' : 'no');
    $('verdict').innerHTML = '<div class="vt">' + esc(title) + '</div><div class="vbig">' + esc(detected ? r.name : 'no toss') + '</div>' + matchHtml +
      rows.map(x => '<div class="vr"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b></div>').join('');
  }

  // ---------- intended trick selector + tally ----------
  function markIntended(reason) {
    const t = +performance.now().toFixed(1);   // same clock as devicemotion event.timeStamp
    const ev = { kind: 'intended', t, tStart: t, tEnd: t, intended, reason, wallClock: new Date().toISOString() };
    App.recorder.event(ev); session.addMark(ev); updateSessionInfo();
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
      const b = by[k] || (by[k] = { n: 0, match: 0, detected: 0, names: {}, stray: 0 });
      if (SG.isStrayBurst(t)) { b.stray++; return; }          // v0.5: a 34 ms hand blip is not a throw attempt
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
      return '<div class="tl' + (k === intended ? ' cur' : '') + '"><span>' + esc(k) + '</span><span>' + esc(score) + ' <small>(' + esc(det) + (b.stray ? ', ' + b.stray + ' stray blip' + (b.stray > 1 ? 's' : '') + ' ignored' : '') + ')</small></span></div>';
    }).join('');
  }
  initIntent();

  const summarize = SG.sessionExport.summarize;
  const matchOf = SG.matchOf;                           // MATCH / MISS / null (config.js, unit-tested)
  function onToss(rec) {
    rec.intended = intended;                       // stamped at detection time
    rec.match = matchOf(rec);
    rec.stray = SG.isStrayBurst(rec) || undefined;
    session.addThrow(summarize(rec), D().postMs);
    App.recorder.event({ id: rec.id, kind: rec.kind, detected: rec.detected, tStart: rec.tStart, tEnd: rec.tEnd, name: rec.result.name,
      intended: rec.intended, match: rec.match });
    verdict(rec); showCal(rec); showTally(); updateSessionInfo(); persistSoon();
    $('labMsg').textContent = rec.detected === 'none' ? 'Spin seen (no free-fall) — recorded #' + labThrows.length + ' in session. ' + rec.reason : 'Toss recorded (#' + labThrows.length + ' in session).';
  }
  App.hooks.throw.push(onToss);
  App.hooks.burst.push(onToss);
  App.hooks.hop.push(h => { $('labMsg').textContent = h.reason === 'hop' ? 'Free-fall seen but only ' + Math.round(h.airMs) + ' ms (min ' + D().minAirMs + ' ms).' : 'Air time over the limit - cancelled.'; });

  // ---------- calibration ----------
  function calLabel() { return intended && intended !== 'Other' ? intended.toUpperCase() : (intended === 'Other' ? 'TOSS' : 'KICKFLIP'); }
  function itemDot(it) {
    if (Math.abs(it.flipDeg || 0) >= 100) return sgn(it.flipDeg) + '°';
    if (Math.abs(it.yawDeg || 0) >= 90) return sgn(it.yawDeg) + '°';
    if (it.airMs != null) return Math.round(it.airMs) + 'ms';
    return '✓';
  }
  function dots() {
    $('calProg').innerHTML = [0, 1, 2, 3, 4].map(i => '<span class="' + (items[i] ? 'on' : '') + '">' + (items[i] ? itemDot(items[i]) : (i + 1)) + '</span>').join('');
  }
  $('calStart').addEventListener('click', () => {
    if (!App.isRunning()) App.start();
    items = []; calActive = true; cfg.stance = $('labStance').value; App.save(); dots();
    const isFlip = SG.intendedFlipDir(intended) !== 0;
    $('calOut').textContent = 'Throw ' + calLabel() + ' #1 of 5 now (stance: ' + cfg.stance + ').' +
      (!isFlip ? ' (Note: all tosses are already recorded automatically for Upload data; this calibrates toss-detection thresholds.)' : '');
  });
  $('labStance').addEventListener('change', e => { cfg.stance = e.target.value; App.save(); });
  $('calUndo').addEventListener('click', () => { items.pop(); dots(); });
  function showCal(rec) {
    if (!calActive) return;
    const m = rec.measure || rec.burst;
    if (!m) return;
    const needsFlip = !intended || SG.intendedFlipDir(intended) !== 0;
    if (needsFlip && Math.abs(m.flipDeg) < 100) { $('calOut').textContent = 'That one only rolled ' + sgn(m.flipDeg) + '° - not counted for flip calibration (still recorded for Upload data). Flick it round its long axis harder and throw again.'; return; }
    if (!needsFlip && rec.detected === 'none' && Math.abs(m.yawDeg || 0) < 90 && Math.abs(m.flipDeg || 0) < 100) { $('calOut').textContent = 'No toss detected on that one (still recorded for Upload data). Toss it higher and try again.'; return; }
    items.push({ flipDeg: m.flipDeg, yawDeg: m.yawDeg, airMs: rec.detected === 'freefall' ? m.airMs : null, airP80G: rec.detected === 'freefall' ? m.airP80G : null, minAG: m.minAG, peakGamma: m.peakGamma, peakRoll: m.peakBeta });
    dots();
    if (items.length < 5) { $('calOut').textContent = 'Got it (' + itemDot(items[items.length - 1]) + '). Throw ' + calLabel() + ' #' + (items.length + 1) + ' of 5.'; return; }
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
      '  flip counts from ' + (L.flipMin != null ? Math.round(L.flipMin * 360) + '°' : Math.round(cfg.quant.flipMin * 360) + '° (unchanged)') + ' of roll, rotation burst starts at ' + (L.burstEnterDps != null ? L.burstEnterDps : D().burstEnterDps + ' (unchanged)') + ' °/s' + (L.notes && L.notes.length ? '\n  ! ' + L.notes.join('\n  ! ') : '')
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
  const rn = (x, n) => { if (x == null || !isFinite(x)) return null; const k = Math.pow(10, n); return Math.round(x * k) / k; };
  // v0.5: payload = ALL throw summaries + raw rows of every throw/burst window (session store) [+ the 60 s rolling buffer when not trimmed]
  function buildPayload(trim) {
    session.flush(App.recorder);                           // close capture windows that are still waiting for their last samples
    const snap = App.recorder.snapshot(false);
    const meta = { version: SG.VERSION, userAgent: navigator.userAgent, measuredMotionHz: +App.evHz().toFixed(1),
      eventCounts: { motion: App.recorder.nm, orientation: App.recorder.no }, trimmed: !!trim,
      learned: App.getLearned(), config: { stance: cfg.stance, flipSign: cfg.flipSign, yawBacksideSign: cfg.yawBacksideSign, rateAxes: cfg.rateAxes, detect: cfg.detect, quant: cfg.quant },
      calibrationItems: items, intendedNow: intended, tally: tallyRows(), motionCols: snap.motionCols, oriCols: snap.oriCols };
    return SG.sessionExport.buildExport(session, meta, trim ? null : { m: App.recorder.m.slice(), o: App.recorder.o.slice() });
  }
  async function postOne(json) {
    let lastErr = '';
    for (const u of UPLOADERS) {
      try {
        const r = await fetch(u.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: json });
        if (!r.ok) { lastErr = u.name + ' HTTP ' + r.status; continue; }
        const link = await u.parse(r);
        if (!link) { lastErr = u.name + ': no key in response'; continue; }
        return { link, name: u.name };
      } catch (e) { lastErr = u.name + ': ' + e.message; }
    }
    return { err: lastErr };
  }
  async function upload() {
    const p = buildPayload(true);
    const parts = SG.sessionExport.splitExport(p);        // one paste normally; several (+ an index paste) only above ~3 MB
    const jsons = parts.map(x => JSON.stringify(x));
    const kb = Math.round(jsons.reduce((n, j) => n + j.length, 0) / 1024);
    $('sendOut').textContent = 'Uploading ' + kb + ' KB (' + p.throws.length + ' throws, ' + p.motion.length + ' raw samples' + (parts.length > 1 ? ', ' + parts.length + ' parts' : '') + ') ...';
    const links = []; let used = '';
    for (let i = 0; i < jsons.length; i++) {
      const r = await postOne(jsons[i]);
      if (r.err) { $('sendOut').textContent = 'Upload failed on part ' + (i + 1) + '/' + jsons.length + ' (' + r.err + '). ' + (links.length ? 'These parts DID upload: ' + links.join(' ') + ' ' : '') + 'Use "Copy data as text" instead.'; return null; }
      links.push(r.link); used = r.name;
    }
    let lines = links;
    if (links.length > 1) {
      const index = { app: 'skatephone-toss', kind: 'upload-index', version: SG.VERSION, exportedAt: p.exportedAt, parts: links.map((u, i) => ({ k: i + 1, url: u, throws: parts[i].throws.length, motionRows: parts[i].motion.length })), tally: p.tally };
      const r = await postOne(JSON.stringify(index));
      lines = r.link ? [r.link + '   (index of ' + links.length + ' parts)'].concat(links.map((u, i) => u + '   (part ' + (i + 1) + ')')) : links.map((u, i) => u + '   (part ' + (i + 1) + ')');
    }
    $('uploadResult').hidden = false; $('uploadUrl').value = lines.join('\n'); $('uploadUrl').rows = Math.min(8, lines.length + 1);
    $('uploadResult').querySelector('.uh').textContent = links.length > 1 ? 'Uploaded in ' + links.length + ' parts! Copy ALL of this and paste it in chat:' : 'Uploaded! Copy this and paste it in chat:';
    $('sendOut').textContent = 'Uploaded ' + kb + ' KB to ' + used + ': ' + p.throws.length + ' throws, ' + p.session.throwsWithFullRaw + ' with full raw samples (' + p.motion.length + ' rows).';
    return links[0];
  }
  async function copyText(text, okMsg) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const ta = document.createElement('textarea'); ta.setAttribute('data-sg-copy', ''); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } ta.remove(); return ok;
    }
  }
  $('uploadBtn').addEventListener('click', upload);
  $('copyUrl').addEventListener('click', async () => {
    const inp = $('uploadUrl'); inp.focus(); inp.select(); inp.setSelectionRange(0, inp.value.length);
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
  // ---------- v0.5: whole-session store: persist in IndexedDB, show count / size, clear ----------
  let persistTimer = null, saving = false;
  function persistNow(forceFlush) {
    if (!SG.persist || saving) return;
    if (forceFlush) session.flush(App.recorder);
    if (!session.dirty) return;
    session.dirty = false; saving = true;
    SG.persist.saveSession(session.toJSON()).then(ok => { saving = false; if (!ok) session.dirty = true; });
  }
  function persistSoon() { if (persistTimer) return; persistTimer = setTimeout(() => { persistTimer = null; persistNow(false); }, 1500); }
  function kbText(b) { return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  function updateSessionInfo() {
    const st = session.stats(), el = $('sessInfo'); if (!el) return;
    const strays = labThrows.filter(t => SG.isStrayBurst(t)).length;
    el.textContent = 'Session: ' + st.throws + ' throw' + (st.throws === 1 ? '' : 's') + (strays ? ' (' + strays + ' stray)' : '') + ' · raw for ' + st.withRaw + (st.pending ? ' (+' + st.pending + ' recording)' : '') +
      ' · ' + st.motionRows.toLocaleString() + ' samples · ~' + kbText(st.bytes) + ' (upload ' + (st.bytes > SG.CAPTURE.maxPartChars ? 'splits into ' + Math.ceil(st.bytes / (SG.CAPTURE.maxPartChars * 0.9)) + ' links' : 'is 1 link') + ')' +
      (st.full ? ' · FULL: older windows no longer captured - upload and clear' : '');
  }
  $('sessClear').addEventListener('click', () => {
    const st = session.stats();
    if (st.throws && !confirm('Clear the session? This deletes ' + st.throws + ' throws and ~' + kbText(st.bytes) + ' of raw data from this phone. Upload first if you want to keep it.')) return;
    session.clear(); App.recorder.clear(); items = []; dots();
    if (SG.persist) SG.persist.saveSession(null); session.dirty = false;
    $('verdict').className = 'card verdict'; $('verdict').innerHTML = '<div class="vt">No toss yet</div>';
    showTally(); updateSessionInfo(); markIntended('session cleared');
    $('sendOut').textContent = 'Session cleared. Throws and raw data start from zero.';
  });
  if (SG.persist) {
    SG.persist.dropLegacy();                                    // v0.3/v0.4 rolling-buffer snapshot is superseded
    SG.persist.loadSession().then(prev => {
      if (prev && session.restore(prev)) {
        showTally(); updateSessionInfo();
        $('sendOut').textContent = 'Restored ' + labThrows.length + ' throws and their raw data from earlier on this phone (Clear session wipes it).';
      }
    });
  }
  setInterval(() => { persistNow(false); updateSessionInfo(); }, 5000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) persistNow(true); });
  window.addEventListener('pagehide', () => persistNow(true));
  updateSessionInfo();
  window.SGLab = { openLab, closeLab, labThrows, buildPayload, upload, session };
})();
