/* v0.5 session store: raw samples for EVERY detected throw / rotation burst (and the intended-trick markers), kept for the whole
 * session in addition to the 60 s rolling buffer, persisted in IndexedDB, exported (and split into several pastes if needed).
 *
 * Why: v0.4's export only had the 60 s rolling buffer (trimmed to +-1 s around events still inside that minute), so a 49-throw
 * session uploaded 40 summaries but only 110 raw rows. Each throw now gets a capture window of CAPTURE.preMs before take-off to
 * CAPTURE.postMs after the catch; overlapping windows (rapid-fire throwing) merge into one continuous segment.
 *
 * Time base: event.timeStamp (ms). It restarts at every page load ("epoch") and does not advance while iOS has the page
 * suspended, so every throw / mark / segment carries its epoch number; epochs[] has the wall-clock start of each.
 */
(function (g) {
  const SG = g.SG || (g.SG = {});
  const CAPTURE = { preMs: 500, postMs: 800, engineLeadMs: 600, mergeGapMs: 120, maxRows: 90000, maxPartChars: 3000000 };

  // row layouts come from the recorder: motion [t, iv, ax, ay, az, ux, uy, uz, alpha, beta, gamma]; orientation [t, a, b, g, abs]
  const BYTES_PER_MOTION_ROW = 70, BYTES_PER_ORI_ROW = 26, BYTES_PER_THROW = 1800, BYTES_PER_MARK = 190;

  function roundDeep(o, dec) {
    if (typeof o === 'number') { if (!isFinite(o)) return null; const k = Math.pow(10, dec); return Math.round(o * k) / k; }
    if (Array.isArray(o)) return o.map(v => roundDeep(v, dec));
    if (o && typeof o === 'object') { const r = {}; for (const k in o) r[k] = roundDeep(o[k], dec); return r; }
    return o;
  }

  class SessionStore {
    constructor() {
      this.epochs = []; this.epoch = -1; this.throws = []; this.marks = []; this.segs = []; this.pending = []; this.dirty = false; this.full = false;
      this.newEpoch({});
    }
    newEpoch(info) {
      const i = this.epochs.length;
      this.epochs.push(Object.assign({ i, startedAt: new Date().toISOString() }, info || {}));
      this.epoch = i;
    }
    // window to keep for a throw/burst record (rec.tStart/tEnd are engine times: take-off - 600 ms ... catch + postMs)
    windowOf(rec, postMs) {
      const lead = CAPTURE.engineLeadMs, post = postMs == null ? 250 : postMs;
      return { t0: rec.tStart + lead - CAPTURE.preMs, t1: rec.tEnd - post + CAPTURE.postMs };
    }
    addThrow(summary, postMs) {
      summary.epoch = this.epoch;
      const w = this.windowOf(summary, postMs);
      summary.rawWindow = { t0: +w.t0.toFixed(1), t1: +w.t1.toFixed(1) };
      this.throws.push(summary); this.pending.push({ id: summary.id, epoch: this.epoch, t0: w.t0, t1: w.t1 }); this.dirty = true;
    }
    addMark(ev) { ev.epoch = this.epoch; this.marks.push(ev); this.dirty = true; }
    // call with each motion sample time; completes capture windows whose end has arrived
    tick(t, recorder) {
      if (!this.pending.length) return;
      for (let i = this.pending.length - 1; i >= 0; i--) {
        const p = this.pending[i];
        if (p.epoch === this.epoch && t >= p.t1) { this.pending.splice(i, 1); this._finish(p, recorder); }
      }
    }
    flush(recorder) {                         // export / page hide: finish whatever has been seen so far
      for (const p of this.pending.splice(0)) if (p.epoch === this.epoch) this._finish(p, recorder);
    }
    _finish(p, recorder) {
      if (this.rowCount() >= CAPTURE.maxRows) { this.full = true; return; }
      const m = recorder.m.filter(r => r[0] >= p.t0 && r[0] <= p.t1), o = recorder.o.filter(r => r[0] >= p.t0 && r[0] <= p.t1);
      if (m.length) this._insert(p.epoch, m, o);
    }
    _insert(epoch, m, o) {
      let seg = { epoch, t0: m[0][0], t1: m[m.length - 1][0], m: m.slice(), o: o.slice() };
      for (let i = this.segs.length - 1; i >= 0; i--) {
        const s = this.segs[i];
        if (s.epoch === epoch && seg.t0 <= s.t1 + CAPTURE.mergeGapMs && seg.t1 >= s.t0 - CAPTURE.mergeGapMs) { seg = SessionStore.mergeSegs(s, seg); this.segs.splice(i, 1); }
      }
      this.segs.push(seg);
      this.segs.sort((a, b) => a.epoch - b.epoch || a.t0 - b.t0);
      this.dirty = true;
    }
    static mergeSegs(a, b) {
      const uniq = (x, y) => { const seen = new Set(), out = []; for (const r of x.concat(y)) if (!seen.has(r[0])) { seen.add(r[0]); out.push(r); } return out.sort((p, q) => p[0] - q[0]); };
      const m = uniq(a.m, b.m), o = uniq(a.o, b.o);
      return { epoch: a.epoch, t0: m[0][0], t1: m[m.length - 1][0], m, o };
    }
    rowCount() { let n = 0; for (const s of this.segs) n += s.m.length; return n; }
    stats() {
      let mrows = 0, orows = 0;
      for (const s of this.segs) { mrows += s.m.length; orows += s.o.length; }
      const bytes = mrows * BYTES_PER_MOTION_ROW + orows * BYTES_PER_ORI_ROW + this.throws.length * BYTES_PER_THROW + this.marks.length * BYTES_PER_MARK;
      const covered = this.throws.filter(t => this.hasRaw(t)).length;
      return { throws: this.throws.length, withRaw: covered, pending: this.pending.length, segments: this.segs.length, motionRows: mrows, bytes, full: this.full };
    }
    hasRaw(t) {                               // is the whole capture window of this throw present in a segment?
      const w = t.rawWindow; if (!w) return false;
      return this.segs.some(s => s.epoch === t.epoch && s.t0 <= w.t0 + 40 && s.t1 >= w.t1 - 40);
    }
    clear() { this.throws.length = 0; this.marks.length = 0; this.segs = []; this.pending = []; this.dirty = true; this.full = false; }
    toJSON() { return { v: 1, epochs: this.epochs, throws: this.throws, marks: this.marks, segs: this.segs }; }
    // merge a persisted session (from an earlier page load) in front of what this page load has so far
    restore(prev) {
      if (!prev || prev.v !== 1) return false;
      const shift = prev.epochs.length;
      this.epochs = prev.epochs.concat(this.epochs.map(e => Object.assign({}, e, { i: e.i + shift })));
      this.epoch += shift;
      for (const t of this.throws) t.epoch += shift;
      for (const t of this.marks) t.epoch += shift;
      for (const s of this.segs) s.epoch += shift;
      for (const p of this.pending) p.epoch += shift;
      this.throws.unshift.apply(this.throws, prev.throws); this.marks.unshift.apply(this.marks, prev.marks);
      this.segs = prev.segs.concat(this.segs);
      return true;
    }
  }

  // ---------- export ----------
  const MOTION_DECIMALS = [1, 4, 3, 3, 3, 3, 3, 3, 2, 2, 2];
  const ORI_DECIMALS = [1, 2, 2, 2, 0];
  const rn = (x, n) => { if (x == null || !isFinite(x)) return null; const k = Math.pow(10, n); return Math.round(x * k) / k; };
  function compactRows(rows, dec) { return rows.map(r => r.map((v, i) => Array.isArray(v) ? v.map(x => rn(x, 2)) : (typeof v === 'number' ? rn(v, dec[i] == null ? 2 : dec[i]) : v))); }

  /* segs: [{epoch,t0,t1,m,o}] -> flat motion / orientation arrays + segment index table */
  function flattenSegs(segs) {
    const motion = [], orientation = [], segments = [];
    for (const s of segs) {
      segments.push({ epoch: s.epoch, t0: s.t0, t1: s.t1, motionStart: motion.length, motionN: s.m.length, oriStart: orientation.length, oriN: s.o.length });
      for (const r of s.m) motion.push(r); for (const r of s.o) orientation.push(r);
    }
    return { motion: compactRows(motion, MOTION_DECIMALS), orientation: compactRows(orientation, ORI_DECIMALS), segments };
  }

  /* Build the export object. meta = {version, userAgent, learned, config, calibrationItems, intendedNow, tally, motionCols, oriCols, ...}
   * extraSeg (optional) = a segment from the rolling buffer to include (full buffer export). */
  function buildExport(session, meta, extraSeg) {
    let segs = session.segs;
    if (extraSeg && extraSeg.m.length) {
      const tmp = new SessionStore(); tmp.segs = session.segs.slice(); tmp.epoch = session.epoch;
      tmp._insert(session.epoch, extraSeg.m, extraSeg.o); segs = tmp.segs;
    }
    const flat = flattenSegs(segs);
    const marks = session.marks.map(m => roundDeep(m, 1));
    const throwEvents = session.throws.map(t => ({ id: t.id, kind: t.kind, detected: t.detected, tStart: t.tStart, tEnd: t.tEnd, epoch: t.epoch, name: t.result && t.result.name,
      intended: t.intended, match: t.match }));
    const st = session.stats();
    return Object.assign({ app: 'skatephone-toss', kind: 'kickflip-lab', exportedAt: new Date().toISOString(),
      session: { throws: st.throws, throwsWithFullRaw: st.withRaw, segments: flat.segments.length, motionRows: flat.motion.length, epochs: session.epochs, captureWindow: { preMs: CAPTURE.preMs, postMs: CAPTURE.postMs } } }, meta, {
      throws: session.throws, intendedMarkers: marks, motion: flat.motion, orientation: flat.orientation, segments: flat.segments,
      events: marks.concat(throwEvents) });
  }

  /* Split an export into several self-contained parts if its JSON would exceed maxChars. Segments are never cut; every throw goes into
   * the part holding its raw window (or part 0 if it has none). Returns [payload] when it already fits. */
  function splitExport(p, maxChars) {
    maxChars = maxChars || CAPTURE.maxPartChars;
    if (JSON.stringify(p).length <= maxChars) return [p];
    const rowChars = p.motion.length ? (JSON.stringify(p.motion).length + JSON.stringify(p.orientation).length) / p.motion.length : 110;
    const base = Object.assign({}, p); ['throws', 'motion', 'orientation', 'segments', 'events', 'intendedMarkers'].forEach(k => delete base[k]);
    const thrAvg = p.throws.length ? JSON.stringify(p.throws).length / p.throws.length : 1500;
    const budget = maxChars - JSON.stringify(base).length - JSON.stringify(p.intendedMarkers).length * 2 - 4000;
    const maxRows = Math.max(200, Math.floor(budget * 0.8 / (rowChars + thrAvg * 0.1)));   // leave room for the throw summaries
    const OVERLAP = 150;                                                                    // ~2.5 s so a throw at a cut is whole in one piece
    // 1) cut over-long (continuous rapid-fire) segments into overlapping pieces; each piece is a view into p.motion / p.orientation
    const pieces = [];
    p.segments.forEach(s => {
      const ori = p.orientation.slice(s.oriStart, s.oriStart + s.oriN);
      if (s.motionN <= maxRows) { pieces.push(Object.assign({}, s, { ori })); return; }
      const step = maxRows - OVERLAP;
      for (let off = 0; off < s.motionN; off += step) {
        const n = Math.min(maxRows, s.motionN - off), first = p.motion[s.motionStart + off][0], last = p.motion[s.motionStart + off + n - 1][0];
        pieces.push({ epoch: s.epoch, t0: first, t1: last, motionStart: s.motionStart + off, motionN: n, ori: ori.filter(r => r[0] >= first && r[0] <= last), cutFromPrevious: off > 0 });
        if (off + n >= s.motionN) break;
      }
    });
    // 2) assign each throw to the first piece that holds its whole raw window (else the piece that holds its start)
    const pieceOf = t => {
      const w = t.rawWindow; if (!w) return 0;
      let i = pieces.findIndex(q => q.epoch === t.epoch && q.t0 <= w.t0 + 40 && q.t1 >= w.t1 - 40);
      if (i < 0) i = pieces.findIndex(q => q.epoch === t.epoch && q.t0 <= w.t0 + 40 && q.t1 >= w.t0 - 40);
      return i < 0 ? 0 : i;
    };
    const byPiece = pieces.map(() => []); p.throws.forEach(t => byPiece[pieceOf(t)].push(t));
    // 3) pack pieces into parts
    const groups = []; let cur = null;
    pieces.forEach((q, pi) => {
      const chars = q.motionN * rowChars + byPiece[pi].reduce((n, t) => n + JSON.stringify(t).length + 160, 0);
      if (!cur || cur.chars + chars > budget) { cur = { idx: [], chars: 0 }; groups.push(cur); }
      cur.idx.push(pi); cur.chars += chars;
    });
    return groups.map((gr, gi) => {
      const mot = [], ori = [], segs = [], thr = [];
      for (const pi of gr.idx) {
        const q = pieces[pi];
        segs.push({ epoch: q.epoch, t0: q.t0, t1: q.t1, motionStart: mot.length, motionN: q.motionN, oriStart: ori.length, oriN: q.ori.length, cutFromPrevious: q.cutFromPrevious || undefined });
        for (let i = 0; i < q.motionN; i++) mot.push(p.motion[q.motionStart + i]);
        for (const r of q.ori) ori.push(r);
        thr.push.apply(thr, byPiece[pi]);
      }
      const ids = new Set(thr.map(t => t.id));
      return Object.assign({}, base, { part: { k: gi + 1, n: groups.length }, throws: thr, motion: mot, orientation: ori, segments: segs,
        events: p.events.filter(e => (e.id ? ids.has(e.id) : true)), intendedMarkers: p.intendedMarkers });
    });
  }

  // throw record -> summary stored in the session (no raw samples; numbers rounded to 2 decimals)
  function summarize(rec) { const c = JSON.parse(JSON.stringify(rec)); delete c.samples; delete c.samplesCols; return roundDeep(c, 2); }

  function estimateBytes(session) { return session.stats().bytes; }

  SG.SessionStore = SessionStore; SG.CAPTURE = CAPTURE;
  SG.sessionExport = { summarize, buildExport, splitExport, flattenSegs, compactRows, roundDeep, estimateBytes, MOTION_DECIMALS, ORI_DECIMALS };
  if (typeof module !== 'undefined') module.exports = SG.SessionStore;
})(typeof window !== 'undefined' ? window : globalThis);
