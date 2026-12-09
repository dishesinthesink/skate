// v0.7.5: Varial Kickflip / Varial Heelflip from Dillon's varial session (upload-varialkick-1.json, dropdown "Varial Kickflip").
// His varial toss swings the board's nose up through vertical (|pitch| ~ 90 deg), where the old Euler ODE hit its coordinate pole and
// landed in one of two equivalent branches: flip 380 / yaw -147 (Varial Kickflip) OR flip 205 / yaw +37 / pitch ~190 (read as "Ollie").
// v0.7.5 reads yaw and roll from a pole-free rotation matrix. Run: node test/varial-v075.js
const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js'); const Engine = require('../src/engine.js');
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

function replay(t, learned) {
  const cfg = JSON.parse(JSON.stringify(cfgBase)); cfg.detect.dtMode = 'timestamp'; SG.applyLearned(cfg, learned);
  const ori = {}; for (const o of t.orientation) ori[o[0]] = o;
  const out = []; const e = new Engine(cfg, { onThrow: r => out.push(r) });
  for (const r of t.motion) { const o = ori[r[0]]; if (o) e.setOrientation(o.slice(1, 4)); e.push({ t: r[0], iv: r[1], a: [r[2], r[3], r[4]], u: [r[5], r[6], r[7]], r: [r[8], r[9], r[10]] }); }
  return out[0] || null;
}
const FX = require('./fixtures/dillon-varialkick-v075.json');
const want = { last: 'Varial Kickflip', varialK: 'Varial Kickflip', poleK: 'Varial Kickflip', varialH: 'Varial Heelflip', poleH: 'Varial Heelflip' };
let nOk = 0;
for (const t of FX.throws) {
  const r = replay(t, FX.learned), m = r && r.measure, lab = '#' + t.index + ' (' + t.kind + ', was ' + t.nameThen + ')';
  const sgn = want[t.kind] === 'Varial Kickflip' ? 1 : -1;
  check(lab + ' -> ' + want[t.kind] + ', clean', !!r && r.result.name === want[t.kind] && r.result.landing === 'clean', r && r.result.name + '/' + r.result.landing);
  check(lab + ' roll ~ +/-360 in the right direction, yaw ~ -145 (backside), pitch small',
    !!m && sgn * m.flipDeg > 330 && sgn * m.flipDeg < 430 && m.yawDeg < -110 && m.yawDeg > -190 && Math.abs(m.pitchDeg) < 60,
    m && Math.round(m.flipDeg) + '/' + Math.round(m.yawDeg) + '/' + Math.round(m.pitchDeg));
  if (r && r.result.name === want[t.kind]) nOk++;
}
check('his last toss (the solid varial kickflip) reads Varial Kickflip', (() => { const r = replay(FX.throws.find(t => t.kind === 'last'), FX.learned); return !!r && r.result.name === 'Varial Kickflip' && r.result.landing === 'clean'; })());
check('every pole-pass throw that used to read Ollie now reads a varial', FX.throws.filter(t => /^pole/.test(t.kind)).every(t => { const r = replay(t, FX.learned); return r && /^Varial/.test(r.result.name); }));

// the matrix track and the ODE agree when nothing goes near the pole (kickflip + shove, no nose-up swing): rerun the older fixtures
const F3 = require('./fixtures/dillon-360flip-v062.json'), LS = require('./fixtures/dillon-laserflip-v072.json'), DH = require('./fixtures/dillon-doubleheel-v074.json');
const nm = (fx, k) => fx.throws.filter(t => t.kind === k).map(t => { const r = replay(t, fx.learned); return r && r.result.name; });
check('360 flips unchanged', nm(F3, '360').every(n => n === '360 Flip'), nm(F3, '360').join());
check('pure kickflip doubles / triple unchanged', nm(F3, 'pureDK').every(n => n === 'Double Kickflip') && nm(F3, 'pureTriple').every(n => n === 'Triple Kickflip'), nm(F3, 'pureDK').join() + ' ' + nm(F3, 'pureTriple').join());
check('laser flips unchanged', LS.throws.filter(t => t.kind === 'laser').every(t => { const r = replay(t, LS.learned); return r && r.result.name === 'Laser Flip'; }));
check('double heelflips unchanged', DH.throws.filter(t => t.kind === 'doubleheel').every(t => { const r = replay(t, DH.learned); return r && r.result.name === 'Double Heelflip'; }));
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
