/* v0.8.0 S.K.A.T.E. mode: pure game state machine + rules (no DOM, no timers).
 * State is a plain JSON-serialisable object (players, letters, setter, whose turn, active challenge, phase, recorded attempts,
 * log, winner), so Phase 2 (challenge links) can serialise / hydrate it with toJSON() / fromJSON().
 *
 * Rules (classic S.K.A.T.E., 2 players, pass-and-play):
 *  - The SETTER lands trick(s) and submits them -> they become the challenge; the other player must MATCH them.
 *  - Setter lands fewer than the required tricks while setting -> the set passes to the other player, nobody gets a letter.
 *  - Defender submits the challenge trick(s) -> CLEAN MATCH: no letter. The matcher becomes the new setter (they set next).
 *  - Defender submits different trick(s), gives up ("Take a Letter") or lands too few -> defender gets the next letter
 *    (S, K, A, T, E) and the setter sets again.
 *  - 5 letters = S.K.A.T.E. -> the other player wins.
 *
 * v0.8.4 difficulties (chosen in the lobby, default EASY):
 *  - easy   : 1 trick per set / match (the original v0.8.0 game)
 *  - medium : 2 tricks; hard: 3 tricks. The setter submits N distinct landed tricks; the defender must land and select N
 *    distinct landed tricks whose names match the set as a MULTISET (order does not matter; two Kickflips set means the
 *    defender needs two separate landed Kickflips). Matching everything -> clean match, otherwise -> letter.
 *  - The 30 s window is the same for every difficulty.
 *  - challenge stays the first / joined challenge string for v0.8.0 readers; challengeTricks holds the full list.
 *
 * Phases: lobby -> ready -> countdown -> recording -> (review) -> result -> ready ... -> over
 *   ready     : waiting for the player to tap GET READY
 *   countdown : 3, 2, 1 (UI timer)
 *   recording : GO + 30 s window; landed tosses are collected as attempts
 *   review    : time is up and at least N tricks were landed: banners stay selectable
 *   result    : outcome of the turn is shown (Pass phone to ...)
 *   over      : someone spelled S.K.A.T.E.
 */
(function (g) {
  'use strict';
  const SG = g.SG || (g.SG = {});
  const LETTERS = ['S', 'K', 'A', 'T', 'E'];
  // v0.9.2: game length / word. 'skate' (default, 5 letters) keeps every earlier match and link unchanged; 'sk8' is the short 3-letter game.
  const WORDS = {
    skate: { id: 'skate', letters: ['S', 'K', 'A', 'T', 'E'], label: 'S.K.A.T.E.', max: 5 },
    sk8: { id: 'sk8', letters: ['S', 'K', '8'], label: 'S.K.8.', max: 3 }
  };
  const wordOf = s => (s && typeof s === 'object' && WORDS[s.word] ? s.word : (typeof s === 'string' && WORDS[s] ? s : 'skate'));
  const wordInfo = s => WORDS[wordOf(s)];
  const lettersOf_word = s => wordInfo(s).letters;
  const maxLetters = s => wordInfo(s).max;
  const wordLabel = s => wordInfo(s).label;
  const SCHEMA = 1;
  const DIFFICULTIES = { easy: 1, medium: 2, hard: 3 };
  const DIFFICULTY_LABELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

  const clone = o => JSON.parse(JSON.stringify(o));
  const cleanName = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 16);
  const other = i => (i === 0 ? 1 : 0);
  // v0.8.4: compare canonical trick names so legacy labels ("360 Shove-It" vs "360 Pop Shove-It") are the same trick
  const canon = s => (SG.canonicalTrickName ? SG.canonicalTrickName(s) : s);
  // v0.9.5: rotation cap helpers (SG.capTrick lives in src/config.js; without it nothing is capped)
  const capOf = a => (SG.capTrick && a ? SG.capTrick(a) : null);
  const capName = x => (SG.capTrickName && typeof x === 'string' ? SG.capTrickName(x) : x);
  const capJoined = x => (typeof x === 'string' ? x.split(' · ').map(capName).join(' · ') : x);
  const norm = s => String(canon(s) || '').toLowerCase().replace(/[\s\-_]+/g, '');

  function create(names, difficulty, word) {
    const n = names || [];
    const diff = DIFFICULTIES[difficulty] ? difficulty : 'easy';
    return {
      schema: SCHEMA, mode: 'local',
      players: [{ name: cleanName(n[0]) || 'Player 1', letters: 0 }, { name: cleanName(n[1]) || 'Player 2', letters: 0 }],
      difficulty: diff, tricksRequired: DIFFICULTIES[diff],
      word: WORDS[word] ? word : 'skate',   // v0.9.2
      setter: 0, turn: 0, role: 'set', challenge: null, challengeTricks: [],
      phase: 'lobby', started: false,
      attempts: [], attemptSeq: 0, selected: null, selectedIds: [],
      result: null, winner: null, log: [], turnNo: 0
    };
  }

  const playerName = (s, i) => s.players[i].name;
  const lettersOf = (s, i) => lettersOf_word(s).slice(0, s.players[i].letters).join('');
  const letterFor = (s, k) => lettersOf_word(s)[k - 1] || '';          // the k-th letter of the match's word (1-based)
  const hasLost = (s, i) => s.players[i].letters >= maxLetters(s);
  // lobby only: choose the game length ('skate' | 'sk8')
  function setWord(s, w) {
    if (s.phase !== 'lobby' || !WORDS[w]) return s;
    s = clone(s); s.word = w; return s;
  }
  const isLanded = a => !!a && a.landing !== 'bail';
  const landed = s => s.attempts.filter(isLanded);
  const required = s => DIFFICULTIES[s && s.difficulty] || 1;
  const challengeList = s => Array.isArray(s.challengeTricks) && s.challengeTricks.length ? s.challengeTricks.slice() : (s.challenge ? [String(s.challenge)] : []);
  const joinTricks = list => (list || []).join(' · ');
  const matches = (name, challenge) => !!challenge && norm(name) === norm(challenge);
  const inChallenge = (s, name) => challengeList(s).some(t => norm(t) === norm(name));
  const canSelect = s => s.phase === 'recording' || s.phase === 'review';
  const selectedIds = s => Array.isArray(s.selectedIds) ? s.selectedIds.slice() : (s.selected != null ? [s.selected] : []);
  const selectedAttempts = s => selectedIds(s).map(id => s.attempts.find(a => a.id === id)).filter(Boolean);

  // order-independent multiset matching: every target trick must appear the same number of times among the submitted names
  function multisetMatch(submitted, targets) {
    const a = (submitted || []).map(norm), b = (targets || []).map(norm);
    if (!b.length || a.length !== b.length) return false;
    const count = arr => arr.reduce((m, k) => (m[k] = (m[k] || 0) + 1, m), {});
    const ca = count(a), cb = count(b);
    return Object.keys(cb).every(k => ca[k] === cb[k]) && Object.keys(ca).every(k => cb[k] === ca[k]);
  }
  // for each target trick (in order): is it covered by the given names? duplicates consume one name each
  function coverTargets(targets, names) {
    const pool = (names || []).map(norm);
    return (targets || []).map(t => { const i = pool.indexOf(norm(t)); if (i < 0) return false; pool.splice(i, 1); return true; });
  }

  // lobby only
  function setDifficulty(s, d) {
    if (s.phase !== 'lobby' || !DIFFICULTIES[d]) return s;
    s = clone(s);
    s.difficulty = d; s.tricksRequired = DIFFICULTIES[d];
    return s;
  }

  function setNames(s, n0, n1) {
    s = clone(s);
    if (n0 != null) s.players[0].name = cleanName(n0) || 'Player 1';
    if (n1 != null) s.players[1].name = cleanName(n1) || 'Player 2';
    return s;
  }

  // lobby -> ready (Player 1 sets first)
  function start(s) {
    s = clone(s);
    if (s.phase !== 'lobby') return s;
    s.started = true; s.setter = 0; s.turn = 0; s.role = 'set'; s.challenge = null; s.challengeTricks = []; s.phase = 'ready';
    return s;
  }

  function beginCountdown(s) {
    s = clone(s);
    if (s.phase !== 'ready') return s;
    s.phase = 'countdown'; return s;
  }
  function cancelCountdown(s) {
    s = clone(s);
    if (s.phase !== 'countdown') return s;
    s.phase = 'ready'; return s;
  }
  function go(s) {
    s = clone(s);
    if (s.phase !== 'countdown') return s;
    s.phase = 'recording'; s.attempts = []; s.selected = null; s.selectedIds = []; s.turnNo++;
    return s;
  }

  // a detected toss during the window. a = { name, landing, airMs, attempt (tried trick if bailed) }
  function addAttempt(s, a) {
    s = clone(s);
    if (s.phase !== 'recording') return s;
    const landing = a && a.landing ? a.landing : 'clean';
    s.attemptSeq++;
    // v0.9.5: S.K.A.T.E. / S.K.8. rotation cap (3x flips / 1080 deg spins): clamp before recording, so the capped trick is what is
    // shown on the banner, selected, submitted and matched.
    const cap = capOf(a);
    const nm = cap && landing !== 'bail' ? cap.name : (a && a.name);   // bails keep 'BAILED'
    const tried = a && a.attempt ? String(cap && cap.capped ? cap.name : a.attempt) : null;
    const att = { id: s.attemptSeq, n: s.attempts.length + 1, name: String(canon(nm || '?')), landing,
      airMs: a && a.airMs != null ? Math.round(a.airMs) : null, tried: tried ? String(canon(tried)) : null,
      match: s.role === 'match' && landing !== 'bail' && inChallenge(s, nm) };
    if (cap && cap.capped && landing !== 'bail') { att.capped = true; att.original = String(canon(cap.original)); }
    s.attempts.push(att);
    return s;
  }

  function setSelection(s, ids) {
    s.selectedIds = ids;
    s.selected = ids.length ? ids[ids.length - 1] : null;    // v0.8.0 compatibility: the most recently selected banner
  }

  // tap a landed banner: toggle it. With N = 1 (Easy) tapping another banner switches the single selection (v0.8.0 behaviour);
  // with N > 1 at most N banners can be selected at once (a further tap is ignored until one is deselected).
  function select(s, id) {
    if (!canSelect(s)) return s;
    const a = s.attempts.find(x => x.id === id);
    if (!isLanded(a)) return s;
    s = clone(s);
    const N = required(s);
    let ids = selectedIds(s).filter(x => { const q = s.attempts.find(y => y.id === x); return isLanded(q); });
    if (ids.indexOf(id) >= 0) ids = ids.filter(x => x !== id);
    else if (N === 1) ids = [id];
    else if (ids.length < N) ids.push(id);
    setSelection(s, ids);
    return s;
  }

  function awardLetter(s, who, why) {
    const L = lettersOf_word(s);   // v0.9.2: S K A T E, or S K 8 in a S.K.8. match
    s.players[who].letters = Math.min(L.length, s.players[who].letters + 1);
    const letter = L[s.players[who].letters - 1];
    if (s.players[who].letters >= L.length) { s.winner = other(who); s.phase = 'over'; }
    return letter;
  }

  function finish(s, result) {
    s.result = result; s.selected = null; s.selectedIds = [];
    s.log.push(Object.assign({ turnNo: s.turnNo }, result));
    if (s.winner == null) s.phase = 'result';
    return s;
  }

  // validate N distinct landed attempt ids; returns the attempts (in the given order) or null
  function pickAttempts(s, ids, N) {
    if (ids == null) return null;
    if (!Array.isArray(ids)) ids = [ids];
    ids = ids.map(Number);
    if (ids.length !== N || new Set(ids).size !== N) return null;
    const out = ids.map(id => s.attempts.find(a => a.id === id));
    return out.every(isLanded) ? out : null;
  }

  // setter submits N landed tricks -> the challenge
  function submitSet(s, ids) {
    if (!canSelect(s) || s.role !== 'set') return s;
    const N = required(s);
    const picks = pickAttempts(s, ids === undefined ? selectedIds(s) : ids, N);
    if (!picks) return s;
    s = clone(s);
    const me = s.turn, names = picks.map(a => a.name), defender = other(me);
    s.challengeTricks = names; s.challenge = N === 1 ? names[0] : joinTricks(names);
    finish(s, { type: 'set', by: me, trick: s.challenge, tricks: names.slice(), next: defender });
    s.role = 'match'; s.turn = defender;
    return s;
  }

  // defender submits N landed tricks -> multiset match against the challenge
  function submitMatch(s, ids) {
    if (!canSelect(s) || s.role !== 'match') return s;
    const N = required(s);
    const picks = pickAttempts(s, ids === undefined ? selectedIds(s) : ids, N);
    if (!picks) return s;
    s = clone(s);
    const me = s.turn, names = picks.map(a => a.name), targets = challengeList(s), trick = N === 1 ? targets[0] : joinTricks(targets);
    if (multisetMatch(names, targets)) {
      finish(s, { type: 'matched', by: me, setter: s.setter, trick, tricks: targets.slice(), submittedTricks: names.slice(), next: me });
      s.setter = me; s.turn = me; s.role = 'set'; s.challenge = null; s.challengeTricks = [];     // clean match: matcher sets next
      return s;
    }
    const setter = s.setter;
    const letter = awardLetter(s, me, 'wrong');
    finish(s, { type: 'letter', by: me, letter, reason: 'wrong', submitted: N === 1 ? names[0] : joinTricks(names), submittedTricks: names.slice(),
      trick, tricks: targets.slice(), next: setter });
    s.turn = setter; s.role = 'set'; s.challenge = null; s.challengeTricks = [];
    return s;
  }

  // submit the selected landed trick(s)
  function submit(s) { return s.role === 'set' ? submitSet(s) : submitMatch(s); }

  // 30 s window over
  function timeUp(s) {
    s = clone(s);
    if (s.phase !== 'recording') return s;
    const N = required(s), n = landed(s).length;
    if (n >= N) { s.phase = 'review'; return s; }
    if (n === 0) return noTrick(s, true);
    // v0.8.4: landed something, but fewer than the N tricks this difficulty needs
    const me = s.turn;
    if (s.role === 'set') {
      const nxt = other(me);
      finish(s, { type: 'failedSet', by: me, timedOut: true, landed: n, need: N, next: nxt });
      s.setter = nxt; s.turn = nxt; s.role = 'set'; s.challenge = null; s.challengeTricks = [];
      return s;
    }
    const setter = s.setter, targets = challengeList(s);
    const letter = awardLetter(s, me, 'none');
    finish(s, { type: 'letter', by: me, letter, reason: 'none', submitted: null, trick: N === 1 ? targets[0] : joinTricks(targets), tricks: targets.slice(),
      next: setter, timedOut: true, landed: n, need: N });
    s.turn = setter; s.role = 'set'; s.challenge = null; s.challengeTricks = [];
    return s;
  }

  // no (usable) trick: "Pass set" / "Take a Letter" / timeout with nothing landed
  function noTrick(s, timedOut) {
    if (s.phase !== 'review' && s.phase !== 'recording') return s;
    s = clone(s);
    const me = s.turn, N = required(s);
    if (s.role === 'set') {
      const nxt = other(me);
      finish(s, { type: 'failedSet', by: me, timedOut: !!timedOut, landed: landed(s).length, need: N, next: nxt });
      s.setter = nxt; s.turn = nxt; s.role = 'set'; s.challenge = null; s.challengeTricks = [];
      return s;
    }
    const setter = s.setter, targets = challengeList(s);
    const letter = awardLetter(s, me, 'none');
    finish(s, { type: 'letter', by: me, letter, reason: 'none', submitted: null, trick: N === 1 ? targets[0] : joinTricks(targets), tricks: targets.slice(),
      next: setter, timedOut: !!timedOut });
    s.turn = setter; s.role = 'set'; s.challenge = null; s.challengeTricks = [];
    return s;
  }

  // failed set -> Try Again (solo / calibration testing): same setter sets again
  function retrySet(s) {
    s = clone(s);
    if (s.phase !== 'result' || !s.result || s.result.type !== 'failedSet') return s;
    const me = s.result.by;
    s.setter = me; s.turn = me; s.role = 'set'; s.challenge = null; s.challengeTricks = []; s.phase = 'ready'; s.result = null; s.attempts = [];
    return s;
  }

  // result -> ready for the next turn
  function nextTurn(s) {
    s = clone(s);
    if (s.phase !== 'result') return s;
    s.phase = 'ready'; s.result = null; s.attempts = []; s.selected = null; s.selectedIds = [];
    return s;
  }

  // New Match / Play Again: back to the lobby, keep the names, the difficulty and (v0.9.2) the game length
  function reset(s) { return create([s.players[0].name, s.players[1].name], s.difficulty, wordOf(s)); }

  // headline for the ready screen
  function turnLabel(s) {
    const who = playerName(s, s.turn), N = required(s);
    if (s.role === 'set') return N === 1 ? who + ' — Set a trick' : who + ' — Set ' + N + ' tricks';
    const list = challengeList(s);
    return who + ' — Match: ' + joinTricks(list).toUpperCase();
  }

  function difficultyBadge(s) {
    const d = DIFFICULTIES[s.difficulty] ? s.difficulty : 'easy', N = DIFFICULTIES[d];
    return d.toUpperCase() + ' · ' + N + (N === 1 ? ' TRICK' : ' TRICKS');
  }

  function toJSON(s) { return JSON.stringify(s); }
  function fromJSON(j) {
    const o = typeof j === 'string' ? JSON.parse(j) : clone(j);
    if (!o || o.schema !== SCHEMA || !Array.isArray(o.players) || o.players.length !== 2) throw new Error('not a S.K.A.T.E. state');
    // v0.8.4: hydrate v0.8.0-v0.8.3 saves (single-trick, no difficulty) as Easy
    if (!DIFFICULTIES[o.difficulty]) o.difficulty = 'easy';
    o.tricksRequired = DIFFICULTIES[o.difficulty];
    // v0.9.2: saves / links from before v0.9.2 have no word -> full S.K.A.T.E.
    o.word = WORDS[o.word] ? o.word : 'skate';
    const mx = WORDS[o.word].max;
    o.players.forEach(p => { if (p) p.letters = Math.max(0, Math.min(mx, p.letters | 0)); });
    if (!Array.isArray(o.challengeTricks)) o.challengeTricks = o.challenge ? [String(o.challenge)] : [];
    if (!o.challengeTricks.length && o.challenge) o.challengeTricks = [String(o.challenge)];
    if (!Array.isArray(o.selectedIds)) o.selectedIds = o.selected != null ? [o.selected] : [];
    if (!Array.isArray(o.attempts)) o.attempts = [];
    if (!Array.isArray(o.log)) o.log = [];
    // v0.8.4: canonical trick names in saved matches (legacy "360 Shove-It" -> "360 Pop Shove-It")
    const cn = x => (typeof x === 'string' ? canon(x) : x);
    const cnl = l => Array.isArray(l) ? l.map(cn) : l;
    o.attempts.forEach(a => { if (a) { a.name = cn(a.name); if (a.tried) a.tried = cn(a.tried); } });
    // v0.9.5: saved matches never keep a trick above the 3x / 1080 deg cap
    o.attempts.forEach(a => { if (!a) return; const c = capOf(a.name); if (c && c.capped) { a.capped = true; a.original = a.original || String(a.name); a.name = cn(c.name); } if (a.tried) a.tried = capName(a.tried); });
    o.challengeTricks = cnl(o.challengeTricks).map(capName);
    if (o.challenge != null) o.challenge = o.challengeTricks.length > 1 ? joinTricks(o.challengeTricks) : capName(cn(o.challenge));
    o.log.forEach(x => { if (!x) return; ['trick', 'submitted'].forEach(k => { if (typeof x[k] === 'string') x[k] = capJoined(x[k].split(' · ').map(cn).join(' · ')); });
      ['tricks', 'submittedTricks'].forEach(k => { if (Array.isArray(x[k])) x[k] = cnl(x[k]).map(capName); }); });
    if (o.result) { const x = o.result; ['trick', 'submitted'].forEach(k => { if (typeof x[k] === 'string') x[k] = capJoined(x[k].split(' · ').map(cn).join(' · ')); });
      ['tricks', 'submittedTricks'].forEach(k => { if (Array.isArray(x[k])) x[k] = cnl(x[k]).map(capName); }); }
    return o;
  }

  SG.skateMode = { LETTERS, WORDS, SCHEMA, wordOf, wordLetters: lettersOf_word, lettersFor: lettersOf_word, maxLetters, wordLabel, letterFor, hasLost, setWord, DIFFICULTIES, DIFFICULTY_LABELS, create, setNames, setDifficulty, start, beginCountdown, cancelCountdown, go, addAttempt, select,
    submit, submitSet, submitMatch, timeUp, noTrick, retrySet, nextTurn, reset, turnLabel, difficultyBadge, playerName, lettersOf, landed, isLanded, matches,
    canSelect, other, required, challengeList, selectedIds, selectedAttempts, multisetMatch, coverTargets, joinTricks, toJSON, fromJSON };
  if (typeof module !== 'undefined') module.exports = SG.skateMode;
})(typeof window !== 'undefined' ? window : globalThis);
