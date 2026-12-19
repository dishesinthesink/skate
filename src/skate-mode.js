/* v0.8.0 S.K.A.T.E. mode: pure game state machine + rules (no DOM, no timers).
 * State is a plain JSON-serialisable object (players, letters, setter, whose turn, active challenge, phase, recorded attempts,
 * log, winner), so Phase 2 (challenge links) can serialise / hydrate it with toJSON() / fromJSON().
 *
 * Rules (classic S.K.A.T.E., 2 players, pass-and-play):
 *  - The SETTER lands a trick and submits it -> it becomes the challenge; the other player must MATCH it.
 *  - Setter lands nothing while setting -> the set passes to the other player, nobody gets a letter.
 *  - Defender submits the challenge trick -> CLEAN MATCH: no letter. The matcher becomes the new setter (they set next).
 *  - Defender submits a different trick, gives up ("Take a Letter") or lands nothing -> defender gets the next letter
 *    (S, K, A, T, E) and the setter sets again.
 *  - 5 letters = S.K.A.T.E. -> the other player wins.
 *
 * Phases: lobby -> ready -> countdown -> recording -> (review) -> result -> ready ... -> over
 *   ready     : waiting for the player to tap GET READY
 *   countdown : 3, 2, 1 (UI timer)
 *   recording : GO + 30 s window; landed tosses are collected as attempts
 *   review    : time is up and at least one trick was landed: banners stay selectable
 *   result    : outcome of the turn is shown (Pass phone to ...)
 *   over      : someone spelled S.K.A.T.E.
 */
(function (g) {
  'use strict';
  const SG = g.SG || (g.SG = {});
  const LETTERS = ['S', 'K', 'A', 'T', 'E'];
  const SCHEMA = 1;

  const clone = o => JSON.parse(JSON.stringify(o));
  const cleanName = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 16);
  const other = i => (i === 0 ? 1 : 0);
  const norm = s => String(s || '').toLowerCase().replace(/[\s\-_]+/g, '');

  function create(names) {
    const n = names || [];
    return {
      schema: SCHEMA, mode: 'local',
      players: [{ name: cleanName(n[0]) || 'Player 1', letters: 0 }, { name: cleanName(n[1]) || 'Player 2', letters: 0 }],
      setter: 0, turn: 0, role: 'set', challenge: null,
      phase: 'lobby', started: false,
      attempts: [], attemptSeq: 0, selected: null,
      result: null, winner: null, log: [], turnNo: 0
    };
  }

  const playerName = (s, i) => s.players[i].name;
  const lettersOf = (s, i) => LETTERS.slice(0, s.players[i].letters).join('');
  const isLanded = a => !!a && a.landing !== 'bail';
  const landed = s => s.attempts.filter(isLanded);
  const matches = (name, challenge) => !!challenge && norm(name) === norm(challenge);
  const canSelect = s => s.phase === 'recording' || s.phase === 'review';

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
    s.started = true; s.setter = 0; s.turn = 0; s.role = 'set'; s.challenge = null; s.phase = 'ready';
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
    s.phase = 'recording'; s.attempts = []; s.selected = null; s.turnNo++;
    return s;
  }

  // a detected toss during the window. a = { name, landing, airMs, attempt (tried trick if bailed) }
  function addAttempt(s, a) {
    s = clone(s);
    if (s.phase !== 'recording') return s;
    const landing = a && a.landing ? a.landing : 'clean';
    s.attemptSeq++;
    s.attempts.push({ id: s.attemptSeq, n: s.attempts.length + 1, name: String((a && a.name) || '?'), landing,
      airMs: a && a.airMs != null ? Math.round(a.airMs) : null, tried: a && a.attempt ? String(a.attempt) : null,
      match: s.role === 'match' && landing !== 'bail' && matches(a && a.name, s.challenge) });
    return s;
  }

  function select(s, id) {
    s = clone(s);
    if (!canSelect(s)) return s;
    const a = s.attempts.find(x => x.id === id);
    if (!isLanded(a)) return s;
    s.selected = s.selected === id ? null : id;     // tapping the selected banner again deselects it
    return s;
  }

  function awardLetter(s, who, why) {
    s.players[who].letters = Math.min(LETTERS.length, s.players[who].letters + 1);
    const letter = LETTERS[s.players[who].letters - 1];
    if (s.players[who].letters >= LETTERS.length) { s.winner = other(who); s.phase = 'over'; }
    return letter;
  }

  function finish(s, result) {
    s.result = result; s.selected = null;
    s.log.push(Object.assign({ turnNo: s.turnNo }, result));
    if (s.winner == null) s.phase = 'result';
    return s;
  }

  // submit the selected landed trick
  function submit(s) {
    s = clone(s);
    if (!canSelect(s) || s.selected == null) return s;
    const a = s.attempts.find(x => x.id === s.selected);
    if (!isLanded(a)) return s;
    const me = s.turn;
    if (s.role === 'set') {
      s.challenge = a.name;
      const defender = other(me);
      finish(s, { type: 'set', by: me, trick: a.name, next: defender });
      s.role = 'match'; s.turn = defender;
      return s;
    }
    if (matches(a.name, s.challenge)) {
      const trick = s.challenge;
      finish(s, { type: 'matched', by: me, setter: s.setter, trick, next: me });
      s.setter = me; s.turn = me; s.role = 'set'; s.challenge = null;     // clean match: matcher sets next
      return s;
    }
    const setter = s.setter, trick = s.challenge;
    const letter = awardLetter(s, me, 'wrong');
    finish(s, { type: 'letter', by: me, letter, reason: 'wrong', submitted: a.name, trick, next: setter });
    s.turn = setter; s.role = 'set'; s.challenge = null;
    return s;
  }

  // 30 s window over
  function timeUp(s) {
    s = clone(s);
    if (s.phase !== 'recording') return s;
    if (landed(s).length) { s.phase = 'review'; return s; }
    return noTrick(s, true);
  }

  // no (usable) trick: "Pass set" / "Take a Letter" / timeout with nothing landed
  function noTrick(s, timedOut) {
    if (s.phase !== 'review' && s.phase !== 'recording') return s;
    s = clone(s);
    const me = s.turn;
    if (s.role === 'set') {
      const nxt = other(me);
      finish(s, { type: 'failedSet', by: me, timedOut: !!timedOut, next: nxt });
      s.setter = nxt; s.turn = nxt; s.role = 'set'; s.challenge = null;
      return s;
    }
    const setter = s.setter, trick = s.challenge;
    const letter = awardLetter(s, me, 'none');
    finish(s, { type: 'letter', by: me, letter, reason: 'none', submitted: null, trick, next: setter, timedOut: !!timedOut });
    s.turn = setter; s.role = 'set'; s.challenge = null;
    return s;
  }

  // failed set -> Try Again (solo / calibration testing): same setter sets again
  function retrySet(s) {
    s = clone(s);
    if (s.phase !== 'result' || !s.result || s.result.type !== 'failedSet') return s;
    const me = s.result.by;
    s.setter = me; s.turn = me; s.role = 'set'; s.challenge = null; s.phase = 'ready'; s.result = null; s.attempts = [];
    return s;
  }

  // result -> ready for the next turn
  function nextTurn(s) {
    s = clone(s);
    if (s.phase !== 'result') return s;
    s.phase = 'ready'; s.result = null; s.attempts = []; s.selected = null;
    return s;
  }

  // New Match: back to the lobby, keep the names
  function reset(s) { return create([s.players[0].name, s.players[1].name]); }

  // headline for the ready screen
  function turnLabel(s) {
    const who = playerName(s, s.turn);
    return s.role === 'set' ? who + ' — Set a trick' : who + ' — Match: ' + String(s.challenge || '').toUpperCase();
  }

  function toJSON(s) { return JSON.stringify(s); }
  function fromJSON(j) {
    const o = typeof j === 'string' ? JSON.parse(j) : clone(j);
    if (!o || o.schema !== SCHEMA || !Array.isArray(o.players) || o.players.length !== 2) throw new Error('not a S.K.A.T.E. state');
    return o;
  }

  SG.skateMode = { LETTERS, SCHEMA, create, setNames, start, beginCountdown, cancelCountdown, go, addAttempt, select, submit, timeUp,
    noTrick, retrySet, nextTurn, reset, turnLabel, playerName, lettersOf, landed, isLanded, matches, canSelect, other, toJSON, fromJSON };
  if (typeof module !== 'undefined') module.exports = SG.skateMode;
})(typeof window !== 'undefined' ? window : globalThis);
