// Offline classifier/engine test.  Run: node test/run.js
const path = require('path');
const SG = globalThis.SG = {};
const cfgBase = require('../src/config.js');
require('../src/classifier.js'); const Engine = require('../src/engine.js'); const synth = require('../src/synth.js');

let pass = 0, fail = 0;
const clone = o => JSON.parse(JSON.stringify(o));
function run(spec, cfg) {
  const throws = [], hops = [];
  const e = new Engine(cfg, { onThrow: r => throws.push(r), onHop: h => hops.push(h) });
  for (const s of synth.makeStream(spec)) e.push(s);
  return { throws, hops };
}
function check(label, ok, extra) { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); }

const TRICKS = [ // [expected name, flipN(+kick), shoveN(+backside)]
  ['Ollie', 0, 0], ['Pop Shove-It', 0, 1], ['Frontside Pop Shove-It', 0, -1], ['360 Pop Shove-It', 0, 2], ['540 Pop Shove-It', 0, 3],
  ['Kickflip', 1, 0], ['Heelflip', -1, 0], ['Double Kickflip', 2, 0], ['Double Heelflip', -2, 0],
  ['Varial Kickflip', 1, 1], ['Varial Heelflip', -1, 1], ['Hardflip', 1, -1], ['Inward Heelflip', -1, -1],
  ['360 Flip', 1, 2], ['Laser Flip', -1, -2], ['540 Kickflip', 1, 3], ['720 Heelflip', -1, -4], ['180 Double Kickflip', 2, 1]
];

console.log('== every trick, regular+goofy, iOS-like and Android-like gravity sign, tilted start, noise/jitter ==');
for (const stance of ['regular', 'goofy']) for (const [name, f, s] of TRICKS) {
  const cfg = clone(cfgBase); cfg.stance = stance;
  const gs = (stance === 'regular') ? -1 : 1;
  const spec = synth.specForTrick(f, s, cfg, { gravSign: gs, tilt: { pitch: stance === 'regular' ? 0 : 20, roll: stance === 'regular' ? 0 : -15 }, seed: 11 + f * 7 + s });
  const { throws } = run(spec, cfg);
  const r = throws[0] && throws[0].result;
  check(`${stance.padEnd(7)} ${name}`, throws.length === 1 && r.name === name && r.landing !== 'bail', r ? `-> ${r.name} [${r.landing}] flip=${throws[0].measure.flipDeg.toFixed(0)} yaw=${throws[0].measure.yawDeg.toFixed(0)} air=${throws[0].measure.airMs.toFixed(0)}ms peak=${throws[0].measure.peakW.toFixed(0)}dps` : 'no throw detected');
}

console.log('== random under/over-rotation 0.88-1.1x, 7% dropped samples, 5 seeds each ==');
let rndFail = 0, rndN = 0;
for (const [name, f, s] of TRICKS) for (let seed = 1; seed <= 5; seed++) {
  const cfg = clone(cfgBase); const rng = synth.mulberry32(seed * 101 + f * 13 + s);
  const spec = synth.specForTrick(f, s, cfg, { seed: seed * 31 + 7, scale: 0.88 + rng() * 0.22, dropRate: 0.07, tilt: { pitch: (rng() - 0.5) * 40, roll: (rng() - 0.5) * 40 }, gravSign: rng() < 0.5 ? -1 : 1 });
  const { throws } = run(spec, cfg); rndN++;
  if (!(throws.length === 1 && throws[0].result.name === name)) { rndFail++; console.log('  miss', name, 'seed', seed, '->', throws[0] ? throws[0].result.name : 'none', 'scale', spec.scale.toFixed(2)); }
}
check(`random robustness ${rndN - rndFail}/${rndN}`, rndFail === 0);

console.log('== bail / hop / saturation / sign conventions ==');
{ // half flip -> lands upside down
  const cfg = clone(cfgBase); const spec = synth.specForTrick(0, 0, cfg, { flip: 180 * cfg.flipSign, airMs: 500 });
  const { throws } = run(spec, cfg);
  check('half flip (180 roll) => BAILED', throws.length === 1 && throws[0].result.name === 'BAILED', throws[0] && `tilt=${throws[0].measure.tiltDeg && throws[0].measure.tiltDeg.toFixed(0)} sub="${throws[0].result.sub}"`);
}
{ // tiny hop ignored
  const cfg = clone(cfgBase); const { throws, hops } = run(synth.specForTrick(0, 0, cfg, { airMs: 100 }), cfg);
  check('150 ms hop ignored', throws.length === 0 && hops.length === 1 && hops[0].reason === 'hop');
}
{ // under-rotated single flip (0.8x)
  const cfg = clone(cfgBase); const { throws } = run(synth.specForTrick(1, 0, cfg, { scale: 0.8 }), cfg);
  check('kickflip at 0.8x rotation still Kickflip', throws[0] && throws[0].result.name === 'Kickflip');
}
{ // gyro saturation flagged
  const cfg = clone(cfgBase); const { throws } = run(synth.specForTrick(1, 4, cfg, { airMs: 330, clip: 2000, r: 0.002 }), cfg);
  check('saturated gyro flagged (note + clipped>0)', throws[0] && throws[0].measure.clipped > 0 && !!throws[0].result.note, throws[0] && `peak=${throws[0].measure.peakW.toFixed(0)} clipped=${throws[0].measure.clipped} -> ${throws[0].result.name}`);
}
{ // flipping the sign convention mirrors names (calibration works)
  const cfg = clone(cfgBase); const spec = synth.specForTrick(1, 0, cfg); cfg.flipSign *= -1;
  const { throws } = run(spec, cfg); check('flipSign inverted => Kickflip reads as Heelflip', throws[0] && throws[0].result.name === 'Heelflip');
}
{ // why the Euler decomposition: naive per-axis sums mis-read a varial kickflip's yaw
  const cfg = clone(cfgBase); const { throws } = run(synth.specForTrick(1, 1, cfg), cfg); const m = throws[0].measure;
  const naiveYaw = m.naive.alpha, st = 1; const naiveShove = naiveYaw * cfg.yawBacksideSign;
  check('naive alpha-sum would NOT give a clean 180 backside shove for varial kickflip (documentation of why Euler is used)', Math.abs(naiveShove - 180) > 60, `naive yaw=${naiveYaw.toFixed(0)} vs euler yaw=${m.yawDeg.toFixed(0)}`);
}
{ // two throws back to back
  const cfg = clone(cfgBase); const e = new Engine(cfg, { onThrow: r => out.push(r.result.name) }); const out = [];
  for (const [f, s, seed] of [[1, 0, 3], [0, 1, 4]]) { const st = synth.makeStream(synth.specForTrick(f, s, cfg, { seed })); const base = e.buf.length ? 0 : 0; const off = (out.length) * 20000; for (const x of st) e.push(Object.assign({}, x, { t: x.t + off })); }
  check('two consecutive throws => [Kickflip, Pop Shove-It]', JSON.stringify(out) === JSON.stringify(['Kickflip', 'Pop Shove-It']), JSON.stringify(out));
}

console.log('== v0.2: fallback, reasons, dt handling, learning ==');
function runAll(spec, cfg) {
  const throws = [], bursts = [], hops = [];
  const e = new Engine(cfg, { onThrow: r => throws.push(r), onBurst: r => bursts.push(r), onHop: h => hops.push(h) });
  for (const s of synth.makeStream(spec)) e.push(s);
  return { throws, bursts, hops };
}
{ // marginal free-fall (|a| never below 0.75 g in the air) -> rotation-burst fallback still finds the kickflip
  const cfg = clone(cfgBase); const o = runAll(synth.specForTrick(1, 0, cfg, { airG: 0.85, seed: 5 }), cfg);
  const t = o.throws[0];
  check('marginal free-fall (|a|~0.85g): fallback detects Kickflip', o.throws.length === 1 && t.detected === 'burst-fallback' && t.result.name === 'Kickflip', t ? `-> ${t.result.name} via ${t.detected} flip=${t.measure.flipDeg.toFixed(0)} minA=${t.measure.minAG.toFixed(2)}` : `throws=${o.throws.length} bursts=${o.bursts.length}`);
}
{ // spin in the hand with |a| ~ 1 g the whole time: not a toss, must explain why
  const cfg = clone(cfgBase); const o = runAll(synth.specForTrick(1, 0, cfg, { airG: 1.05, seed: 6 }), cfg);
  const b = o.bursts[0];
  check('spin with |a|>=1g => "spin seen, toss not detected" + reason', o.throws.length === 0 && o.bursts.length === 1 && /never dropped below/.test(b.reason), b && b.reason);
}
{ // air too short: burst seen, free-fall rejected as a hop, reason says air too short
  const cfg = clone(cfgBase); const o = runAll(synth.specForTrick(1, 0, cfg, { airMs: 130, flip: 110 * cfg.flipSign, clip: 2500, seed: 7 }), cfg);
  const b = o.bursts[0];
  check('130 ms air => not a toss, reason mentions air too short', o.throws.length === 0 && o.hops.length === 1 && b && /air too short/.test(b.reason), b ? b.reason : `bursts=${o.bursts.length} hops=${o.hops.length}`);
}
{ // a spurious |a| bump mid-air fires an early "landing"; the rotation burst restores the full flip
  const cfg = clone(cfgBase); const o = runAll(synth.specForTrick(1, 0, cfg, { glitchFrac: 0.45, airMs: 800, seed: 8 }), cfg);
  const t = o.throws[0];
  check('early false landing: burst merge still yields Kickflip', o.throws.length === 1 && t.result.name === 'Kickflip', t ? `-> ${t.result.name} air-window flip=${t.airMeasure.flipDeg.toFixed(0)} used=${t.measure.flipDeg.toFixed(0)} (${t.measure.source})` : `throws=${o.throws.length}`);
}
{ // bunched event delivery: timestamps jittered +-10 ms but event.interval says 16.7 ms
  const cfg = clone(cfgBase); let errAuto = 0, errTs = 0, n = 0;
  for (let seed = 1; seed <= 6; seed++) {
    for (const mode of ['auto', 'timestamp']) {
      const c = clone(cfgBase); c.detect.dtMode = mode;
      const o = runAll(synth.specForTrick(1, 0, c, { interval: true, deliveryJitter: 10, seed }), c);
      const e = o.throws[0] ? Math.abs(Math.abs(o.throws[0].measure.flipDeg) - 360) : 360;
      if (mode === 'auto') errAuto += e; else errTs += e;
    }
    n++;
  }
  errAuto /= n; errTs /= n;
  check('jittery timestamps: dtMode auto error <= timestamp error and < 25 deg', errAuto <= errTs + 0.5 && errAuto < 25, `mean |err| auto=${errAuto.toFixed(1)} deg, timestamp=${errTs.toFixed(1)} deg`);
}
{ // learning from 5 kickflips, both rotation senses, goofy
  const mk = (sgn, extra) => { const cfg = clone(cfgBase); const o = runAll(synth.specForTrick(1, 0, cfg, Object.assign({ flip: 360 * sgn, seed: 21 + Math.floor(Math.random() * 100) }, extra || {})), cfg);
    const m = o.throws[0].measure; return { flipDeg: m.flipDeg, airMs: m.airMs, airP80G: m.airP80G, minAG: m.minAG, peakGamma: m.peakGamma }; };
  const items = [mk(+1), mk(+1, { scale: 0.9 }), mk(+1, { airMs: 450 }), mk(+1, { scale: 1.05 }), mk(+1, { airMs: 700 })];
  const L = SG.learnFromThrows(items, 'regular');
  check('learn: positive roll => flipSign +1 (regular)', L.flipSign === 1 && L.n === 5, JSON.stringify(L));
  const Lg = SG.learnFromThrows(items, 'goofy'); check('learn: goofy flips the stored sign', Lg.flipSign === -1);
  const neg = [mk(-1), mk(-1), mk(-1), mk(-1, { scale: 0.9 }), mk(-1)];
  // v0.4: without an intended trick, negative calibration rolls no longer flip the stored sign (Dillon calibrated with heelflips)
  check('learn: negative roll, no intended trick => keep current sign (+1)', SG.learnFromThrows(neg, 'regular', null, 1).flipSign === 1);
  check('learn: negative roll + intended Heelflip => flipSign +1', SG.learnFromThrows(neg, 'regular', 'Heelflip', 1).flipSign === 1);
  check('learn: negative roll + intended Kickflip => flipSign -1 (device really mirrored)', SG.learnFromThrows(neg, 'regular', 'Kickflip', 1).flipSign === -1);
  check('learn: positive roll + intended Heelflip => flipSign -1', SG.learnFromThrows(items, 'regular', 'Heelflip', 1).flipSign === -1);
  const mig = SG.sanitizeLearned({ flipSign: -1, stance: 'regular', medianFlipDeg: -357 });
  check('migrate: v0.3.x saved flipSign -1 (regular, no intended) => +1', mig.L.flipSign === 1, JSON.stringify(mig.changed));
  const keep = SG.sanitizeLearned({ flipSign: -1, stance: 'regular', intendedTrick: 'Kickflip', learnedVersion: '0.4' });
  check('migrate: v0.4 learned sign with intended trick kept', keep.L.flipSign === -1);
  check('learn: thresholds sane', L.ffEnterG >= 0.65 && L.ffEnterG <= 0.95 && L.minAirMs >= 100 && L.minAirMs <= 200 && L.flipMin >= 0.35 && L.flipMin <= 0.62 && L.burstEnterDps >= 150, `ffEnterG=${L.ffEnterG} ffExitG=${L.ffExitG} minAirMs=${L.minAirMs} flipMin=${L.flipMin} burstEnterDps=${L.burstEnterDps}`);
  check('learn: too few usable throws => error', !!SG.learnFromThrows([mk(1), { flipDeg: 20, airMs: 300 }, { flipDeg: 10 }], 'regular').error);
  const cfg = clone(cfgBase); SG.applyLearned(cfg, L); check('applyLearned updates cfg', cfg.detect.ffEnterG === L.ffEnterG && cfg.quant.flipMin === L.flipMin && cfg.flipSign === L.flipSign);
}

{ // rolling recorder keeps only ~60 s and can trim to events
  const Rec = require('../src/recorder.js'); const r = new Rec(60000);
  for (let i = 0; i < 6000; i++) r.motion(i * 16.7, 0.0167, [0, 0, -9.8], null, [0, 0, 0]);   // 100 s @ 60 Hz
  const span = r.m[r.m.length - 1][0] - r.m[0][0];
  check('recorder keeps last 60 s only', span <= 60000 && span > 59000 && r.m.length < 3700, 'rows=' + r.m.length + ' span=' + (span / 1000).toFixed(1) + 's');
  const t1 = r.m[r.m.length - 1][0] - 20000; r.event({ tStart: t1 - 500, tEnd: t1 + 500, kind: 'throw' });
  const tr = r.snapshot(true, 1000); check('recorder trim keeps event +-1 s', tr.motion.length > 170 && tr.motion.length < 190, 'rows=' + tr.motion.length);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
