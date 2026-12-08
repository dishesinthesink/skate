/* Persist the rolling sensor buffer + toss summaries in IndexedDB so they survive a reload (Safari can evict a background tab). */
(function (g) {
  const SG = g.SG || (g.SG = {});
  const DB = 'skatephone', STORE = 'sessions', KEY = 'last';
  function open() {
    return new Promise((res, rej) => {
      if (!g.indexedDB) return rej(new Error('no IndexedDB'));
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function save(obj) {
    try { const db = await open(); return await new Promise((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(obj, KEY); tx.oncomplete = () => res(true); tx.onerror = () => rej(tx.error); }); }
    catch (e) { return false; }
  }
  async function load() {
    try { const db = await open(); return await new Promise((res, rej) => { const tx = db.transaction(STORE, 'readonly'); const q = tx.objectStore(STORE).get(KEY); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); }); }
    catch (e) { return null; }
  }
  // v0.5: the whole-session store lives under its own key; the v0.3/v0.4 rolling-buffer snapshot ('last') is no longer written
  function put(key, obj) {
    return open().then(db => new Promise((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); if (obj == null) tx.objectStore(STORE).delete(key); else tx.objectStore(STORE).put(obj, key); tx.oncomplete = () => res(true); tx.onerror = () => rej(tx.error); })).catch(() => false);
  }
  function get(key) {
    return open().then(db => new Promise((res, rej) => { const tx = db.transaction(STORE, 'readonly'); const q = tx.objectStore(STORE).get(key); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); })).catch(() => null);
  }
  SG.persist = { save, load, put, get, saveSession: o => put('session', o), loadSession: () => get('session'), dropLegacy: () => put(KEY, null) };
})(typeof window !== 'undefined' ? window : globalThis);
