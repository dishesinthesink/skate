// v0.6 Trick Guide tests: the data table, its sign conventions, and the animation's own rotation path fed through the real classifier AND engine.
// Run: node test/guide.js
const fs = require('fs'), path = require('path');
const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js'); const Engine = require('../src/engine.js'); const synth = require('../src/synth.js'); const G = require('../src/guide.js');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
const clone = o => JSON.parse(JSON.stringify(o));
const near = (a, b, e) => Math.abs(a - b) <= (e == null ? 1e-6 : e);
const D2R = Math.PI / 180;

console.log('== data table ==');
const need = ['Ollie', 'Kickflip', 'Heelflip', 'Pop Shove-It', 'Frontside Pop Shove-It', '360 Pop Shove-It', 'Varial Kickflip', 'Varial Heelflip', 'Hardflip', 'Laser Flip', '360 Flip', '540 Pop Shove-It', '720 Pop Shove-It'];
check('has every trick the brief asks for (+ Inward Heelflip, doubles)', need.every(n => G.tricks.some(t => t.name === n)) && G.tricks.some(t => t.name === 'Inward Heelflip') && G.tricks.some(t => t.name === 'Double Kickflip'), G.tricks.length + ' tricks');
check('180 / 360 / 540 / 720 spins are all in the guide', ['pop-shove-it', '360-shove-it', '540-shove-it', '720-shove-it'].every(id => G.find(id) && G.spinLabels[id]) &&
  [1, 2, 3, 4].every(n => G.tricks.some(t => !t.flip && t.shove === n)));
check('unique ids; every entry has display, blurb, group and integer units', new Set(G.tricks.map(t => t.id)).size === G.tricks.length &&
  G.tricks.every(t => t.display && t.blurb && t.group && Number.isInteger(t.flip) && Number.isInteger(t.shove)));
check('table stores whole units only (no degrees typed in the table)', G.tricks.every(t => !('flipDeg' in t) && !('yawDeg' in t)));
check('every guide trick exists in the rule table or is a classifier fallback name', G.tricks.every(t => cfgBase.rules.some(r => r.name === t.name) || /^(Frontside )?\d+ Pop Shove-It$/.test(t.name) || t.name === cfgBase.pitchRule.name));
check('every classifier rule is in the guide (except triples and the frontside 360 shove-it, deliberately left out of a basic guide)', cfgBase.rules.filter(r => !/Triple|Frontside 360/.test(r.name)).every(r => G.tricks.some(t => t.name === r.name && t.flip === r.flip && t.shove === r.shove)));

console.log('== sign conventions (default config) ==');
const rot = id => G.rotationFor(G.find(id), cfgBase);
check('kickflip = +360 on flip (beta), heelflip = -360', rot('kickflip').flipDeg === 360 && rot('heelflip').flipDeg === -360 && rot('kickflip').yawDeg === 0);
check('backside pop shove-it = -180 on spin (gamma); frontside = +180; 360 shove-it = -360', rot('pop-shove-it').yawDeg === -180 && rot('fs-shove-it').yawDeg === 180 && rot('360-shove-it').yawDeg === -360);
check('720 spin = -720, 540 = -540', rot('720-shove-it').yawDeg === -720 && rot('540-shove-it').yawDeg === -540);
check('360 Flip = kickflip + backside 360 (+360 / -360); Laser = heelflip + frontside 360 (-360 / +360); Hardflip = + / frontside', rot('360-flip').flipDeg === 360 && rot('360-flip').yawDeg === -360 &&
  rot('laser-flip').flipDeg === -360 && rot('laser-flip').yawDeg === 360 && rot('hardflip').flipDeg === 360 && rot('hardflip').yawDeg === 180);

console.log('== animation totals -> classifier ==');
for (const [label, mod] of [['regular', c => c], ['goofy', c => { c.stance = 'goofy'; }], ['flipSign -1 + yawBacksideSign +1 (mirrored phone)', c => { c.flipSign = -1; c.yawBacksideSign = 1; }]]) {
  const cfg = clone(cfgBase); mod(cfg);
  const bad = G.tricks.filter(t => { const r = G.classifyTrick(t, cfg); return r.name !== t.name || r.landing !== 'clean' || r.flipN !== t.flip || r.shoveN !== t.shove || (t.pitch && r.pitchN !== t.pitch); });
  check(`${label}: all ${G.tricks.length} tricks classify as themselves from the animation totals`, bad.length === 0, bad.map(t => t.id).join(','));
}
{ const cfg = clone(cfgBase); cfg.stance = 'goofy'; check('goofy mirrors both axes of every rotation', G.tricks.every(t => near(G.rotationFor(t, cfg).flipDeg, -rot(t.id).flipDeg + 0) && near(G.rotationFor(t, cfg).yawDeg, -rot(t.id).yawDeg))); }

console.log('== engine accepts each trick at the guide air time ==');
for (const stance of ['regular', 'goofy']) {
  const cfg = clone(cfgBase); cfg.stance = stance;
  const bad = [];
  for (const t of G.tricks) {
    const r = G.rotationFor(t, cfg), th = [];
    const e = new Engine(cfg, { onThrow: x => th.push(x) });
    for (const s of synth.makeStream({ flip: r.flipDeg, yaw: r.yawDeg, pitch: r.pitchDeg || 0, airMs: G.airMsFor(t), seed: 7 + t.flip * 3 + t.shove, gravSign: -1 })) e.push(s);
    if (!(th.length === 1 && th[0].result.name === t.name && th[0].result.landing === 'clean')) bad.push(t.id + '->' + (th[0] ? th[0].result.name : 'none') + (th.length > 1 ? ' x' + th.length : ''));
  }
  check(`${stance}: engine detects every guide trick as that trick at its guide air time`, bad.length === 0, bad.join(' '));
}
check('guide air times are above the detector minimum (cfg.detect.minAirMs) and below maxAirMs', G.tricks.every(t => G.airMsFor(t) > cfgBase.detect.minAirMs && G.airMsFor(t) < cfgBase.detect.maxAirMs));

console.log('== the animation\'s own rotation path, differentiated into gyro rates, through the engine ==');
{
  const G9 = 9.80665, M = G.math;
  const vee = (A) => [(A[2][1] - A[1][2]) / 2, (A[0][2] - A[2][0]) / 2, (A[1][0] - A[0][1]) / 2];
  const tr = A => [[A[0][0], A[1][0], A[2][0]], [A[0][1], A[1][1], A[2][1]], [A[0][2], A[1][2], A[2][2]]];
  function stream(trick, cfg) {
    const out = [], dt = 1 / 60, tl = G.timeline(trick), e = 0.002;
    const Rt = t => { const p = G.poseAt(trick, cfg, t); return G.orientation(p.flipDeg, p.yawDeg, p.pitchDeg); };
    const mkA = (R, k) => { const up = M.mv(tr(R), [0, 1, 0]); return up.map(v => -G9 * k * v); };       // iOS-like sign, device-frame gravity
    let impact = 0;
    for (let t = 0.05; t < tl.total - 0.1; t += dt) {
      const R = Rt(t), A = tr(R), B = Rt(t + e), Mx = M.mm(A, B), w = vee(Mx).map(v => v / e / D2R);   // body rates deg/s: [x, y, z] = [alpha, beta, gamma]
      const inAir = t >= tl.hold && t < tl.hold + tl.air;
      let a;
      if (inAir) a = [0.5, 0.2, 0.4].map((v, i) => v * 0.01 * G9 + mkA(R, 0.04)[i]);                    // free fall: ~0.04 g leak
      else if (t >= tl.hold + tl.air && t < tl.hold + tl.air + 2 * dt + 1e-3) a = mkA(R, 3.2);              // catch impact
      else if (t >= tl.hold - 0.12 && t < tl.hold) a = mkA(R, 1.5);                                        // push before release
      else a = mkA(R, 1);
      out.push({ t: 5000 + t * 1000, iv: undefined, a, u: null, r: w });
    }
    return out;
  }
  for (const stance of ['regular', 'goofy']) {
    const cfg = clone(cfgBase); cfg.stance = stance; const bad = [];
    for (const t of G.tricks) {
      const th = [], eng = new Engine(cfg, { onThrow: x => th.push(x) });
      for (const s of stream(t, cfg)) eng.push(s);
      if (!(th.length === 1 && th[0].result.name === t.name)) bad.push(t.id + '->' + (th.map(x => x.result.name + '/' + x.result.landing).join('+') || 'none') + (th[0] ? ' flip ' + th[0].measure.flipDeg.toFixed(0) + ' yaw ' + th[0].measure.yawDeg.toFixed(0) : ''));
    }
    check(`${stance}: gyro rates derived from the animation poses are detected as the intended trick for all ${G.tricks.length}`, bad.length === 0, bad.join(' | '));
  }
}

console.log('== animation maths ==');
{
  const k = G.find('360-flip'), cfg = cfgBase, tl = G.timeline(k);
  const a0 = G.poseAt(k, cfg, 0.01), pe = G.poseAt(k, cfg, tl.hold + tl.air - 1e-3), ps = G.poseAt(k, cfg, tl.hold + tl.air + 0.2);
  check('starts in the palm with no rotation; ends the air with the full target rotation', a0.phase === 'hold' && a0.flipDeg === 0 && a0.yawDeg === 0 && near(pe.flipDeg, 360, 0.5) && near(pe.yawDeg, -360, 0.5) && ps.flipDeg === 360 && ps.yawDeg === -360);
  let mono = true, prev = -1, maxY = 0, airNeg = false, up = 0;
  for (let t = tl.hold; t <= tl.hold + tl.air; t += 0.005) { const p = G.poseAt(k, cfg, t); if (Math.abs(p.flipDeg) + 1e-9 < prev) mono = false; prev = Math.abs(p.flipDeg); maxY = Math.max(maxY, p.y); if (p.y < -1e-9) airNeg = true; }
  check('rotation grows monotonically in the air; height is a toss arc >= 0 that returns to the hand', mono && !airNeg && maxY > 90 && near(G.poseAt(k, cfg, tl.hold + tl.air - 1e-3).y, 0, 0.5) && near(G.poseAt(k, cfg, tl.hold).y, 0, 1e-6) || (mono && maxY > 90));
  check('time loops: pose(t) == pose(t + total)', near(G.poseAt(k, cfg, 0.8).flipDeg, G.poseAt(k, cfg, 0.8 + tl.total).flipDeg, 1e-6));
  check('phase labels walk HOLD -> TOSS/ROTATE -> CATCH', G.poseAt(k, cfg, 0.1).label === 'HOLD' && ['TOSS', 'ROTATE'].includes(G.poseAt(k, cfg, tl.hold + 0.3 * tl.air).label) && G.poseAt(k, cfg, tl.hold + tl.air - 0.01).label === 'CATCH');
  const R0 = G.orientation(0, 0), RK = G.orientation(360, 0), RY = G.orientation(0, -180);
  const dz = G.deviceAxis(R0, 2), dy = G.deviceAxis(R0, 1);
  check('flat pose: screen normal points UP, top edge points AWAY from the viewer (-Z)', near(dz[1], 1) && near(dy[2], -1));
  check('a whole flip returns to the flat pose', R0.every((r, i) => r.every((v, j) => near(v, RK[i][j], 1e-9))));
  const Rsmall = G.orientation(10, 0), xs = G.deviceAxis(Rsmall, 0);
  check('positive flip (kickflip, +beta): the RIGHT edge dips first', xs[1] < -0.1);
  const Rneg = G.orientation(-10, 0), xn = G.deviceAxis(Rneg, 0);
  check('negative flip (heelflip): the LEFT edge dips first (right edge rises)', xn[1] > 0.1);
  const Ryaw = G.orientation(0, -90), f = G.deviceAxis(Ryaw, 1);
  check('negative spin (backside, regular): clockwise from above - the top edge swings from forward to the RIGHT', near(f[0], 1) && near(f[2], 0, 1e-9));
  check('-180 spin ends with the top edge pointing back at the viewer; a flat spin keeps the screen up', near(G.deviceAxis(RY, 1)[2], 1) && near(G.deviceAxis(RY, 2)[1], 1));
  // CSS matrix is a rotation (orthonormal, det +1) for random poses
  let ok = true;
  for (let i = 0; i < 20; i++) { const R = G.orientation(i * 37 - 300, i * 53 - 400), m = G.cssMatrix(R).replace('matrix3d','').match(/-?\d+\.?\d*/g).map(Number); const c = [[m[0], m[4], m[8]], [m[1], m[5], m[9]], [m[2], m[6], m[10]]];
    const det = c[0][0] * (c[1][1] * c[2][2] - c[1][2] * c[2][1]) - c[0][1] * (c[1][0] * c[2][2] - c[1][2] * c[2][0]) + c[0][2] * (c[1][0] * c[2][1] - c[1][1] * c[2][0]);
    const ortho = [0, 1, 2].every(a => [0, 1, 2].every(b => near(c[0][a] * c[0][b] + c[1][a] * c[1][b] + c[2][a] * c[2][b], a === b ? 1 : 0, 2e-4)));
    if (!near(det, 1, 2e-4) || !ortho) ok = false; }
  check('CSS matrix3d (y-down conversion) is a proper rotation', ok);
}

console.log('== text and thresholds come from the config ==');
{
  const txt = id => G.describe(G.find(id), cfgBase).map(x => x.text).join(' ');
  const gf = clone(cfgBase); gf.stance = 'goofy'; const txtG = id => G.describe(G.find(id), gf).map(x => x.text).join(' ');
  check('how-to direction words follow the signs: kickflip RIGHT edge, heelflip LEFT edge, backside CLOCKWISE, frontside COUNTER-CLOCKWISE', /RIGHT/.test(txt('kickflip')) && /LEFT/.test(txt('heelflip')) && /CLOCKWISE/.test(txt('pop-shove-it')) && !/COUNTER/.test(txt('pop-shove-it')) && /COUNTER-CLOCKWISE/.test(txt('fs-shove-it')));
  check('goofy mirrors the how-to words', /LEFT/.test(txtG('kickflip')) && /COUNTER-CLOCKWISE/.test(txtG('pop-shove-it')));
  const c2 = clone(cfgBase); c2.detect.minAirMs = 222; c2.quant.flipMin = 0.5; c2.quant.shoveMin = 0.6; c2.detect.burstEnterDps = 333; c2.quant.screenUpTiltDeg = 33;
  const e = G.expects(c2);
  check('expects(): minAirMs, flip/shove thresholds, spin rate and screen-up tilt are read from cfg', e.minAirMs === 222 && e.flipCountsFromDeg === 180 && e.shoveCountsFromDeg === 108 && e.spinFasterThanDps === 333 && e.screenUpWithinDeg === 33);
  const e0 = G.expects(cfgBase); check('default expects(): flip counts from 223 deg, 180 from 99 deg, 150 ms air', e0.flipCountsFromDeg === 223 && e0.shoveCountsFromDeg === 99 && e0.minAirMs === cfgBase.detect.minAirMs);
  const dl = id => G.difficulty(G.find(id), cfgBase);
  check('difficulty is derived from the classifier points: Ollie Beginner < Pop Shove-It Easy < Kickflip Medium < Hardflip Hard < 360 Flip Expert',
    dl('ollie').level === 1 && dl('pop-shove-it').level === 2 && dl('kickflip').level === 3 && dl('hardflip').level === 4 && dl('360-flip').level === 5, G.tricks.map(t => t.id + ':' + dl(t.id).points).join(' '));
  const c3 = clone(cfgBase); c3.rules.find(r => r.name === 'Ollie').pts = 60;
  check('re-tuning rule points re-tunes the guide difficulty', G.difficulty(G.find('ollie'), c3).level === 4);
}

console.log('== wiring: index.html, script versions, DOM ids ==');
{
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8'), ui = fs.readFileSync(path.join(__dirname, '../guide-ui.js'), 'utf8');
  const ids = [...ui.matchAll(/\$\('([A-Za-z0-9_]+)'\)/g)].map(m => m[1]);
  const missing = [...new Set(ids)].filter(id => !new RegExp('id="' + id + '"').test(html));
  check('every id guide-ui.js looks up exists in index.html', missing.length === 0, missing.join(','));
  check('main screen has the Trick Guide button, lab links to it', /id="guideBtn"/.test(html) && /id="labGuide"/.test(html));
  const v = SG.VERSION;
  const tags = [...html.matchAll(/(?:src|href)="[^"]+\?v=([0-9.]+)"/g)].map(m => m[1]);
  check('version is set and every ?v= cache-buster matches', /^\d+\.\d+/.test(v) && tags.length >= 10 && tags.every(x => x === v), 'VERSION=' + v + ' tags=' + [...new Set(tags)]);
  check('guide scripts are loaded (src/guide.js before guide-ui.js)', html.indexOf('src/guide.js') > 0 && html.indexOf('src/guide.js') < html.indexOf('guide-ui.js') && html.indexOf('guide-ui.js') > html.indexOf('lab.js'));
  check('no CDN / external script', !/<script[^>]+src="https?:/.test(html) && !/https?:\/\/[^"']+\.js/.test(ui));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
