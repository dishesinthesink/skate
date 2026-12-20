// v0.9.0: S.K.A.T.E. Phase 2 - shareable turn links (SEND LINK · 2 PHONES).
//  - src/skate-link.js: encode/decode round trips for Easy/Medium/Hard and set / match / miss / failed set / victory states,
//    Unicode + custom player names, URL length, ?skate= and #skate= parsing, corrupted payloads, canonical trick names.
//  - headless Chrome 390x844: lobby mode toggle; Player 1 starts a SEND LINK Hard match, sets 3 tricks, gets a ?skate= link;
//    Player 2 opens it in a fresh browser context and lands in S.K.A.T.E. with the 3 tricks + GET READY; matches all 3 and
//    immediately sets the next tricks on the same phone before sharing back; miss / failed set / victory hand-offs; stale and
//    different-match links ask before replacing; PASS & PLAY unchanged; no lingering text inputs (Shake to Undo).
const fs = require('fs'), path = require('path'), http = require('http'), { spawn, execSync } = require('child_process');
const root = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok, extra) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); };
const ge = (a, b) => { for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; } return true; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const SG = globalThis.SG = {};
require('../src/config.js'); require('../src/classifier.js'); require('../src/guide.js');
const M = require('../src/skate-mode.js');
const LK = require('../src/skate-link.js');

// play helpers on the pure state machine
const L = name => ({ name, landing: 'clean', airMs: 650 });
function turn(s, names, pick) {
  s = M.beginCountdown(s); s = M.go(s);
  for (const n of names) s = M.addAttempt(s, L(n));
  const used = new Set();
  for (const n of pick || []) { const a = s.attempts.find(x => x.name === n && !used.has(x.id)); used.add(a.id); s = M.select(s, a.id); }
  return s;
}
function play(s, names) { s = turn(s, names, names); return M.submit(s); }
const lastOf = s => {
  if (s.phase === 'over') { const r = s.result || {}; return { who: r.by, action: 'win', tricks: r.tricks || [], letter: r.letter }; }
  const r = s.result || {};
  if (r.type === 'set') return { who: r.by, action: 'set', tricks: r.tricks };
  if (r.type === 'matched') return { who: r.by, action: 'match_ok', tricks: r.tricks };
  if (r.type === 'failedSet') return { who: r.by, action: 'set_fail', landed: r.landed || 0 };
  return { who: r.by, action: 'match_fail', tricks: r.tricks, submitted: r.submittedTricks || [], letter: r.letter };
};
const rt = (s, t, id) => LK.decode(LK.encode(s, { id: id || 'abc234', t }, lastOf(s)));

// ======================= codec =======================
{
  check('codec exposes schema 1', LK.SCHEMA === 1);
  for (const [diff, tricks] of [['easy', ['Kickflip']], ['medium', ['Kickflip', 'Heelflip']], ['hard', ['Varial Heelflip', 'Laser Flip', '360 Pop Shove-It']]]) {
    let s = M.start(M.setDifficulty(M.create(['Dillon', 'Alex']), diff));
    s = play(s, tricks);
    const tok = LK.encode(s, { id: 'abc234', t: 1 }, lastOf(s));
    const d = LK.decode(tok);
    check(diff + ': set -> decodes', d.ok, JSON.stringify(d));
    check(diff + ': role match, active = defender, challenge = set tricks', d.ok && d.link.role === 'match' && d.link.active === 1 && d.link.setter === 0 && eq(d.link.challenge, tricks), d.ok && JSON.stringify(d.link));
    check(diff + ': difficulty + names + last summary', d.ok && d.link.difficulty === diff && eq(d.link.players, ['Dillon', 'Alex']) && d.link.last.action === 'set' && eq(d.link.last.tricks, tricks));
    check(diff + ': token is URL safe', /^[A-Za-z0-9_-]+$/.test(tok));
    const fullUrl = LK.url('https://dishesinthesink.github.io/skate/', tok);
    check(diff + ': full share URL under 500 chars (' + fullUrl.length + ')', fullUrl.length < 500 && fullUrl.startsWith('https://dishesinthesink.github.io/skate/?skate='));
    const st = LK.stateFromLink(d.link, M);
    check(diff + ': hydrated state is a ready match turn for player 2 in link mode', st.phase === 'ready' && st.role === 'match' && st.turn === 1 && st.mode === 'link' && st.difficulty === diff && eq(M.challengeList(st), tricks) && st.linkId === 'abc234' && st.linkT === 1);

    // defender matches all -> matcher sets next
    let m = M.nextTurn(st);
    m = play(m, tricks.slice().reverse());
    check(diff + ': clean match -> matcher (1) sets next', m.result.type === 'matched' && m.turn === 1 && m.role === 'set');
    m = M.nextTurn(m);
    m = play(m, tricks);
    const d2 = rt(m, 3);
    check(diff + ': after matcher set -> link says player 1 to match, setter 1', d2.ok && d2.link.active === 0 && d2.link.setter === 1 && d2.link.role === 'match' && eq(d2.link.challenge, tricks), JSON.stringify(d2));

    // miss
    let x = M.nextTurn(st);
    x = play(x, tricks.map(() => 'Ollie').map((n, i) => n + '').slice(0, tricks.length));
    if (x.result.type !== 'letter') { // Ollie may equal a target only if target is Ollie; not in our lists
    }
    const d3 = rt(x, 2);
    check(diff + ': miss -> letter S for player 2, player 1 (setter) sets again', x.result.type === 'letter' && d3.ok && d3.link.letters[1] === 1 && d3.link.role === 'set' && d3.link.active === 0 && d3.link.setter === 0 && d3.link.last.action === 'match_fail' && d3.link.last.letter === 'S', JSON.stringify(d3));
  }

  // failed set
  let s = M.start(M.setDifficulty(M.create(['Dillon', 'Alex']), 'hard'));
  s = M.beginCountdown(s); s = M.go(s); s = M.timeUp(s);
  let d = rt(s, 1);
  check('failed set -> set passes to player 2, role set, last set_fail', s.result.type === 'failedSet' && d.ok && d.link.active === 1 && d.link.setter === 1 && d.link.role === 'set' && d.link.last.action === 'set_fail', JSON.stringify(d));

  // victory: player 2 gets all 5 letters
  s = M.start(M.create(['Dillon', 'Alex'], 'easy'));
  for (let i = 0; i < 5; i++) {
    s = play(s, ['Kickflip']); s = M.nextTurn(s);
    s = play(s, ['Heelflip']); if (s.phase !== 'over') s = M.nextTurn(s);
  }
  d = rt(s, 10);
  check('victory -> role over, winner 0, loser has 5 letters', s.phase === 'over' && d.ok && d.link.role === 'over' && d.link.winner === 0 && d.link.letters[1] === 5 && d.link.last.action === 'win', JSON.stringify(d));
  const sv = d.ok && LK.stateFromLink(d.link, M);
  check('victory link hydrates to the over screen with the log', sv && sv.phase === 'over' && sv.winner === 0 && sv.log.length === s.log.length, sv && sv.log.length + '/' + s.log.length);
  const vtok = LK.encode(s, { id: 'abc234', t: 10 }, lastOf(s));
  check('victory URL under 500 chars (' + (LK.url('https://dishesinthesink.github.io/skate/', vtok).length) + ')', LK.url('https://dishesinthesink.github.io/skate/', vtok).length < 500);

  // unicode names
  s = play(M.start(M.create(['Zoë 🛹', '日本語'], 'easy')), ['Kickflip']);
  d = rt(s, 1);
  check('unicode / emoji player names round trip', d.ok && d.link.players[0] === 'Zoë 🛹' && d.link.players[1] === '日本語', d.ok && JSON.stringify(d.link.players));

  // canonical names
  const legacy = LK.encodePayload({ v: 1, id: 'abc234', t: 1, d: 'm', p: ['A', 'B'], l: [0, 0], s: 0, a: 1, r: 'match', c: ['360 Shove-It', 'FS Shove-It'], last: { w: 0, a: 'set', k: ['Shove-It', 'Tre Flip'] } });
  d = LK.decode(legacy);
  check('legacy trick names are canonicalised on decode', d.ok && eq(d.link.challenge, ['360 Pop Shove-It', 'Frontside Pop Shove-It']) && eq(d.link.last.tricks, ['Pop Shove-It', '360 Flip']), JSON.stringify(d));
  s = play(M.start(M.create(['A', 'B'], 'easy')), ['360 Pop Shove-It']);
  d = rt(s, 1);
  check('encoded challenge uses canonical names', d.ok && d.link.challenge[0] === '360 Pop Shove-It');

  // ids
  const ids = new Set(Array.from({ length: 50 }, () => LK.newId()));
  check('newId: 6 chars from an unambiguous alphabet, random', [...ids].every(x => /^[a-z2-9]{6}$/.test(x)) && ids.size > 45);

  // URL parsing
  const tok = LK.encode(s, { id: 'abc234', t: 1 }, lastOf(s));
  check('tokenFromUrl reads ?skate=', (LK.tokenFromUrl('https://dishesinthesink.github.io/skate/?skate=' + tok) || {}).token === tok);
  check('tokenFromUrl reads ?skate= among other params', (LK.tokenFromUrl('https://x/skate/?lab&skate=' + tok + '&z=1') || {}).source === 'query');
  check('tokenFromUrl reads #skate=', (LK.tokenFromUrl('https://dishesinthesink.github.io/skate/#skate=' + tok) || {}).source === 'hash');
  check('tokenFromUrl returns null without a link', LK.tokenFromUrl('https://dishesinthesink.github.io/skate/?lab') === null && LK.tokenFromUrl('') === null);
  check('url() strips old query/hash from the base', LK.url('https://x/skate/?a=1#b', 'T') === 'https://x/skate/?skate=T');

  // corrupted payloads never throw
  const bad = [null, '', 'abc', '!!!', '%E0%A4%A', LK.b64urlEncode('not json'), LK.b64urlEncode('[1,2]'), LK.b64urlEncode('null'), 'A'.repeat(5000)];
  const base = { v: 1, id: 'abc234', t: 1, d: 'e', p: ['A', 'B'], l: [0, 0], s: 0, a: 1, r: 'match', c: [5] };
  const mut = o => LK.encodePayload(Object.assign({}, base, o));
  bad.push(mut({ v: 2 }), mut({ v: 0 }), mut({ id: '<x>' }), mut({ t: -1 }), mut({ t: 1.5 }), mut({ d: 'x' }), mut({ p: ['A'] }), mut({ p: [1, 2] }),
    mut({ l: [0, 6] }), mut({ l: [5, 0] }), mut({ s: 2 }), mut({ a: '1' }), mut({ r: 'jump' }), mut({ c: [] }), mut({ c: [5, 6] }), mut({ c: [999] }),
    mut({ a: 0 }), mut({ r: 'set', a: 1, c: undefined }), mut({ last: { w: 0, a: 'hack' } }), mut({ last: 'x' }), mut({ r: 'over', c: undefined }),
    mut({ r: 'over', w: 0, c: undefined }), mut({ g: 'x' }));
  let allBad = true, threw = false;
  for (const b of bad) { try { const r = LK.decode(b); if (!r || r.ok !== false || typeof r.error !== 'string') { allBad = false; console.log('  accepted bad:', String(b).slice(0, 40), JSON.stringify(r)); } } catch (e) { threw = true; console.log('  threw on', String(b).slice(0, 40), e.message); } }
  check('corrupted / invalid links are rejected without throwing (' + bad.length + ' cases)', allBad && !threw);
  check('a valid baseline payload decodes', LK.decode(mut({})).ok, JSON.stringify(LK.decode(mut({}))));
  check('newer schema reports "newer version"', LK.decode(mut({ v: 2 })).error === 'newer version');
}

// ======================= files / version =======================
{
  const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js'));
  check('version 0.9.0 or later', !!m && ge(m.slice(1, 4).map(Number), [0, 9, 0]), m && m.slice(1, 4).join('.'));
  const html = rd('index.html');
  const tags = [...html.matchAll(/\?v=([0-9.]+)/g)].map(x => x[1]);
  check('every ?v= cache-buster matches SG.VERSION', tags.length >= 14 && tags.every(x => x === m.slice(1, 4).join('.')), [...new Set(tags)].join(','));
  check('index.html loads src/skate-link.js before skate-mode-ui.js', html.indexOf('src/skate-link.js') > 0 && html.indexOf('src/skate-link.js') < html.indexOf('skate-mode-ui.js?'));
  check('README documents v0.9.0', /## v0\.9\.0/.test(rd('README.md')));
  check('30 s window unchanged', /windowMs:\s*30000/.test(rd('skate-mode-ui.js')));
}

// ======================= headless Chrome 390x844 =======================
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
  const port = 9700 + Math.floor(Math.random() * 90);
  const ch = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/chr-skatelink-v090-' + port, 'about:blank'], { stdio: 'ignore' });
  const done = code => { try { ch.kill(); } catch (e) {} server.close(); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(code); };
  try {
    let ver; for (let i = 0; i < 60; i++) { try { ver = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {} await sleep(150); }
    const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const pend = {}; const errors = []; const sessions = {};
    ws.onmessage = e => {
      const d = JSON.parse(e.data);
      if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; }
      if (d.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300));
      if (d.method === 'Target.attachedToTarget') sessions[d.params.targetInfo.targetId] = d.params.sessionId;
    };
    const send = (mth, p = {}, sessionId) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: mth, params: p, sessionId })); });

    // a "phone" = one page target (fresh browser context = separate localStorage, like another iPhone)
    async function phone(fresh) {
      let browserContextId;
      if (fresh) browserContextId = (await send('Target.createBrowserContext')).result.browserContextId;
      const { targetId } = (await send('Target.createTarget', { url: 'about:blank', browserContextId })).result;
      await sleep(200);
      const sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
      const S = (m, p) => send(m, p, sessionId);
      await S('Runtime.enable'); await S('Page.enable');
      const ev = async e => { const r = await S('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
      const J = async e => JSON.parse(await ev('JSON.stringify(' + e + ')'));
      await S('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await S('Emulation.setTouchEmulationEnabled', { enabled: true });
      const P = { ev, J, S, targetId };
      P.goto = async u => { await S('Page.navigate', { url: u }); await sleep(2500); };
      P.center = sel => J('(()=>{const b=document.querySelector(' + JSON.stringify(sel) + '); if(!b) return null; b.scrollIntoView({block:"center"}); const r=b.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}})()');
      P.tap = async sel => { const c = await P.center(sel); if (!c) throw new Error('no element ' + sel);
        await S('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] }); await sleep(60);
        await S('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(180); };
      P.phase = () => ev('SGSkateUI.phase()');
      P.st = () => J('SGSkateUI.state()');
      P.text = () => ev("document.getElementById('skBody').innerText");
      P.sim = async v => { await ev("document.getElementById('simSel').value=" + JSON.stringify(String(v)) + "; document.getElementById('simGo').click()"); await sleep(250); };
      P.banners = () => J("[...document.querySelectorAll('#skBanners .skbanner')].map(b => ({ id: +b.dataset.id, name: b.querySelector('.skbn').textContent, sel: b.classList.contains('sel') }))");
      P.tapBanner = async name => { const bs = await P.banners(); const b = bs.find(x => x.name === name && !x.sel) || bs.find(x => x.name === name); if (!b) throw new Error('no banner ' + name + ' in ' + JSON.stringify(bs)); await P.tap('#skBanners .skbanner[data-id="' + b.id + '"]'); };
      P.ready = async () => { await P.tap('[data-act="ready"]'); await sleep(800); };
      P.turnWith = async (sims, picks) => { await P.ready(); for (const v of sims) await P.sim(v); for (const n of picks) await P.tapBanner(n); await P.tap('[data-act="submit"]'); await sleep(250); };
      P.shareUrl = () => ev('SGSkateUI.link.shareUrl()');
      P.has = sel => ev('!!document.querySelector(' + JSON.stringify(sel) + ')');
      P.inputs = () => ev("document.querySelectorAll('#skateMode input, #skateMode textarea, #skateMode [contenteditable=true]').length");
      P.focused = () => ev("(()=>{const a=document.activeElement; return a && a !== document.body ? a.tagName + '#' + a.id : ''})()");
      P.open = () => ev("!document.getElementById('skateMode').hidden");
      return P;
    }

    const SIM = { ollie: 0, kick: 5, heel: 6, vh: 8, laser: 12, s360: 3 };

    // ---------- Player 1 phone ----------
    const p1 = await phone(false);
    await p1.goto(url); await p1.ev('localStorage.clear()'); await p1.goto(url);
    await p1.ev('SGSkateUI.timing.countMs = 200');
    await p1.tap('#skateBtn'); await sleep(400);
    const modes = await p1.J("[...document.querySelectorAll('#skPlay .skplaybtn')].map(b => ({ t: b.innerText.replace(/\\n/g, ' '), on: b.classList.contains('on'), h: b.getBoundingClientRect().height }))");
    check('UI: lobby shows SEND LINK · 2 PHONES and PASS & PLAY · 1 PHONE', modes.length === 2 && /SEND LINK.*2 PHONES/i.test(modes[0].t) && /PASS & PLAY.*1 PHONE/i.test(modes[1].t), JSON.stringify(modes));
    check('UI: PASS & PLAY is the default (v0.8.4 behaviour unchanged)', modes[1].on && !modes[0].on);
    check('UI: mode buttons are >= 44 px tall', modes.every(b => b.h >= 44));
    check('UI: lobby with mode toggle still has no text inputs', (await p1.inputs()) === 0);
    await p1.tap('[data-act="play"][data-diff="link"]');
    check('UI: tapping SEND LINK selects it', (await p1.ev("document.querySelector('[data-act=play][data-diff=link]').classList.contains('on')")) && (await p1.ev('SGSkateUI.link.lobbyPlay()')) === 'link');
    await p1.tap('[data-diff="hard"]');
    await p1.tap('[data-act="editnames"]'); await sleep(150);
    await p1.ev("(()=>{const a=document.getElementById('skName0'), b=document.getElementById('skName1'); a.value='Dillon'; a.dispatchEvent(new Event('input')); b.value='Alex'; b.dispatchEvent(new Event('input'));})()");
    await p1.tap('[data-act="donenames"]'); await sleep(150);
    check('UI: names edited, inputs unmounted after DONE', (await p1.inputs()) === 0);
    await p1.tap('[data-act="start"]'); await sleep(250);
    let s = await p1.st();
    check('UI: SEND LINK Hard match starts, Player 1 sets', s.mode === 'link' && s.difficulty === 'hard' && s.phase === 'ready' && s.turn === 0 && /^[a-z2-9]{6}$/.test(s.linkId), JSON.stringify({ mode: s.mode, id: s.linkId }));
    const matchId = s.linkId;
    await p1.turnWith([SIM.vh, SIM.laser, SIM.s360], ['VARIAL HEELFLIP', 'LASER FLIP', '360 POP SHOVE-IT']);
    s = await p1.st();
    let t = await p1.text();
    check('UI: P1 set 3 -> result + share card', s.phase === 'result' && s.result.type === 'set' && (await p1.has('#skHandoff')), t.replace(/\n/g, ' | '));
    check('UI: share card recap "You set: Varial Heelflip · Laser Flip · 360 Pop Shove-It"', /You set: Varial Heelflip · Laser Flip · 360 Pop Shove-It/.test(await p1.ev("(document.getElementById('skRecap')||{}).textContent")), t.replace(/\n/g, ' | '));
    const btns = await p1.J("[...document.querySelectorAll('#skHandoff .skbtn')].map(b => b.innerText.trim())");
    check('UI: SHARE TURN TO ALEX + COPY LINK + CONTINUE ON THIS PHONE', /SHARE TURN TO ALEX/i.test(btns[0]) && btns[1] === 'COPY LINK' && btns.some(b => /CONTINUE ON THIS PHONE/.test(b)), JSON.stringify(btns));
    check('UI: no "Pass phone" button in SEND LINK hand-off', !/PASS PHONE/i.test(t));
    const link1 = await p1.shareUrl();
    const tok1 = LK.tokenFromUrl(link1);
    const d1 = tok1 && LK.decode(tok1.token);
    check('UI: share URL is ?skate=<token> and decodes to turn 1, Hard, Alex to match 3', !!d1 && d1.ok && link1.indexOf('?skate=') > 0 && d1.link.t === 1 && d1.link.id === matchId && d1.link.difficulty === 'hard' && d1.link.active === 1 && d1.link.role === 'match' && eq(d1.link.players, ['Dillon', 'Alex']) && eq(d1.link.challenge, ['Varial Heelflip', 'Laser Flip', '360 Pop Shove-It']), link1);
    check('UI: share URL length < 500 (' + link1.length + ')', link1.length < 500);
    const shareTxt = await p1.ev('SGSkateUI.link.shareText()');
    check('UI: share text is short and iMessage-ready', /S\.K\.A\.T\.E\. \(Hard\)/.test(shareTxt) && /Dillon set Varial Heelflip, Laser Flip, 360 Pop Shove-It/.test(shareTxt) && /Your turn to match/.test(shareTxt), shareTxt);

    // copy link: stub clipboard, check feedback + no focused fields
    await p1.ev("window.__copied = null; try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.__copied = t; } }, configurable: true }); } catch (e) {}");
    await p1.tap('[data-act="copy"]'); await sleep(300);
    check('UI: COPY LINK copies the share URL', (await p1.ev('window.__copied')) === link1, String(await p1.ev('window.__copied')));
    check('UI: COPY LINK shows "Copied!"', /Copied!/.test(await p1.ev("(document.getElementById('skCopyMsg')||{}).textContent")));
    check('UI: no text input / focus left after COPY LINK (Shake-to-Undo clean)', (await p1.inputs()) === 0 && (await p1.focused()) === '', await p1.focused());
    // share sheet path
    await p1.ev("window.__shared = null; navigator.share = async d => { window.__shared = d; };");
    await p1.tap('[data-act="share"]'); await sleep(300);
    const shared = await p1.J('window.__shared');
    check('UI: SHARE TURN calls navigator.share with title, text and url', shared && shared.url === link1 && /S\.K\.A\.T\.E\./.test(shared.text) && !!shared.title, JSON.stringify(shared));

    // sender re-opens their own sent link: nothing gets wiped
    await p1.goto(link1);
    check('UI: sender reopening their own link keeps their match (asks first)', (await p1.has('#skPrompt')) && (await p1.st()).phase === 'result' && (await p1.open()), (await p1.text()).replace(/\n/g, ' | '));
    await p1.tap('[data-act="keeplink"]'); await sleep(200);
    check('UI: KEEP CURRENT MATCH dismisses the prompt', !(await p1.has('#skPrompt')) && (await p1.has('#skHandoff')));
    check('UI: link removed from the address bar after opening', !/skate=/.test(await p1.ev('location.href')), await p1.ev('location.href'));

    // ---------- Player 2 phone (fresh browser context) ----------
    const p2 = await phone(true);
    await p2.goto(link1);
    await p2.ev('SGSkateUI.timing.countMs = 200');
    s = await p2.st();
    t = await p2.text();
    check('UI: P2 opens the link -> S.K.A.T.E. overlay opens automatically', await p2.open());
    check('UI: P2 lands on the ready screen for the match turn', s.phase === 'ready' && s.role === 'match' && s.turn === 1 && s.mode === 'link' && s.difficulty === 'hard', JSON.stringify({ phase: s.phase, role: s.role, turn: s.turn }));
    check('UI: P2 sees the incoming recap "Dillon set 3 tricks: Varial Heelflip · Laser Flip · 360 Pop Shove-It"', /Dillon set 3 tricks: Varial Heelflip · Laser Flip · 360 Pop Shove-It/.test(await p2.ev("(document.getElementById('skNotice')||{}).textContent")), t.replace(/\n/g, ' | '));
    const chips2 = await p2.J("[...document.querySelectorAll('#skTargets .skchip')].map(c => c.innerText.trim())");
    check('UI: P2 sees the 3 target tricks', chips2.length === 3 && ['VARIAL HEELFLIP', 'LASER FLIP', '360 POP SHOVE-IT'].every(n => chips2.some(c => c.includes(n))), JSON.stringify(chips2));
    check('UI: P2 sees GET READY (3-2-1)', /GET READY \(3-2-1\)/.test(t));
    check('UI: P2 scoreboard shows Dillon / Alex and HARD · 3 TRICKS', /DILLON/i.test(await p2.ev("document.getElementById('skBoard').innerText")) && /ALEX/i.test(await p2.ev("document.getElementById('skBoard').innerText")) && (await p2.ev("(document.getElementById('skDiffBadge')||{}).textContent")) === 'HARD · 3 TRICKS');
    check('UI: link cleaned from P2 address bar', !/skate=/.test(await p2.ev('location.href')));
    check('UI: no text inputs on the incoming screen', (await p2.inputs()) === 0);
    await p2.tap('#skBack'); await sleep(500);
    check('UI: ← Game closes the S.K.A.T.E. overlay opened from a link', !(await p2.open()));
    await p2.tap('#skateBtn'); await sleep(400);
    check('UI: reopening S.K.A.T.E. keeps the received turn', (await p2.st()).role === 'match' && (await p2.phase()) === 'ready');
    await p2.goto(url);
    check('UI: reload keeps the received turn (saved locally)', (await p2.st()).linkId === matchId && (await p2.st()).role === 'match');
    await p2.ev('SGSkateUI.timing.countMs = 200');
    await p2.tap('#skateBtn'); await sleep(400);

    await p2.turnWith([SIM.laser, SIM.s360, SIM.vh], ['LASER FLIP', '360 POP SHOVE-IT', 'VARIAL HEELFLIP']);
    s = await p2.st();
    t = await p2.text();
    check('UI: P2 clean match -> stays on P2 phone to set (no share card yet)', s.result.type === 'matched' && s.turn === 1 && !(await p2.has('#skHandoff')) && /SET YOUR NEXT 3 TRICKS/.test(t), t.replace(/\n/g, ' | '));
    await p2.tap('[data-act="next"]'); await sleep(200);
    s = await p2.st();
    check('UI: P2 ready to set 3 new tricks', s.phase === 'ready' && s.role === 'set' && s.turn === 1 && /ALEX — SET 3 TRICKS/i.test(await p2.text()));
    await p2.turnWith([SIM.kick, SIM.heel, SIM.ollie], ['KICKFLIP', 'HEELFLIP', 'OLLIE']);
    s = await p2.st();
    t = await p2.text();
    check('UI: P2 set -> share card back to DILLON', s.result.type === 'set' && (await p2.has('#skHandoff')) && /SHARE TURN TO DILLON/i.test(t), t.replace(/\n/g, ' | '));
    const link2 = await p2.shareUrl();
    const d2 = LK.decode(LK.tokenFromUrl(link2).token);
    check('UI: return link: same match, turn 3, Dillon to match Kickflip/Heelflip/Ollie', d2.ok && d2.link.id === matchId && d2.link.t === 3 && d2.link.active === 0 && d2.link.setter === 1 && eq(d2.link.challenge, ['Kickflip', 'Heelflip', 'Ollie']), JSON.stringify(d2));

    // ---------- back to Player 1 ----------
    await p1.goto(link2);
    await p1.ev('SGSkateUI.timing.countMs = 200');
    s = await p1.st();
    check('UI: P1 opens the return link -> newer turn of the same match loads without asking', !(await p1.has('#skPrompt')) && s.phase === 'ready' && s.role === 'match' && s.turn === 0 && s.linkT === 3, JSON.stringify({ phase: s.phase, role: s.role, t: s.linkT }));
    check('UI: P1 recap mentions Alex set 3 tricks (Alex matched, then set on the same phone)', /Alex set 3 tricks: Kickflip · Heelflip · Ollie/.test(await p1.ev("(document.getElementById('skNotice')||{}).textContent")), await p1.text());

    // stale link: P1 opens the old link1 (turn 1) while at turn 3
    await p1.goto(link1);
    t = await p1.text();
    check('UI: stale link (turn #1 while phone has turn #3) shows the friendly notice', (await p1.has('#skPrompt')) && /earlier turn \(#1\)/.test(t) && /turn #3/.test(t) && (await p1.st()).linkT === 3, t.replace(/\n/g, ' | '));
    await p1.tap('[data-act="keeplink"]'); await sleep(200);
    check('UI: KEEP CURRENT MATCH keeps turn #3', (await p1.st()).linkT === 3 && (await p1.st()).role === 'match' && !(await p1.has('#skPrompt')));
    await p1.goto(link1);
    await p1.tap('[data-act="loadlink"]'); await sleep(200);
    s = await p1.st();
    check('UI: LOAD THE LINK loads the older turn if chosen', s.linkT === 1 && s.turn === 1 && s.role === 'match', JSON.stringify({ t: s.linkT, turn: s.turn }));

    // different match link while a match is in progress
    const other = LK.encodePayload({ v: 1, id: 'zzz999', t: 1, d: 'e', p: ['Sam', 'Jo'], l: [0, 0], s: 0, a: 1, r: 'match', c: [5], last: { w: 0, a: 'set', k: [5] } });
    await p1.goto(url + '?skate=' + other);
    t = await p1.text();
    // v0.9.1 multi-game: a different match link no longer asks to replace - it opens the other match and keeps the current one in GAMES
    const before = await p1.J('SGSkateUI.games.list().map(m => m.id)');
    check('UI: v0.9.1 a different match link opens straight into the other match without asking (multi-game)', !(await p1.has('#skPrompt')) && (await p1.st()).linkId === 'zzz999' && (await p1.st()).players[0].name === 'Sam', t.replace(/\n/g, ' | '));
    const ids = await p1.J('SGSkateUI.games.list().map(m => m.id)');
    check('UI: v0.9.1 both matches are kept side by side in GAMES', ids.includes(matchId) && ids.includes('zzz999') && ids.length === 2, JSON.stringify({ before, ids }));
    const kept = await p1.J('SGSkateUI.games.list().find(m => m.id === ' + JSON.stringify(matchId) + ').state');
    check('UI: v0.9.1 the previous match kept its own turn (turn #1 loaded earlier)', kept.linkT === 1 && kept.turn === 1, JSON.stringify({ t: kept.linkT, turn: kept.turn }));

    // hash form
    const p3 = await phone(true);
    await p3.goto(url + '#skate=' + other);
    s = await p3.st();
    check('UI: #skate= link also opens the incoming turn', (await p3.open()) && s.linkId === 'zzz999' && s.role === 'match' && s.turn === 1, JSON.stringify({ id: s.linkId }));
    check('UI: hash cleaned after opening', !/skate=/.test(await p3.ev('location.href')), await p3.ev('location.href'));

    // corrupted link
    const p4 = await phone(true);
    await p4.goto(url + '?skate=not-a-real-link');
    t = await p4.text();
    check('UI: corrupted link shows a friendly error, no crash, lobby usable', (await p4.open()) && (await p4.has('#skPrompt.bad')) && /couldn.t be read/.test(t) && (await p4.phase()) === 'lobby', t.replace(/\n/g, ' | '));
    await p4.tap('[data-act="keeplink"]'); await sleep(150);
    check('UI: error dismissed with OK', !(await p4.has('#skPrompt')));

    // ---------- miss / failed set / victory hand-offs (Easy, fresh phones) ----------
    const a = await phone(true);
    await a.goto(url); await a.ev('SGSkateUI.timing.countMs = 200');
    await a.tap('#skateBtn'); await sleep(400);
    await a.tap('[data-act="play"][data-diff="link"]');
    await a.tap('[data-act="start"]'); await sleep(200);
    await a.turnWith([SIM.kick], ['KICKFLIP']);
    const la = await a.shareUrl();
    const b = await phone(true);
    await b.goto(la); await b.ev('SGSkateUI.timing.countMs = 200');
    check('UI: Easy incoming link shows MATCH: KICKFLIP', /MATCH: KICKFLIP/.test(await b.text()), (await b.text()).replace(/\n/g, ' | '));
    await b.turnWith([SIM.heel], ['HEELFLIP']);
    s = await b.st(); t = await b.text();
    check('UI: Easy miss -> letter, share back to Player 1 to set again', s.result.type === 'letter' && (await b.has('#skHandoff')) && /SHARE TURN TO PLAYER 1/i.test(t), t.replace(/\n/g, ' | '));
    const lb = await b.shareUrl();
    const db = LK.decode(LK.tokenFromUrl(lb).token);
    check('UI: miss link: player 2 has S, active player 1, role set, last match_fail', db.ok && db.link.letters[1] === 1 && db.link.active === 0 && db.link.role === 'set' && db.link.last.action === 'match_fail', JSON.stringify(db));
    await a.goto(lb);
    t = await a.text();
    check('UI: setter sees "Player 2 missed — Player 2 got S! Your turn to set again"', /Player 2 missed — Player 2 got S! Your turn to set again/.test(await a.ev("(document.getElementById('skNotice')||{}).textContent")) && /SET A TRICK/i.test(t), t.replace(/\n/g, ' | '));
    check('UI: scoreboard shows Player 2 with S', (await a.st()).players[1].letters === 1);

    // setter fails to set (time runs out with nothing landed)
    await a.ev('SGSkateUI.timing.windowMs = 1200');
    await a.ready(); await sleep(4000);
    s = await a.st(); t = await a.text();
    check('UI: failed set -> share card to Player 2 (+ Try Again)', s.result && s.result.type === 'failedSet' && (await a.has('#skHandoff')) && /SHARE TURN TO PLAYER 2/i.test(t) && /TRY AGAIN/.test(t), t.replace(/\n/g, ' | '));
    const lf = await a.shareUrl();
    const df = LK.decode(LK.tokenFromUrl(lf).token);
    check('UI: failed-set link hands the set to player 2', df.ok && df.link.active === 1 && df.link.setter === 1 && df.link.role === 'set' && df.link.last.action === 'set_fail', JSON.stringify(df));
    await a.tap('[data-act="retry"]'); await sleep(200);
    check('UI: TRY AGAIN lets the setter set again on this phone', (await a.phase()) === 'ready' && (await a.st()).turn === 0);

    // victory: give player 2 four letters already via a crafted link, then miss once
    const v = await phone(true);
    const nearEnd = LK.encodePayload({ v: 1, id: 'end234', t: 8, d: 'e', p: ['Dillon', 'Alex'], l: [0, 4], s: 0, a: 1, r: 'match', c: [5], last: { w: 0, a: 'set', k: [5] } });
    await v.goto(url + '?skate=' + nearEnd); await v.ev('SGSkateUI.timing.countMs = 200');
    await v.turnWith([SIM.heel], ['HEELFLIP']);
    s = await v.st(); t = await v.text();
    check('UI: 5th letter -> victory screen with SHARE FINAL RESULT', s.phase === 'over' && s.winner === 0 && /ALEX|Alex/.test(t) && /SHARE FINAL RESULT/.test(t), t.replace(/\n/g, ' | '));
    const lv = await v.shareUrl();
    const dv = LK.decode(LK.tokenFromUrl(lv).token);
    check('UI: final link says game over, Dillon won', dv.ok && dv.link.role === 'over' && dv.link.winner === 0, JSON.stringify(dv));
    const w = await phone(true);
    await w.goto(lv);
    t = await w.text();
    check('UI: opponent opens the final link -> victory screen + GAME OVER banner', (await w.st()).phase === 'over' && /DILLON WINS/i.test(t) && /GAME OVER — Dillon won!/.test(t), t.replace(/\n/g, ' | '));

    // ---------- PASS & PLAY unchanged ----------
    const pp = await phone(true);
    await pp.goto(url); await pp.ev('SGSkateUI.timing.countMs = 200');
    await pp.tap('#skateBtn'); await sleep(400);
    await pp.tap('[data-act="start"]'); await sleep(200);
    await pp.turnWith([SIM.kick], ['KICKFLIP']);
    t = await pp.text();
    check('UI: PASS & PLAY result still says PASS PHONE TO PLAYER 2, no share card', /PASS PHONE TO PLAYER 2/i.test(t) && !(await pp.has('#skHandoff')) && (await pp.st()).mode === 'local', t.replace(/\n/g, ' | '));
    await pp.tap('[data-act="next"]'); await sleep(150);
    await pp.turnWith([SIM.kick], ['KICKFLIP']);
    t = await pp.text();
    check('UI: PASS & PLAY clean match still says PASS PHONE', /CLEAN MATCH/.test(t) && /PASS PHONE TO PLAYER 2/i.test(t), t.replace(/\n/g, ' | '));

    // continue on this phone from a hand-off
    await a.goto(url);
    check('UI: no lingering text inputs anywhere at the end', (await a.inputs()) === 0 && (await p1.inputs()) === 0 && (await p2.inputs()) === 0);
    check('UI: no uncaught page errors', errors.length === 0, errors.join(' || '));
    done(fail ? 1 : 0);
  } catch (e) { console.log('FAIL browser test crashed: ' + (e && e.stack || e)); fail++; done(1); }
})();
