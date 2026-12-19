// v0.8.0: S.K.A.T.E. mode (Phase 1, local pass-and-play).
//  - pure state machine (src/skate-mode.js): set -> match -> clean match, failed match -> letters S..E -> winner, failed set -> pass
//  - static checks: entry button outside the header, nav registration, scripts, version
//  - headless Chrome at 390x844: open from the main screen, 3-2-1 -> GO!, simulated tosses -> banners, bails not selectable,
//    select + submit, Player 2 match phase, free-skate score untouched, back button / browser Back, entry guard, 30 s time-up,
//    header still fits 5-6 digit scores with no horizontal overflow.
const fs = require('fs'), path = require('path'), http = require('http'), { spawn, execSync } = require('child_process');
const root = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok, extra) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); };
const ge = (a, b) => { for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; } return true; };

// ======================= pure state machine =======================
const M = require('../src/skate-mode.js');
const landedAtt = name => ({ name, landing: 'clean', airMs: 650 });
const bailAtt = () => ({ name: 'BAILED', landing: 'bail', airMs: 600, attempt: 'Kickflip' });
function turn(s, attempts, pick) {           // ready -> countdown -> go -> attempts -> (pick index) -> submit
  s = M.beginCountdown(s); s = M.go(s);
  for (const a of attempts) s = M.addAttempt(s, a);
  if (pick != null) { s = M.select(s, s.attempts[pick].id); s = M.submit(s); }
  return s;
}
{
  let s = M.create();
  check('new match: lobby, Player 1 / Player 2, no letters', s.phase === 'lobby' && s.players[0].name === 'Player 1' && s.players[1].name === 'Player 2' && s.players.every(p => p.letters === 0));
  s = M.setNames(s, '  Dillon ', 'Sam');
  check('names editable in the lobby (trimmed)', s.players[0].name === 'Dillon' && s.players[1].name === 'Sam');
  s = M.start(s);
  check('start -> ready, Player 1 sets', s.phase === 'ready' && s.turn === 0 && s.setter === 0 && s.role === 'set');
  check('ready label "Dillon — Set a trick"', M.turnLabel(s) === 'Dillon — Set a trick', M.turnLabel(s));
  s = M.beginCountdown(s);
  check('GET READY -> countdown', s.phase === 'countdown');
  check('Cancel countdown -> back to ready', M.cancelCountdown(s).phase === 'ready');
  s = M.go(s);
  check('GO -> recording window, attempts empty', s.phase === 'recording' && s.attempts.length === 0);
  s = M.addAttempt(s, bailAtt()); s = M.addAttempt(s, landedAtt('Kickflip'));
  check('attempts recorded; bail not landed', s.attempts.length === 2 && M.landed(s).length === 1);
  check('a bail cannot be selected', M.select(s, s.attempts[0].id).selected == null);
  s = M.select(s, s.attempts[1].id);
  check('a landed trick can be selected', s.selected === s.attempts[1].id);
  check('tapping the selected banner again deselects', M.select(s, s.selected).selected == null);
  check('submit without a selection does nothing', M.submit(M.select(s, s.selected)).phase === 'recording');
  s = M.submit(s);
  check('set submitted -> challenge Kickflip, result, Player 2 to match', s.phase === 'result' && s.result.type === 'set' && s.challenge === 'Kickflip' && s.turn === 1 && s.role === 'match', JSON.stringify(s.result));
  s = M.nextTurn(s);
  check('next -> ready, label "Sam — Match: KICKFLIP"', s.phase === 'ready' && M.turnLabel(s) === 'Sam — Match: KICKFLIP', M.turnLabel(s));
  s = turn(s, [landedAtt('Heelflip'), landedAtt('kickflip')], null);
  check('match flags: Kickflip banner marked match, Heelflip not', s.attempts[1].match === true && s.attempts[0].match === false);
  s = M.select(s, s.attempts[1].id); s = M.submit(s);
  check('clean match -> no letters, matcher becomes the setter', s.result.type === 'matched' && s.players.every(p => p.letters === 0) && s.setter === 1 && s.turn === 1 && s.role === 'set' && s.challenge == null, JSON.stringify(s.result));
  s = M.nextTurn(s);
  check('after clean match: "Sam — Set a trick"', M.turnLabel(s) === 'Sam — Set a trick', M.turnLabel(s));

  const rt = M.fromJSON(M.toJSON(s));
  check('toJSON / fromJSON round trip (Phase 2 links)', JSON.stringify(rt) === JSON.stringify(s));
  let threw = false; try { M.fromJSON('{"schema":99}'); } catch (e) { threw = true; }
  check('fromJSON rejects foreign data', threw);
  const snap = JSON.stringify(s); M.beginCountdown(s); M.addAttempt(s, landedAtt('Ollie'));
  check('transitions do not mutate the input state', JSON.stringify(s) === snap);
}
{
  let s = M.start(M.create());
  s = turn(s, [landedAtt('Kickflip')], 0); s = M.nextTurn(s);        // P1 sets Kickflip
  const seq = [];
  for (let i = 0; i < 5; i++) {
    s = turn(s, [landedAtt('Heelflip')], 0);                         // P2 submits a wrong trick
    seq.push(s.result.letter + ':' + s.phase);
    if (s.phase !== 'over') {
      s = M.nextTurn(s);
      if (i < 4) {
        check('after letter ' + seq[seq.length - 1].split(':')[0] + ': setter (Player 1) sets again', s.turn === 0 && s.role === 'set' && s.phase === 'ready');
        s = turn(s, [landedAtt('Kickflip')], 0); s = M.nextTurn(s);
      }
    }
  }
  check('wrong submissions give letters S, K, A, T, E in order', seq.map(x => x.split(':')[0]).join('') === 'SKATE', seq.join(' '));
  check('5th letter -> over, Player 1 wins', s.phase === 'over' && s.winner === 0 && s.players[1].letters === 5, 'winner ' + s.winner);
  check('letters text of the loser is SKATE', M.lettersOf(s, 1) === 'SKATE' && M.lettersOf(s, 0) === '');
  check('log records every turn', s.log.length >= 9, s.log.length + ' entries');
  const again = M.reset(s);
  check('Play Again / New Match -> lobby, letters cleared, names kept', again.phase === 'lobby' && again.players.every(p => p.letters === 0) && again.winner == null);
}
{
  let s = M.start(M.create());
  s = M.beginCountdown(s); s = M.go(s); s = M.addAttempt(s, bailAtt());
  s = M.timeUp(s);
  check('set: time up with only bails -> failed set, set passes to Player 2, no letter', s.phase === 'result' && s.result.type === 'failedSet' && s.turn === 1 && s.setter === 1 && s.players.every(p => p.letters === 0), JSON.stringify(s.result));
  const retry = M.retrySet(s);
  check('Try Again -> same setter (Player 1) sets again', retry.phase === 'ready' && retry.turn === 0 && retry.setter === 0);
  s = M.nextTurn(s);
  check('Pass set -> Player 2 sets', s.phase === 'ready' && s.turn === 1 && s.role === 'set');
  s = M.beginCountdown(s); s = M.go(s); s = M.addAttempt(s, landedAtt('Pop Shove-It')); s = M.timeUp(s);
  check('time up with a landed trick -> review (banners stay selectable)', s.phase === 'review' && M.canSelect(s));
  s = M.select(s, s.attempts[0].id); s = M.submit(s);
  check('submitting from review works', s.result.type === 'set' && s.challenge === 'Pop Shove-It' && s.turn === 0);
  s = M.nextTurn(s);
  s = M.beginCountdown(s); s = M.go(s); s = M.timeUp(s);
  check('match: time up, nothing landed -> defender gets S, setter sets again', s.result.type === 'letter' && s.result.letter === 'S' && s.players[0].letters === 1 && s.turn === 1 && s.role === 'set', JSON.stringify(s.result));
  s = M.nextTurn(s);
  s = turn(s, [landedAtt('Ollie')], 0); s = M.nextTurn(s);
  s = M.beginCountdown(s); s = M.go(s); s = M.addAttempt(s, landedAtt('Heelflip')); s = M.timeUp(s);
  check('match: time up with landed tricks -> review', s.phase === 'review');
  s = M.noTrick(s, true);
  check('review "Take a Letter" -> next letter K', s.result.type === 'letter' && s.result.letter === 'K' && s.players[0].letters === 2, JSON.stringify(s.result));
  const before = JSON.stringify(s);
  check('attempts outside recording are ignored', JSON.stringify(M.addAttempt(s, landedAtt('Kickflip'))) === before);
}
{
  let s = M.start(M.create());
  check('go() outside countdown is ignored', M.go(s).phase === 'ready');
  check('timeUp() outside recording is ignored', M.timeUp(s).phase === 'ready');
  check('nextTurn() outside result is ignored', M.nextTurn(s).phase === 'ready');
}

// ======================= static checks =======================
const html = rd('index.html'), css = rd('style.css'), app = rd('app.js'), ui = rd('skate-mode-ui.js');
const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
const stage = html.slice(html.indexOf('<section class="stage">'), html.indexOf('</section>', html.indexOf('<section class="stage">')));
check('S.K.A.T.E. entry button exists', /id="skateBtn"/.test(html));
check('entry button is NOT in the top header bar', !/skateBtn/.test(header));
check('entry button is in the stage (second row, opposite Board toggle)', /id="skateBtn"/.test(stage) && /id="boardToggle"/.test(stage));
check('entry button says S.K.A.T.E.', /id="skateBtn"[^>]*>(?:<[^>]+>)*S\.K\.A\.T\.E\./.test(html));
check('entry button CSS: top-right of the stage', /\.skatebtn\{position:absolute;right:[^;]+;top:/.test(css));
check('overlay registered with SG.nav (Back / swipe-back)', /SG\.nav\.register\('skate'/.test(ui) && /SG\.nav\.push\('skate'\)/.test(ui));
check('overlay has a sticky header with Back', /<section id="skateMode"[\s\S]*?labhead stickyhead[\s\S]*?id="skBack"/.test(html));
check('scripts: src/skate-mode.js before skate-mode-ui.js, both after nav.js', html.indexOf('src/nav.js') < html.indexOf('src/skate-mode.js') && html.indexOf('src/skate-mode.js') < html.indexOf('skate-mode-ui.js'));
check('app.js routes tosses to a sink (setThrowSink)', /function setThrowSink/.test(app) && /if \(throwSink\)/.test(app));
check('imperial only: UI mentions inches, never cm/mm/metres', /in high/.test(ui) && !/\bcm\b|\bmm\b|metre|meter/.test(ui.replace(/\/\/.*$/gm, '')));
check('30 s window and 1 s countdown steps', /windowMs:\s*30000/.test(ui) && /countMs:\s*1000/.test(ui));
check('countdown prompt "Hold phone flat, screen up — get ready"', /Hold phone flat, screen up — get ready/.test(ui));
{
  const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js'));
  check('version 0.8.0 or later (numeric)', !!m && ge(m.slice(1, 4).map(Number), [0, 8, 0]), m && m.slice(1, 4).join('.'));
  const tags = [...html.matchAll(/\?v=([0-9.]+)/g)].map(x => x[1]);
  check('every ?v= cache-buster matches SG.VERSION', m && tags.length >= 12 && tags.every(x => x === m.slice(1, 4).join('.')), [...new Set(tags)].join(','));
  check('version label on the main screen matches', m && html.includes('>v' + m.slice(1, 4).join('.') + '<'));
  check('README documents v0.8.0', /## v0\.8\.0/.test(rd('README.md')));
}

// ======================= headless Chrome =======================
let chrome = null;
for (const c of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) { try { execSync('command -v ' + c, { stdio: 'ignore' }); chrome = c; break; } catch (e) {} }
if (!chrome) { console.log('SKIP browser checks: no Chrome/Chromium found'); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(res);
});
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const port = 9500 + Math.floor(Math.random() * 90);
  const ch = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/chr-skate-v080-' + port, 'about:blank'], { stdio: 'ignore' });
  try {
    let tabs; for (let i = 0; i < 60; i++) { try { tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); if (tabs.find(t => t.type === 'page')) break; } catch (e) {} await sleep(150); }
    const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const pend = {}; const errors = [];
    ws.onmessage = e => { const d = JSON.parse(e.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } if (d.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300)); };
    const send = (mth, p = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: mth, params: p })); });
    await send('Runtime.enable'); await send('Page.enable');
    const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
    const J = async e => JSON.parse(await ev('JSON.stringify(' + e + ')'));
    const size = async (W, H) => { await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true }); await send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } }); };
    await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const load = async () => { await send('Page.navigate', { url }); await sleep(1500); await ev('localStorage.clear()'); await send('Page.navigate', { url }); await sleep(2500); };
    const center = sel => J('(()=>{const b=document.querySelector(' + JSON.stringify(sel) + '); if(!b) return null; b.scrollIntoView({block:"center"}); const r=b.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}})()');
    const tap = async sel => {
      const c = await center(sel); if (!c) throw new Error('no element ' + sel);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] }); await sleep(60);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(150);
    };
    const swipe = async sel => {
      const c = await center(sel);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] });
      for (let i = 1; i <= 4; i++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x - i * 10, y: c.y }] }); await sleep(20); }
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(150);
    };
    const phase = () => ev('SGSkateUI.phase()');
    const st = () => J('SGSkateUI.state()');
    const bodyText = () => ev("document.getElementById('skBody').innerText");
    const flat = s => String(s).replace(/\n/g, ' | ');
    const sim = async v => { await ev("document.getElementById('simSel').value=" + JSON.stringify(String(v)) + "; document.getElementById('simGo').click()"); await sleep(200); };
    // a half flip lands upside down -> BAILED (fed straight into the live engine, same path as a real toss)
    const simBail = async () => { await ev("(()=>{const cfg=SGApp.cfg; for (const x of SG.synth.makeStream(SG.synth.specForTrick(0, 0, cfg, { flip: 180 * cfg.flipSign, airMs: 500 }))) SGApp.engine.push(x);})()"); await sleep(200); };
    const freeScore = () => J("({score: document.getElementById('score').textContent, streak: document.getElementById('streak').textContent, hist: document.getElementById('history').children.length})");
    const overflow = () => J("({doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, inner: innerWidth, ov: document.getElementById('skateMode').scrollWidth, ovClient: document.getElementById('skateMode').clientWidth})");
    const hidden = () => ev("document.getElementById('skateMode').hidden");

    await size(390, 844);
    await load();

    await sim(5);
    const base = await freeScore();
    check('free skate: simulated kickflip scores before S.K.A.T.E.', +base.score > 0 && base.hist === 1, JSON.stringify(base));

    const lay = await J("(()=>{const R=s=>{const b=document.querySelector(s).getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,b:b.bottom}}; const b=document.getElementById('skateBtn').getBoundingClientRect(); const e=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2); return {btn: R('#skateBtn'), tog: R('#boardToggle'), hdr: R('header'), label: document.getElementById('skateBtn').innerText.trim(), hit: !!(e && e.closest('#skateBtn'))}})()");
    check('390x844: entry button is on the second row under the header', lay.btn.t >= lay.hdr.b - 1, 'btn top ' + lay.btn.t.toFixed(0) + ', header bottom ' + lay.hdr.b.toFixed(0));
    check('390x844: entry button sits top-right, opposite the Board toggle (same row, no overlap)', Math.abs(lay.btn.t - lay.tog.t) < 3 && lay.btn.l > lay.tog.r && lay.btn.r > 300, JSON.stringify({ btn: lay.btn, tog: lay.tog }));
    check('390x844: entry button fully inside the screen', lay.btn.r <= 390 && lay.btn.l >= 0);
    check('390x844: entry button is tappable (hit test)', lay.hit === true);
    check('entry button label S.K.A.T.E.', lay.label === 'S.K.A.T.E.', lay.label);

    await swipe('#skateBtn');
    check('palm swipe across the S.K.A.T.E. button does not open it', (await hidden()) === true);

    await tap('#skateBtn'); await sleep(400);
    check('tap S.K.A.T.E. opens the overlay', !(await hidden()) && (await J('SG.nav.stack()')).join() === 'skate');
    check('overlay opens in the lobby', (await phase()) === 'lobby');
    check('lobby shows both default players and START MATCH', /START MATCH/.test(await bodyText()) && (await ev("document.querySelectorAll('#skBoard .skpl').length")) === 2);
    check('overlay open: tosses are routed away from free skate', await ev('!!SGApp.getThrowSink()'));
    let o = await overflow();
    check('lobby: no horizontal overflow', o.doc <= o.inner && o.body <= o.inner && o.ov <= o.ovClient, JSON.stringify(o));

    await tap('[data-act="start"]'); await sleep(200);
    check('START MATCH -> ready (Player 1 set a trick)', (await phase()) === 'ready' && /PLAYER 1 — SET A TRICK/i.test(await bodyText()), flat(await bodyText()));

    await tap('[data-act="ready"]'); await sleep(300);
    const cd1 = await ev("document.getElementById('skCount') && document.getElementById('skCount').textContent");
    check('GET READY -> countdown starts at 3', (await phase()) === 'countdown' && cd1 === '3', 'count ' + cd1);
    check('countdown prompt shown', /Hold phone flat, screen up — get ready/i.test(await bodyText()));
    check('GET READY started motion (running)', await ev('SGApp.isRunning()'));
    await sleep(1000);
    const cd2 = await ev("document.getElementById('skCount') && document.getElementById('skCount').textContent");
    check('countdown shows 2 after 1 s', cd2 === '2', 'count ' + cd2);
    await tap('[data-act="cancel"]'); await sleep(200);
    check('Cancel during countdown -> ready', (await phase()) === 'ready');
    await sleep(2500);
    check('cancelled countdown does not start the window later', (await phase()) === 'ready');

    await tap('[data-act="ready"]'); await sleep(2300);
    const cd3 = await ev("document.getElementById('skCount') && document.getElementById('skCount').textContent");
    check('countdown reaches 1', cd3 === '1', 'count ' + cd3);
    await sleep(1000);
    check('after 3-2-1 -> recording (GO!)', (await phase()) === 'recording');
    const t0 = parseFloat(await ev("document.getElementById('skTime').textContent"));
    check('30 s timer starts at ~30', t0 > 28.5 && t0 <= 30, String(t0));
    check('no attempts before any toss', (await st()).attempts.length === 0);

    await sim(5);   // kickflip
    await simBail();
    await sim(6);   // heelflip
    let s = await st();
    check('simulated tosses recorded as attempts (3)', s.attempts.length === 3, JSON.stringify(s.attempts.map(a => a.name + '/' + a.landing)));
    check('bail recorded as a bail', s.attempts.some(a => a.landing === 'bail'));
    const banners = await J("[...document.querySelectorAll('#skBanners .skbanner')].map(b => ({ id: +b.dataset.id, name: b.querySelector('.skbn').textContent, stats: b.querySelector('.skbs').textContent }))");
    check('landed-trick banners shown (2), bails not selectable', banners.length === 2 && !banners.some(b => /BAIL/.test(b.name)), JSON.stringify(banners));
    check('newest banner on top (Heelflip above Kickflip)', banners[0] && banners[0].name === 'HEELFLIP' && banners[1].name === 'KICKFLIP');
    check('banner stats in imperial inches', banners.length > 0 && banners.every(b => /~\d+ in high/.test(b.stats) && /attempt #\d/.test(b.stats)), banners.map(b => b.stats).join(' / '));
    const fs1 = await freeScore();
    check('free-skate score / streak / history unchanged by S.K.A.T.E. tosses', fs1.score === base.score && fs1.streak === base.streak && fs1.hist === base.hist, JSON.stringify(fs1) + ' vs ' + JSON.stringify(base));

    const kick = banners.find(b => b.name === 'KICKFLIP') || { id: -1 };
    await tap('#skBanners .skbanner[data-id="' + kick.id + '"]'); await sleep(150);
    s = await st();
    check('tapping a landed banner selects it', s.selected === kick.id);
    const sub = await ev("(()=>{const b=document.querySelector('[data-act=submit]'); return b ? b.innerText.trim() : null})()");
    check('SUBMIT KICKFLIP button appears', sub === 'SUBMIT KICKFLIP', String(sub));
    o = await overflow();
    check('recording: no horizontal overflow', o.doc <= o.inner && o.ov <= o.ovClient, JSON.stringify(o));
    const t1 = parseFloat(await ev("document.getElementById('skTime').textContent"));
    check('timer counts down', t1 < t0, t0 + ' -> ' + t1);

    await tap('[data-act="submit"]'); await sleep(250);
    s = await st();
    check('SUBMIT -> challenge set: Kickflip, result screen', s.phase === 'result' && s.result.type === 'set' && s.challenge === 'Kickflip', JSON.stringify(s.result));
    check('result: "Pass phone to Player 2"', /PASS PHONE TO PLAYER 2/i.test(await bodyText()));
    await tap('[data-act="next"]'); await sleep(200);
    s = await st();
    check('next -> Player 2 match phase ready', s.phase === 'ready' && s.turn === 1 && s.role === 'match');
    const mt = await bodyText();
    check('match screen shows MATCH: KICKFLIP', /MATCH: KICKFLIP/.test(mt), flat(mt));
    const board = await ev("document.getElementById('skBoard').innerText");
    check('scoreboard shows S K A T E pips for both players', (board.match(/S\s*·?\s*K\s*·?\s*A\s*·?\s*T\s*·?\s*E/g) || []).length === 2 && /MATCHING/.test(board), flat(board));

    await ev('SGSkateUI.timing.countMs = 150');
    await tap('[data-act="ready"]'); await sleep(800);
    check('Player 2: countdown -> recording', (await phase()) === 'recording');
    await sim(6); await sim(5);
    const mb = await J("[...document.querySelectorAll('#skBanners .skbanner')].map(b => ({ id: +b.dataset.id, name: b.querySelector('.skbn').textContent, match: b.classList.contains('match'), badge: !!b.querySelector('.skmatch') }))");
    check('match phase: Kickflip banner has the green MATCH! badge, Heelflip does not', mb.some(b => b.name === 'KICKFLIP' && b.match && b.badge) && mb.some(b => b.name === 'HEELFLIP' && !b.match && !b.badge), JSON.stringify(mb));
    const km = mb.find(b => b.name === 'KICKFLIP') || { id: -1 };
    await tap('#skBanners .skbanner[data-id="' + km.id + '"]'); await sleep(100);
    check('SUBMIT KICKFLIP offered', (await ev("document.querySelector('[data-act=submit]').innerText.trim()")) === 'SUBMIT KICKFLIP');
    await tap('[data-act="submit"]'); await sleep(200);
    s = await st();
    check('clean match -> CLEAN MATCH result, no letters', s.phase === 'result' && s.result.type === 'matched' && s.players.every(p => p.letters === 0), JSON.stringify(s.result));
    check('result says CLEAN MATCH!', /CLEAN MATCH!/.test(await bodyText()));
    await tap('[data-act="next"]'); await sleep(150);
    s = await st();
    check('after clean match Player 2 sets next', s.turn === 1 && s.role === 'set' && /PLAYER 2 — SET A TRICK/i.test(await bodyText()));

    await ev('history.back()'); await sleep(700);
    check('browser Back / swipe-back closes S.K.A.T.E.', (await hidden()) && (await J('SG.nav.stack()')).length === 0);
    check('closing restores free-skate toss routing', await ev('!SGApp.getThrowSink()'));
    await sim(5);
    const fs2 = await freeScore();
    check('free skate scores again after closing S.K.A.T.E.', +fs2.score > +base.score && fs2.hist === 2, JSON.stringify(fs2));

    await sleep(1700);   // let the post-toss entry guard expire
    await tap('#skateBtn'); await sleep(500);
    s = await st();
    check('reopening keeps the match (Player 2 to set)', !(await hidden()) && s.turn === 1 && s.role === 'set' && s.phase === 'ready', JSON.stringify({ turn: s.turn, role: s.role, phase: s.phase }));
    await tap('#skBack'); await sleep(700);
    check('<- Game back button closes S.K.A.T.E.', (await hidden()) && (await J('SG.nav.stack()')).length === 0);

    await sleep(1600);
    await sim(5);
    await tap('#skateBtn'); await sleep(300);
    check('entry guard: tap within 1.5 s of a toss does not open S.K.A.T.E.', await hidden());
    await sleep(1700);
    await tap('#skateBtn'); await sleep(400);
    check('entry guard over: tap opens S.K.A.T.E.', !(await hidden()));

    await ev("window.confirm = () => true; SGSkateUI.act('new')"); await sleep(200);
    check('New Match -> lobby', (await phase()) === 'lobby');
    await ev('SGSkateUI.timing.windowMs = 1500; SGSkateUI.timing.countMs = 100');
    await tap('[data-act="start"]'); await tap('[data-act="ready"]'); await sleep(700);
    check('short window: recording', (await phase()) === 'recording');
    await simBail();
    await sleep(1700);
    s = await st();
    check('time up with only a bail while setting -> failed set', s.phase === 'result' && s.result && s.result.type === 'failedSet', JSON.stringify(s.result));
    const ft = await bodyText();
    check('failed set offers "Pass set to Player 2" and "Try Again"', /PASS SET TO PLAYER 2/i.test(ft) && /TRY AGAIN/i.test(ft), flat(ft));

    await tap('[data-act="retry"]'); await sleep(150);
    await tap('[data-act="ready"]'); await sleep(600);
    await sim(0);
    await sleep(1700);
    s = await st();
    check('time up with a landed trick -> review, banner still there', s.phase === 'review' && (await ev("document.querySelectorAll('#skBanners .skbanner').length")) === 1, s.phase);
    check('review text "Time\'s up — tap a landed trick to submit"', /Time's up — tap a landed trick to submit/i.test(await bodyText()));

    for (const [W, H] of [[375, 667], [390, 844]]) {
      await size(W, H); await sleep(300);
      o = await overflow();
      check(W + 'x' + H + ': S.K.A.T.E. overlay no horizontal overflow', o.doc <= o.inner && o.body <= o.inner && o.ov <= o.ovClient, JSON.stringify(o));
    }
    await tap('#skBack'); await sleep(700);

    for (const [W, H, score] of [[390, 844, 72590], [390, 844, 123456], [375, 667, 72590], [375, 667, 123456], [360, 740, 123456]]) {
      await size(W, H);
      await send('Page.navigate', { url }); await sleep(1000);
      await ev("localStorage.setItem('skatephone.v1', JSON.stringify({ axesVer: 3, score: " + score + ", best: 0, throws: [] }))");
      await send('Page.navigate', { url }); await sleep(2000);
      const j = await J("(()=>{const R=s=>{const b=document.querySelector(s).getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,b:b.bottom}}; const g=document.getElementById('gear').getBoundingClientRect(); const hit=document.elementFromPoint(g.left+g.width/2, g.top+g.height/2); return {score: document.getElementById('score').textContent, doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, inner: innerWidth, gear: R('#gear'), gearHit: !!(hit && hit.closest('#gear')), btn: R('#skateBtn'), tog: R('#boardToggle')}})()");
      const tag = W + 'x' + H + ' score ' + score;
      check(tag + ': saved score loaded', j.score === String(score));
      check(tag + ': no horizontal overflow', j.doc <= j.inner && j.body <= j.inner, 'doc ' + j.doc + ', inner ' + j.inner);
      check(tag + ': gear fully on screen and tappable', j.gear.r <= j.inner - 4 && j.gearHit, 'gear right ' + j.gear.r.toFixed(1));
      check(tag + ': S.K.A.T.E. button on screen, not overlapping the Board toggle', j.btn.r <= j.inner && j.btn.l > j.tog.r, JSON.stringify({ btn: j.btn, tog: j.tog }));
    }
    check('no uncaught page errors', errors.length === 0, errors.join(' | '));
  } catch (e) { check('browser checks ran without errors', false, String(e && e.stack || e)); }
  ch.kill(); server.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
