/* v0.9.0 S.K.A.T.E. Phase 2: shareable turn links (pure codec, no DOM).
 * A finished turn in a SEND LINK match is packed into a compact JSON object with short keys, UTF-8 base64url encoded and put on
 * the game URL as ?skate=<token> (the #skate=<token> form is also accepted when a link arrives with a hash).
 *
 *   v    schema version (1)
 *   id   short random match id (6 chars)
 *   t    turn counter (number of finished turns); an older link of the same match has a smaller t
 *   d    difficulty 'e' | 'm' | 'h'
 *   p    [player1Name, player2Name]   (index 0 = the player who started the match and sets first)
 *   l    [player1Letters, player2Letters]  0..5
 *   s    setter index 0 | 1
 *   a    index of the player whose turn it is NOW (0 | 1)
 *   r    role of that player: 'set' | 'match' | 'over'
 *   c    canonical challenge trick names (only while r === 'match')
 *   w    winner index (only while r === 'over')
 *   last what the sender just did: { w: who, a: 'set'|'match_ok'|'match_fail'|'set_fail'|'win', k: tricks, x: submitted, L: letter }
 *   g    match log (victory card only): [[type, who, tricks, extra], ...]
 *
 * Trick names travel as small integer codes when they are known tricks (unknown names travel as strings), and decode()
 * normalises every name with SG.canonicalTrickName(). decode() never throws: bad input returns { ok: false, error }.
 */
(function (g) {
  'use strict';
  const SG = g.SG || (g.SG = {});
  const SCHEMA = 1;
  const PARAM = 'skate';
  const DIFF_CODE = { easy: 'e', medium: 'm', hard: 'h' };
  const DIFF_NAME = { e: 'easy', m: 'medium', h: 'hard' };
  const NEED = { e: 1, m: 2, h: 3 };
  const LETTERS = ['S', 'K', 'A', 'T', 'E'];
  // v0.9.2: game length. Encoded as m: 'sk8' for the short 3-letter S.K.8. game; omitted for full S.K.A.T.E. so v0.9.0/v0.9.1 links stay identical.
  const WORD_LETTERS = { skate: ['S', 'K', 'A', 'T', 'E'], sk8: ['S', 'K', '8'] };
  const wordLetters = w => WORD_LETTERS[w] || WORD_LETTERS.skate;
  const ACTIONS = ['set', 'match_ok', 'match_fail', 'set_fail', 'win'];
  const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
  const MAX_TOKEN = 4000;

  // fixed code table (append only: codes are part of the link format)
  const TRICK_CODES = ['Ollie', 'Pop Shove-It', 'Frontside Pop Shove-It', '360 Pop Shove-It', 'Frontside 360 Pop Shove-It', 'Kickflip', 'Heelflip',
    'Varial Kickflip', 'Varial Heelflip', 'Hardflip', 'Inward Heelflip', '360 Flip', 'Laser Flip', 'Double Kickflip', 'Double Heelflip',
    'Triple Kickflip', 'Triple Heelflip', '540 Pop Shove-It', 'Frontside 540 Pop Shove-It', '720 Pop Shove-It', 'Frontside 720 Pop Shove-It',
    '540 Kickflip', '720 Heelflip', 'Impossible'];
  const canon = s => (SG.canonicalTrickName ? SG.canonicalTrickName(s) : s);
  const cleanName = s => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);

  function newId() {
    const out = [];
    try {
      const buf = new Uint8Array(6);
      (g.crypto || require('crypto').webcrypto).getRandomValues(buf);
      for (let i = 0; i < 6; i++) out.push(ID_ALPHABET[buf[i] % ID_ALPHABET.length]);
    } catch (e) { for (let i = 0; i < 6; i++) out.push(ID_ALPHABET[Math.floor(Math.random() * ID_ALPHABET.length)]); }
    return out.join('');
  }

  // ---------- base64url (UTF-8) ----------
  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    const s = unescape(encodeURIComponent(str)), a = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  }
  function bytesUtf8(bytes) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(s));
  }
  function b64urlEncode(str) {
    const bytes = utf8Bytes(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(tok) {
    if (!/^[A-Za-z0-9_-]+$/.test(tok)) throw new Error('bad chars');
    let b64 = tok.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    let bytes;
    if (typeof atob === 'function') { const bin = atob(b64); bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); }
    else bytes = new Uint8Array(Buffer.from(b64, 'base64'));
    return bytesUtf8(bytes);
  }

  // v0.9.5: S.K.A.T.E. rotation cap - links never carry / accept a trick above 3x flips / 1080 deg spins
  const capN = x => (SG.capTrickName && typeof x === 'string' ? SG.capTrickName(x) : x);
  const encTrick = name => { const c = capN(canon(name)); const i = TRICK_CODES.indexOf(c); return i >= 0 ? i : String(c); };
  function decTrick(x) {
    if (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < TRICK_CODES.length) return TRICK_CODES[x];
    if (typeof x === 'string' && x.trim() && x.length <= 40) return String(capN(canon(x.replace(/\s+/g, ' ').trim())));
    return null;
  }
  const encList = l => (l || []).map(encTrick);
  function decList(l, max) {
    if (!Array.isArray(l) || l.length > (max || 3)) return null;
    const out = l.map(decTrick);
    return out.every(x => typeof x === 'string' && x) ? out : null;
  }

  const isIdx = x => x === 0 || x === 1;
  const isInt = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;

  // ---------- payload <-> match state ----------
  // s: S.K.A.T.E. state (src/skate-mode.js) sitting on a result / over screen in a SEND LINK match.
  // meta: { id, t } ; last: the summary of the turn that just finished (built by the UI from s.result).
  function payloadFromState(s, meta, last) {
    const d = DIFF_CODE[s.difficulty] || 'e';
    const over = s.phase === 'over' || s.winner != null;
    const p = { v: SCHEMA, id: meta.id, t: meta.t, d, p: [cleanName(s.players[0].name) || 'Player 1', cleanName(s.players[1].name) || 'Player 2'],
      l: [s.players[0].letters | 0, s.players[1].letters | 0], s: s.setter, a: over ? (s.winner != null ? s.winner : s.turn) : s.turn,
      r: over ? 'over' : s.role };
    if (!over && s.role === 'match') p.c = encList(challengeOf(s));
    if (over) p.w = s.winner;
    if (s.word === 'sk8') p.m = 'sk8';   // v0.9.2
    if (last) p.last = packLast(last);
    if (over && Array.isArray(s.log) && s.log.length) p.g = s.log.slice(-40).map(packLog);
    return p;
  }
  const challengeOf = s => Array.isArray(s.challengeTricks) && s.challengeTricks.length ? s.challengeTricks : (s.challenge ? [s.challenge] : []);

  function packLast(x) {
    const o = { w: x.who, a: x.action };
    if (x.tricks && x.tricks.length) o.k = encList(x.tricks);
    if (x.submitted && x.submitted.length) o.x = encList(x.submitted);
    if (x.letter) o.L = x.letter;
    if (x.landed != null) o.n = x.landed;
    return o;
  }
  const LOG_TYPES = { set: 0, matched: 1, failedSet: 2, letter: 3 };
  const LOG_NAMES = ['set', 'matched', 'failedSet', 'letter'];
  function packLog(x) {
    const row = [LOG_TYPES[x.type] != null ? LOG_TYPES[x.type] : 0, x.by | 0, encList(Array.isArray(x.tricks) ? x.tricks : (x.trick ? String(x.trick).split(' · ') : []))];
    if (x.type === 'letter') row.push(x.letter || '', x.reason === 'wrong' ? encList(Array.isArray(x.submittedTricks) ? x.submittedTricks : (x.submitted ? [x.submitted] : [])) : 0);
    return row;
  }

  function encodePayload(p) { return b64urlEncode(JSON.stringify(p)); }
  function encode(s, meta, last) { return encodePayload(payloadFromState(s, meta, last)); }

  // build a share URL on the given base (location.href without query / hash)
  function url(base, token) { return String(base).split('#')[0].split('?')[0] + '?' + PARAM + '=' + token; }

  // find a token in a URL / search / hash string. Returns { token, source } or null.
  function tokenFromUrl(href) {
    const str = String(href || '');
    let search = '', hash = '';
    const hi = str.indexOf('#');
    const beforeHash = hi >= 0 ? str.slice(0, hi) : str;
    if (hi >= 0) hash = str.slice(hi + 1);
    const qi = beforeHash.indexOf('?');
    search = qi >= 0 ? beforeHash.slice(qi + 1) : (/^[^=]*$/.test(beforeHash) && beforeHash.indexOf('=') >= 0 ? beforeHash : '');
    const pick = q => { const m = new RegExp('(?:^|&)' + PARAM + '=([^&]*)').exec(q || ''); return m ? m[1] : null; };
    let t = pick(search);
    if (t != null) return { token: t, source: 'query' };
    t = pick(hash) ;                                   // #skate=...
    if (t == null) { const qi2 = hash.indexOf('?'); if (qi2 >= 0) t = pick(hash.slice(qi2 + 1)); }   // #/?skate=...
    if (t != null) return { token: t, source: 'hash' };
    return null;
  }

  // ---------- validation ----------
  function fail(error) { return { ok: false, error }; }

  function decode(token) {
    try {
      if (token == null) return fail('empty');
      token = String(token).trim();
      try { token = decodeURIComponent(token); } catch (e) { /* keep raw */ }
      if (!token) return fail('empty');
      if (token.length > MAX_TOKEN) return fail('too long');
      let json;
      try { json = b64urlDecode(token); } catch (e) { return fail('not a S.K.A.T.E. link'); }
      let p;
      try { p = JSON.parse(json); } catch (e) { return fail('damaged link'); }
      return validate(p);
    } catch (e) { return fail('unreadable link'); }
  }

  function validate(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return fail('damaged link');
    if (p.v !== SCHEMA) return fail(typeof p.v === 'number' && p.v > SCHEMA ? 'newer version' : 'unknown version');
    if (typeof p.id !== 'string' || !/^[a-z0-9]{4,12}$/i.test(p.id)) return fail('bad match id');
    if (!isInt(p.t, 0, 100000)) return fail('bad turn number');
    if (!DIFF_NAME[p.d]) return fail('bad difficulty');
    if (!Array.isArray(p.p) || p.p.length !== 2 || !p.p.every(x => typeof x === 'string')) return fail('bad player names');
    if (p.m != null && p.m !== 'sk8' && p.m !== 'skate') return fail('bad game length');
    const word = p.m === 'sk8' ? 'sk8' : 'skate', WL = wordLetters(word), MAXL = WL.length;
    if (!Array.isArray(p.l) || p.l.length !== 2 || !p.l.every(x => isInt(x, 0, MAXL))) return fail('bad letters');
    if (!isIdx(p.s) || !isIdx(p.a)) return fail('bad player index');
    if (['set', 'match', 'over'].indexOf(p.r) < 0) return fail('bad role');
    const N = NEED[p.d];
    const out = { v: SCHEMA, id: p.id, t: p.t, difficulty: DIFF_NAME[p.d], players: [cleanName(p.p[0]) || 'Player 1', cleanName(p.p[1]) || 'Player 2'],
      letters: [p.l[0], p.l[1]], word, setter: p.s, active: p.a, role: p.r, challenge: [], winner: null, last: null, log: [] };
    if (p.r === 'match') {
      out.challenge = decList(p.c, 3);
      if (!out.challenge || out.challenge.length !== N) return fail('bad challenge');
      if (p.a === p.s) return fail('bad turn');
    } else if (p.c != null && !(Array.isArray(p.c) && p.c.length === 0)) return fail('bad challenge');
    if (p.r === 'set' && p.a !== p.s) return fail('bad turn');
    const full = p.l[0] === MAXL || p.l[1] === MAXL;
    if (p.r === 'over') {
      if (!isIdx(p.w)) return fail('bad winner');
      if (p.l[1 - p.w] !== MAXL || p.l[p.w] === MAXL) return fail('bad letters');
      out.winner = p.w;
    } else if (full) return fail('bad letters');
    if (p.last != null) {
      const L = p.last;
      if (typeof L !== 'object' || Array.isArray(L) || !isIdx(L.w) || ACTIONS.indexOf(L.a) < 0) return fail('bad summary');
      const last = { who: L.w, action: L.a, tricks: [], submitted: [], letter: null, landed: null };
      if (L.k != null) { last.tricks = decList(L.k, 3); if (!last.tricks) return fail('bad summary'); }
      if (L.x != null) { last.submitted = decList(L.x, 3); if (!last.submitted) return fail('bad summary'); }
      if (L.L != null) { if (WL.indexOf(L.L) < 0) return fail('bad summary'); last.letter = L.L; }
      if (L.n != null) { if (!isInt(L.n, 0, 50)) return fail('bad summary'); last.landed = L.n; }
      out.last = last;
    }
    if (p.g != null) {
      if (!Array.isArray(p.g) || p.g.length > 60) return fail('bad log');
      for (const row of p.g) {
        if (!Array.isArray(row) || !isInt(row[0], 0, 3) || !isIdx(row[1])) return fail('bad log');
        const tricks = decList(row[2] || [], 3); if (!tricks) return fail('bad log');
        const e = { type: LOG_NAMES[row[0]], by: row[1], tricks, trick: tricks.join(' · ') };
        if (e.type === 'letter') {
          e.letter = WL.indexOf(row[3]) >= 0 ? row[3] : '';
          if (Array.isArray(row[4])) { const sub = decList(row[4], 3); if (!sub) return fail('bad log'); e.submittedTricks = sub; e.submitted = sub.join(' · '); e.reason = 'wrong'; }
          else e.reason = 'none';
        }
        out.log.push(e);
      }
    }
    return { ok: true, link: out };
  }

  // decoded link -> S.K.A.T.E. state ready for the receiving player (phase 'ready', or 'over')
  function stateFromLink(link, M) {
    const s = M.create(link.players, link.difficulty, link.word === 'sk8' ? 'sk8' : 'skate');   // v0.9.2: keep the game length
    s.mode = 'link';
    s.players[0].letters = link.letters[0]; s.players[1].letters = link.letters[1];
    s.setter = link.setter; s.turn = link.active; s.role = link.role === 'over' ? 'set' : link.role;
    s.started = true;
    s.linkId = link.id; s.linkT = link.t;
    if (link.role === 'match') { s.challengeTricks = link.challenge.slice(); s.challenge = s.challengeTricks.length === 1 ? s.challengeTricks[0] : s.challengeTricks.join(' · '); s.role = 'match'; }
    else { s.challengeTricks = []; s.challenge = null; }
    s.log = (link.log || []).map(x => Object.assign({}, x));
    if (link.role === 'over') { s.phase = 'over'; s.winner = link.winner; s.role = 'set'; }
    else s.phase = 'ready';
    return s;
  }

  SG.skateLink = { SCHEMA, PARAM, WORD_LETTERS, TRICK_CODES, DIFF_CODE, DIFF_NAME, newId, encode, encodePayload, payloadFromState, decode, validate, tokenFromUrl, url,
    stateFromLink, b64urlEncode, b64urlDecode };
  if (typeof module !== 'undefined') module.exports = SG.skateLink;
})(typeof window !== 'undefined' ? window : globalThis);
