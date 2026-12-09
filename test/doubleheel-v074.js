// v0.7.4 validation of the v0.7.2/v0.6.2 tumble rule against Dillon's FLAT double heelflips (upload-doubleheel-1.json, v0.7.3 export,
// dropdown "Double Heelflip", session cleared first). Pure rolls must stay Double Heelflip; his Laser Flips / 360 Flips (tumbling) must not.
// Run: node test/doubleheel-v074.js
const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js'); const Engine = require('../src/engine.js');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

function replay(t, learned) {
  const cfg = JSON.parse(JSON.stringify(cfgBase)); cfg.detect.dtMode = 'timestamp'; SG.applyLearned(cfg, learned);
  const ori = {}; for (const o of t.orientation) ori[o[0]] = o;
  const out = [];
  const e = new Engine(cfg, { onThrow: r => out.push(r) });
  for (const r of t.motion) { const o = ori[r[0]]; if (o) e.setOrientation(o.slice(1, 4)); e.push({ t: r[0], iv: r[1], a: [r[2], r[3], r[4]], u: [r[5], r[6], r[7]], r: [r[8], r[9], r[10]] }); }
  return out[0] || null;
}
const DH = require('./fixtures/dillon-doubleheel-v074.json');
const LS = require('./fixtures/dillon-laserflip-v072.json');
const F3 = require('./fixtures/dillon-360flip-v062.json');

const pure = [];
for (const t of DH.throws) {
  const r = replay(t, DH.learned), m = r && r.measure, lab = '#' + t.index + ' (' + t.kind + ')';
  if (t.kind === 'doubleheel') {
    check(lab + ' -> Double Heelflip, clean', !!r && r.result.name === 'Double Heelflip' && r.result.landing === 'clean' && !r.result.tumble, r && r.result.name + '/' + r.result.landing);
    check(lab + ' flat roll: ~ -2 turns, yaw ~ 0, off-axis share < 10 %', !!m && m.flipDeg < -680 && m.flipDeg > -760 && Math.abs(m.yawDeg) < 25 && m.tumbleFrac < 0.10 && m.tumbleDeg < 80, m && Math.round(m.flipDeg) + '/' + Math.round(m.yawDeg) + ' ' + (m.tumbleFrac * 100).toFixed(0) + '% ' + Math.round(m.tumbleDeg));
    check(lab + ' gyro clipping does not matter (fast flat rolls saturate)', !!m && m.clipped > 0);
    pure.push(m);
  } else {
    check(lab + ' stays BAILED (under-rotated ~1.5 rolls, landed upside down)', !!r && r.result.name === 'BAILED', r && r.result.name);
  }
}
// distributions: pure vs tumbling
const tum = [];
for (const t of LS.throws) { const r = replay(t, LS.learned); if (r && r.measure) tum.push(r.measure); }
for (const t of F3.throws) if (t.kind === '360') { const r = replay(t, F3.learned); if (r && r.measure) tum.push(r.measure); }
const maxPureFrac = Math.max(...pure.map(m => m.tumbleFrac)), minTumFrac = Math.min(...tum.map(m => m.tumbleFrac));
const maxPureDeg = Math.max(...pure.map(m => m.tumbleDeg)), minTumDeg = Math.min(...tum.map(m => m.tumbleDeg));
console.log('   pure doubles: max share ' + (maxPureFrac * 100).toFixed(0) + '%, max off-axis ' + Math.round(maxPureDeg) + ' deg | tumbling (laser+360): min share ' + (minTumFrac * 100).toFixed(0) + '%, min off-axis ' + Math.round(minTumDeg) + ' deg');
check('share gap is clean: every pure double is below every tumbling throw by > 0.25', maxPureFrac + 0.25 < minTumFrac, (maxPureFrac).toFixed(2) + ' vs ' + minTumFrac.toFixed(2));
check('off-axis degrees gap is clean (> 150 deg apart)', maxPureDeg + 150 < minTumDeg, Math.round(maxPureDeg) + ' vs ' + Math.round(minTumDeg));
check('configured cut (33 % / 250 deg) sits inside both gaps', cfgBase.tumble.minFrac > maxPureFrac && cfgBase.tumble.minFrac < minTumFrac && cfgBase.tumble.minDeg > maxPureDeg && cfgBase.tumble.minDeg < minTumDeg);
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
