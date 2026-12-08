// v0.5 tests: rapid-fire duplicate fix (engine), whole-session raw capture for EVERY throw, size estimate for 60 throws, multi-paste split,
// persistence round trip (restore with epochs). Run: node test/session.js
const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js'); const Engine = require('../src/engine.js'); const synth = require('../src/synth.js');
const Recorder = require('../src/recorder.js'); require('../src/session.js');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
const G = 9.80665;
const clone = o => JSON.parse(JSON.stringify(o));

// ---------- 1) engine: a spin must never be reported twice ----------
function twoThrows(wobMs, quietMs) {
  const cfg = clone(cfgBase);
  const A = synth.makeStream(synth.specForTrick(0, 1, cfg, { seed: 3, lead: 500, tail: 0, airMs: 330 }));
  const out = A.slice(); let t = A[A.length - 1].t; const tEnd = t, dt = 1000 / 60; t += dt;
  for (; t < tEnd + wobMs; t += dt) out.push({ t, iv: undefined, a: [0.2, 0.1, -G * 1.05], u: null, r: [250 * Math.sin(t / 25), 30, 20] });   // hand moves after the catch
  for (; t < tEnd + wobMs + quietMs; t += dt) out.push({ t, iv: undefined, a: [0.1, 0.1, -G], u: null, r: [2, 1, 1] });
  const B = synth.makeStream(synth.specForTrick(0, 1, cfg, { seed: 4, lead: 120, tail: 1800, airMs: 330 })); const b0 = B[0].t;
  for (const q of B) out.push(Object.assign({}, q, { t: q.t - b0 + t }));
  return out;
}
for (const [wob, quiet] of [[250, 60], [350, 60], [250, 120], [350, 200]]) {
  const cfg = clone(cfgBase), th = [];
  const e = new Engine(cfg, { onThrow: r => th.push(r), onBurst: r => th.push(r) });
  for (const s of twoThrows(wob, quiet)) e.push(s);
  const sig = r => ['peakAlpha', 'peakBeta', 'peakGamma'].map(k => Math.round(r.measure[k])).join('/');
  const dup = th.some((r, i) => th.some((q, j) => j > i && sig(r) === sig(q)));
  check(`rapid-fire (hand moves ${wob} ms after catch, ${quiet} ms quiet, next spin): 2 throws, no duplicate of the same spin`,
    th.length === 2 && !dup && th.every(r => r.result.name === 'Pop Shove-It') && th[0].detected === 'freefall', th.map(r => r.detected + ':' + r.result.name + ':' + sig(r)).join(' | '));
}
{ // a 14-throw rapid-fire train: every throw once
  const out = []; let t0 = 0;
  for (let i = 0; i < 14; i++) {
    const s = synth.makeStream(synth.specForTrick(0, 1, clone(cfgBase), { seed: 5 + i, lead: 300, tail: 300, airMs: 330 })), b = s[0].t;
    for (const q of s) out.push(Object.assign({}, q, { t: q.t - b + t0 })); t0 += 1000;
  }
  const th = []; const e = new Engine(clone(cfgBase), { onThrow: r => th.push(r), onBurst: r => th.push(r) });
  for (const s of out) e.push(s);
  check('14 Pop Shove-Its at 1.0 s cadence -> 14 throws, all Pop Shove-It', th.length === 14 && th.every(r => r.result.name === 'Pop Shove-It'), th.length + ' throws');
}

// ---------- 2) whole-session raw capture ----------
function runSession(n, cadenceMs, opt) {
  opt = opt || {};
  const cfg = clone(cfgBase), rec = new Recorder(60000), ses = new SG.SessionStore();
  const eng = new Engine(cfg, { onThrow: r => { ses.addThrow(SG.sessionExport.summarize(r), cfg.detect.postMs); }, onBurst: r => { ses.addThrow(SG.sessionExport.summarize(r), cfg.detect.postMs); } });
  let t0 = 0, count = 0;
  for (let t = 3500; t < 5000; t += 16.7) { rec.motion(t, undefined, [0, 0, -G], null, [1, 1, 1]); rec.orientation(t, 10, 20, 30, 0); ses.tick(t, rec); eng.push({ t, iv: undefined, a: [0, 0, -G], u: null, r: [1, 1, 1] }); }   // 1.5 s at rest before the first throw
  for (let i = 0; i < n; i++) {
    const s = synth.makeStream(synth.specForTrick(0, 1, clone(cfgBase), { seed: 100 + i, lead: 300, tail: 500, airMs: 300 + (i % 5) * 40, hz: opt.hz || 60 })), b = s[0].t;
    for (const q of s) {
      const t = q.t - b + t0 + 5000; count++;
      rec.motion(t, q.iv, q.a, q.u, q.r); rec.orientation(t, 10, 20, 30, 0);
      ses.tick(t, rec); eng.push({ t, iv: q.iv, a: q.a, u: q.u, r: q.r });
    }
    // at-rest samples until the next throw starts (a real phone streams continuously)
    for (let t = s[s.length - 1].t - b + t0 + 5000 + 16.7; t < t0 + cadenceMs + 5000 + 300; t += 16.7) { count++; rec.motion(t, undefined, [0, 0, -G], null, [1, 1, 1]); rec.orientation(t, 10, 20, 30, 0); ses.tick(t, rec); eng.push({ t, iv: undefined, a: [0, 0, -G], u: null, r: [1, 1, 1] }); }
    t0 += cadenceMs;
  }
  const tEnd = 5000 + t0 + 3000;
  for (let t = tEnd - 3000; t < tEnd; t += 16.7) { rec.motion(t, undefined, [0, 0, -G], null, [1, 1, 1]); ses.tick(t, rec); }   // quiet tail so the last window closes
  return { ses, rec, cfg, count };
}
{
  const { ses } = runSession(60, 1400);
  const st = ses.stats();
  check('60-throw session: 60 throw summaries stored (all, not the last 40)', st.throws === 60, 'throws=' + st.throws);
  check('raw samples cover the FULL capture window (-0.5 s .. +0.8 s) of every one of the 60 throws', st.withRaw === 60 && st.pending === 0, 'withRaw=' + st.withRaw + ' pending=' + st.pending);
  const t = ses.throws[30], seg = ses.segs.find(s => s.epoch === t.epoch && s.t0 <= t.rawWindow.t0 + 40 && s.t1 >= t.rawWindow.t1 - 40);
  check('throw #30: window rows are present, contiguous at ~60 Hz', !!seg && seg.m.filter(r => r[0] >= t.rawWindow.t0 && r[0] <= t.rawWindow.t1).length >= 0.95 * (t.rawWindow.t1 - t.rawWindow.t0) / 16.7);
  const meta = { version: SG.VERSION, motionCols: [], oriCols: [], tally: {} };
  const p = SG.sessionExport.buildExport(ses, meta, null);
  const json = JSON.stringify(p);
  check('export has all 60 throws + raw rows for each; segments index is consistent', p.throws.length === 60 && p.session.throwsWithFullRaw === 60 && p.segments.reduce((n, s) => n + s.motionN, 0) === p.motion.length && p.motion.length === p.orientation.length);
  console.log(`  export size for 60 throws @1.4 s cadence: ${(json.length / 1024).toFixed(0)} KB (${p.motion.length} rows); estimator says ${(ses.stats().bytes / 1024).toFixed(0)} KB`);
  check('60 throws fit in ONE paste (< 3 MB, pastes.dev took 4 MB)', json.length < SG.CAPTURE.maxPartChars && SG.sessionExport.splitExport(p).length === 1);
  check('size estimate is within 2x of the real JSON size', ses.stats().bytes > json.length / 2 && ses.stats().bytes < json.length * 2, `est ${ses.stats().bytes} real ${json.length}`);
  // 300 throws -> must split
  const big = runSession(300, 1400).ses;
  const pb = SG.sessionExport.buildExport(big, meta, null);
  console.log(`  300 throws: ${(JSON.stringify(pb).length / 1048576).toFixed(2)} MB total (${(SG.CAPTURE.maxPartChars / 1048576).toFixed(1)} MB per-paste limit used by the app)`);
  check('300 throws still fit in one paste at the app limit', SG.sessionExport.splitExport(pb).length === 1);
  const LIM = 1000000, parts = SG.sessionExport.splitExport(pb, LIM), lens = parts.map(x => JSON.stringify(x).length);
  console.log(`  forced ${LIM / 1e6} MB limit: ${parts.length} parts of ${lens.map(l => (l / 1048576).toFixed(2)).join(' / ')} MB`);
  check('over the limit, the session is split into several pastes, each under it', parts.length > 1 && lens.every(l => l <= LIM), 'parts=' + parts.length);
  const allT = new Set(); parts.forEach(x => x.motion.forEach(r => allT.add(r[0])));
  check('parts together contain every throw once, every raw row at least once (cuts overlap ~2.5 s), and each throw\'s FULL window sits inside its own part',
    parts.reduce((n, x) => n + x.throws.length, 0) === 300 && new Set(parts.flatMap(x => x.throws.map(t => t.id))).size === 300 && pb.motion.every(r => allT.has(r[0])) &&
    parts.every(x => x.throws.every(t => x.segments.some(sg => sg.epoch === t.epoch && sg.t0 <= t.rawWindow.t0 + 40 && sg.t1 >= t.rawWindow.t1 - 40))),
    'rows ' + pb.motion.length + ' -> ' + parts.reduce((n, x) => n + x.motion.length, 0) + ' incl. overlap');
  check('each part is self-contained: its segment table indexes its own motion array; carries part k/n and all intended markers', parts.every((x, i) => x.part.k === i + 1 && x.part.n === parts.length && x.segments.reduce((n, s) => n + s.motionN, 0) === x.motion.length && x.intendedMarkers.length === pb.intendedMarkers.length));
  // forced small limit on the 60-throw payload
  const small = SG.sessionExport.splitExport(p, 150000);
  check('forced 150 KB limit on the 60-throw payload splits and respects it', small.length > 1 && small.every(x => JSON.stringify(x).length <= 150000), small.map(x => JSON.stringify(x).length).join(','));
}
{ // overlapping windows (rapid fire) merge into one segment; sparse throws stay separate
  const a = runSession(10, 900).ses, b = runSession(6, 6000).ses;
  check('rapid-fire windows merge into one continuous segment; widely spaced throws get one segment each', a.segs.length === 1 && b.segs.length === 6, `rapid ${a.segs.length} seg, sparse ${b.segs.length} segs`);
}
{ // persistence round trip + restore into a new page load (epoch shift)
  const { ses } = runSession(8, 1400);
  ses.addMark({ kind: 'intended', t: 10, tStart: 10, tEnd: 10, intended: 'Pop Shove-It', reason: 'changed' });
  const saved = JSON.parse(JSON.stringify(ses.toJSON()));                // what IndexedDB hands back
  const next = new SG.SessionStore(); next.addMark({ kind: 'intended', t: 1, tStart: 1, tEnd: 1, intended: 'Heelflip', reason: 'session start' });
  const ok = next.restore(saved);
  check('restore(): earlier page load comes first, new page load is epoch 1; counts and raw preserved', ok && next.epoch === 1 && next.epochs.length === 2 && next.throws.length === 8 && next.marks.length === 2 && next.marks[1].epoch === 1 && next.marks[0].epoch === 0 &&
    next.stats().withRaw === 8 && next.segs.every(s => s.epoch === 0));
  next.clear();
  check('clear(): throws, marks, raw all gone', next.stats().throws === 0 && next.segs.length === 0 && next.marks.length === 0);
}
{ // intended trick + match stamps survive into the export, and markers carry the epoch
  const { ses } = runSession(3, 1400);
  ses.throws.forEach(t => { t.intended = 'Pop Shove-It'; t.match = 'MATCH'; });
  ses.addMark({ kind: 'intended', t: 5, tStart: 5, tEnd: 5, intended: 'Pop Shove-It', reason: 'changed' });
  const p = SG.sessionExport.buildExport(ses, { version: SG.VERSION }, null);
  check('export: per-throw intended/match + markers (events) present', p.throws.every(t => t.intended === 'Pop Shove-It' && t.match === 'MATCH') && p.intendedMarkers.length === 1 && p.events.some(e => e.kind === 'intended') && p.events.filter(e => e.id).length === 3);
}

// ---------- 3) lab helpers ----------
{
  const mk = (intended, name, landing, detected, extra) => Object.assign({ intended, detected: detected || 'freefall', result: { name, attempt: name, landing: landing || 'clean' }, measure: { durationMs: 600, naive: { alpha: 0, beta: 0, gamma: -170 } } }, extra);
  check('matchOf: match / miss / bail / none / Other / not set', SG.matchOf(mk('Pop Shove-It', 'Pop Shove-It')) === 'MATCH' && SG.matchOf(mk('Pop Shove-It', 'Ollie')) === 'MISS' && SG.matchOf(mk('Heelflip', 'BAILED', 'bail')) === 'MISS' &&
    SG.matchOf(mk('Pop Shove-It', 'Ollie', 'clean', 'none')) === 'MISS' && SG.matchOf(mk('Other', 'Ollie')) === null && SG.matchOf(mk(null, 'Ollie')) === null);
  check('matchOf: "Frontside Shove-It" intended matches the game\'s "Frontside Pop Shove-It"', SG.matchOf(mk('Frontside Shove-It', 'Frontside Pop Shove-It')) === 'MATCH');
  check('isStrayBurst: 34 ms blip is stray (no MISS); a 600 ms 180 spin that was not counted is still a MISS',
    SG.isStrayBurst({ detected: 'none', measure: { durationMs: 34, naive: { alpha: 0, beta: 0, gamma: 28 } } }) && SG.matchOf(mk('Pop Shove-It', 'Ollie', 'clean', 'none', { measure: { durationMs: 34, naive: { alpha: 0, beta: 4, gamma: 28 } } })) === null &&
    !SG.isStrayBurst(mk('Pop Shove-It', 'Pop Shove-It', 'clean', 'none')) && SG.matchOf(mk('Pop Shove-It', 'Pop Shove-It', 'clean', 'none')) === 'MISS');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
