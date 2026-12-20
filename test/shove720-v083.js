// v0.8.3 regression: fast flat shove-its (360/540/720) generate 0.9-2.3 g of in-plane centrifugal
// acceleration (|axy| = w^2 r, r ~ 4.7 cm) while in true free fall (|az| ~ 0.02-0.03 g).
// Before v0.8.3, 8 of Dillon's 11 fast 720-level shove-its in upload-720shove-1.json were completely
// dropped (detected='none'). With centrifugal-immune _ffG(s), all 11 are detected as primary freefall
// with cleaner yaw, while palm twists, vertical steering-wheel twists, and no-push wobbles remain blocked.
// Run: node test/shove720-v083.js
const fs = require('fs');
const path = require('path');

const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js');
const Engine = require('../src/engine.js');
const fx = require('./fixtures/dillon-720shove-v083.json');

let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

function makeCfg(tweak) {
  const cfg = JSON.parse(JSON.stringify(cfgBase));
  if (fx.learned) SG.applyLearned(cfg, fx.learned);
  if (fx.level) cfg.level = fx.level;
  if (tweak) tweak(cfg);
  return cfg;
}

function replayMotion(rows, tweak) {
  const cfg = makeCfg(tweak);
  const throws = [], bursts = [], hops = [], supp = [];
  const e = new Engine(cfg, {
    onThrow: r => throws.push(r),
    onBurst: r => bursts.push(r),
    onHop: r => hops.push(r),
    onSuppressed: r => supp.push(r),
  });
  for (const r of rows) {
    e.push({ t: r[0], iv: r[1], a: [r[2], r[3], r[4]], u: r[5] != null ? [r[5], r[6], r[7]] : null, r: [r[8], r[9], r[10]] });
  }
  return { throws, bursts, hops, supp };
}

// ---------- 1. Real upload-720shove-1.json throws ----------
let recoveredMissed = 0;
for (const t of fx.throws) {
  const res = replayMotion(t.motion);
  const rec = res.throws.find(x => Math.abs(x.measure.yawDeg) > 400) || res.throws[0];
  const lab = 'real T#' + t.index + ' (was ' + t.wasDetected + ')';
  if (t.index === 17) {
    // T#17 launches immediately after T#16 (Ollie) during its 400 ms cooldown, so burst-fallback catches it cleanly
    check(lab + ' -> detected during cooldown (burst-fallback or freefall)', !!rec && (rec.detected === 'burst-fallback' || rec.detected === 'freefall'), rec ? rec.detected + ' ' + rec.result.name + ' yaw=' + Math.round(rec.measure.yawDeg) : 'NONE');
    check(lab + ' -> classified as 720 Pop Shove-It (clean)', !!rec && rec.result.name === '720 Pop Shove-It' && rec.result.landing !== 'bail', rec && rec.result.name + '/' + rec.result.landing);
  } else {
    check(lab + ' -> detected as primary freefall', !!rec && rec.detected === 'freefall', rec ? rec.detected + ' ' + rec.result.name + ' yaw=' + Math.round(rec.measure.yawDeg) + ' air=' + Math.round(rec.measure.airMs || 0) + 'ms' : 'NONE');
    check(lab + ' -> classified as 720 or 900 Pop Shove-It (not Ollie/BAILED)', !!rec && (rec.result.name === '720 Pop Shove-It' || rec.result.name === '900 Pop Shove-It') && rec.result.landing !== 'bail', rec && rec.result.name + '/' + rec.result.landing);
    check(lab + ' -> realistic airMs (550-950 ms)', !!rec && rec.measure.airMs >= 550 && rec.measure.airMs <= 950, rec && Math.round(rec.measure.airMs) + 'ms');
  }

  if (t.wasDetected === 'none') {
    recoveredMissed++;
    const off = replayMotion(t.motion, c => { c.detect.flatSpinDps = 0; });
    check(lab + ' with flatSpinDps=0 is missed again (test bites)', off.throws.length === 0, 'throws=' + off.throws.length);
  }
}
check('all 8 previously missed real 720-level shove-its recovered', recoveredMissed === 8, 'recovered=' + recoveredMissed);

// ---------- 2. Synthetic 360 / 540 / 720 Pop Shove-Its (backside & frontside) with realistic centrifugal accel ----------
const G = 9.80665;
const R_OFFSET = 0.047; // 4.7 cm off-centre accelerometer (measured from Dillon's iPhone)

function synthFlatShove({ yawTargetDeg, airMs, launchG = 2.8, catchG = 10, azAirG = 0.02, preGravity = [0, 0, -G], dtMs = 16.67, startT = 1000 }) {
  const rows = [];
  let t = startT;
  const push = (a, r) => { rows.push([t, dtMs, a[0], a[1], a[2], 0, 0, 0, r[0], r[1], r[2]]); t += dtMs; };
  // 400 ms flat hold
  for (let i = 0; i < 24; i++) push(preGravity, [0, 0, 0]);
  // 100 ms upward launch push
  for (let i = 0; i < 6; i++) {
    const f = Math.sin((i + 1) / 6 * Math.PI);
    push([0, 0, -G * (1 + (launchG - 1) * f)], [0, 0, 0]);
  }
  // air phase: pure Z-spin at constant omega with off-centre centrifugal |axy| = omega^2 * r
  const nAir = Math.round(airMs / dtMs);
  const gammaDps = yawTargetDeg / (airMs / 1000);
  const omega = (Math.abs(gammaDps) * Math.PI) / 180;
  const centA = omega * omega * R_OFFSET; // m/s^2 in XY plane
  for (let i = 0; i < nAir; i++) {
    const th = (i / nAir) * 2 * Math.PI;
    push([centA * Math.cos(th), centA * Math.sin(th), -azAirG * G], [30 * Math.cos(th), 30 * Math.sin(th), gammaDps]);
  }
  // 50 ms catch impact
  push([2 * G, 0, -catchG * G], [0, 0, gammaDps * 0.2]);
  push([0.5 * G, 0, -3 * G], [0, 0, 0]);
  push([0, 0, -1.5 * G], [0, 0, 0]);
  // 500 ms post-catch settle
  for (let i = 0; i < 30; i++) push(preGravity, [0, 0, 0]);
  return rows;
}

const synthCases = [
  { name: '360 Pop Shove-It',           yaw: -360, airMs: 420 },
  { name: 'Frontside 360 Pop Shove-It', yaw: +360, airMs: 420 },
  { name: '540 Pop Shove-It',           yaw: -540, airMs: 560 },
  { name: 'Frontside 540 Pop Shove-It', yaw: +540, airMs: 560 },
  { name: '720 Pop Shove-It',           yaw: -720, airMs: 680 },
  { name: 'Frontside 720 Pop Shove-It', yaw: +720, airMs: 680 },
];

for (const sc of synthCases) {
  const rows = synthFlatShove({ yawTargetDeg: sc.yaw, airMs: sc.airMs });
  const res = replayMotion(rows);
  const rec = res.throws[0];
  check('synth ' + sc.name + ' -> detected as freefall ' + sc.name,
    res.throws.length === 1 && rec.detected === 'freefall' && rec.result.name === sc.name && rec.result.landing !== 'bail',
    rec ? rec.detected + ' ' + rec.result.name + ' yaw=' + Math.round(rec.measure.yawDeg) + ' minAG=' + rec.measure.minAG.toFixed(2) + 'g' : 'NONE');
}

// ---------- 3. Synthetic rapid-fire 720 Pop Shove-It during cooldown (burst-fallback rule d) ----------
{
  const first = synthFlatShove({ yawTargetDeg: -360, airMs: 360, startT: 1000 });
  // Trim first's post-catch settle to ~300 ms so the engine is in 'cooldown' (postMs=250, cooldownMs=400) when throw 2 launches
  const firstEnd = first[first.length - 1][0];
  const trimmed = first.filter(r => r[0] <= firstEnd - 220);
  const tNext = trimmed[trimmed.length - 1][0] + 16.67;
  // Build throw 2 with a short 80 ms hold + launch push + 720 flat spin (minAG ~ 1.64 g)
  const second = synthFlatShove({ yawTargetDeg: -720, airMs: 680, startT: tNext }).slice(20);
  // Re-timestamp second continuously after trimmed
  const offset = second[0][0] - tNext;
  const secondShifted = second.map(r => [r[0] - offset, ...r.slice(1)]);
  const res = replayMotion(trimmed.concat(secondShifted));
  check('rapid-fire 720 during cooldown -> both throws detected (rule d)', res.throws.length === 2 && res.throws[1].result.name === '720 Pop Shove-It', 'throws=' + res.throws.map(t => t.detected + ':' + t.result.name).join(', '));
}

// ---------- 4. False-positive rejection ----------
// 4a. Fast flat palm twist (|gamma|=900 dps, |axy|=1.6g, |az| stays ~1.0 g)
{
  const rows = synthFlatShove({ yawTargetDeg: -360, airMs: 400, azAirG: 1.0, launchG: 2.0 });
  const res = replayMotion(rows);
  check('FP: fast flat twist in palm (|az|=1.0g) -> 0 throws', res.throws.length === 0, 'throws=' + res.throws.length);
}

// 4b. Vertical "steering wheel" twist (phone held upright, |ay|=1g, |az|=0g, shaken then twisted)
{
  const rows = [];
  let t = 1000, dt = 16.67;
  const push = (a, r) => { rows.push([t, dt, a[0], a[1], a[2], 0, 0, 0, r[0], r[1], r[2]]); t += dt; };
  for (let i = 0; i < 24; i++) push([0, -G, 0], [0, 0, 0]);
  // shake to exceed launchG
  for (let i = 0; i < 6; i++) push([0, -2.2 * G, 0], [0, 0, 0]);
  // twist around Z while vertical (|az|=0g, |axy|=1.8g)
  for (let i = 0; i < 24; i++) push([1.5 * G, -G, 0.02 * G], [0, 0, -900]);
  for (let i = 0; i < 30; i++) push([0, -G, 0], [0, 0, 0]);
  const res = replayMotion(rows);
  check('FP: vertical steering-wheel twist (|gz|<0.55) -> 0 throws', res.throws.length === 0, 'throws=' + res.throws.length);
}

// 4c. No launch push (gentle flat wobble + spin without upward toss push)
{
  const rows = synthFlatShove({ yawTargetDeg: -360, airMs: 400, launchG: 1.05 });
  const res = replayMotion(rows);
  // Note: launchArmedG=1.3 blocks freefall, and let's verify freefall is suppressed
  const ffThrows = res.throws.filter(x => x.detected === 'freefall');
  check('FP: no launch push (1.05g < launchArmedG 1.3g) -> 0 freefall throws', ffThrows.length === 0 && res.supp.length > 0, 'ff=' + ffThrows.length + ' supp=' + res.supp.length);
}

// ---------- 5. Version & docs ----------
const rd = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const ge = (a, b) => a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] >= b[2];
const ver = SG.VERSION.split('.').map(Number);
check('SG.VERSION >= 0.8.3', ge(ver, [0, 8, 3]), SG.VERSION);
const html = rd('index.html');
const qvs = [...html.matchAll(/\?v=([0-9]+\.[0-9]+\.[0-9]+)/g)].map(m => m[1]);
check('index.html cache-busters all match SG.VERSION', qvs.length > 0 && qvs.every(v => v === SG.VERSION), qvs.length + ' refs');
check('README documents v0.8.3', /## v0\.8\.3/.test(rd('README.md')));

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
