// v0.7.7 Settings "Recalibrate: flat & forward": reference pose (gravity = flat, long axis = nose forward).
// Checks the capture math / rejection rules, that the landing tilt is measured against the calibrated flat, and that an
// uncalibrated engine behaves exactly as before. Run: node test/flatcal-v077.js
const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js'); const F = require('../src/flatcal.js'); const Engine = require('../src/engine.js'); const synth = require('../src/synth.js');
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x === undefined ? '' : '  ' + x)); };
const G = 9.80665, D2R = Math.PI / 180;
const clone = o => JSON.parse(JSON.stringify(o));
const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// gravity reading for a phone tilted by pitch (about x) and roll (about y) from flat screen-up, iOS sign (z negative)
function grav(pitchDeg, rollDeg) {
  const p = pitchDeg * D2R, r = rollDeg * D2R;
  // rotate the screen-up reading (0,0,-g): Rx(p) then Ry(r)
  let v = [0, -Math.sin(p) * G, -Math.cos(p) * G];
  v = [Math.cos(r) * v[0] - Math.sin(r) * v[2], v[1], Math.sin(r) * v[0] + Math.cos(r) * v[2]];
  return v;
}
const still = (a, n = 72, w = [1, 1, 1]) => Array.from({ length: n }, (_, i) => ({ t: i * 16.7, a: a.map(x => x + (Math.random() - 0.5) * 0.02), r: w }));

// ---------- 1) capture math ----------
{
  const r = F.fromSamples(still(grav(6, -4)));
  check('still, nearly flat capture -> accepted', r.ok, r.message);
  check('tilt from screen-up ~ 7.2 deg', r.ok && Math.abs(r.cal.tiltFromScreenUpDeg - Math.hypot(6, 4)) < 0.4, r.ok && r.cal.tiltFromScreenUpDeg);
  check('stored gravity ~ the averaged reading', r.ok && F.angleBetween(r.cal.gravity, grav(6, -4)) < 0.3);
  check('forward reference = device long axis (+y, top edge = nose)', r.ok && JSON.stringify(r.cal.forward.deviceAxis) === '[0,1,0]');
  check('forward levelled is horizontal and ~ +y', r.ok && Math.abs(r.cal.forward.levelled[2]) < 1e-9 && r.cal.forward.levelled[1] > 0.99, r.ok && JSON.stringify(r.cal.forward.levelled));
}
{
  const r = F.fromSamples(still(grav(0, 0), 72, [3, 40, 2]));
  check('phone rotating during capture (40 deg/s) -> rejected as moving', !r.ok && r.reason === 'moving', r.message);
  const shaky = Array.from({ length: 72 }, (_, i) => ({ t: i * 16.7, a: grav(i % 2 ? 8 : -8, 0), r: [2, 2, 2] }));
  const r2 = F.fromSamples(shaky);
  check('gravity direction wobbling (+-8 deg) -> rejected as moving', !r2.ok && r2.reason === 'moving', r2.message);
  const r3 = F.fromSamples(still(grav(0, 0), 5));
  check('too few samples -> rejected (no data)', !r3.ok && r3.reason === 'no-data');
  const r4 = F.fromSamples(still(grav(40, 0)));
  check('held 40 deg from flat -> rejected (> 35 deg)', !r4.ok && r4.reason === 'not-flat', r4.message);
  const r5 = F.fromSamples(still([0, 0, G]));
  check('screen-down -> rejected', !r5.ok && r5.reason === 'not-flat', r5.message);
  const r6 = F.fromSamples(still(grav(30, 0)));
  check('held 30 deg from flat -> accepted (< 35 deg)', r6.ok);
}
{
  const r = F.fromSamples(still(grav(0, 0)).map(s => Object.assign(s, { heading: 350 + (Math.random() * 4 - 2) })));
  const h = r.ok && r.cal.forward.headingDeg;
  check('heading stored as circular mean (~350/0 deg)', r.ok && h != null && (h > 345 || h < 5), h);
}
// stored calibration validation / clamping
check('validate: good calibration ok', F.validate({ gravity: grav(10, 5) }).ok);
check('validate: 50 deg tilt rejected', !F.validate({ gravity: grav(50, 0) }).ok);
check('validate: screen-down rejected', !F.validate({ gravity: [0, 0, G] }).ok);
check('validate: bad magnitude rejected', !F.validate({ gravity: [0, 0, -3] }).ok);
check('validate: missing rejected', !F.validate(null).ok && !F.validate({}).ok);
{
  const mem = {}; const st = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; }, removeItem: k => { delete mem[k]; } };
  const c = F.fromSamples(still(grav(5, 0))).cal;
  F.save(c, st);
  check('save/load round trip', JSON.stringify(F.load(st)) === JSON.stringify(c));
  check('separate storage key from the Lab threshold calibration', F.KEY !== SG.CAL_KEY && /flatforward/.test(F.KEY), F.KEY + ' vs ' + SG.CAL_KEY);
  F.clear(st); check('clear -> load null', F.load(st) === null);
  st.setItem(F.KEY, JSON.stringify({ gravity: grav(60, 0) }));
  check('absurd stored calibration (60 deg) ignored on load', F.load(st) === null);
}

// ---------- 2) levelling rotation ----------
{
  const c = F.fromSamples(still(grav(12, -7))).cal;
  const lv = F.levelRotation(c);
  const up = c.gravity.map(x => -x);
  const u2 = F.apply(lv.R, up);
  check('levelling rotation maps the calibrated "up" onto +z', Math.abs(u2[2] / Math.hypot(...u2) - 1) < 1e-9, u2.map(x => x.toFixed(4)).join(','));
}

// ---------- 3) landing tilt relative to the calibrated flat ----------
function run(stream, cal) {
  const cfg = clone(cfgBase); if (cal) cfg.flatForward = cal;
  const out = []; const e = new Engine(cfg, { onThrow: r => out.push(r), onBurst: r => out.push(r) });
  for (const s of stream) e.push(s);
  return out;
}
const kick = extra => synth.makeStream(synth.specForTrick(1, 0, cfgBase, Object.assign({ seed: 5, gravSign: -1, lead: 800, tail: 700, airMs: 380 }, extra || {})));
{
  // phone held 10 deg nose-up the whole time (before the toss and after the catch)
  const s = kick({ tilt: { pitch: 10, roll: 0 } });
  const base = run(s)[0];
  const calSame = { gravity: grav(10, 0) };
  const c1 = run(s, calSame)[0];
  check('uncalibrated: held 10 deg, lands 10 deg -> tilt ~0 (relative to pre-toss)', base && base.measure.tiltDeg < 3, base && base.measure.tiltDeg.toFixed(1));
  check('calibrated to the same 10 deg hold: landing still ~0 tilt, clean Kickflip', c1 && c1.measure.tiltDeg < 3 && c1.result.name === 'Kickflip' && c1.result.landing === 'clean',
    c1 && c1.result.name + '/' + c1.result.landing + ' tilt ' + c1.measure.tiltDeg.toFixed(1));
  const calFlat = { gravity: grav(0, 0) };
  const c2 = run(s, calFlat)[0];
  check('calibrated perfectly flat, lands 10 deg off it -> tilt ~10 deg, still clean', c2 && Math.abs(c2.measure.tiltDeg - 10) < 3 && c2.result.landing === 'clean', c2 && c2.measure.tiltDeg.toFixed(1) + ' ' + c2.result.landing);
  // calibrated 25 deg the other way: landing 10 deg one way is 35 deg off -> still under the 45 deg screen-up override
  const c3 = run(s, { gravity: grav(-25, 0) })[0];
  check('calibrated 25 deg the other way: landing ~35 deg from reference, still clean', c3 && Math.abs(c3.measure.tiltDeg - 35) < 3 && c3.result.landing === 'clean', c3 && c3.measure.tiltDeg.toFixed(1) + ' ' + c3.result.landing);
  // rotation numbers untouched by the calibration (only the landing check changes)
  check('rotation (flip/yaw/pitch) unchanged by calibration', c1.measure.flipDeg === base.measure.flipDeg && c2.measure.yawDeg === base.measure.yawDeg && c3.measure.pitchDeg === base.measure.pitchDeg);
  // invalid calibration -> ignored
  const c4 = run(s, { gravity: grav(60, 0) })[0];
  check('invalid calibration (60 deg) ignored -> same as uncalibrated', JSON.stringify(c4.measure) === JSON.stringify(base.measure) && c4.result.name === base.result.name);
}
{
  // upside-down landing: half a flip
  const s = kick({ flip: 180, scale: 1 });
  const base = run(s)[0], c = run(s, { gravity: grav(8, 3) })[0];
  check('half flip landing upside down is BAILED uncalibrated', base && base.result.landing === 'bail', base && base.result.name + ' tilt ' + (base.measure.tiltDeg || 0).toFixed(0));
  check('half flip landing upside down is still BAILED when calibrated', c && c.result.landing === 'bail', c && c.result.name + ' tilt ' + (c.measure.tiltDeg || 0).toFixed(0));
}

// ---------- 4) wiring / labels ----------
{
  const html = rd('index.html');
  check('Settings panel has the "Recalibrate: flat & forward" button', /id="flatCalBtn"[^>]*>Recalibrate: flat &amp; forward</.test(html));
  check('status + Reset to default in Settings', /id="flatStatus"/.test(html) && /id="flatReset"[^>]*>Reset to default</.test(html));
  check('flatcal scripts included', /src\/flatcal\.js\?v=/.test(html) && /flatcal-ui\.js\?v=/.test(html));
  check('labelled separate from the Lab threshold calibration', /separate from the Lab(&rsquo;|')s guided calibration/.test(html));
  check('version 0.7.7 or later', (() => { const [a, b, c] = SG.VERSION.split('.').map(Number); return a > 0 || b > 7 || (b === 7 && c >= 7); })(), SG.VERSION);
}


// ---------- 5) every recorded throw window: calibrated engine changes only the landing check ----------
{
  const dir = path.join(__dirname, 'fixtures');
  let n = 0, rotChanged = 0, cntChanged = 0, landChanged = 0;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
    let fx; try { fx = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { continue; }
    const list = Array.isArray(fx.throws) ? fx.throws : Array.isArray(fx.tosses) ? fx.tosses : [];
    for (const t of list) {
      if (!Array.isArray(t.motion) || !t.motion.length) continue;
      const rep = cal => {
        const cfg = clone(cfgBase); cfg.detect.dtMode = 'timestamp'; if (fx.learned && SG.applyLearned) SG.applyLearned(cfg, fx.learned);
        if (cal) cfg.flatForward = cal;
        const ori = {}; for (const o of t.orientation || []) ori[o[0]] = o;
        const out = []; const e = new Engine(cfg, { onThrow: r => out.push(r), onBurst: r => out.push(r) });
        for (const r of t.motion) { if (r[2] == null || r[8] == null) continue; const o = ori[r[0]]; if (o) e.setOrientation(o.slice(1, 4)); e.push({ t: r[0], iv: r[1], a: [r[2], r[3], r[4]], u: [r[5], r[6], r[7]], r: [r[8], r[9], r[10]] }); }
        return out.map(r => ({ n: r.result.name, l: r.result.landing, f: r.measure.flipDeg, y: r.measure.yawDeg, p: r.measure.pitchDeg }));
      };
      const a = rep(null), b = rep({ gravity: grav(9, -5) });
      if (a.length !== b.length) { cntChanged++; continue; }
      a.forEach((x, i) => { n++; const y = b[i]; if (x.f !== y.f || x.y !== y.y || x.p !== y.p) rotChanged++; if (x.l !== y.l) landChanged++; });
    }
  }
  check('fixture throw windows: same number of detections calibrated vs not', cntChanged === 0 && n > 0, n + ' records');
  check('fixture throw windows: rotation (flip/yaw/pitch) never changed by the flat calibration', rotChanged === 0, rotChanged + ' changed');
  console.log('   (landing verdict changed on ' + landChanged + ' of ' + n + ' fixture records with a 9/-5 deg reference)');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
