// v0.7.9: top-down skateboard deck (deck + grip tape only) on the main screen, with a "Board on/off" toggle saved in localStorage,
// mirrored in Settings, guarded against accidental taps like the GUIDE tag. Run: node test/board-v079.js
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
const html = rd('index.html'), css = rd('style.css'), ui = rd('board-ui.js'), board = rd('src/board.js'), mock = rd('mockups/board.js');
const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
const stage = html.slice(html.indexOf('<section class="stage">'), html.indexOf('</section>', html.indexOf('<section class="stage">')));
const debug = html.slice(html.indexOf('<aside id="debug"'), html.indexOf('</aside>'));

// ---- presence ----
check('deck layer exists on the page', /<div id="deckLayer" class="decklayer"/.test(html));
check('deck layer is between the asphalt (#road) and the main screen (#screen) in the DOM',
  html.indexOf('id="road"') < html.indexOf('id="deckLayer"') && html.indexOf('id="deckLayer"') < html.indexOf('<main id="screen"'));
check('deck layer holds one <img> (static bitmap, no per-frame drawing)', (html.match(/id="deckImg"/g) || []).length === 1);
check('main-screen "Board on/off" toggle is in the stage, top-left', /id="boardToggle" class="boardtoggle"/.test(stage));
check('Settings has a mirror toggle', /id="boardSetToggle"/.test(debug));
check('scripts src/board.js and board-ui.js are loaded', /src="src\/board\.js\?v=/.test(html) && /src="board-ui\.js\?v=/.test(html));
check('board-ui loads after src/board.js', html.indexOf('src/board.js?v=') < html.indexOf('src="board-ui.js?v='));

// ---- art: same approved deck-only board as the mockups ----
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/g\.SG = g\.SG \|\| \{\};\s*g\.SG\.deckBoard = function/, 'X').replace(/g\.SGMock = g\.SGMock \|\| \{\};\s*g\.SGMock\.board = function/, 'X')
  .replace(/g\.SG\.deckBoard\.DECK_BOX[^\n]*\n/, '').replace(/\}\)\(typeof window[^\n]*/, '})(window);').replace(/\s+/g, ' ');
const art = s => { const a = strip(s); return a.replace(/const S = [^;]+;/, 'const S = ?;'); };
check('game board art is identical to mockups/board.js (apart from texture scale / export name)', art(board) === art(mock));
check('game board exports SG.deckBoard', /g\.SG\.deckBoard = function/.test(board));
check('mockups still use their own board.js (SGMock.board)', /g\.SGMock\.board = function/.test(mock) && ['1-street', '2-zine', '3-park', '4-night', '5-street-banners'].every(n => /<script src="board\.js"><\/script>/.test(rd(`mockups/${n}.html`))));
check('no wheels / trucks / stickers in the art', !/wheel|truck|sticker|bolt/i.test(board.replace(/\/\*[\s\S]*?\*\//g, '')));

// ---- stacking ----
const zOf = sel => { const re = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}'); const m = re.exec(css); const z = m && /z-index:(-?\d+)/.exec(m[1]); return z ? +z[1] : null; };
check('asphalt .road z-index 0', zOf('.road') === 0, zOf('.road'));
check('deck layer z-index 0 (after road in DOM => above asphalt)', zOf('.decklayer') === 0, zOf('.decklayer'));
check('#screen z-index 1 (trick text, sub, messages, START above the deck)', zOf('#screen.screen') === 1, zOf('#screen.screen'));
const dl = /\.decklayer\{([^}]*)\}/.exec(css);
check('deck layer ignores touches (pointer-events:none)', !!dl && /pointer-events:none/.test(dl[1]));
check('deck centred on the screen (left/top 50% + translate -50%)', !!dl && /left:50%;top:50%;transform:translate\(-50%,-50%\)/.test(dl[1]));
check('deck sized like mockup 5 (~272px SVG box => ~142px deck)', !!dl && /272px/.test(dl[1]) && /aspect-ratio:440\/800/.test(dl[1]));
check('board-off hides the deck layer', /body\.board-off \.decklayer\{opacity:0;visibility:hidden/.test(css));

// ---- render once, static ----
check('board-ui rasterises once into a PNG (canvas -> toBlob) and reuses it', /drawImage\(src/.test(ui) && /toBlob/.test(ui) && /renderedKey/.test(ui));
check('no animation loop in board-ui (no requestAnimationFrame)', !/requestAnimationFrame/.test(ui));

// ---- behaviour: persistence + toggle + guard, in a tiny fake DOM ----
function mkEl(id) {
  const L = {}, attrs = {}, cls = new Set();
  const lbl = { textContent: '' };
  return { id, L, attrs, dataset: {},
    addEventListener: (t, f) => { (L[t] = L[t] || []).push(f); },
    fire: (t, e) => (L[t] || []).forEach(f => f(Object.assign({ preventDefault() {}, stopPropagation() {} }, e || {}))),
    setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: k => attrs[k],
    querySelector: s => (s === '.lbl' ? lbl : null), lbl,
    getBoundingClientRect: () => ({ width: 272, height: 494 }),
    classList: { toggle: (c, v) => { if (v) cls.add(c); else cls.delete(c); }, contains: c => cls.has(c) } };
}
function mkStorage(init) { const m = Object.assign({}, init || {}); return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, m }; }
function setup(o = {}) {
  let clock = 10000;
  const els = { deckLayer: mkEl('deckLayer'), deckImg: mkEl('deckImg'), boardToggle: mkEl('boardToggle'), boardSetToggle: mkEl('boardSetToggle') };
  const body = mkEl('body');
  const storage = mkStorage(o.storage);
  const win = { SG: {}, devicePixelRatio: 3, addEventListener() {}, setTimeout, clearTimeout };
  const guardState = { g: false };
  win.SG.guideTapGuard = { isGuarded: () => guardState.g };
  const doc = { body, getElementById: id => els[id] || null, createElement: () => ({}) };
  const fn = new Function('window', 'document', 'localStorage', 'performance', 'Image', 'Blob', 'URL', ui);
  fn(win, doc, storage, { now: () => clock }, function () {}, function () {}, { createObjectURL: () => '', revokeObjectURL() {} });
  const tap = (btn, opt = {}) => {
    btn.fire('pointerdown', { clientX: 50, clientY: 140, pointerId: 1 });
    if (opt.move) btn.fire('pointermove', { clientX: 50 + opt.move, clientY: 140, pointerId: 1 });
    clock += opt.hold || 80;
    if (opt.cancel) btn.fire('pointercancel');
    btn.fire('click', { detail: 1 });
  };
  return { win, els, body, storage, guardState, tap, tick: ms => { clock += ms; } };
}
{
  const s = setup();
  check('default (nothing saved): board ON', s.win.SG.boardToggle.isOn() === true && !s.body.classList.contains('board-off'));
  check('toggle label reads BOARD ON, aria-pressed=true', s.els.boardToggle.lbl.textContent === 'BOARD ON' && s.els.boardToggle.getAttribute('aria-pressed') === 'true');
  s.tap(s.els.boardToggle);
  check('tap the main toggle: board OFF', s.win.SG.boardToggle.isOn() === false && s.body.classList.contains('board-off'));
  check('OFF is saved to localStorage', s.storage.m['skatephone.board.v1'] === 'off', s.storage.m['skatephone.board.v1']);
  check('Settings mirror follows the main toggle', s.els.boardSetToggle.lbl.textContent === 'BOARD OFF' && s.els.boardSetToggle.getAttribute('aria-pressed') === 'false');
  s.tap(s.els.boardSetToggle);
  check('tap the Settings toggle: board ON again, saved', s.win.SG.boardToggle.isOn() === true && s.storage.m['skatephone.board.v1'] === 'on' && s.els.boardToggle.lbl.textContent === 'BOARD ON');
}
{
  const s = setup({ storage: { 'skatephone.board.v1': 'off' } });
  check('reload with saved OFF: board stays hidden', s.win.SG.boardToggle.isOn() === false && s.body.classList.contains('board-off') && s.els.boardToggle.lbl.textContent === 'BOARD OFF');
}
{
  const s = setup({ storage: { 'skatephone.board.v1': 'on' } });
  check('reload with saved ON: board shown', s.win.SG.boardToggle.isOn() === true && !s.body.classList.contains('board-off'));
}
{
  const s = setup({ storage: { 'skatephone.board.v1': 'garbage' } });
  check('unknown saved value falls back to ON', s.win.SG.boardToggle.isOn() === true);
}
{
  // storage throws (private mode): still works, defaults ON
  const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  let ok = true, s;
  try { s = setup(); const fn = new Function('window', 'document', 'localStorage', 'performance', 'Image', 'Blob', 'URL', ui); const w = { SG: {}, addEventListener() {} }; fn(w, { body: mkEl('b'), getElementById: () => null, createElement: () => ({}) }, bad, { now: () => 0 }, function () {}, function () {}, {}); ok = w.SG.boardToggle.isOn() === true; w.SG.boardToggle.set(false); } catch (e) { ok = false; }
  check('localStorage unavailable: no crash, defaults ON', ok);
}
{
  const s = setup();
  s.guardState.g = true; s.tap(s.els.boardToggle);
  check('toss guard active (running, within 1.5 s of a toss): tap ignored', s.win.SG.boardToggle.isOn() === true);
  s.guardState.g = false; s.tap(s.els.boardToggle);
  check('guard over: tap toggles', s.win.SG.boardToggle.isOn() === false);
  s.tap(s.els.boardToggle, { move: 30 });
  check('finger slid 30 px (palm swipe): ignored', s.win.SG.boardToggle.isOn() === false);
  s.tap(s.els.boardToggle, { hold: 900 });
  check('long press (900 ms): ignored', s.win.SG.boardToggle.isOn() === false);
  s.tap(s.els.boardToggle, { cancel: true });
  check('cancelled touch: ignored', s.win.SG.boardToggle.isOn() === false);
  s.tap(s.els.boardToggle, { move: 5, hold: 120 });
  check('short tap with 5 px wobble: toggles', s.win.SG.boardToggle.isOn() === true);
  s.guardState.g = true; s.tap(s.els.boardSetToggle);
  check('Settings mirror uses the same toss guard', s.win.SG.boardToggle.isOn() === true);
}
check('guard thresholds match the GUIDE tag (600 ms / 12 px / 1.5 s)', /maxPressMs: 600, maxMovePx: 12/.test(ui) && /windowMs: 1500/.test(ui) && /maxPressMs: 600, maxMovePx: 12/.test(rd('guide-ui.js')));

// ---- version ----
check('version 0.7.9 or later', (() => { const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js')); if (!m) return false; const [a, b, c] = m.slice(1).map(Number); return a > 0 || b > 7 || (b === 7 && c >= 9); })());
check('index.html shows v0.7.9 or later everywhere it prints a version', (() => {
  // numeric comparison (0.7.10 > 0.7.9); only the visible version labels and ?v= cache-busters, not "v0.7.9:" history comments
  const vs = [...html.matchAll(/(?:\?v=|>v|Toss v)(\d+)\.(\d+)\.(\d+)/g)].map(m => m.slice(1, 4).map(Number));
  const ge = (v, min) => { for (let i = 0; i < 3; i++) { if (v[i] !== min[i]) return v[i] > min[i]; } return true; };
  return vs.length >= 10 && vs.every(v => ge(v, [0, 7, 9]));
})());

console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
