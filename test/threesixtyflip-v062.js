// v0.6.2 regression: Dillon's real 360-flip throws (upload-360flip-1.json, v0.6.1 export) used to read as "Double Kickflip".
// Each fixture entry is one throw window (raw devicemotion + orientation) cut from that upload. Pure double/triple-kickflip
// rolls from the same session must NOT change. Run: node test/threesixtyflip-v062.js
const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js'); const Engine = require('../src/engine.js');
const d = require('./fixtures/dillon-360flip-v062.json');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

function replay(t, tweak) {
  const cfg = JSON.parse(JSON.stringify(cfgBase)); cfg.detect.dtMode = 'timestamp'; SG.applyLearned(cfg, d.learned);
  if (tweak) tweak(cfg);
  const ori = {}; for (const o of t.orientation) ori[o[0]] = o;
  const out = [];
  const e = new Engine(cfg, { onThrow: r => out.push(r) });
  for (const r of t.motion) { const o = ori[r[0]]; if (o) e.setOrientation(o.slice(1, 4)); e.push({ t: r[0], iv: r[1], a: [r[2], r[3], r[4]], u: [r[5], r[6], r[7]], r: [r[8], r[9], r[10]] }); }
  return out[0] || null;
}

for (const t of d.throws) {
  const r = replay(t);
  const m = r && r.measure;
  const lab = '#' + t.index + ' (' + t.kind + ', dropdown "' + t.intended + '")';
  if (t.kind === '360') {
    check(lab + ' -> 360 Flip', !!r && r.result.name === '360 Flip' && r.result.tumble === true, r && r.result.name);
    check(lab + ' roll still ~2 turns, yaw ~0 (numbers unchanged)', !!m && Math.abs(m.flipDeg) > 600 && Math.abs(m.flipDeg) < 800 && Math.abs(m.yawDeg) < 80, m && Math.round(m.flipDeg) + '/' + Math.round(m.yawDeg));
    check(lab + ' off-axis share is high', !!m && m.tumbleFrac >= 0.4 && m.tumbleDeg >= 330, m && (m.tumbleFrac * 100).toFixed(0) + '% ' + Math.round(m.tumbleDeg));
    const off = replay(t, c => { c.tumble.enabled = false; });
    check(lab + ' with the tumble rule off it is the old Double Kickflip (proves the test bites)', !!off && off.result.name === 'Double Kickflip', off && off.result.name);
  } else {
    check(lab + ' keeps its name ' + t.nameThen, !!r && r.result.name === t.nameThen && !r.result.tumble, r && r.result.name);
    check(lab + ' is a pure roll (off-axis share < 15%)', !!m && m.tumbleFrac < 0.15, m && (m.tumbleFrac * 100).toFixed(0) + '%');
  }
}

// classifier-level: thresholds and neighbours
const base = { yawDeg: 0, flipDeg: 720, pitchDeg: 0, tiltDeg: 5, clipped: 0 };
const cfg = JSON.parse(JSON.stringify(cfgBase));
const c = (m) => SG.classify(Object.assign({}, base, m), cfg).name;
check('classify: 720 flip, no tumble data -> Double Kickflip', c({}) === 'Double Kickflip');
check('classify: 720 flip, 10% off-axis -> Double Kickflip', c({ tumbleDeg: 60, tumbleFrac: 0.10 }) === 'Double Kickflip');
check('classify: 720 flip, 45% off-axis -> 360 Flip', c({ tumbleDeg: 400, tumbleFrac: 0.45 }) === '360 Flip');
check('classify: 720 flip, high share but tiny off-axis path -> Double Kickflip', c({ tumbleDeg: 100, tumbleFrac: 0.45 }) === 'Double Kickflip');
check('classify: 360 flip (flip 1, 360 yaw) from the guide still 360 Flip', c({ flipDeg: 360, yawDeg: -360 }) === '360 Flip');
check('classify: single kickflip with tumble data stays Kickflip', c({ flipDeg: 360, tumbleDeg: 400, tumbleFrac: 0.5 }) === 'Kickflip');
check('classify: double HEELflip with tumble is a Laser Flip (v0.7.2 mirror)', c({ flipDeg: -720, tumbleDeg: 400, tumbleFrac: 0.5 }) === 'Laser Flip');
check('classify: pure double HEELflip (no tumble) stays Double Heelflip', c({ flipDeg: -720, tumbleDeg: 60, tumbleFrac: 0.1 }) === 'Double Heelflip');
check('classify: pop shove-it unaffected', c({ flipDeg: 0, yawDeg: -180, tumbleDeg: 300, tumbleFrac: 0.9 }) === 'Pop Shove-It');
check('classify: bailed 720 tumble still BAILED when upside down', c({ tiltDeg: 160, tumbleDeg: 400, tumbleFrac: 0.45 }) === 'BAILED');

console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
