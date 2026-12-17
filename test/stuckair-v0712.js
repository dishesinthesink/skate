// v0.7.12: "IN THE AIR" stuck on screen after the engine rejected the toss, plus zoom / touch guards and a score double-count check.
// Loads the real app.js / touchguard.js in a tiny fake DOM. Run: node test/stuckair-v0712.js
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

function mkEl(id) {
  const cls = new Set(), L = {};
  const el = { id, _text: '', hidden: false, value: '0', checked: false, style: {}, dataset: {}, options: [], width: 640, height: 200,
    get textContent() { return this._text; }, set textContent(v) { this._text = String(v); },
    get innerHTML() { return this._text; }, set innerHTML(v) { this._text = String(v).replace(/<br>/g, ' ').replace(/<[^>]*>/g, ''); },
    classList: { add: (...c) => c.forEach(x => cls.add(x)), remove: (...c) => c.forEach(x => cls.delete(x)), toggle: (c, v) => { if (v === undefined ? !cls.has(c) : v) cls.add(c); else cls.delete(c); }, contains: c => cls.has(c) },
    addEventListener: (t, f) => { (L[t] = L[t] || []).push(f); }, fire: (t, e) => (L[t] || []).forEach(f => f(e || {})),
    appendChild() {}, removeChild() {}, insertBefore() {}, prepend() {}, remove() {}, setAttribute() {}, getAttribute() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
    getBoundingClientRect: () => ({ width: 0, height: 0, left: 0, top: 0 }),
    getContext: () => new Proxy({}, { get: () => () => ({}) }), firstChild: null, children: [], lastChild: null };
  return el;
}
function loadApp() {
  const els = {}; const get = id => els[id] || (els[id] = mkEl(id));
  get('trick').innerHTML = 'TOSS<br>IT'; get('sub').textContent = 'flat in your palm, screen up';
  const store = {};
  const g = { SG: {}, devicePixelRatio: 2, navigator: { userAgent: 'test' }, location: { search: '', hash: '' },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    addEventListener() {}, removeEventListener() {}, setInterval() { return 0; }, setTimeout() { return 0; }, clearTimeout() {}, requestAnimationFrame() { return 0; } };
  g.window = g;
  g.document = { getElementById: get, createElement: t => mkEl(t), addEventListener() {}, dispatchEvent() {}, body: mkEl('body'), hidden: false, querySelector: () => null };
  const run = f => new Function('window', 'document', 'localStorage', 'navigator', 'location', 'setInterval', 'setTimeout', 'globalThis', rd(f))(g, g.document, g.localStorage, g.navigator, g.location, g.setInterval, g.setTimeout, g);
  globalThis.Event = function (t) { this.type = t; }; globalThis.CustomEvent = function (t, o) { this.type = t; this.detail = o && o.detail; };
  ['src/config.js', 'src/classifier.js', 'src/flatcal.js', 'src/engine.js', 'src/synth.js', 'src/recorder.js', 'src/session.js', 'src/persist.js', 'app.js'].forEach(run);
  return { g, get, app: g.SGApp, store };
}

const M = () => ({ flipDeg: 360, yawDeg: 0, pitchDeg: 0, tiltDeg: 5, airMs: 300, minAG: 0.2, peakW: 900, naive: { alpha: 0, beta: 360, gamma: 0 } });
// ---------- 1. stuck IN THE AIR ----------
{
  const { get, app } = loadApp();
  const h = app.engine.h;
  app.engine.state = 'air'; h.onAirShown({ airMs: 100 });
  check('setup: confirmed free-fall shows IN THE AIR', get('trick').textContent === 'IN THE AIR');
  app.engine.state = 'cooldown'; h.onState && h.onState('cooldown');
  h.onHop({ reason: 'hop', airMs: 120, shown: true });
  check('rejected toss ("air too short" hop), first toss after a reload: IN THE AIR is cleared', get('trick').textContent !== 'IN THE AIR', get('trick').textContent);
  check('... and the resting text comes back (TOSS IT before Start)', /TOSS\s*IT/.test(get('trick').textContent));
  check('... screen class back to idle', get('screen').classList.contains('idle') && !get('screen').classList.contains('air'));
}
{
  const { get, app } = loadApp();
  const h = app.engine.h;
  app.engine.state = 'air'; h.onAirShown({}); app.engine.state = 'cooldown';
  h.onHop({ reason: 'timeout', airMs: 3100, shown: true });
  check('air-time-too-long (timeout) also clears IN THE AIR', get('trick').textContent !== 'IN THE AIR', get('trick').textContent);
}
{
  const { get, app } = loadApp();
  const h = app.engine.h;
  app.engine.state = 'air'; h.onAirShown({}); app.engine.state = 'idle';
  h.onBurst({ palm: false, reason: 'air too short: ~49 ms of free-fall (minimum 150 ms)' });
  check('Dillon\'s case: burst rejected with "air too short" after IN THE AIR -> call cleared', get('trick').textContent !== 'IN THE AIR', get('trick').textContent);
  check('... and the burst message is still shown', /air too short/.test(get('msg').textContent));
}
{
  const { get, app } = loadApp();
  const h = app.engine.h;
  app.engine.state = 'post'; app.engine.shown = true; h.onAirShown({}); h.onState('post');
  check('setup: CATCH IT while waiting for the catch', get('trick').textContent === 'CATCH IT');
  app.engine.state = 'idle';
  app.airWatchdog(1e9);
  check('watchdog: engine no longer tracking a toss -> CATCH IT cleared', get('trick').textContent !== 'CATCH IT', get('trick').textContent);
}
{
  const { get, app } = loadApp();
  const h = app.engine.h;
  app.engine.state = 'air'; h.onAirShown({});
  app.airWatchdog(1000);                        // first sight of the toss
  check('watchdog leaves a toss that is genuinely in flight alone', get('trick').textContent === 'IN THE AIR' && app.engine.state === 'air');
  app.airWatchdog(1000 + 10000);                // no motion events for 10 s, still "in the air"
  check('watchdog: stuck in the air (no motion events) -> engine reset, call cleared', app.engine.state === 'idle' && get('trick').textContent !== 'IN THE AIR', app.engine.state + ' / ' + get('trick').textContent);
}
{
  // a real trick shown before: a rejected toss restores THAT trick (unchanged behaviour)
  const { get, app } = loadApp();
  const h = app.engine.h;
  const SG = globalThis.__lastSG;
  const rec = { result: { name: 'Kickflip', sub: '', landing: 'clean', points: 40 }, measure: M(), samples: [] };
  h.onThrow(rec);
  check('setup: Kickflip shown', get('trick').textContent === 'Kickflip');
  app.engine.state = 'air'; h.onAirShown({});
  app.engine.state = 'cooldown'; h.onHop({ reason: 'hop', airMs: 100, shown: true });
  check('rejected toss after a trick: the last trick is restored', get('trick').textContent === 'Kickflip', get('trick').textContent);
}

// ---------- 3. score: one throw = one award ----------
{
  const { get, app } = loadApp();
  const h = app.engine.h;
  const mk = () => ({ result: { name: 'Kickflip', sub: '', landing: 'clean', points: 40 }, measure: M(), samples: [] });
  h.onThrow(mk());
  check('one Kickflip = +40', get('score').textContent === '40', get('score').textContent);
  h.onThrow(mk()); h.onThrow(mk());
  check('streak multiplier: 40 + 80 + 120 = 240', get('score').textContent === '240', get('score').textContent);
  h.onBurst({ palm: false, reason: 'x' }); h.onHop({ reason: 'hop', airMs: 50, shown: false });
  check('rejected bursts / hops never add points', get('score').textContent === '240');
}
{
  // the real engine on a synthetic kickflip reports exactly one throw (no double award from air + burst fallback)
  const { app } = loadApp();
  const SG = app.engine.constructor && globalThis;
  let n = 0;
  const Engine = app.engine.constructor;
  const synth = loadApp().g.SG.synth;
  const e = new Engine(app.cfg, { onThrow: () => n++ });
  for (const s of synth.makeStream(synth.specForTrick(1, 0, app.cfg, { seed: 7 }))) e.push(s);
  check('real engine: one synthetic kickflip -> exactly one scored throw', n === 1, n + ' throws');
}

// ---------- 1b. zoom / touch guards ----------
const html = rd('index.html'), css = rd('style.css'), tg = rd('touchguard.js');
check('viewport meta: width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover',
  /<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">/.test(html));
check('touchguard.js loads first', html.indexOf('touchguard.js') > 0 && html.indexOf('touchguard.js') < html.indexOf('src/config.js'));
check('touch-action:manipulation on every element (it is not inherited)', /\*,\*::before,\*::after\{touch-action:manipulation\}/.test(css));
check('Guide 3D stage keeps touch-action:none (drag to orbit)', /\.gstage,\.gstage \*\{touch-action:none\}/.test(css));
check('no touch-action:none on the overlays / main screen (Lab, Guide, Settings still scroll)', !/(\.lab|\.guide|\.debug|#screen|\.screen)[^{]*\{[^}]*touch-action:none/.test(css));
check('game UI: no text selection / long-press callout', /-webkit-touch-callout:none/.test(css) && /#screen,#screen \*[^{]*\{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none\}/.test(css));
check('decorative layers do not capture touches (asphalt, deck, big text, notebook svg)', /\.road,\.road \*,\.decklayer,\.decklayer \*,\.deckimg,\.nose,\.trick,\.sub,\.guidetag svg,\.guidetag svg \*\{pointer-events:none\}/.test(css));
check('gesturestart / gesturechange / gestureend and dblclick are prevented', /\['gesturestart', 'gesturechange', 'gestureend'\]/.test(tg) && /'dblclick', stop/.test(tg));
{
  // behaviour of the double-tap suppressor
  const L = {}; const prevented = [];
  const doc = { addEventListener: (t, f) => { L[t] = f; } };
  const win = { SG: {}, visualViewport: null };
  new Function('window', 'document', 'performance', tg)(win, doc, { now: () => 0 });
  const tgApi = win.SG.touchGuard;
  const ev = (t, target, touches) => { let p = false; L.touchend({ timeStamp: t, target, touches: touches || [], cancelable: true, preventDefault() { p = true; } }); return p; };
  const plain = { closest: () => null }, button = { closest: s => (s.indexOf('button') >= 0 ? {} : null) };
  check('single tap on the play area: not prevented', ev(1000, plain) === false);
  check('second tap within 300 ms on the play area: prevented (no double-tap zoom)', ev(1200, plain) === true);
  check('a tap 400 ms later: not prevented', ev(1600 + 400, plain) === false);
  tgApi._reset(); ev(5000, button);
  check('fast double tap on a button / toggle: NOT prevented (its click still fires)', ev(5150, button) === false);
  tgApi._reset(); ev(9000, plain);
  check('touchend while a second finger is still down (pinch): not cancelled by the suppressor', ev(9100, plain, [{}]) === false);
}
const ge = (v, min) => { for (let i = 0; i < 3; i++) { if (v[i] !== min[i]) return v[i] > min[i]; } return true; };
const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js'));
check('version 0.7.12 or later (numeric)', !!m && ge(m.slice(1, 4).map(Number), [0, 7, 12]), m && m.slice(1, 4).join('.'));

console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
