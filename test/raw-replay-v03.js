// Regression test: Dillon's Kickflip Lab v0.3 upload (raw devicemotion stream, 5 real kickflips, all shown as Kickflip on the phone).
// Replays the RAW samples through the full engine (free-fall detector + rotation-burst detector + classifier).
//  - uses event.timeStamp deltas (dtMode 'timestamp'): the export rounded event.interval to 2 decimals (0.0167 -> 0.02 s).
//  - the trimmed export has a 3 s gap between toss 1 and toss 2: the engine is restarted at the gap (on the phone the buffer was continuous).
//  - runs with default thresholds and with Dillon's saved learned values (free-fall 0.95 g / exit 1.2 g), which v0.3.1 clamps.
// Run: node test/raw-replay-v03.js
const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js'); const Engine = require('../src/engine.js');
const d = require('./fixtures/dillon-kickflips-v03-raw.json');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

const ori = {}; for (const o of d.orientation) ori[o[0]] = o;
const segs = [[]];
for (let i = 0; i < d.motion.length; i++) { const r = d.motion[i]; if (i && r[0] - d.motion[i - 1][0] > 100) segs.push([]); segs[segs.length - 1].push(r); }

function replay(detectOver, learned) {
  const cfg = JSON.parse(JSON.stringify(cfgBase));
  cfg.detect.dtMode = 'timestamp';
  Object.assign(cfg.detect, detectOver || {});
  if (learned) SG.applyLearned(cfg, learned);
  const out = [];
  for (const seg of segs) {
    const e = new Engine(cfg, {
      onThrow: r => out.push({ kind: 'throw', name: r.result.name, landing: r.result.landing, flip: r.measure.flipDeg, beta: r.measure.naive.beta, det: r.detected }),
      onBurst: r => out.push({ kind: 'burst', name: r.result.name, det: r.detected })
    });
    for (const r of seg) { const o = ori[r[0]]; if (o) e.setOrientation(o.slice(1, 4)); e.push({ t: r[0], iv: r[1], a: [r[2], r[3], r[4]], u: [r[5], r[6], r[7]], r: [r[8], r[9], r[10]] }); }
  }
  return { out, cfg };
}
const fmt = out => out.map(o => o.name + (o.landing === 'bail' ? '/bail' : '') + (o.kind === 'burst' ? '(not counted)' : '')).join(', ');
function expectFiveKickflips(label, res) {
  const throws = res.out.filter(o => o.kind === 'throw');
  const kf = throws.filter(o => o.name === 'Kickflip');
  check(`${label}: exactly 5 tosses`, throws.length === 5, `got ${throws.length}: ${fmt(res.out)}`);
  check(`${label}: all 5 are Kickflip`, kf.length === 5, fmt(res.out));
  check(`${label}: no phantom Ollie / other trick`, throws.every(o => o.name === 'Kickflip'), fmt(res.out));
  check(`${label}: all landed clean (screen-up)`, throws.every(o => o.landing !== 'bail'), throws.map(o => o.landing).join(','));
  check(`${label}: each long-axis roll 320-400 deg`, throws.every(o => o.beta > 320 && o.beta < 400), throws.map(o => Math.round(o.beta)).join(','));
}

console.log('segments:', segs.length, ' phone recorded:', d.throws.map(t => t.result.name).join(', '));
expectFiveKickflips('defaults', replay(null, null));

const saved = d.learned;   // what is stored on Dillon's phone from the v0.3 guided calibration
console.log('saved learned:', JSON.stringify({ ffEnterG: saved.ffEnterG, ffExitG: saved.ffExitG, minAirMs: saved.minAirMs, burstEnterDps: saved.burstEnterDps, flipMin: saved.flipMin, flipSign: saved.flipSign }));
const san = SG.sanitizeLearned(saved);
check('saved learned free-fall 0.95 g is clamped to <= 0.80 g', saved.ffEnterG === 0.95 && san.L.ffEnterG <= 0.80, JSON.stringify(san.changed));
const r2 = replay(null, saved);
check('with saved learned values: effective ffEnterG <= 0.80 and ffExitG <= 1.10', r2.cfg.detect.ffEnterG <= 0.80 && r2.cfg.detect.ffExitG <= 1.10, `ffEnterG=${r2.cfg.detect.ffEnterG} ffExitG=${r2.cfg.detect.ffExitG}`);
expectFiveKickflips('saved learned values (clamped)', r2);

// sanity: WITHOUT the clamp, the saved 0.95 / 1.2 thresholds do produce phantom Ollies (documents why the clamp exists)
{
  const cfg = JSON.parse(JSON.stringify(cfgBase)); cfg.detect.dtMode = 'timestamp';
  cfg.detect.ffEnterG = saved.ffEnterG; cfg.detect.ffExitG = saved.ffExitG;
  const out = [];
  for (const seg of segs) {
    const e = new Engine(cfg, { onThrow: r => out.push({ kind: 'throw', name: r.result.name }) });
    for (const r of seg) { const o = ori[r[0]]; if (o) e.setOrientation(o.slice(1, 4)); e.push({ t: r[0], iv: r[1], a: [r[2], r[3], r[4]], u: [r[5], r[6], r[7]], r: [r[8], r[9], r[10]] }); }
  }
  console.log('INFO unclamped saved thresholds (0.95 / 1.2) replay:', fmt(out));
}

// merge rule: toss 4 (slow spin) air window 293 deg, burst 332 deg -> burst used
const t4 = d.throws[3];
check('merge rule: toss 4 air 293 / burst 332 -> use burst', SG.burstReplacesAir(t4.airMeasure.naive.beta, t4.burst.naive.beta), `${t4.airMeasure.naive.beta.toFixed(0)} / ${t4.burst.naive.beta.toFixed(0)}`);
check('merge rule: tiny opposite-sign air roll -3 / burst +382 -> use burst', SG.burstReplacesAir(-3, 382));
check('merge rule: partial 150 / 200 -> keep air', !SG.burstReplacesAir(150, 200));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
