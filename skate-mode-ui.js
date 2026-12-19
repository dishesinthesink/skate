/* v0.8.0 S.K.A.T.E. mode UI (Phase 1: local pass-and-play on one phone).
 * Screen + timers + wiring to the detection engine. The rules live in src/skate-mode.js (pure, serialisable state).
 * Flow: lobby -> ready -> 3, 2, 1 countdown -> GO + 30 s recording window (landed tosses become tappable banners) ->
 *       tap a banner + SUBMIT -> result (pass the phone) -> ... -> victory.
 * While the S.K.A.T.E. overlay is open, app.js hands detected tosses / hops here (SGApp.setThrowSink) instead of scoring them
 * in free skate. */
(function () {
  'use strict';
  const SG = window.SG, M = SG.skateMode, App = window.SGApp, $ = id => document.getElementById(id);
  if (!M || !$('skateMode')) return;

  const TIMING = { countMs: 1000, windowMs: 30000, goFlashMs: 900, tickMs: 100 };
  const KEY = 'skatephone.skate.v1';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const up = s => String(s || '').toUpperCase();

  let S = M.create();
  let open = false;
  let cdTimer = 0, cdN = 3, winStart = 0, winTimer = 0, goTimer = 0, toastTimer = 0;
  let resumePhase = null;          // overlay closed mid-countdown / mid-window: come back to 'ready'
  let starting = false;
  let editingNames = false;         // v0.8.1: lobby name <input>s are mounted ONLY while editing
  const releaseText = why => { try { if (SG.shakeUndo) SG.shakeUndo.release(why); } catch (e) { /* ignore */ } };
  // v0.8.1: blur + clear the lobby name inputs before they are removed from the DOM (lets WebKit drop their undo context)
  function unmountNameInputs() {
    ['skName0', 'skName1'].forEach(id => { const el = $(id); if (!el) return; if (SG.shakeUndo) SG.shakeUndo.releaseField(el); });
    releaseText('skate-unmount');
  }

  // ---------- persistence (a match survives closing the overlay / an accidental reload) ----------
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ state: S, resume: resumePhase })); } catch (e) { /* ignore */ } }
  function load() {
    try {
      const o = JSON.parse(localStorage.getItem(KEY));
      if (!o || !o.state) return;
      const s = M.fromJSON(o.state);
      if (s.phase === 'countdown' || s.phase === 'recording' || s.phase === 'review') { s.phase = 'ready'; s.attempts = []; s.selected = null; }
      S = s;
    } catch (e) { /* ignore */ }
  }

  // ---------- deliberate-tap guard (banners / submit / entry button) ----------
  const TAP = { maxPressMs: 600, maxMovePx: 12 };
  function deliberate(el, fn) {
    let press = null, suppress = false;
    const now = () => performance.now();
    el.addEventListener('pointerdown', e => { suppress = false; press = { x: e.clientX, y: e.clientY, t: now(), id: e.pointerId, moved: 0 }; });
    el.addEventListener('pointermove', e => { if (press && e.pointerId === press.id) press.moved = Math.max(press.moved, Math.hypot(e.clientX - press.x, e.clientY - press.y)); });
    el.addEventListener('pointercancel', () => { press = null; suppress = true; });
    el.addEventListener('click', e => {
      const p = press; press = null;
      const ok = !suppress && (!p || (now() - p.t <= TAP.maxPressMs && p.moved <= TAP.maxMovePx));
      suppress = false;
      if (!ok) { e.preventDefault(); e.stopPropagation(); return; }
      fn(e);
    });
  }
  const phoneInAir = () => !!(App && App.engine && (App.engine.state === 'air' || App.engine.state === 'post'));

  // ---------- overlay open / close (through SG.nav: Back button + iOS swipe-back) ----------
  function showOverlay() {
    open = true;
    $('skateMode').hidden = false;
    document.body.classList.add('inskate');
    if (App && App.setThrowSink) App.setThrowSink(sink);
    if (resumePhase) resumePhase = null;
    if (S.phase === 'countdown') S.phase = 'ready';
    editingNames = false;
    render();
  }
  function hideOverlay() {
    open = false;
    stopTimers();
    if (S.phase === 'countdown' || S.phase === 'recording' || S.phase === 'review') { resumePhase = S.phase; S.phase = 'ready'; S.attempts = []; S.selected = null; }
    save();
    unmountNameInputs();
    editingNames = false;
    $('skBody').querySelectorAll('input, textarea').forEach(el => el.remove());   // v0.8.1: no text field stays mounted in the closed overlay
    $('skateMode').hidden = true;
    document.body.classList.remove('inskate');
    if (App && App.setThrowSink) App.setThrowSink(null);
  }
  function openMode() { if (SG.nav.stack().indexOf('skate') < 0) SG.nav.push('skate'); }
  function closeMode() { if (SG.nav.stack().indexOf('skate') >= 0) SG.nav.closeTop(); else hideOverlay(); }
  SG.nav.register('skate', { show: showOverlay, hide: hideOverlay });

  // entry button: same deliberate-tap + 1.5 s post-toss guard as the GUIDE tag / board toggle
  (function guardEntry() {
    const btn = $('skateBtn'); if (!btn) return;
    let press = null, suppressClick = false;
    const now = () => performance.now();
    const guarded = () => !!(SG.guideTapGuard && SG.guideTapGuard.isGuarded && SG.guideTapGuard.isGuarded());
    btn.addEventListener('pointerdown', e => { suppressClick = false; press = { x: e.clientX, y: e.clientY, t: now(), id: e.pointerId, moved: 0 }; });
    btn.addEventListener('pointermove', e => { if (press && e.pointerId === press.id) press.moved = Math.max(press.moved, Math.hypot(e.clientX - press.x, e.clientY - press.y)); });
    btn.addEventListener('pointercancel', () => { press = null; suppressClick = true; });
    btn.addEventListener('click', e => {
      const p = press; press = null;
      const ok = !suppressClick && (!p || (now() - p.t <= TAP.maxPressMs && p.moved <= TAP.maxMovePx));
      suppressClick = false;
      if (!ok || guarded()) { e.preventDefault(); e.stopPropagation(); return; }
      openMode();
    });
  })();

  // ---------- engine sink ----------
  const sink = {
    onThrow(rec) {
      if (!open || S.phase !== 'recording') return;
      const r = rec.result || {};
      S = M.addAttempt(S, { name: r.name, landing: r.landing, airMs: rec.measure ? rec.measure.airMs : null, attempt: r.attempt });
      save();
      render();
      if (r.landing === 'bail') toast('Bailed' + (r.attempt && r.attempt !== 'BAILED' ? ' (' + r.attempt + ')' : '') + ' — keep tossing');

    },
    onHop(h) { if (open && S.phase === 'recording') toast(h && h.reason === 'timeout' ? 'Air time too long — keep tossing' : 'Tiny hop ignored — toss it higher'); },
    onBurst() { /* spin without a toss: nothing to record */ }
  };

  function toast(text) {
    const t = $('skToast'); if (!t) return;
    t.textContent = text; t.hidden = false; t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 1800);
  }

  // ---------- timers ----------
  function stopTimers() { clearTimeout(cdTimer); clearInterval(winTimer); clearTimeout(goTimer); cdTimer = winTimer = goTimer = 0; $('skGo').hidden = true; }

  async function ensureMotion() {
    if (!App) return true;
    if (App.isRunning()) return true;
    try { await App.start(); } catch (e) { /* ignore */ }
    return App.isRunning();
  }

  async function getReady() {
    if (starting || S.phase !== 'ready') return;
    starting = true;
    readNames();
    releaseText('skate-countdown');
    const ok = await ensureMotion();
    starting = false;
    if (!ok) { $('skNote').textContent = 'Motion access is needed to detect tricks. Allow Motion & Orientation, then tap GET READY again.'; $('skNote').hidden = false; return; }
    S = M.beginCountdown(S);
    cdN = 3; render();
    const step = () => {
      cdN--;
      if (cdN <= 0) { goNow(); return; }
      render();
      cdTimer = setTimeout(step, TIMING.countMs);
    };
    cdTimer = setTimeout(step, TIMING.countMs);
  }
  function cancelCountdown() { clearTimeout(cdTimer); cdTimer = 0; S = M.cancelCountdown(S); save(); render(); }

  function goNow() {
    S = M.go(S); save();
    winStart = performance.now();
    render();
    const go = $('skGo'); go.hidden = false; go.classList.remove('pop'); void go.offsetWidth; go.classList.add('pop');
    goTimer = setTimeout(() => { go.hidden = true; }, TIMING.goFlashMs);
    winTimer = setInterval(tickWindow, TIMING.tickMs);
    tickWindow();
  }
  function remaining() { return Math.max(0, TIMING.windowMs - (performance.now() - winStart)); }
  function tickWindow() {
    if (S.phase !== 'recording') { clearInterval(winTimer); winTimer = 0; return; }
    const rem = remaining();
    paintTimer(rem);
    if (rem <= 0) {
      clearInterval(winTimer); winTimer = 0;
      S = M.timeUp(S); save(); render();
    }
  }
  function paintTimer(rem) {
    const n = $('skTime'), bar = $('skBar');
    if (n) n.textContent = (rem / 1000).toFixed(1);
    if (bar) bar.style.width = (rem / TIMING.windowMs * 100).toFixed(1) + '%';
    const box = $('skTimer'); if (box) box.classList.toggle('low', rem <= 5000);
  }

  // ---------- actions ----------
  function readNames() {
    if (S.phase !== 'lobby') return;
    const a = $('skName0'), b = $('skName1');
    if (a && b) S = M.setNames(S, a.value, b.value);
  }
  function act(name, arg) {
    switch (name) {
      case 'editnames': editingNames = true; break;
      case 'donenames': readNames(); unmountNameInputs(); editingNames = false; break;
      case 'start': readNames(); unmountNameInputs(); editingNames = false; releaseText('skate-start'); S = M.start(S); break;
      case 'ready': getReady(); return;
      case 'cancel': cancelCountdown(); return;
      case 'submit': if (phoneInAir()) return; S = M.submit(S); stopTimers(); break;
      case 'none': S = M.noTrick(S, S.phase === 'review'); stopTimers(); break;
      case 'retry': S = M.retrySet(S); break;
      case 'next': S = M.nextTurn(S); break;
      case 'new': stopTimers(); unmountNameInputs(); editingNames = false; S = M.reset(S); break;
      case 'close': closeMode(); return;
      default: return;
    }
    save(); render();
  }
  function pickBanner(id) {
    if (!M.canSelect(S) || phoneInAir()) return;
    S = M.select(S, id); save(); render();
  }

  // ---------- rendering ----------
  function pips(i) {
    const n = S.players[i].letters;
    return '<span class="skpips" aria-label="' + esc(S.players[i].name) + ' has ' + (n ? M.LETTERS.slice(0, n).join(' ') : 'no letters') + '">' +
      M.LETTERS.map((L, k) => '<b class="' + (k < n ? 'on' : '') + '">' + L + '</b>').join('<i>·</i>') + '</span>';
  }
  function scoreboard() {
    const live = S.phase !== 'lobby' && S.phase !== 'over';
    return '<div class="skboard">' + [0, 1].map(i =>
      '<div class="skpl p' + i + (live && S.turn === i ? ' turn' : '') + (S.winner != null && S.winner !== i ? ' out' : '') + '">' +
      '<div class="skpn"><span class="sknm">' + esc(S.players[i].name) + '</span>' + (S.started && S.setter === i && S.phase !== 'over' ? '<span class="skrole">SETTER</span>' : '') + '</div>' +
      pips(i) + (live && S.turn === i ? '<div class="skturnlbl">' + (S.role === 'set' ? 'SETTING' : 'MATCHING') + '</div>' : '<div class="skturnlbl">&nbsp;</div>') +
      '</div>').join('<div class="skvs">VS</div>') + '</div>';
  }
  const inches = airMs => airMs == null ? null : 9.80665 * Math.pow(airMs / 1000, 2) / 8 * 39.3701;   // toss height from air time, imperial

  function banners() {
    const list = M.landed(S).slice().reverse();
    if (!list.length) return '<div class="skempty">' + (S.phase === 'recording' ? 'Landed tricks show up here — toss it!' : 'No landed tricks') + '</div>';
    return '<ul class="skbanners" id="skBanners">' + list.map((a, k) => {
      const h = inches(a.airMs);
      const stats = ['attempt #' + a.n, a.airMs != null ? (a.airMs / 1000).toFixed(2) + ' s air' : '', h != null ? '~' + Math.round(h) + ' in high' : '', a.landing === 'sloppy' ? 'sketchy' : ''].filter(Boolean).join(' · ');
      const sel = S.selected === a.id;
      return '<li><button type="button" class="skbanner' + (sel ? ' sel' : '') + (a.match ? ' match' : '') + (k % 2 ? ' alt' : '') + '" data-id="' + a.id + '" aria-pressed="' + sel + '">' +
        '<span class="skbn">' + esc(up(a.name)) + '</span><span class="skbs">' + esc(stats) + '</span>' +
        (a.match ? '<span class="skmatch">MATCH!</span>' : '') + (sel ? '<span class="sksel">SELECTED</span>' : '') + '</button></li>';
    }).join('') + '</ul>';
  }
  const btn = (name, label, cls) => '<button type="button" class="skbtn ' + (cls || '') + '" data-act="' + name + '">' + label + '</button>';

  function body() {
    const me = S.players[S.turn].name, them = S.players[M.other(S.turn)].name;
    switch (S.phase) {
      case 'lobby':
        return '<div class="skcard sklobby"><div class="skh">PASS &amp; PLAY · ONE PHONE</div>' +
          '<p class="skp">Take turns: set a trick, the other player tries to match it. Miss a match and you get a letter. Spell <b>S.K.A.T.E.</b> and you lose.</p>' +
          (editingNames
            ? '<label class="sklbl" for="skName0">Player 1 (sets first)</label><input id="skName0" class="skinput" maxlength="16" value="' + esc(S.players[0].name) + '" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="next">' +
              '<label class="sklbl" for="skName1">Player 2</label><input id="skName1" class="skinput" maxlength="16" value="' + esc(S.players[1].name) + '" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="done">' +
              btn('donenames', 'DONE', 'ghost')
            : '<div class="sknames">' + [0, 1].map(i => '<div class="sknamechip"><small>PLAYER ' + (i + 1) + (i === 0 ? ' · SETS FIRST' : '') + '</small><b>' + esc(S.players[i].name) + '</b></div>').join('<span class="skvs">VS</span>') + '</div>' +
              btn('editnames', 'EDIT NAMES', 'ghost')) +
          btn('start', 'START MATCH', 'primary big') + '</div>';
      case 'ready': {
        const match = S.role === 'match';
        return '<div class="skcard skready' + (match ? ' ismatch' : '') + '">' +
          (match ? '<div class="skwho">' + esc(up(me)) + '</div><div class="sktarget"><small>MATCH THIS TRICK</small><b>MATCH: ' + esc(up(S.challenge)) + '</b></div>'
            : '<div class="skwho skwhoset">' + esc(up(me)) + ' — SET A TRICK</div>') +
          '<p class="skp">' + (match ? 'Land the same trick within 30 seconds, then tap its banner to submit.' : 'Land any trick within 30 seconds, then tap its banner to challenge ' + esc(them) + '.') + '</p>' +
          '<p id="skNote" class="sknote" hidden></p>' +
          btn('ready', 'GET READY (3-2-1)', 'primary big') + '</div>';
      }
      case 'countdown':
        return '<div class="skcountwrap"><div class="skcountrole">' + (S.role === 'match' ? 'MATCH: ' + esc(up(S.challenge)) : esc(up(me)) + ' — SET A TRICK') + '</div>' +
          '<div id="skCount" class="skcount" aria-live="assertive">' + cdN + '</div>' +
          '<div class="skcountprompt">Hold phone flat, screen up — get ready</div>' +
          btn('cancel', 'CANCEL', 'ghost') + '</div>';
      case 'recording':
      case 'review': {
        const review = S.phase === 'review';
        const sel = S.selected != null ? S.attempts.find(a => a.id === S.selected) : null;
        const match = S.role === 'match';
        let top = '<div class="skrecrole">' + (match ? '<b class="skt">MATCH: ' + esc(up(S.challenge)) + '</b>' : '<b>' + esc(up(me)) + ' — SET A TRICK</b>') + '</div>';
        if (!review) top += '<div id="skTimer" class="sktimer"><span class="sktl">TIME LEFT</span><span class="sktv"><span id="skTime">30.0</span><small>s</small></span><div class="skbar"><i id="skBar"></i></div></div>';
        else top += '<div class="sktimesup">Time\'s up — tap a landed trick to submit</div>';
        let bottom = '';
        if (sel) bottom += btn('submit', 'SUBMIT ' + esc(up(sel.name)) + (match && !sel.match ? ' (NOT A MATCH → LETTER)' : ''), sel.match || !match ? 'primary big' : 'warn big');
        else bottom += '<div class="skhint">' + (review ? 'Tap the trick you landed, then SUBMIT.' : 'After you land a trick, tap its banner to select it.') + '</div>';
        if (review) bottom += btn('none', match ? 'NO MATCH — TAKE A LETTER' : 'NO TRICK — PASS SET TO ' + esc(up(them)), 'ghost');
        return top + '<div id="skToast" class="sktoast" hidden></div><div class="sklistlbl">LANDED TRICKS <small>newest first</small></div>' + banners() + '<div class="skactions">' + bottom + '</div>';
      }
      case 'result': {
        const r = S.result || {};
        const nxt = S.players[r.next] ? S.players[r.next].name : '';
        let title = '', detail = '', cls = '';
        if (r.type === 'set') { title = 'CHALLENGE SET!'; detail = esc(S.players[r.by].name) + ' set <b>' + esc(up(r.trick)) + '</b>. ' + esc(nxt) + ' must match it.'; cls = 'set'; }
        else if (r.type === 'matched') { title = 'CLEAN MATCH!'; detail = esc(S.players[r.by].name) + ' matched <b>' + esc(up(r.trick)) + '</b> — no letter. ' + esc(nxt) + ' sets next.'; cls = 'ok'; }
        else if (r.type === 'failedSet') { title = 'TIME\'S UP — NO TRICK LANDED'; detail = 'No letter. The set passes to ' + esc(nxt) + '.'; cls = 'bad'; }
        else if (r.type === 'letter') {
          title = r.reason === 'none' ? (r.timedOut === false ? 'NO MATCH' : 'TIME\'S UP — COULDN\'T MATCH ' + esc(up(r.trick))) : 'NO MATCH';
          if (r.reason === 'wrong') title = esc(up(r.submitted)) + ' ≠ ' + esc(up(r.trick));
          detail = esc(S.players[r.by].name) + ' gets the letter <b class="skletter">' + r.letter + '</b> (' + esc(M.lettersOf(S, r.by).split('').join('.')) + '). ' + esc(nxt) + ' sets again.';
          cls = 'bad';
        }
        let extra = '';
        if (r.type === 'failedSet') extra = btn('retry', 'TRY AGAIN', 'ghost') ;
        return '<div class="skcard skresult ' + cls + '"><div class="skrtitle">' + title + '</div><p class="skp">' + detail + '</p>' +
          (r.type === 'failedSet' ? btn('next', 'PASS SET TO ' + esc(up(nxt)), 'primary big') : btn('next', 'PASS PHONE TO ' + esc(up(nxt)) + ' →', 'primary big')) + extra + '</div>';
      }
      case 'over': {
        const w = S.winner, l = M.other(w);
        const rows = S.log.map(x => {
          const who = esc(S.players[x.by].name);
          if (x.type === 'set') return who + ' set ' + esc(up(x.trick));
          if (x.type === 'matched') return who + ' matched ' + esc(up(x.trick));
          if (x.type === 'failedSet') return who + ' missed the set';
          return who + ' got ' + x.letter + (x.reason === 'wrong' ? ' (' + esc(up(x.submitted)) + ' ≠ ' + esc(up(x.trick)) + ')' : ' (no match for ' + esc(up(x.trick)) + ')');
        });
        return '<div class="skcard skvictory"><div class="skvtrophy">★</div><div class="skrtitle">' + esc(up(S.players[w].name)) + ' WINS!</div>' +
          '<p class="skp">' + esc(S.players[l].name) + ' spelled <b>S.K.A.T.E.</b></p>' +
          '<div class="sksum">' + [0, 1].map(i => '<div>' + esc(S.players[i].name) + ': <b>' + (M.lettersOf(S, i) || '—') + '</b></div>').join('') + '</div>' +
          '<ol class="sklog">' + rows.map(x => '<li>' + x + '</li>').join('') + '</ol>' +
          btn('new', 'PLAY AGAIN', 'primary big') + btn('close', 'BACK TO GAME', 'ghost') + '</div>';
      }
    }
    return '';
  }

  function render() {
    if (!open) return;
    const root = $('skateMode');
    root.dataset.phase = S.phase;
    $('skBoard').innerHTML = scoreboard();
    const bodyEl = $('skBody');
    if (!(S.phase === 'lobby' && editingNames)) unmountNameInputs();    // v0.8.1: name inputs never survive outside the lobby edit view
    const keepScroll = bodyEl.scrollTop;
    bodyEl.innerHTML = body();
    bodyEl.scrollTop = keepScroll;
    bodyEl.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => act(b.dataset.act)));
    bodyEl.querySelectorAll('.skbanner').forEach(b => deliberate(b, () => pickBanner(+b.dataset.id)));
    ['skName0', 'skName1'].forEach((id, i) => {
      const el = $(id); if (!el) return;
      el.addEventListener('input', () => { readNames(); save(); $('skBoard').innerHTML = scoreboard(); });
      el.addEventListener('change', () => { readNames(); save(); $('skBoard').innerHTML = scoreboard(); });
      el.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (i === 0 && $('skName1')) { $('skName1').focus(); return; }
        act('donenames');
      });
    });
    if (S.phase === 'recording') paintTimer(remaining());
    $('skNew').hidden = S.phase === 'lobby';
  }

  $('skBack').addEventListener('click', () => closeMode());
  $('skNew').addEventListener('click', () => { if (S.phase === 'lobby' || window.confirm('Start a new S.K.A.T.E. match? The current match will be cleared.')) act('new'); });

  load();
  window.SGSkateUI = { open: openMode, close: closeMode, isOpen: () => open, state: () => M.fromJSON(M.toJSON(S)), setState: s => { S = M.fromJSON(s); save(); render(); },
    timing: TIMING, remaining, phase: () => S.phase, act, pickBanner };
})();
