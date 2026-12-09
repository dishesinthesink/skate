// v0.7.2 regression: Dillon's real Laser Flip throws (upload-laserflip-1.json, v0.7.1 export, Laser Flip dropdown) used to read as
// "Double Heelflip": roll ~ -740 (heelflip direction), yaw ~ 0, ~50 % of the rotation off the long axis - the exact mirror of his 360 flips.
// Each fixture entry is one throw window (raw devicemotion + orientation). Run: node test/laserflip-v072.js
const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js'); require('../src/guide.js'); const Engine = require('../src/engine.js');
const d = require('./fixtures/dillon-laserflip-v072.json');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

function replay(t, tweak) {
  const cfg = JSON.parse(JSON.stringify(cfgBase)); cfg.detect.dtMode = 'timestamp'; SG.applyLearned(cfg, d.learned);   // his saved calibration (flipMin 0.5)
  if (tweak) tweak(cfg);
  const ori = {}; for (const o of t.orientation) ori[o[0]] = o;
  const out = [];
  const e = new Engine(cfg, { onThrow: r => out.push(r) });
  for (const r of t.motion) { const o = ori[r[0]]; if (o) e.setOrientation(o.slice(1, 4)); e.push({ t: r[0], iv: r[1], a: [r[2], r[3], r[4]], u: [r[5], r[6], r[7]], r: [r[8], r[9], r[10]] }); }
  return out[0] || null;
}

for (const t of d.throws) {
  const r = replay(t), m = r && r.measure, lab = '#' + t.index + ' (' + t.kind + ')';
  if (t.kind === 'laser') {
    check(lab + ' -> Laser Flip', !!r && r.result.name === 'Laser Flip' && r.result.tumble === true && r.result.landing !== 'bail', r && r.result.name + '/' + r.result.landing);
    check(lab + ' roll is HEELflip direction (~ -2 turns), yaw ~ 0', !!m && m.flipDeg < -650 && m.flipDeg > -800 && Math.abs(m.yawDeg) < 40, m && Math.round(m.flipDeg) + '/' + Math.round(m.yawDeg));
    check(lab + ' off-axis share is high', !!m && m.tumbleFrac >= 0.45 && m.tumbleDeg >= 260, m && (m.tumbleFrac * 100).toFixed(0) + '% ' + Math.round(m.tumbleDeg));
    const off = replay(t, c => { c.tumble.enabled = false; });
    check(lab + ' with the tumble rule off it is the old Double Heelflip (test bites)', !!off && off.result.name === 'Double Heelflip', off && off.result.name);
  } else {
    check(lab + ' (kickflip direction, same session) stays 360 Flip', !!r && r.result.name === '360 Flip' && m.flipDeg > 650, r && r.result.name + ' ' + Math.round(m.flipDeg));
  }
}
// flip sign separates the mirror pair
const L = d.throws.filter(t => t.kind === 'laser').map(t => replay(t).measure.flipDeg), K = d.throws.filter(t => t.kind === '360').map(t => replay(t).measure.flipDeg);
check('flip sign cleanly separates Laser (all negative) from 360 Flip (all positive)', L.every(x => x < 0) && K.every(x => x > 0));

// the Trick Guide's own Laser Flip still classifies as Laser Flip (rules path, no tumble data)
const lf = SG.guide.find('laser-flip');
check('Guide Laser Flip exists', !!lf);
const cfg = JSON.parse(JSON.stringify(cfgBase));
const base = { yawDeg: 0, flipDeg: 0, pitchDeg: 0, tiltDeg: 5, clipped: 0 };
const c = m => SG.classify(Object.assign({}, base, m), cfg);
check('classify: flip -360 + frontside 360 -> Laser Flip', c({ flipDeg: -360, yawDeg: 360 }).name === 'Laser Flip');
check('classify: -720 roll, tumble 52 % / 390 deg -> Laser Flip', c({ flipDeg: -720, tumbleDeg: 390, tumbleFrac: 0.52 }).name === 'Laser Flip');
check('classify: -720 roll, tumble 52 % but yaw -200 (a shove on top) is not relabelled', c({ flipDeg: -720, yawDeg: -200, tumbleDeg: 390, tumbleFrac: 0.52 }).name !== 'Laser Flip');
check('classify: -720 roll, 10 % tumble -> Double Heelflip', c({ flipDeg: -720, tumbleDeg: 60, tumbleFrac: 0.1 }).name === 'Double Heelflip');
check('classify: +720 roll, tumble 52 % -> 360 Flip (unchanged)', c({ flipDeg: 720, tumbleDeg: 390, tumbleFrac: 0.52 }).name === '360 Flip');
check('classify: single heelflip with tumble stays Heelflip', c({ flipDeg: -360, tumbleDeg: 400, tumbleFrac: 0.5 }).name === 'Heelflip');
check('classify: -720 tumble landed upside down is BAILED', c({ flipDeg: -720, tiltDeg: 160, tumbleDeg: 400, tumbleFrac: 0.5 }).name === 'BAILED');
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
