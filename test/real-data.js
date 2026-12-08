// Regression test on Dillon's real Kickflip Lab v0.2 export (per-toss summaries).  Run: node test/real-data.js
// The export has no raw per-toss samples, so we replay the *summaries*: the engine's stored sensor-frame integrals ("naive")
// and euler values, applying the v0.3 fixes (axis mapping alpha=X beta=Y gamma=Z, burst-window merge on long-axis roll,
// screen-up override of the residual bail, spin-based toss fallback).
const SG = globalThis.SG = {};
const cfg = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js'); const Engine = require('../src/engine.js');
const fx = require('./fixtures/dillon-kickflips-v02.json');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

// Dillon says these were good kickflips. Throws 1, 7, 9, 19 have ~no rotation at all (naive beta -13..+3) -> not kickflips.
const NOT_KICKFLIP = new Set([1, 7, 9, 19]);
const eng = new Engine(cfg, {});
const rows = [];
for (const t of fx.tosses) {
  const m = Object.assign({}, t.measure);
  let used = 'air';
  // burst-window merge (same rule as engine._finalize)
  if (t.burst && cfg.detect.mergeBurst) {
    const af = Math.abs(m.naive.beta), bf = Math.abs(t.burst.naive.beta);
    if (bf >= 1.25 * af && bf >= af + 60 && Math.sign(t.burst.naive.beta) === Math.sign(m.naive.beta || t.burst.naive.beta)) { Object.assign(m, t.burst); used = 'burst'; }
  }
  // v0.3 axis mapping: rotationRate beta = device Y (long axis) = flip ; gamma = Z = shove/yaw ; alpha = X = end-over-end pitch
  const nv = m.naive;
  const fixed = { flipDeg: nv.beta, yawDeg: nv.gamma, pitchDeg: nv.alpha, tiltDeg: m.tiltDeg, clipped: m.clipped };
  const res = SG.classify(fixed, cfg);
  // detection
  let detected = t.detected;
  if (detected === 'none') {
    const bm = Object.assign({}, t.burst || t.measure);
    if (eng._fallbackOk(bm)) detected = 'burst-fallback(v0.3)';
  }
  rows.push({ i: t.i, before: t.v02 + (t.detected === 'none' ? ' (not detected)' : ''), after: res.name + (res.landing === 'bail' ? ' [bail]' : ''), detected, used,
    beta: nv.beta, expected: NOT_KICKFLIP.has(t.i) ? 'not a kickflip' : 'Kickflip' });
}
console.log(' # | v0.2 result                         | v0.3 result            | detected            | long-axis roll(beta) | expected');
for (const r of rows) console.log(String(r.i).padStart(2) + ' | ' + r.before.padEnd(35) + ' | ' + r.after.padEnd(22) + ' | ' + r.detected.padEnd(20) + ' | ' + r.beta.toFixed(0).padStart(8) + '           | ' + r.expected);
for (const r of rows) {
  if (NOT_KICKFLIP.has(r.i)) check(`toss ${r.i}: no rotation -> not called Kickflip`, r.after !== 'Kickflip', r.after);
  else check(`toss ${r.i}: real kickflip -> Kickflip and detected`, r.after === 'Kickflip' && r.detected !== 'none', `${r.after} / ${r.detected}`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
