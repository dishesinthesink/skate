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
  ['Ollie', 0, 0], ['Pop Shove-It', 0, 1], ['Frontside Pop Shove-It', 0, -1], ['360 Shove-It', 0, 2], ['540 Shove-It', 0, 3],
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
  const cfg = clone(cfgBase); const { throws, hops } = run(synth.specForTrick(0, 0, cfg, { airMs: 150 }), cfg);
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
