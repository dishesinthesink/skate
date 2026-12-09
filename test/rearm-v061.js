// v0.6.1 regression: after a landed trick, palm wobble / settling / catch rebound must not re-enter 'air' or produce a throw,
// the trick call must stay on screen; rapid-fire real throws (with a launch push) must all still be detected;
// and Dillon's raw uploads must give identical throws before/after.
// Run: node test/rearm-v061.js
const fs = require('fs'), path = require('path');
const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js'); const Engine = require('../src/engine.js'); const synth = require('../src/synth.js');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
const G = 9.80665, clone = o => JSON.parse(JSON.stringify(o));
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ---- stream pieces (60 Hz, iOS-like: gravity along +z in the device frame when screen up is -1*g? synth uses gravSign -1 => a.z = -g)
function rest(t, ms, o = {}) {
  const out = [], rnd = rng(o.seed || 3);
  for (let k = 0; k < ms / (1000 / 60); k++) out.push({ t: t + k * 1000 / 60, iv: undefined, a: [0, 0, -G + (rnd() - 0.5) * 0.04], u: null, r: [(rnd() - 0.5) * 4, (rnd() - 0.5) * 4, (rnd() - 0.5) * 4] });
  return out;
}
// palm wobble: vertical bobbing of the hand (accelerometer dips to 0.55 g and rises to 1.2 g, no push), with hand rotation jitter
// real palm wobble / real next toss, cut from Dillon's v0.3 kickflip upload
const REAL = require('./fixtures/dillon-palmwobble-v03.json');
const rows = rs => rs.map(r => ({ t: r[0], iv: r[1], a: [r[2], r[3], r[4]], u: [r[5], r[6], r[7]], r: [r[8], r[9], r[10]] }));
function shift(samples, dt) { return samples.map(s => Object.assign({}, s, { t: s.t + dt })); }
function concat(...parts) { const out = []; let end = null; for (const p of parts) { if (!p.length) continue; const off = end == null ? 0 : end + 1000 / 60 - p[0].t; for (const s of p) out.push(Object.assign({}, s, { t: s.t + off })); end = out[out.length - 1].t; } return out; }

function run(samples, cfg) {
  const ev = { throws: [], hops: [], bursts: [], air: [], shown: [], suppressed: [], palm: 0 };
  const e = new Engine(cfg || clone(cfgBase), {
    onState: s => { if (s === 'air') ev.air.push(e.prev.t); },
    onAirShown: () => ev.shown.push(e.prev.t),
    onThrow: r => ev.throws.push(r.result.name + (r.detected === 'burst-fallback' ? '*' : '')),
    onHop: h => ev.hops.push({ airMs: h.airMs, shown: h.shown }),
    onBurst: r => { ev.bursts.push(r); if (r.palm) ev.palm++; },
    onSuppressed: () => ev.suppressed.push(1) });
  for (const s of samples) e.push(s);
  return ev;
}
const kick = (o) => synth.makeStream(Object.assign({ flip: 360, yaw: 0, airMs: 380, seed: 11, gravSign: -1, lead: 700, tail: 500 }, o));

console.log('== kickflip, then real palm wobble (Dillon v0.3 upload) while still in the palm ==');
{
  const s = concat(kick(), rows(REAL.palm), rows(REAL.palm));
  const ev = run(s);
  check('kickflip detected once', ev.throws.length === 1 && ev.throws[0].startsWith('Kickflip'), ev.throws.join(','));
  check('no airborne state after the catch during the palm wobble', ev.air.length === 1, 'air entries ' + ev.air.length);
  check('no extra throw / tiny hop', ev.throws.length === 1 && ev.hops.length === 0, 'hops ' + ev.hops.length);
  check('palm dips were suppressed by the launch-push rule', ev.suppressed.length >= 1, 'suppressed ' + ev.suppressed.length);
}
{
  // rebound right after the catch (synth tail has the 3.2 g impact) then real wobble, then the REAL next kickflip
  const s = concat(kick(), rows(REAL.palm), rows(REAL.toss));
  const ev = run(s);
  check('real palm wobble then the real next kickflip: exactly 2 Kickflips', ev.throws.length === 2 && ev.throws.every(n => n.startsWith('Kickflip')), ev.throws.join(','));
  check('... and only the 2 real tosses entered airborne', ev.air.length === 2, 'air ' + ev.air.length);
}

console.log('== rapid-fire real throws ==');
{
  // 4 kickflips ~1.0 s apart (synth toss includes its own 1.5 g push before release)
  const s = concat(kick(), rest(0, 150), kick({ seed: 12 }), rest(0, 100), kick({ seed: 13 }), rest(0, 200), kick({ seed: 14 }));
  const ev = run(s);
  check('4 rapid-fire kickflips all detected', ev.throws.length === 4 && ev.throws.every(n => n.startsWith('Kickflip')), ev.throws.join(','));
  check('... each confirmed as airborne (shown to UI)', ev.shown.length === 4, 'shown ' + ev.shown.length);
}
{
  // tosses with a softer launch push (~1.3 g) after the previous catch settled
  const soft = synth.makeStream({ flip: 360, airMs: 380, seed: 21, gravSign: -1, lead: 700, tail: 900 });
  // soften the push: synth uses 1.5 g in the 100 ms before release; scale that window down to 1.28 g
  const T0 = soft.find(s => Math.hypot(...s.a) / G < 0.75).t;
  for (const s of soft) { const m = Math.hypot(...s.a) / G; if (s.t >= T0 - 100 && s.t < T0 && m > 1.2) { const k = 1.28 / m; s.a = s.a.map(v => v * k); } }
  const ev = run(concat(kick(), rest(0, 900), soft));
  check('second toss with a softer ~1.28 g launch, phone settled in between: detected', ev.throws.length === 2, ev.throws.join(','));
}

console.log('== Dillon raw uploads: identical throws ==');
{
  const D = '/workspace/skate-game/data/';
  const sets = [['v0.3 kickflips', require(D + 'upload-v03-1.json')], ['v0.3 session', require(D + 'upload-v031-heelflips.json').previousSession],
    ['v0.3.1 heelflips', require(D + 'upload-v031-heelflips.json')], ['v0.3.1 session', require(D + 'upload-v04-1.json').previousSession]];
  const expect = { 'v0.3 kickflips': 5, 'v0.3 session': 5, 'v0.3.1 heelflips': 29, 'v0.3.1 session': 26 };
  for (const [name, d] of sets) {
    const ori = {}; for (const o of (d.orientation || [])) ori[o[0]] = o;
    const segs = [[]]; for (let i = 0; i < d.motion.length; i++) { const r = d.motion[i]; if (i && r[0] - d.motion[i - 1][0] > 100) segs.push([]); segs[segs.length - 1].push(r); }
    const throws = [], airs = [];
    for (const seg of segs) {
      const cfg = clone(cfgBase); cfg.detect.dtMode = 'timestamp';
      const e = new Engine(cfg, { onThrow: r => throws.push(r.result.name), onState: s => { if (s === 'air') airs.push(1); } });
      for (const r of seg) { const o = ori[r[0]]; if (o) e.setOrientation(o.slice(1, 4)); e.push({ t: r[0], iv: r[1], a: [r[2], r[3], r[4]], u: [r[5], r[6], r[7]], r: [r[8], r[9], r[10]] }); }
    }
    check(`${name}: ${expect[name]} throws unchanged`, throws.length === expect[name], throws.join(', '));
  }
}

console.log('== display logic (app.js source checks) ==');
{
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  check('app only switches to IN THE AIR / CATCH IT for confirmed tosses (engine.shown)', /engine\.shown\) setScreen\(s\)/.test(app) && /onAirShown\(\) \{ setScreen\('air'\)/.test(app));
  check('app holds the trick call as headline (RESULT_HOLD_MS)', /RESULT_HOLD_MS = 1600/.test(app) && /holding\) \$\('sub'\)\.textContent/.test(app));
  check('unconfirmed hops do not post a "tiny hop" message', /if \(h\.shown\)/.test(app));
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const tags = [...html.matchAll(/\?v=([0-9.]+)"/g)].map(m => m[1]);
  check('version 0.6.x/0.7 consistent everywhere', /^0\.[67](\.\d+)?$/.test(SG.VERSION) && tags.every(x => x === SG.VERSION) && html.includes('v' + SG.VERSION + '<'), SG.VERSION + ' ' + [...new Set(tags)]);
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
