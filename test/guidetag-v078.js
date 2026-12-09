// v0.7.8: the big Trick Guide banner left the bottom of the main screen; a small GUIDE tag sits in the top bar (left of LAB), and
// taps on it are ignored when they are not deliberate or when they land within 1.5 s of a toss / catch during a session.
// Run: node test/guidetag-v078.js
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
const html = rd('index.html'), css = rd('style.css'), gui = rd('guide-ui.js'), app = rd('app.js');
const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
const bottom = html.slice(html.indexOf('<section class="bottom">'), html.indexOf('</section>', html.indexOf('<section class="bottom">')));

check('big TRICK GUIDE banner is gone', !/class="guidebtn"/.test(html) && !/TRICK GUIDE <small>/.test(html));
check('GUIDE tag is in the top header, just left of the LAB tag and the gear', /id="guideBtn" class="guidetag"[\s\S]*id="labBtn" class="labtag"[\s\S]*id="gear"/.test(header));
check('exactly one guideBtn on the main screen', (main.match(/id="guideBtn"/g) || []).length === 1);
check('bottom section has no Trick Guide button (only START, hidden once running, plus messages / history)', !/guideBtn/.test(bottom) && /id="start"/.test(bottom));
const gt = /\.guidetag\{([^}]*)\}/.exec(css), gs = /\.guidetag span\{([^}]*)\}/.exec(css);
const h = gt && /height:(\d+)px/.exec(gt[1]), ph = gs && /height:(\d+)px/.exec(gs[1]);
check('GUIDE tap target is compact (36-44 px tall)', !!h && +h[1] >= 36 && +h[1] <= 44, h && h[1]);
check('visible GUIDE pill is small and low-key (dark, faint cyan outline)', !!ph && +ph[1] <= 32 && /background:rgba\(0,0,0,\.\d+\)/.test(gs[1]) && /rgba\(127,227,255/.test(gs[1]), ph && ph[1]);

// ---- behavioural: run the guard code in a tiny fake DOM ----
const guardSrc = gui.slice(gui.indexOf('  // v0.7.8: accidental-tap guard'), gui.indexOf("  const lb = $('labGuide');"));
function mkEl() {
  const L = {};
  return { addEventListener: (t, f) => { (L[t] = L[t] || []).push(f); }, fire: (t, e) => (L[t] || []).forEach(f => f(Object.assign({ preventDefault() {}, stopPropagation() {} }, e || {}))) };
}
function setup(running) {
  let clock = 10000; const opened = [];
  const btn = mkEl(); const doc = mkEl();
  const App = { isRunning: () => running, engine: { state: 'idle' }, hooks: { throw: [], burst: [], hop: [] } };
  const fakePerf = { now: () => clock };
  const fn = new Function('window', 'document', '$', 'App', 'open', 'performance', guardSrc + '\nreturn { mark: () => lastTossAt, hooks: App.hooks };');
  const r = fn({ SGApp: App }, doc, id => (id === 'guideBtn' ? btn : null), App, () => opened.push(clock), fakePerf);
  const tap = (o = {}) => {
    btn.fire('pointerdown', { clientX: 300, clientY: 70, pointerId: 1 });
    if (o.move) btn.fire('pointermove', { clientX: 300 + o.move, clientY: 70, pointerId: 1 });
    clock += o.hold || 80;
    btn.fire('click', { detail: 1 });
  };
  return { r, App, btn, doc, opened, tap, now: () => clock, tick: ms => { clock += ms; }, toss: k => App.hooks[k || 'throw'].forEach(f => f({})) };
}
{
  const s = setup(true);
  s.tap();
  check('session running, no recent toss: a normal short tap opens the guide', s.opened.length === 1);
  s.toss('throw'); const tThrow = s.now(); s.tick(500); s.tap();
  check('0.5 s after a catch: tap ignored', s.opened.length === 1);
  s.tick(tThrow + 1400 - s.now()); s.tap();
  check('1.4 s after a catch: tap still ignored', s.opened.length === 1);
  s.tick(tThrow + 1700 - s.now()); s.tap();
  check('1.7 s after a catch: tap opens the guide', s.opened.length === 2);
  s.toss('burst'); const tB = s.now(); s.tick(tB + 200 - s.now()); s.tap();
  check('0.2 s after a spin burst: tap ignored', s.opened.length === 2);
  s.tick(2000); s.App.engine.state = 'air'; s.tap();
  check('while the phone is in the air (engine state air): tap ignored', s.opened.length === 2);
  s.App.engine.state = 'idle';
  s.tap({ move: 30 });
  check('finger slid 30 px (palm swipe): ignored', s.opened.length === 2);
  s.tap({ hold: 900 });
  check('long press (900 ms): ignored', s.opened.length === 2);
  s.tap({ move: 5, hold: 120 });
  check('short tap with 5 px wobble: opens', s.opened.length === 3);
  const tA = s.now(); s.doc.fire('sg-air-shown'); s.tick(tA + 300 - s.now()); s.tap();
  check('0.3 s after confirmed "in the air": tap ignored', s.opened.length === 3);
}
{
  const s = setup(false);
  s.toss('throw'); s.tick(100); s.tap();
  check('before Start (no session): toss window does not block a deliberate tap', s.opened.length === 1);
}
check('app.js announces confirmed "in the air" for the guard', /onAirShown\(\) \{[^}]*sg-air-shown/.test(app));
check('version 0.7.8 or later', (() => { const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js')); if (!m) return false; const [a, b, c] = m.slice(1).map(Number); return a > 0 || b > 7 || (b === 7 && c >= 8); })());

console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
