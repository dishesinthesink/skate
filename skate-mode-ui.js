/* v0.8.0 S.K.A.T.E. mode UI (Phase 1: local pass-and-play on one phone).
 * Screen + timers + wiring to the detection engine. The rules live in src/skate-mode.js (pure, serialisable state).
 * Flow: lobby -> ready -> 3, 2, 1 countdown -> GO + 30 s recording window (landed tosses become tappable banners) ->
 *       tap a banner + SUBMIT -> result (pass the phone) -> ... -> victory.
 * While the S.K.A.T.E. overlay is open, app.js hands detected tosses / hops here (SGApp.setThrowSink) instead of scoring them
 * in free skate. */
(function () {
  'use strict';
  const SG = window.SG, M = SG.skateMode, LK = SG.skateLink, MS = SG.skateStore, App = window.SGApp, $ = id => document.getElementById(id);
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
  // v0.9.0 shareable turn links
  let lobbyPlay = 'local';          // lobby choice (default keeps v0.8.4 pass & play): 'link' (SEND LINK · 2 PHONES) | 'local' (PASS & PLAY · 1 PHONE)
  let notice = null;                // incoming link recap banner { text, cls }
  let incoming = false;             // this ready screen was opened from a link (shows the "sent from" framing)
  let prompt = null;                // confirmation for a link that would replace a match in progress / is stale / is broken
  let copyMsg = '';
  let copyTimer = 0;
  const releaseText = why => { try { if (SG.shakeUndo) SG.shakeUndo.release(why); } catch (e) { /* ignore */ } };
  // v0.8.1: blur + clear the lobby name inputs before they are removed from the DOM (lets WebKit drop their undo context)
  function unmountNameInputs() {
    ['skName0', 'skName1'].forEach(id => { const el = $(id); if (!el) return; if (SG.shakeUndo) SG.shakeUndo.releaseField(el); });
    releaseText('skate-unmount');
  }

  // ---------- persistence ----------
  // v0.9.1: multi-game store (src/skate-store.js): every started match is kept under its own id, so several S.K.A.T.E. games
  // can be in progress at once. The open match / lobby draft is mirrored to the legacy v0.8/v0.9 key as well.
  let store = MS ? MS.load(localStorage).store : null;
  let view = 'match';               // 'match' (the open match or lobby) | 'games' (the GAMES list)
  let curId = null;                 // store id of the match currently loaded in S (null while in a lobby draft)
  let removeAsk = null;             // id of the games-list card showing the inline REMOVE? YES / NO confirm
  const midTurn = s => s.phase === 'countdown' || s.phase === 'recording' || s.phase === 'review';
  function settle(s) { if (midTurn(s)) { s.phase = 'ready'; s.attempts = []; s.selected = null; s.selectedIds = []; } return s; }
  function snapshot() { return { state: M.fromJSON(M.toJSON(S)), resume: resumePhase, lobbyPlay, notice, incoming }; }
  function persistStore() {
    if (!MS || !store) return;
    try {
      if (view !== 'games') {
        if (MS.isStarted(S)) { curId = MS.put(store, snapshot()); store.activeId = curId; store.view = 'match'; }
        else { store.draft = Object.assign({ id: 'draft' }, snapshot()); store.view = 'lobby'; }
      } else store.view = 'games';
      MS.save(localStorage, store);
    } catch (e) { /* ignore */ }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ state: S, resume: resumePhase, lobbyPlay, notice, incoming })); } catch (e) { /* ignore */ }
    persistStore();
  }
  // load a stored record into S (+ its notice / incoming flags)
  function loadRecord(rec) {
    S = settle(M.fromJSON(rec.state));
    resumePhase = null;
    if (rec.lobbyPlay === 'local' || rec.lobbyPlay === 'link') lobbyPlay = rec.lobbyPlay;
    notice = rec.notice && typeof rec.notice.text === 'string' ? rec.notice : null;
    incoming = !!rec.incoming;
    copyMsg = '';
  }
  function load() {
    try {
      if (MS && store) {
        MS.save(localStorage, store);     // write back a migrated legacy save
        const act = store.activeId && store.matches[store.activeId];
        if (store.view === 'lobby' && store.draft) { loadRecord(store.draft); if (S.phase !== 'lobby') S = M.create(); curId = null; view = 'match'; return; }
        if (act) { loadRecord(act); curId = act.id; view = store.view === 'games' ? 'games' : 'match'; return; }
        if (store.draft) { loadRecord(store.draft); if (S.phase !== 'lobby') S = M.create(); curId = null; }
        if (store.view === 'games' && MS.count(store)) view = 'games';
        return;
      }
      const o = JSON.parse(localStorage.getItem(KEY));
      if (!o || !o.state) return;
      S = settle(M.fromJSON(o.state));
      if (o.lobbyPlay === 'local' || o.lobbyPlay === 'link') lobbyPlay = o.lobbyPlay;
      if (o.notice && typeof o.notice.text === 'string') notice = o.notice;
      incoming = !!o.incoming;
    } catch (e) { /* ignore */ }
  }
  const gamesCount = () => (MS && store ? MS.count(store) : 0);


  // ======================= v0.9.0: shareable turn links (SEND LINK · 2 PHONES) =======================
  const isLink = () => S.mode === 'link' && !!LK;
  const pname = i => S.players[i] ? S.players[i].name : '';
  const oppOf = i => M.other(i);
  const listNames = l => (l || []).join(' · ');
  const nTricks = n => n + (n === 1 ? ' trick' : ' tricks');
  const diffWord = () => (M.DIFFICULTY_LABELS[S.difficulty] || 'Easy');

  // a turn just finished (result / over): count it for the link turn counter
  function afterTurn() {
    if (!isLink()) return;
    if (S.phase === 'result' || S.phase === 'over') { S.linkT = (S.linkT | 0) + 1; notice = null; incoming = false; copyMsg = ''; }
  }

  // summary of the finished turn, from the active player's point of view on the sender's phone
  function lastSummary() {
    if (S.phase === 'over') {
      const r = S.result || {};
      return { who: r.by != null ? r.by : M.other(S.winner), action: 'win', tricks: Array.isArray(r.tricks) ? r.tricks : [], letter: r.letter || M.letterFor(S, M.maxLetters(S)) };
    }
    const r = S.result || {};
    const tricks = Array.isArray(r.tricks) && r.tricks.length ? r.tricks : (r.trick ? String(r.trick).split(' · ') : []);
    if (r.type === 'set') return { who: r.by, action: 'set', tricks };
    if (r.type === 'matched') return { who: r.by, action: 'match_ok', tricks };
    if (r.type === 'failedSet') return { who: r.by, action: 'set_fail', tricks: [], landed: r.landed || 0 };
    if (r.type === 'letter') return { who: r.by, action: 'match_fail', tricks, submitted: Array.isArray(r.submittedTricks) ? r.submittedTricks : [], letter: r.letter };
    return null;
  }

  // Does the finished turn hand the phone to the OTHER player (share) or stay with the player who just played?
  //  - set            -> opponent must match            -> share
  //  - clean match     -> matcher becomes setter          -> SAME phone sets next, then shares
  //  - missed match    -> setter sets again               -> share
  //  - failed set      -> set passes to the other player  -> share
  //  - game over       -> share the final result
  function handoffNeeded() {
    if (!isLink()) return false;
    if (S.phase === 'over') return true;
    if (S.phase !== 'result' || !S.result) return false;
    return S.result.next !== S.result.by;
  }

  function shareToken() {
    if (!isLink()) return '';
    if (!S.linkId) S.linkId = LK.newId();
    return LK.encode(S, { id: S.linkId, t: S.linkT | 0 }, lastSummary());
  }
  function shareUrl() {
    const base = location.origin && location.origin !== 'null' ? location.origin + location.pathname : location.href.split('#')[0].split('?')[0];
    return LK.url(base, shareToken());
  }
  // opponent from the point of view of the player who just played
  function receiverIndex() {
    if (S.phase === 'over') return M.other(S.winner);
    return S.result ? S.result.next : S.turn;
  }

  // short iMessage-ready text
  function shareText() {
    const last = lastSummary() || {};
    const head = wLabel(S) + ' (' + diffWord() + ') — ';
    const who = pname(last.who);
    const k = listNames(last.tricks).replace(/ · /g, ', ');
    const N = M.required(S);
    if (S.phase === 'over') return head + 'GAME OVER — ' + pname(S.winner) + ' won! 🏆';
    if (last.action === 'set') return head + who + ' set ' + k + '. Your turn to match' + (N > 1 ? ' all ' + N : '') + '!';
    if (last.action === 'match_ok') return head + who + ' matched ' + k + ' and set ' + 'new tricks. Your turn!';
    if (last.action === 'match_fail') return head + who + ' missed and got ' + last.letter + '. Your turn to set!';
    if (last.action === 'set_fail') return head + who + ' couldn\'t set a trick. Your turn to set!';
    return head + 'your turn!';
  }

  async function shareTurn() {
    releaseText('skate-share');
    const url = shareUrl(), text = shareText();
    if (navigator.share) {
      try { await navigator.share({ title: wLabel(S), text, url }); copyMsg = 'Shared!'; }
      catch (e) { if (e && e.name === 'AbortError') return; copyMsg = ''; await copyTurn(); return; }
    } else { await copyTurn(); return; }
    render();
  }

  // clipboard with a fallback that never leaves a focused text field behind (iOS Shake to Undo)
  async function copyTurn() {
    const url = shareUrl();
    let ok = false;
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(url); ok = true; } } catch (e) { ok = false; }
    if (!ok) {
      let ta = null;
      try {
        ta = document.createElement('textarea');
        ta.value = url; ta.setAttribute('readonly', ''); ta.setAttribute('aria-hidden', 'true');
        ta.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0;height:1px;width:1px';
        document.body.appendChild(ta);
        ta.select(); ta.setSelectionRange(0, url.length);
        ok = document.execCommand('copy');
      } catch (e) { ok = false; }
      finally {
        if (ta) { try { ta.blur(); } catch (e) {} ta.remove(); }
      }
    }
    releaseText('skate-copy');
    copyMsg = ok ? 'Copied!' : 'Copy failed — long-press the link below';
    render();
    clearTimeout(copyTimer); copyTimer = setTimeout(() => { copyMsg = ''; render(); }, 2200);
  }

  // ---------- incoming link wording (receiver's point of view) ----------
  function incomingText(link) {
    const last = link.last;
    const nm = i => link.players[i];
    if (link.role === 'over') return 'GAME OVER — ' + nm(link.winner) + ' won!';
    if (!last) return nm(link.active) + ', your turn!';
    const who = nm(last.who), k = listNames(last.tricks), n = last.tricks.length;
    const active = nm(link.active);
    switch (last.action) {
      case 'set': return who + ' set ' + nTricks(n) + ': ' + k;
      case 'match_ok': return who + ' matched ' + (n > 1 ? 'all ' + n : k) + ' and set: ' + k + '. ' + active + ', your turn to match!';
      case 'match_fail': return who + ' missed — ' + who + ' got ' + (last.letter || 'a letter') + '! Your turn to set again';
      case 'set_fail': return who + ' couldn\'t set ' + (M.required({ difficulty: link.difficulty }) > 1 ? 'enough tricks' : 'a trick') + ' — no letter. ' + active + ', your turn to set!';
      case 'win': return 'GAME OVER — ' + nm(link.winner) + ' won!';
    }
    return active + ', your turn!';
  }
  function incomingCls(link) {
    if (link.role === 'over') return 'win';
    const a = link.last && link.last.action;
    return a === 'match_fail' || a === 'set_fail' ? 'bad' : a === 'match_ok' ? 'ok' : 'set';
  }

  // recap on the sender's share card
  function senderRecap() {
    const last = lastSummary() || {};
    const who = pname(last.who), k = listNames(last.tricks);
    if (S.phase === 'over') return 'GAME OVER — ' + pname(S.winner) + ' won!';
    switch (last.action) {
      case 'set': return 'You set: ' + k;
      case 'match_ok': return 'Clean match! You set: ' + k;
      case 'match_fail': return 'You missed — you got ' + last.letter + '! ' + pname(S.turn) + ' sets again.';
      case 'set_fail': return 'No set this turn — no letter. The set passes to ' + pname(S.turn) + '.';
    }
    return '';
  }

  // ---------- receiving a link ----------
  function cleanLinkUrl() {
    try {
      const u = new URL(location.href);
      u.searchParams.delete('skate');
      if (u.hash) {
        let h = u.hash.slice(1);
        if (/^skate=/.test(h)) h = '';
        else if (h.indexOf('?') >= 0) {
          const qi = h.indexOf('?'), q = h.slice(qi + 1).split('&').filter(x => !/^skate=/.test(x));
          h = h.slice(0, qi) + (q.length ? '?' + q.join('&') : '');
        }
        u.hash = h ? '#' + h : '';
      }
      history.replaceState(history.state, '', u.pathname + (u.search || '') + (u.hash || ''));
    } catch (e) { /* ignore */ }
  }

  const matchInProgress = () => S.started && S.phase !== 'lobby';

  // a stored record that belongs to this link id (the open match counts too)
  function recordForLink(id) {
    if (MS && store && store.matches[id]) return store.matches[id];
    if (matchInProgress() && isLink() && S.linkId === id) return Object.assign({ id }, snapshot());
    return null;
  }

  function receiveToken(token) {
    const d = LK.decode(token);
    if (!d.ok) {
      prompt = { kind: 'bad', text: d.error === 'newer version'
        ? 'This S.K.A.T.E. link was made by a newer version of the game. Reload the page to update, then open the link again.'
        : 'This S.K.A.T.E. link couldn\'t be read — it may be incomplete or damaged. Ask your friend to send it again.' };
      return;
    }
    const link = d.link;
    view = 'match'; removeAsk = null;
    const rec = recordForLink(link.id);
    if (rec) {
      const rs = rec.state, rt = rs.linkT | 0;
      const isOpen = matchInProgress() && isLink() && S.linkId === link.id;
      if (link.t < rt) {
        // older turn of a match this phone already has (even if another friend's match is open right now)
        prompt = { kind: 'stale', link, text: 'This link is from an earlier turn (#' + link.t + ') — your phone already has turn #' + rt + ' of this match.' };
        return;
      }
      if (link.t === rt && rs.phase !== 'ready') {
        // same turn we already have, and it has been played / is being played: don't wipe progress
        prompt = { kind: 'stale', link, text: 'This link is for turn #' + link.t + ', which is already on this phone.' };
        return;
      }
      if (link.t === rt && !isOpen) {
        // same turn of a stored match: just open that match as it is (keeps any progress)
        openStored(rec.id); return;
      }
      applyLink(link); return;
    }
    // v0.9.1: a link for a different match never overwrites another game - the open match stays saved in GAMES
    applyLink(link);
  }

  function openStored(id) {
    const rec = store && store.matches[id];
    if (!rec) return;
    stopTimers();
    loadRecord(rec);
    curId = id; store.activeId = id; view = 'match';
    prompt = null; removeAsk = null;
    save(); render();
  }

  function applyLink(link) {
    stopTimers();
    if (MS && MS.isStarted(S) && !(isLink() && S.linkId === link.id)) save();   // v0.9.1: keep the open match in GAMES
    S = LK.stateFromLink(link, M);
    S.myIndex = link.active;
    notice = { text: incomingText(link), cls: incomingCls(link) };
    incoming = true;
    lobbyPlay = 'link';
    copyMsg = '';
    curId = link.id; view = 'match';
    save();
    render();
  }

  function checkIncomingLink() {
    if (!LK) return false;
    let found = null;
    try { found = LK.tokenFromUrl(location.href); } catch (e) { found = null; }
    if (!found) return false;
    cleanLinkUrl();
    if (!midTurn(S)) receiveToken(found.token);   // never interrupt a live turn (and never switch games mid-turn)
    save();
    openMode();
    render();
    return true;
  }
  window.addEventListener('hashchange', () => { if (LK && LK.tokenFromUrl(location.href)) { checkIncomingLink(); } });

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
    if (view === 'games') { view = 'match'; removeAsk = null; }   // v0.9.1: the S.K.A.T.E. pill resumes the open match / lobby
    editingNames = false;
    render();
  }
  function hideOverlay() {
    open = false;
    stopTimers();
    if (S.phase === 'countdown' || S.phase === 'recording' || S.phase === 'review') { resumePhase = S.phase; S.phase = 'ready'; S.attempts = []; S.selected = null; S.selectedIds = []; }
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
      // v0.9.5: pass the classifier's rotation counts so the S.K.A.T.E. cap (3x flips / 1080 deg spins) clamps exactly
      S = M.addAttempt(S, { name: r.name, landing: r.landing, airMs: rec.measure ? rec.measure.airMs : null, attempt: r.attempt,
        flipN: r.flipN, shoveN: r.shoveN, pitchN: r.pitchN });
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
      S = M.timeUp(S); afterTurn(); save(); render();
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
      case 'diff': S = M.setDifficulty(S, arg); break;
      case 'word': if (S.phase === 'lobby' && M.setWord) S = M.setWord(S, arg); break;
      case 'play': if (S.phase === 'lobby' && (arg === 'link' || arg === 'local')) lobbyPlay = arg; break;
      case 'start': readNames(); unmountNameInputs(); editingNames = false; releaseText('skate-start'); S = M.start(S);
        notice = null; incoming = false; prompt = null;
        if (lobbyPlay === 'link' && LK) { S.mode = 'link'; S.linkId = LK.newId(); S.linkT = 0; S.myIndex = 0; S.gid = S.linkId; }
        else { S.mode = 'local'; delete S.linkId; delete S.linkT; delete S.myIndex; S.gid = MS ? MS.newId() : undefined; }
        curId = null; view = 'match';
        break;
      case 'ready': getReady(); return;
      case 'cancel': cancelCountdown(); return;
      case 'submit': if (phoneInAir()) return; S = M.submit(S); stopTimers(); afterTurn(); break;
      case 'none': S = M.noTrick(S, S.phase === 'review'); stopTimers(); afterTurn(); break;
      case 'retry': S = M.retrySet(S); break;
      case 'next': S = M.nextTurn(S); notice = null; incoming = false; break;
      case 'new': stopTimers(); unmountNameInputs(); editingNames = false; save();   // v0.9.1: the old match stays in GAMES
        S = M.reset(S); notice = null; incoming = false; prompt = null; copyMsg = ''; curId = null; view = 'match'; removeAsk = null; break;
      case 'games': openGames(); return;
      case 'backgames': leaveGames(); return;
      case 'open': if (arg && store && store.matches[arg]) { if (midTurn(S)) stopTimers(); if (MS.isStarted(S)) save(); openStored(arg); } return;
      case 'rmask': removeAsk = arg || null; break;
      case 'rmno': removeAsk = null; break;
      case 'rmyes': if (arg && store) { MS.remove(store, arg); if (curId === arg) { curId = null; S = M.reset(S); notice = null; incoming = false; } } removeAsk = null;
        if (!gamesCount()) { view = 'match'; } break;
      case 'share': shareTurn(); return;
      case 'copy': copyTurn(); return;
      case 'loadlink': if (prompt && prompt.link) applyLink(prompt.link); prompt = null; break;
      case 'keeplink': prompt = null; break;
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
  // v0.9.2: pips follow the match's game length (S·K·A·T·E or S·K·8)
  const WL = s => (M.wordLetters ? M.wordLetters(s) : M.LETTERS);
  const isSk8 = s => !!M.wordOf && M.wordOf(s) === 'sk8';
  const wLabel = s => (M.wordLabel ? M.wordLabel(s) : 'S.K.A.T.E.');
  function pips(i) {
    const n = S.players[i].letters, L0 = WL(S);
    return '<span class="skpips' + (L0.length === 3 ? ' sk8' : '') + '" aria-label="' + esc(S.players[i].name) + ' has ' + (n ? L0.slice(0, n).join(' ') : 'no letters') + '">' +
      L0.map((L, k) => '<b class="' + (k < n ? 'on' : '') + '">' + L + '</b>').join('<i>·</i>') + '</span>';
  }
  function scoreboard() {
    const live = S.phase !== 'lobby' && S.phase !== 'over';
    return '<div class="skboard">' + [0, 1].map(i =>
      '<div class="skpl p' + i + (live && S.turn === i ? ' turn' : '') + (S.winner != null && S.winner !== i ? ' out' : '') + '">' +
      '<div class="skpn"><span class="sknm">' + esc(S.players[i].name) + '</span>' + (S.started && S.setter === i && S.phase !== 'over' ? '<span class="skrole">SETTER</span>' : '') + '</div>' +
      pips(i) + (live && S.turn === i ? '<div class="skturnlbl">' + (S.role === 'set' ? 'SETTING' : 'MATCHING') + '</div>' : '<div class="skturnlbl">&nbsp;</div>') +
      '</div>').join('<div class="skvs">VS</div>') + '</div>' +
      (S.started && S.phase !== 'lobby' ? '<div class="skdiffbadge" id="skDiffBadge">' + esc(M.difficultyBadge(S)) + '</div>' : '');
  }
  const inches = airMs => airMs == null ? null : 9.80665 * Math.pow(airMs / 1000, 2) / 8 * 39.3701;   // toss height from air time, imperial

  // ---------- v0.8.4 difficulty helpers ----------
  const Nreq = () => M.required(S);
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const setTitle = me => Nreq() === 1 ? esc(up(me)) + ' — SET A TRICK' : esc(up(me)) + ' — SET ' + Nreq() + ' TRICKS';
  const listUp = list => list.map(t => esc(up(t))).join(' · ');
  // target checklist: which target chips are covered by the given landed names (duplicates consume one each)
  function targetChips(names, cls) {
    const targets = M.challengeList(S);
    const cov = M.coverTargets(targets, names);
    return '<div class="sktargets' + (cls ? ' ' + cls : '') + '" id="skTargets"><small>' + (targets.length === 1 ? 'MATCH THIS TRICK' : 'MATCH ' + targets.length + ' TRICKS') + '</small>' +
      '<div class="skchips">' + targets.map((t, i) => '<span class="skchip' + (cov[i] ? ' done' : '') + '">' + (cov[i] ? '<i>✓</i>' : '') + esc(up(t)) + '</span>').join('') + '</div></div>';
  }
  const matchTitle = () => { const t = M.challengeList(S); return t.length === 1 ? 'MATCH: ' + esc(up(t[0])) : 'MATCH ' + t.length + ' TRICKS'; };

  function banners() {
    const list = M.landed(S).slice().reverse();
    if (!list.length) return '<div class="skempty">' + (S.phase === 'recording' ? 'Landed tricks show up here — toss it!' : 'No landed tricks') + '</div>';
    return '<ul class="skbanners" id="skBanners">' + list.map((a, k) => {
      const h = inches(a.airMs);
      const stats = ['attempt #' + a.n, a.airMs != null ? (a.airMs / 1000).toFixed(2) + ' s air' : '', h != null ? '~' + Math.round(h) + ' in high' : '', a.landing === 'sloppy' ? 'sketchy' : ''].filter(Boolean).join(' · ');
      const ids = M.selectedIds(S), at = ids.indexOf(a.id), sel = at >= 0, N = Nreq();
      const badge = !sel ? '' : (N === 1 ? 'SELECTED' : (at + 1) + '/' + N);
      return '<li><button type="button" class="skbanner' + (sel ? ' sel' : '') + (a.match ? ' match' : '') + (k % 2 ? ' alt' : '') + '" data-id="' + a.id + '" aria-pressed="' + sel + '">' +
        '<span class="skbn">' + esc(up(a.name)) + '</span><span class="skbs">' + esc(stats) + '</span>' +
        (a.capped ? '<span class="skcap" title="Landed ' + esc(up(a.original || '')) + '"><span class="skcapk">' + esc(capPill()) + '</span>' + (a.original ? '<span class="skcapo"> · LANDED ' + esc(up(a.original)) + '</span>' : '') + '</span>' : '') +  // v0.9.6: two nowrap parts so the cap note wraps between them, never mid trick name
        (a.match ? '<span class="skmatch">MATCH!</span>' : '') + (sel ? '<span class="sksel">' + badge + '</span>' : '') + '</button></li>';
    }).join('') + '</ul>';
  }
  // v0.9.5: rotation cap labels from the config (SG.SKATE_CAP)
  const CAP = SG.SKATE_CAP || { maxFlips: 3, maxShoves: 6 };
  const capPill = () => 'CAPPED AT ' + CAP.maxFlips + '\u00d7 / ' + (CAP.maxShoves * 180) + '\u00b0 MAX';
  const capRule = () => '<div class="skcaprule" id="skCapRule" role="note">MAX ' + CAP.maxFlips + '\u00d7 FLIPS / ' + (CAP.maxShoves * 180) + '\u00b0 SPINS</div>';
  const btn = (name, label, cls) => '<button type="button" class="skbtn ' + (cls || '') + '" data-act="' + name + '">' + label + '</button>';


  // ---------- v0.9.0 cards ----------
  function playPicker() {
    const cur = lobbyPlay === 'local' ? 'local' : 'link';
    const opt = (id, a, b) => '<button type="button" class="skplaybtn' + (cur === id ? ' on' : '') + '" data-act="play" data-diff="' + id + '" role="radio" aria-checked="' + (cur === id) + '"><b>' + a + '</b><small>' + b + '</small></button>';
    return '<div class="sklbl skplaylbl" id="skPlayLbl">Players</div><div class="skplay" id="skPlay" role="radiogroup" aria-label="Play mode">' +
      opt('link', 'SEND LINK', '2 phones') + opt('local', 'PASS &amp; PLAY', '1 phone') + '</div>';
  }
  function promptCard() {
    if (!prompt) return '';
    if (prompt.kind === 'bad') return '<div class="skprompt bad" id="skPrompt" role="alert"><p>' + esc(prompt.text) + '</p>' + btn('keeplink', 'OK', 'ghost') + '</div>';
    return '<div class="skprompt" id="skPrompt" role="alert"><p>' + esc(prompt.text) + '</p>' +
      btn('keeplink', 'KEEP CURRENT MATCH', 'primary') + btn('loadlink', 'LOAD THE LINK', 'ghost') + '</div>';
  }
  function noticeBanner() {
    if (!notice || !isLink()) return '';
    return '<div class="sknotice ' + esc(notice.cls || '') + '" id="skNotice"><small>FROM THE LINK</small><b>' + esc(notice.text) + '</b></div>';
  }
  function shareButtons(final) {
    const to = pname(receiverIndex());
    return '<button type="button" class="skbtn primary big skshare" data-act="share">' + (final ? 'SHARE FINAL RESULT' : 'SHARE TURN TO ' + esc(up(to))) + '</button>' +
      '<button type="button" class="skbtn ghost skcopy" data-act="copy">COPY LINK</button>' +
      '<div class="skcopymsg" id="skCopyMsg" aria-live="polite">' + esc(copyMsg) + '</div>';
  }
  function shareCard() {
    const r = S.result || {};
    const to = pname(receiverIndex());
    const nextLine = r.type === 'set' ? esc(to) + ' must match' + (M.required(S) > 1 ? ' all ' + M.required(S) + ' tricks' : ' it') + '.'
      : r.type === 'letter' ? esc(to) + ' sets again.' : r.type === 'failedSet' ? esc(to) + ' sets next.' : esc(to) + '\'s turn.';
    return '<div class="skcard skhandoff" id="skHandoff"><div class="skh">SEND TO ' + esc(up(to)) + '</div>' +
      '<div class="skrecap" id="skRecap">' + esc(senderRecap()) + '</div><p class="skp">' + nextLine + ' Text them this link — it opens straight into their turn.</p>' +
      shareButtons(false) +
      '<div class="skor">or</div>' +
      (r.type === 'failedSet' ? btn('retry', 'TRY AGAIN', 'ghost') : '') +
      btn('next', 'CONTINUE ON THIS PHONE', 'ghost sklocal') + '</div>';
  }

  function difficultyPicker() {
    const cur = M.DIFFICULTIES[S.difficulty] ? S.difficulty : 'easy';
    const desc = { easy: 'Set 1 trick per turn — the classic game.', medium: 'Set 2 tricks per turn; your opponent must match both (any order).', hard: 'Set 3 tricks per turn; your opponent must match all three (any order).' };
    return '<div class="sklbl skdifflbl" id="skDiffLbl">Difficulty</div>' +
      '<div class="skdiff" id="skDiff" role="radiogroup" aria-label="Difficulty">' + ['easy', 'medium', 'hard'].map(d => {
        const n = M.DIFFICULTIES[d];
        return '<button type="button" class="skdiffbtn' + (d === cur ? ' on' : '') + '" data-act="diff" data-diff="' + d + '" role="radio" aria-checked="' + (d === cur) + '">' +
          '<b>' + d.toUpperCase() + '</b><small>' + n + (n === 1 ? ' trick' : ' tricks') + '</small></button>';
      }).join('') + '</div>' +
      '<p class="skdiffdesc" id="skDiffDesc">' + desc[cur] + ' 30 seconds per turn.</p>';
  }

  // v0.9.2: GAME LENGTH (buttons only)
  function lengthPicker() {
    const cur = isSk8(S) ? 'sk8' : 'skate';
    const opt = (id, a, b) => '<button type="button" class="skplaybtn sklenbtn' + (cur === id ? ' on' : '') + '" data-act="word" data-diff="' + id + '" role="radio" aria-checked="' + (cur === id) + '"><b>' + a + '</b><small>' + b + '</small></button>';
    return '<div class="sklbl skplaylbl sklenlbl" id="skLenLbl">Game length</div><div class="skplay sklen" id="skLen" role="radiogroup" aria-label="Game length">' +
      opt('skate', 'S.K.A.T.E.', '5 letters') + opt('sk8', 'S.K.8.', '3 letters') + '</div>';
  }

  // ======================= v0.9.1: GAMES list =======================
  const POSS = n => up(n) + (/s$/i.test(n) ? "'" : "'S");
  function handoffFor(s) {
    if (s.mode !== 'link') return false;
    if (s.phase === 'over') return true;
    if (s.phase !== 'result' || !s.result) return false;
    return s.result.next !== s.result.by;
  }
  function statusOf(rec) {
    const s = rec.state;
    if (s.phase === 'over' || s.winner != null) {
      const w = s.players[s.winner] ? s.players[s.winner].name : '?';
      return { text: 'FINISHED · ' + up(w) + ' WON', cls: 'done' };
    }
    if (handoffFor(s)) return { text: 'READY TO SHARE', cls: 'share' };
    let who = s.turn, role = s.role;
    if (s.phase === 'result' && s.result && s.result.next != null) { who = s.result.next; role = 'set'; }
    return { text: POSS(s.players[who].name) + ' TURN · ' + (role === 'match' ? 'MATCH' : 'SET'), cls: 'turn' };
  }
  function turnLabelOf(rec) {
    const s = rec.state;
    return 'Turn ' + (s.mode === 'link' ? (s.linkT | 0) : (s.turnNo | 0));
  }
  function ago(ts) {
    if (!ts) return '';
    const m = Math.round(Math.max(0, Date.now() - (+ts || 0)) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60);
    if (h < 24) return h + ' h ago';
    const dd = Math.round(h / 24);
    return dd === 1 ? 'yesterday' : dd + ' days ago';
  }
  function lastLine(rec) {
    const s = rec.state, log = Array.isArray(s.log) ? s.log : [];
    const x = log[log.length - 1];
    if (!x) return '';
    const who = s.players[x.by] ? s.players[x.by].name : '';
    const tricks = (Array.isArray(x.tricks) && x.tricks.length ? x.tricks : (x.trick ? String(x.trick).split(' · ') : [])).join(', ');
    if (x.type === 'set') return who + ' set ' + tricks;
    if (x.type === 'matched') return who + ' matched ' + tricks;
    if (x.type === 'failedSet') return who + ' missed the set';
    if (x.type === 'letter') return who + ' got ' + (x.letter || 'a letter');
    return '';
  }
  function cardPips(s, i) {
    const n = s.players[i].letters;
    return '<span class="skpips">' + WL(s).map((L, k) => '<b class="' + (k < n ? 'on' : '') + '">' + L + '</b>').join('<i>·</i>') + '</span>';
  }
  function gameCard(rec) {
    const s = rec.state, id = esc(rec.id);
    const st = statusOf(rec);
    const diff = (s.difficulty || 'easy').toUpperCase() + ' · ' + M.required(s);
    const mode = s.mode === 'link' ? '2 PHONES' : '1 PHONE';
    const cur = rec.id === curId && MS.isStarted(S);
    const meta = [turnLabelOf(rec), lastLine(rec), ago(rec.updatedAt)].filter(Boolean).map(esc).join(' · ');
    const ask = removeAsk === rec.id;
    return '<div class="skgame' + (cur ? ' current' : '') + (st.cls === 'done' ? ' finished' : '') + '" data-game="' + id + '">' +
      '<button type="button" class="skgopen" data-act="open" data-id="' + id + '" aria-label="Open match ' + esc(s.players[0].name) + ' vs ' + esc(s.players[1].name) + '">' +
      '<span class="skgrow skgplayers">' + [0, 1].map(i => '<span class="skgp p' + i + '"><b class="skgnm">' + esc(s.players[i].name) + '</b>' + cardPips(s, i) + '</span>').join('<span class="skgvs">VS</span>') + '</span>' +
      '<span class="skgrow skgtags">' + (isSk8(s) ? '<span class="skgtag word sk8tag">S.K.8. · 3 LETTERS</span>' : '') + '<span class="skgtag diff">' + esc(diff) + '</span><span class="skgtag mode">' + mode + '</span>' + (cur ? '<span class="skgtag cur">OPEN NOW</span>' : '') + '</span>' +
      '<span class="skgstatus ' + st.cls + '">' + esc(st.text) + '</span>' +
      '<span class="skgmeta">' + meta + '</span>' +
      '</button>' +
      (ask
        ? '<span class="skgrm ask"><span>REMOVE?</span><button type="button" class="yes" data-act="rmyes" data-id="' + id + '">YES</button><button type="button" class="no" data-act="rmno" data-id="' + id + '">NO</button></span>'
        : '<button type="button" class="skgrm" data-act="rmask" data-id="' + id + '" aria-label="Remove match ' + esc(s.players[0].name) + ' vs ' + esc(s.players[1].name) + '">✕</button>') +
      '</div>';
  }
  function gamesBody() {
    const list = MS ? MS.list(store) : [];
    const lobbyNow = S.phase === 'lobby' && !curId;
    return '<div class="skgames" id="skGames"><div class="skgtitle"><b>YOUR GAMES</b><small>' + list.length + (list.length === 1 ? ' saved match' : ' saved matches') + '</small></div>' +
      btn('new', '+ NEW GAME', 'primary big sknewgame') +
      (list.length ? '<div class="skglist">' + list.map(gameCard).join('') + '</div>' : '<div class="skempty">No saved games yet — tap + NEW GAME to start one.</div>') +
      btn('backgames', lobbyNow ? 'BACK TO LOBBY' : 'BACK TO MATCH', 'ghost') +
      '</div>';
  }

  function body() {
    if (view === 'games' && MS) return promptCard() + gamesBody();
    const me = S.players[S.turn].name, them = S.players[M.other(S.turn)].name;
    switch (S.phase) {
      case 'lobby':
        const linkMode = lobbyPlay !== 'local';
        return '<div class="skcard sklobby">' + promptCard() + playPicker() +
          '<p class="skp">' + (linkMode ? 'Two phones: after your turn, text the link to your opponent. ' : '') + 'Take turns: set a trick, the other player tries to match it. Miss a match and you get a letter. Spell <b>' + esc(wLabel(S)) + '</b> and you lose.</p>' +
          (editingNames
            ? '<label class="sklbl" for="skName0">Player 1 (sets first)</label><input id="skName0" class="skinput" maxlength="16" value="' + esc(S.players[0].name) + '" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="next">' +
              '<label class="sklbl" for="skName1">Player 2</label><input id="skName1" class="skinput" maxlength="16" value="' + esc(S.players[1].name) + '" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="done">' +
              btn('donenames', 'DONE', 'ghost')
            : '<div class="sknames">' + [0, 1].map(i => '<div class="sknamechip"><small>PLAYER ' + (i + 1) + (i === 0 ? ' · SETS FIRST' : '') + '</small><b>' + esc(S.players[i].name) + '</b></div>').join('<span class="skvs">VS</span>') + '</div>' +
              btn('editnames', 'EDIT NAMES', 'ghost')) +
          difficultyPicker() +
          lengthPicker() +
          capRule() +
          btn('start', 'START MATCH', 'primary big') +
          (gamesCount() ? btn('games', 'MY GAMES (' + gamesCount() + ')', 'ghost skmygames') : '') + '</div>';
      case 'ready': {
        const match = S.role === 'match';
        return promptCard() + noticeBanner() + '<div class="skcard skready' + (match ? ' ismatch' : '') + '">' +
          (match ? '<div class="skwho">' + esc(up(me)) + '</div>' + (Nreq() === 1 ? '<div class="sktarget"><small>MATCH THIS TRICK</small><b>MATCH: ' + esc(up(M.challengeList(S)[0])) + '</b></div>' : targetChips([], 'big'))
            : '<div class="skwho skwhoset">' + setTitle(me) + '</div>') +
          '<p class="skp">' + (match
            ? (Nreq() === 1 ? 'Land the same trick within 30 seconds, then tap its banner to submit.' : 'Land all ' + Nreq() + ' tricks within 30 seconds (any order), then tap their banners to submit.')
            : (Nreq() === 1 ? 'Land any trick within 30 seconds, then tap its banner to challenge ' + esc(them) + '.' : 'Land ' + Nreq() + ' tricks within 30 seconds, then tap ' + Nreq() + ' banners to challenge ' + esc(them) + '.')) + '</p>' +
          '<p id="skNote" class="sknote" hidden></p>' +
          btn('ready', 'GET READY (3-2-1)', 'primary big') + '</div>';
      }
      case 'countdown':
        return '<div class="skcountwrap"><div class="skcountrole">' + (S.role === 'match' ? matchTitle() + (Nreq() > 1 ? ': ' + listUp(M.challengeList(S)) : '') : setTitle(me)) + '</div>' +
          '<div id="skCount" class="skcount" aria-live="assertive">' + cdN + '</div>' +
          '<div class="skcountprompt">Hold phone flat, screen up — get ready</div>' +
          btn('cancel', 'CANCEL', 'ghost') + '</div>';
      case 'recording':
      case 'review': {
        const review = S.phase === 'review';
        const N = Nreq();
        const ids = M.selectedIds(S);
        const picked = M.selectedAttempts(S);
        const match = S.role === 'match';
        const targets = M.challengeList(S);
        const pickedNames = picked.map(a => a.name);
        const landedNames = M.landed(S).map(a => a.name);
        // checklist: checked by the selected banners; before anything is selected, by what has been landed
        const chipNames = ids.length ? pickedNames : landedNames;
        let top = '<div class="skrecrole">' + (match
          ? (N === 1 ? '<b class="skt">MATCH: ' + esc(up(targets[0])) + '</b>' : targetChips(chipNames, 'rec'))
          : '<b>' + setTitle(me) + '</b>') + '</div>';
        if (!review) top += '<div id="skTimer" class="sktimer"><span class="sktl">TIME LEFT</span><span class="sktv"><span id="skTime">30.0</span><small>s</small></span><div class="skbar"><i id="skBar"></i></div></div>';
        else top += '<div class="sktimesup">' + (N === 1 ? 'Time\'s up — tap a landed trick to submit' : 'Time\'s up — select ' + N + ' tricks to submit') + '</div>';
        let bottom = '';
        if (ids.length >= N && picked.length >= N) {
          if (N === 1) {
            const sel = picked[0];
            bottom += btn('submit', 'SUBMIT ' + esc(up(sel.name)) + (match && !sel.match ? ' (NOT A MATCH → LETTER)' : ''), sel.match || !match ? 'primary big' : 'warn big');
          } else if (!match) {
            bottom += btn('submit', 'SUBMIT ' + N + ' TRICKS', 'primary big');
          } else {
            const full = M.multisetMatch(pickedNames, targets);
            bottom += btn('submit', full ? 'SUBMIT MATCH (' + N + '/' + N + ')' : 'SUBMIT MATCH (NOT A FULL MATCH → LETTER)', full ? 'primary big' : 'warn big');
          }
        } else {
          const left = N - ids.length;
          if (N === 1) bottom += '<div class="skhint">' + (review ? 'Tap the trick you landed, then SUBMIT.' : 'After you land a trick, tap its banner to select it.') + '</div>';
          else bottom += '<button type="button" class="skbtn primary big" data-act="noop" disabled>SELECT ' + (ids.length ? plural(left, 'MORE TRICK').toUpperCase() : plural(N, 'TRICK').toUpperCase()) + '</button>';
        }
        if (review) bottom += btn('none', match ? 'NO MATCH — TAKE A LETTER' : (N === 1 ? 'NO TRICK — PASS SET TO ' : 'PASS SET TO ') + esc(up(them)), 'ghost');
        return top + '<div id="skToast" class="sktoast" hidden></div><div class="sklistlbl">LANDED TRICKS <small>newest first</small>' +
          (N > 1 ? ' <span class="skselcount" id="skSelCount">' + ids.length + '/' + N + ' selected</span>' : '') + '</div>' + banners() + '<div class="skactions">' + bottom + '</div>';
      }
      case 'result': {
        const r = S.result || {};
        const nxt = S.players[r.next] ? S.players[r.next].name : '';
        let title = '', detail = '', cls = '', detail2 = '';
        const rTricks = Array.isArray(r.tricks) && r.tricks.length ? r.tricks : (r.trick ? [r.trick] : []);
        const multi = rTricks.length > 1;
        if (r.type === 'set') { title = multi ? 'CHALLENGE SET — ' + rTricks.length + ' TRICKS!' : 'CHALLENGE SET!'; detail = esc(S.players[r.by].name) + ' set <b>' + listUp(rTricks) + '</b>. ' + esc(nxt) + ' must match ' + (multi ? 'all ' + rTricks.length : 'it') + '.'; cls = 'set'; }
        else if (r.type === 'matched') { title = 'CLEAN MATCH!'; detail = esc(S.players[r.by].name) + ' matched <b>' + listUp(rTricks) + '</b> — no letter. ' + esc(nxt) + ' sets next.'; cls = 'ok'; }
        else if (r.type === 'failedSet') {
          if (r.need > 1 && r.landed > 0) { title = 'TIME\'S UP — LANDED ' + r.landed + ' OF ' + r.need + ' TRICKS'; detail = 'Not enough tricks for this set. No letter. The set passes to ' + esc(nxt) + '.'; }
          else { title = 'TIME\'S UP — NO TRICK LANDED'; detail = 'No letter. The set passes to ' + esc(nxt) + '.'; }
          cls = 'bad';
        }
        else if (r.type === 'letter') {
          title = r.reason === 'none' ? (r.timedOut === false ? 'NO MATCH' : (r.need > 1 && r.landed > 0 ? 'TIME\'S UP — LANDED ' + r.landed + ' OF ' + r.need + ' TRICKS' : 'TIME\'S UP — COULDN\'T MATCH ' + listUp(rTricks))) : 'NO MATCH';
          if (r.reason === 'wrong') title = (multi || (r.submittedTricks && r.submittedTricks.length > 1)) ? 'NO FULL MATCH' : esc(up(r.submitted)) + ' ≠ ' + esc(up(r.trick));
          if (r.reason === 'wrong' && (multi || (r.submittedTricks && r.submittedTricks.length > 1))) detail2 = 'Submitted <b>' + listUp(r.submittedTricks || [r.submitted]) + '</b>, needed <b>' + listUp(rTricks) + '</b>. ';
          detail = detail2 + esc(S.players[r.by].name) + ' gets the letter <b class="skletter">' + r.letter + '</b> (' + esc(M.lettersOf(S, r.by).split('').join('.')) + '). ' + esc(nxt) + ' sets again.';
          cls = 'bad';
        }
        let extra = '';
        if (r.type === 'failedSet') extra = btn('retry', 'TRY AGAIN', 'ghost') ;
        if (isLink()) {
          if (handoffNeeded()) return promptCard() + '<div class="skcard skresult ' + cls + '"><div class="skrtitle">' + title + '</div><p class="skp">' + detail + '</p></div>' + shareCard();
          // clean match in SEND LINK mode: the matcher sets next on THIS phone, then shares
          return promptCard() + '<div class="skcard skresult ' + cls + '"><div class="skrtitle">' + title + '</div><p class="skp">' + detail +
            ' <b>Set your next ' + (Nreq() === 1 ? 'trick' : Nreq() + ' tricks') + ' on this phone</b>, then send the link back.</p>' +
            btn('next', Nreq() === 1 ? 'SET YOUR NEXT TRICK →' : 'SET YOUR NEXT ' + Nreq() + ' TRICKS →', 'primary big') + '</div>';
        }
        return '<div class="skcard skresult ' + cls + '"><div class="skrtitle">' + title + '</div><p class="skp">' + detail + '</p>' +
          (r.type === 'failedSet' ? btn('next', 'PASS SET TO ' + esc(up(nxt)), 'primary big') : btn('next', 'PASS PHONE TO ' + esc(up(nxt)) + ' →', 'primary big')) + extra + '</div>';
      }
      case 'over': {
        const w = S.winner, l = M.other(w);
        const rows = S.log.map(x => {
          const who = esc(S.players[x.by].name);
          const xt = Array.isArray(x.tricks) && x.tricks.length ? listUp(x.tricks) : esc(up(x.trick));
          const xs = Array.isArray(x.submittedTricks) && x.submittedTricks.length ? listUp(x.submittedTricks) : esc(up(x.submitted));
          if (x.type === 'set') return who + ' set ' + xt;
          if (x.type === 'matched') return who + ' matched ' + xt;
          if (x.type === 'failedSet') return who + ' missed the set';
          return who + ' got ' + x.letter + (x.reason === 'wrong' ? ' (' + xs + ' ≠ ' + xt + ')' : ' (no match for ' + xt + ')');
        });
        return promptCard() + (incoming ? noticeBanner() : '') + '<div class="skcard skvictory"><div class="skvtrophy">★</div><div class="skrtitle">' + esc(up(S.players[w].name)) + ' WINS!</div>' +
          '<p class="skp">' + (isSk8(S) ? esc(S.players[l].name) + ' got <b class="skletter">8</b> — ' + esc(S.players[w].name) + ' wins <b>S.K.8.</b>!' : esc(S.players[l].name) + ' spelled <b>S.K.A.T.E.</b>') + '</p><div class="skdiffbadge">' + esc(M.difficultyBadge(S)) + '</div>' +
          '<div class="sksum">' + [0, 1].map(i => '<div>' + esc(S.players[i].name) + ': <b>' + (M.lettersOf(S, i) || '—') + '</b></div>').join('') + '</div>' +
          '<ol class="sklog">' + rows.map(x => '<li>' + x + '</li>').join('') + '</ol>' +
          (isLink() && !incoming ? shareButtons(true) : '') +
          btn('new', 'PLAY AGAIN', 'primary big') + btn('close', 'BACK TO GAME', 'ghost') + '</div>';
      }
    }
    return '';
  }

  function render() {
    if (!open) return;
    const root = $('skateMode');
    root.dataset.phase = view === 'games' ? 'games' : S.phase;
    $('skBoard').innerHTML = view === 'games' ? '' : scoreboard();
    const ht = document.querySelector('#skateMode .skhead .labtitle');
    if (ht) { const t = view === 'games' ? 'S.K.A.T.E.' : wLabel(S); if (ht.textContent !== t) ht.textContent = t; ht.classList.toggle('sk8title', t === 'S.K.8.'); }
    $('skBoard').hidden = view === 'games';
    const bodyEl = $('skBody');
    if (!(S.phase === 'lobby' && editingNames)) unmountNameInputs();    // v0.8.1: name inputs never survive outside the lobby edit view
    const keepScroll = bodyEl.scrollTop;
    bodyEl.innerHTML = body();
    bodyEl.scrollTop = keepScroll;
    bodyEl.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => act(b.dataset.act, b.dataset.id || b.dataset.diff)));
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
    const nb = $('skNew'), n = gamesCount();
    if (view === 'games') { nb.hidden = false; nb.textContent = 'Close'; nb.setAttribute('aria-label', 'Close games list'); }
    else if (S.phase === 'lobby') { nb.hidden = n === 0; nb.textContent = 'My Games (' + n + ')'; nb.setAttribute('aria-label', 'My S.K.A.T.E. games'); }
    else { nb.hidden = false; nb.textContent = 'Games (' + n + ')'; nb.setAttribute('aria-label', 'S.K.A.T.E. games'); }
  }

  $('skBack').addEventListener('click', () => closeMode());
  // v0.9.1: the top-right button opens the GAMES list (NEW MATCH lives on as + NEW GAME there and PLAY AGAIN on the victory screen)
  $('skNew').addEventListener('click', () => { if (view === 'games') leaveGames(); else openGames(); });
  function openGames() { if (midTurn(S)) return; stopTimers(); save(); view = 'games'; removeAsk = null; prompt = null; persistStore(); render(); $('skBody').scrollTop = 0; }
  function leaveGames() {
    view = 'match'; removeAsk = null;
    if (curId && store && !store.matches[curId]) curId = null;
    if (!curId && S.phase !== 'lobby' && store && store.activeId && store.matches[store.activeId]) openStored(store.activeId);
    save(); render();
  }

  load();
  checkIncomingLink();
  window.SGSkateUI = { open: openMode, close: closeMode, isOpen: () => open, state: () => M.fromJSON(M.toJSON(S)), setState: s => { S = M.fromJSON(s); save(); render(); },
    timing: TIMING, remaining, phase: () => S.phase, act, pickBanner,
    games: { list: () => MS ? MS.list(store) : [], count: gamesCount, view: () => view, activeId: () => store && store.activeId, curId: () => curId, store: () => JSON.parse(JSON.stringify(store)) },
    link: { shareUrl: () => shareUrl(), shareText: () => shareText(), handoff: () => handoffNeeded(), prompt: () => prompt, notice: () => notice, lobbyPlay: () => lobbyPlay, receive: t => { receiveToken(t); render(); } } };
})();
