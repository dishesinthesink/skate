// Regression test: Dillon's v0.3.1 upload "these are 5 heel flips" (raw devicemotion stream).
// The rolling 60 s buffer also contains earlier kickflips and two bailed attempts before the heelflips; his guided 5-throw
// calibration (calibrationItems) is the LAST 5 heelflips, in the last buffer segment.
// Replays RAW samples through the full engine with event.timeStamp deltas; engine restarted at each trim gap.
// Run: node test/raw-replay-heelflips.js
const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js'); const Engine = require('../src/engine.js');
const d = require('./fixtures/dillon-heelflips-v031-raw.json');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

const ori = {}; for (const o of d.orientation) ori[o[0]] = o;
const t0 = d.motion[0][0];
const segs = [[]];
for (let i = 0; i < d.motion.length; i++) { const r = d.motion[i]; if (i && r[0] - d.motion[i - 1][0] > 100) segs.push([]); segs[segs.length - 1].push(r); }

function replay(segments, learned) {
  const cfg = JSON.parse(JSON.stringify(cfgBase));
  cfg.detect.dtMode = 'timestamp';
  if (learned) SG.applyLearned(cfg, learned);
  const out = [];
  for (const seg of segments) {
    const push = kind => r => out.push({ kind, t: (r.tStart - t0) / 1000, name: r.result.name, attempt: r.result.attempt, landing: r.result.landing,
      beta: r.measure && r.measure.naive ? r.measure.naive.beta : null, tilt: r.measure ? r.measure.tiltDeg : null, det: r.detected });
    const e = new Engine(cfg, { onThrow: push('throw'), onBurst: push('burst') });
    for (const r of seg) { const o = ori[r[0]]; if (o) e.setOrientation(o.slice(1, 4)); e.push({ t: r[0], iv: r[1], a: [r[2], r[3], r[4]], u: [r[5], r[6], r[7]], r: [r[8], r[9], r[10]] }); }
  }
  return { out, cfg };
}
const fmt = out => out.map(o => (o.kind === 'burst' ? 'NOT-COUNTED:' : '') + o.name + (o.landing === 'bail' ? '/bail' : '') + '(' + Math.round(o.beta) + ')').join(', ');

// ---- the 5 calibrated heelflips (last segment) ----
const last = segs[segs.length - 1];
for (const [label, learned] of [['defaults', null], ['saved learned values (v0.3.1: flipSign -1)', d.learned]]) {
  const { out, cfg } = replay([last], learned);
  const throws = out.filter(o => o.kind === 'throw');
  check(`${label}: last segment -> exactly 5 tosses`, throws.length === 5 && out.length === 5, fmt(out));
  check(`${label}: last segment -> all 5 Heelflip`, throws.length === 5 && throws.every(o => o.name === 'Heelflip'), fmt(out));
  check(`${label}: last segment -> all clean / screen-up`, throws.every(o => o.landing !== 'bail'));
  check(`${label}: last segment -> long-axis roll -420..-300 deg`, throws.every(o => o.beta < -300 && o.beta > -420), throws.map(o => Math.round(o.beta)).join(','));
  check(`${label}: effective flipSign +1`, cfg.flipSign === 1, 'flipSign=' + cfg.flipSign);
}

// ---- full buffer ----
{
  const { out } = replay(segs, d.learned);
  const throws = out.filter(o => o.kind === 'throw');
  const bursts = out.filter(o => o.kind === 'burst');
  const kf = throws.filter(o => o.name === 'Kickflip').length;
  const hf = throws.filter(o => o.name === 'Heelflip').length;
  const bail = throws.filter(o => o.landing === 'bail').length;
  console.log('full buffer replay:', fmt(out));
  check('full buffer: no uncounted spin bursts', bursts.length === 0, 'bursts=' + bursts.length);
  check('full buffer: 5 Kickflips (earlier in the session)', kf === 5, 'kickflips=' + kf);
  check('full buffer: 22 Heelflips (incl. the previously uncounted one at +25.9 s)', hf === 22, 'heelflips=' + hf);
  check('full buffer: 2 bailed attempts (upside-down landings ~+15.3 s / +16.4 s)', bail === 2, 'bails=' + bail);
  const uncounted = throws.find(o => o.t > 25.5 && o.t < 26.5);
  check('previously uncounted heelflip (+25.9 s) is now a counted Heelflip', !!uncounted && uncounted.name === 'Heelflip', uncounted ? uncounted.det + ' ' + uncounted.name : 'missing');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
