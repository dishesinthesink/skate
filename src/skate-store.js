/* v0.9.1 S.K.A.T.E. multi-game store: a dictionary of saved matches in localStorage.
 * Pure data helpers (no DOM). The UI (skate-mode-ui.js) reads / writes through this module.
 *
 * Layout (key skatephone.skate.games.v1):
 *   { schema: 1, activeId: <id|null>, view: 'match' | 'lobby' | 'games', draft: <lobby record|null>,
 *     matches: { <id>: { id, state, resume, lobbyPlay, notice, incoming, createdAt, updatedAt } } }
 *
 * - Every match has a stable 6-char id: link matches use their link id (S.linkId), local Pass & Play matches get a
 *   generated id (S.gid).
 * - A v0.8 / v0.9 single-match save (key skatephone.skate.v1) is migrated once into the store, so an in-progress game survives
 *   the update. The legacy key keeps being written as a mirror of the open match (harmless for older versions).
 * - Cap: at most MAX (30) matches; finished matches are dropped first (oldest updated first), then the oldest active ones.
 * - Order: active (unfinished) matches first, then finished; newest updated first within each group.
 */
(function (g) {
  'use strict';
  const SG = g.SG || (g.SG = {});
  const KEY = 'skatephone.skate.games.v1';
  const LEGACY_KEY = 'skatephone.skate.v1';
  const SCHEMA = 1;
  const MAX = 30;
  const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
  const clone = o => JSON.parse(JSON.stringify(o));

  function newId() {
    const out = [];
    try {
      const buf = new Uint8Array(6);
      (g.crypto || require('crypto').webcrypto).getRandomValues(buf);
      for (let i = 0; i < 6; i++) out.push(ALPHABET[buf[i] % ALPHABET.length]);
    } catch (e) { for (let i = 0; i < 6; i++) out.push(ALPHABET[Math.floor(Math.random() * ALPHABET.length)]); }
    return out.join('');
  }
  const validId = s => typeof s === 'string' && /^[a-z0-9]{4,12}$/.test(s);
  const empty = () => ({ schema: SCHEMA, activeId: null, view: 'match', draft: null, matches: {} });
  const isStarted = s => !!s && !!s.started && s.phase !== 'lobby';
  const isFinished = rec => !!rec && !!rec.state && (rec.state.phase === 'over' || rec.state.winner != null);

  // stable id for a state (assigns one if missing). Mutates s.
  function idOf(s) {
    if (!s) return null;
    if (s.mode === 'link' && validId(s.linkId)) { s.gid = s.linkId; return s.linkId; }
    if (validId(s.gid)) return s.gid;
    if (validId(s.linkId)) { s.gid = s.linkId; return s.linkId; }
    s.gid = newId();
    return s.gid;
  }

  function normaliseRecord(id, r) {
    if (!r || typeof r !== 'object' || !r.state || typeof r.state !== 'object') return null;
    return { id, state: r.state, resume: r.resume || null, lobbyPlay: r.lobbyPlay === 'link' ? 'link' : 'local',
      notice: r.notice && typeof r.notice.text === 'string' ? r.notice : null, incoming: !!r.incoming,
      createdAt: +r.createdAt || +r.updatedAt || 0, updatedAt: +r.updatedAt || 0 };
  }

  // parse a stored store object; returns null if unusable
  function parse(raw) {
    let o;
    try { o = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return null; }
    if (!o || o.schema !== SCHEMA || !o.matches || typeof o.matches !== 'object') return null;
    const st = empty();
    for (const id of Object.keys(o.matches)) {
      if (!validId(id)) continue;
      const r = normaliseRecord(id, o.matches[id]);
      if (r) st.matches[id] = r;
    }
    st.activeId = validId(o.activeId) && st.matches[o.activeId] ? o.activeId : null;
    st.view = ['match', 'lobby', 'games'].indexOf(o.view) >= 0 ? o.view : 'match';
    if (o.draft && o.draft.state) st.draft = normaliseRecord('draft', o.draft);
    return st;
  }

  // migrate a v0.8 / v0.9 legacy single-match save ({ state, resume, lobbyPlay, notice, incoming })
  function migrateLegacy(raw, now) {
    const st = empty();
    let o;
    try { o = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return { store: st, migrated: false }; }
    if (!o || !o.state || typeof o.state !== 'object') return { store: st, migrated: false };
    const rec = normaliseRecord('x', { state: o.state, resume: o.resume, lobbyPlay: o.lobbyPlay, notice: o.notice, incoming: o.incoming, createdAt: now, updatedAt: now });
    if (!rec) return { store: st, migrated: false };
    if (isStarted(rec.state)) {
      const id = idOf(rec.state);
      rec.id = id;
      st.matches[id] = rec;
      st.activeId = id;
      st.view = 'match';
    } else {
      st.draft = rec;
      st.view = 'lobby';
    }
    return { store: st, migrated: true };
  }

  // load from a localStorage-like object; migrates the legacy key when the store does not exist yet
  function load(ls, now) {
    now = now || Date.now();
    let raw = null, legacy = null;
    try { raw = ls.getItem(KEY); } catch (e) { /* ignore */ }
    const st = raw ? parse(raw) : null;
    if (st) return { store: st, migrated: false };
    try { legacy = ls.getItem(LEGACY_KEY); } catch (e) { /* ignore */ }
    if (legacy) return migrateLegacy(legacy, now);
    return { store: empty(), migrated: false };
  }
  function save(ls, store) { try { ls.setItem(KEY, JSON.stringify(store)); } catch (e) { /* ignore */ } }

  // insert / update a match record. rec = { state, resume, lobbyPlay, notice, incoming }
  function put(store, rec, now) {
    now = now || Date.now();
    const s = rec.state;
    if (!isStarted(s)) return null;
    const id = idOf(s);
    const prev = store.matches[id];
    store.matches[id] = { id, state: clone(s), resume: rec.resume || null, lobbyPlay: rec.lobbyPlay === 'link' ? 'link' : 'local',
      notice: rec.notice ? clone(rec.notice) : null, incoming: !!rec.incoming,
      createdAt: prev ? prev.createdAt : now, updatedAt: now };
    prune(store);
    return id;
  }
  function get(store, id) { const r = store.matches[id]; return r ? clone(r) : null; }
  function remove(store, id) {
    if (!store.matches[id]) return false;
    delete store.matches[id];
    if (store.activeId === id) store.activeId = null;
    return true;
  }
  function count(store) { return Object.keys(store.matches).length; }

  function list(store) {
    return Object.keys(store.matches).map(id => store.matches[id]).sort((a, b) => {
      const fa = isFinished(a) ? 1 : 0, fb = isFinished(b) ? 1 : 0;
      if (fa !== fb) return fa - fb;
      return (b.updatedAt - a.updatedAt) || (b.createdAt - a.createdAt);
    }).map(clone);
  }

  function prune(store) {
    while (count(store) > MAX) {
      const all = Object.keys(store.matches).map(id => store.matches[id]).filter(r => r.id !== store.activeId);
      if (!all.length) break;
      all.sort((a, b) => { const fa = isFinished(a) ? 0 : 1, fb = isFinished(b) ? 0 : 1; if (fa !== fb) return fa - fb; return a.updatedAt - b.updatedAt; });
      delete store.matches[all[0].id];
    }
  }

  SG.skateStore = { KEY, LEGACY_KEY, SCHEMA, MAX, newId, idOf, parse, migrateLegacy, load, save, put, get, remove, count, list, prune, isStarted, isFinished, empty };
  if (typeof module !== 'undefined') module.exports = SG.skateStore;
})(typeof window !== 'undefined' ? window : globalThis);
