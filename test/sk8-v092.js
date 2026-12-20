// v0.9.2: shorter 3-letter S.K.8. game length alongside full S.K.A.T.E.
//  - state machine: S -> K -> 8, victory on the 3rd miss, toJSON/fromJSON roundtrip, reset (Play Again) keeps S.K.8.,
//    legacy JSON without `word` loads as S.K.A.T.E.
//  - link codec: S.K.8. roundtrip (set, miss with K, victory with 8), rejects letters > 3, v0.9.0/v0.9.1 links unchanged.
//  - store: mixed S.K.8. / S.K.A.T.E. matches side by side.
//  - headless Chrome 390x844: lobby toggle, 3 misses end the game on 8, incoming S.K.8. link, GAMES list with both lengths,
//    Shake-to-Undo cleanliness (no text inputs).
const fs = require('fs'), path = require('path'), http = require('http'), { spawn, execSync } = require('child_process');
const root = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok, extra) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const SG = globalThis.SG = {};
require('../src/config.js'); require('../src/classifier.js'); require('../src/guide.js');
const M = require('../src/skate-mode.js');
const LK = require('../src/skate-link.js');
const MS = require('../src/skate-store.js');

const L = name => ({ name, landing: 'clean', airMs: 650 });
function turn(s, names, pick) {
  s = M.beginCountdown(s); s = M.go(s);
  for (const n of names) s = M.addAttempt(s, L(n));
  const used = new Set();
  for (const n of pick || []) { const a = s.attempts.find(x => x.name === n && !used.has(x.id)); used.add(a.id); s = M.select(s, a.id); }
  return s;
}
const play = (s, names) => M.submit(turn(s, names, names));
const clone = o => JSON.parse(JSON.stringify(o));
// Dillon sets Kickflip, the other player misses with Heelflip (letter), Dillon is setter again
function missRound(s) { if (s.phase === 'result') s = M.nextTurn(s); s = play(s, ['Kickflip']); s = M.nextTurn(s); s = play(s, ['Heelflip']); return s; }

// ======================= version =======================
{
  check('version bumped to 0.9.2 or later', SG.VERSION >= '0.9.2', SG.VERSION);
  const html = rd('index.html');
  check('index.html shows v0.9.2 or later and no stale v0.9.1', (() => { const m = /<title>[^<]*v(\d+)\.(\d+)\.(\d+)<\/title>/.exec(html); return !!m && (+m[1] > 0 || +m[2] > 9 || (+m[2] === 9 && +m[3] >= 2)) && !/v=0\.9\.1/.test(html) && !/>v0\.9\.1</.test(html); })());
  check('README documents v0.9.2', /## v0\.9\.2/.test(rd('README.md')));
}

// ======================= state machine =======================
{
  check('WORDS: skate = S K A T E (5), sk8 = S K 8 (3)', eq(M.WORDS.skate.letters, ['S', 'K', 'A', 'T', 'E']) && eq(M.WORDS.sk8.letters, ['S', 'K', '8']) && M.WORDS.sk8.max === 3 && M.WORDS.skate.max === 5);
  const d = M.create(['Dillon', 'Alex']);
  check('create() defaults to the full S.K.A.T.E. word', M.wordOf(d) === 'skate' && M.maxLetters(d) === 5 && M.wordLabel(d) === 'S.K.A.T.E.' && eq(M.wordLetters(d), ['S', 'K', 'A', 'T', 'E']));
  let s = M.setWord(d, 'sk8');
  check('setWord(sk8) in the lobby selects S.K.8.', M.wordOf(s) === 'sk8' && M.maxLetters(s) === 3 && M.wordLabel(s) === 'S.K.8.' && M.wordOf(d) === 'skate');
  check('setWord ignores unknown words', M.wordOf(M.setWord(s, 'nope')) === 'sk8');
  check('setWord back to skate', M.wordOf(M.setWord(s, 'skate')) === 'skate');

  s = M.start(M.setDifficulty(s, 'easy'));
  check('setWord is lobby-only (ignored after start)', M.wordOf(M.setWord(s, 'skate')) === 'sk8');
  s = missRound(s);
  check('S.K.8. miss #1 -> S', s.players[1].letters === 1 && s.result.letter === 'S' && M.lettersOf(s, 1) === 'S' && s.phase === 'result', JSON.stringify({ l: s.players[1].letters, r: s.result && s.result.letter }));
  s = missRound(s);
  check('S.K.8. miss #2 -> K, game continues', s.players[1].letters === 2 && s.result.letter === 'K' && M.lettersOf(s, 1) === 'SK' && s.phase === 'result' && s.winner == null);
  const mid = clone(s);
  const rt = M.fromJSON(M.toJSON(s));
  check('S.K.8. toJSON/fromJSON roundtrip keeps word + letters', rt.word === 'sk8' && rt.players[1].letters === 2 && M.lettersOf(rt, 1) === 'SK');
  s = missRound(s);
  check('S.K.8. miss #3 -> 8 and match over (Dillon wins)', s.players[1].letters === 3 && s.result.letter === '8' && s.phase === 'over' && s.winner === 0 && M.lettersOf(s, 1) === 'SK8' && M.hasLost(s, 1) && !M.hasLost(s, 0),
    JSON.stringify({ l: s.players[1].letters, r: s.result && s.result.letter, phase: s.phase, w: s.winner }));
  const over = M.fromJSON(M.toJSON(s));
  check('finished S.K.8. match roundtrips', over.word === 'sk8' && over.phase === 'over' && over.players[1].letters === 3);
  const again = M.reset(s);
  check('Play Again (reset) keeps S.K.8. + names + difficulty', again.word === 'sk8' && again.phase === 'lobby' && again.players[0].name === 'Dillon' && again.players[1].name === 'Alex' && again.difficulty === 'easy');
  check('reset of a S.K.A.T.E. match stays S.K.A.T.E.', M.wordOf(M.reset(M.start(M.create()))) === 'skate');
  check('letterFor: 3rd letter is 8 in S.K.8., A in S.K.A.T.E.', M.letterFor(mid, 3) === '8' && M.letterFor(d, 3) === 'A' && M.letterFor(mid, 1) === 'S');

  // timeout / take a letter also award S.K.8. letters
  let t = M.start(M.setWord(M.create(['A', 'B']), 'sk8'));
  t = play(t, ['Kickflip']); t = M.nextTurn(t); t = M.beginCountdown(t); t = M.go(t); t = M.timeUp(t);
  check('S.K.8. timeout while matching -> S', t.result && t.result.type === 'letter' && t.result.letter === 'S', JSON.stringify(t.result));

  // legacy JSON without word
  const legacy = clone(M.start(M.create(['Dillon', 'Alex']))); delete legacy.word;
  legacy.players[1].letters = 4;
  const lg = M.fromJSON(JSON.stringify(legacy));
  check('legacy JSON without word defaults to skate (5 letters, 4 kept)', lg.word === 'skate' && M.maxLetters(lg) === 5 && lg.players[1].letters === 4 && M.lettersOf(lg, 1) === 'SKAT');
  const legacy5 = clone(legacy); legacy5.players[1].letters = 5;
  check('legacy S.K.A.T.E. letters of 5 survive', M.fromJSON(legacy5).players[1].letters === 5);
  const weird = clone(legacy); weird.word = 'banana';
  check('unknown word in JSON falls back to skate', M.fromJSON(weird).word === 'skate');

  // full S.K.A.T.E. still needs 5
  let f = M.start(M.create(['Dillon', 'Alex']));
  for (let i = 0; i < 4; i++) f = missRound(f);
  check('S.K.A.T.E. after 4 misses: A..T? -> SKAT, still playing', f.players[1].letters === 4 && f.phase === 'result' && M.lettersOf(f, 1) === 'SKAT');
  f = missRound(f);
  check('S.K.A.T.E. 5th miss -> E, over', f.players[1].letters === 5 && f.result.letter === 'E' && f.phase === 'over' && f.winner === 0);
}

// ======================= link codec =======================
{
  const mk = (word, misses) => { let s = M.start(M.setDifficulty(M.setWord(M.setNames(M.create(), 'Dillon', 'Alex'), word), 'easy')); s.mode = 'link'; s.linkId = 'sk8abc';
    for (let i = 0; i < misses; i++) { s = missRound(s); if (s.phase === 'result') s = M.nextTurn(s); }
    return s; };
  // set link
  let s = mk('sk8', 0); s = play(s, ['Kickflip', 'Heelflip', 'Ollie']);
  let tok = LK.encode(s, { id: 'sk8abc', t: 1 }, { who: 0, action: 'set', tricks: ['Kickflip', 'Heelflip', 'Ollie'] });
  let pay = JSON.parse(LK.b64urlDecode(tok));
  check('link: S.K.8. payload carries m="sk8"', pay.m === 'sk8', JSON.stringify(pay));
  let d = LK.decode(tok);
  check('link: S.K.8. set link decodes with word sk8', d.ok && d.link.word === 'sk8' && d.link.role === 'match' && d.link.challenge.length === 1, JSON.stringify(d));
  let st = LK.stateFromLink(d.link, M);
  check('link: stateFromLink keeps S.K.8.', st.word === 'sk8' && M.maxLetters(st) === 3 && st.mode === 'link');

  // miss with K (Alex has S K)
  s = mk('sk8', 2); s = play(s, ['Kickflip', 'Heelflip', 'Ollie']);
  tok = LK.encode(s, { id: 'sk8abc', t: 5 }, { who: 0, action: 'set', tricks: ['Kickflip', 'Heelflip', 'Ollie'] });
  d = LK.decode(tok);
  check('link: S.K.8. link with 2 letters (K) decodes', d.ok && d.link.word === 'sk8' && d.link.letters[1] === 2, JSON.stringify(d.link || d));

  // victory with 8
  s = mk('sk8', 3);
  check('setup: S.K.8. victory state', s.phase === 'over' && s.winner === 0 && s.players[1].letters === 3);
  s.log = s.log || [];
  tok = LK.encode(s, { id: 'sk8abc', t: 6 }, { who: 1, action: 'win', tricks: ['Kickflip'], letter: '8' });
  d = LK.decode(tok);
  check('link: S.K.8. victory link (loser has 3 = 8) decodes, log letters keep 8', d.ok && d.link.role === 'over' && d.link.winner === 0 && d.link.letters[1] === 3 && d.link.last.letter === '8' && d.link.log.some(x => x.letter === '8'), JSON.stringify(d.link || d));
  st = LK.stateFromLink(d.link, M);
  check('link: victory state keeps S.K.8. and winner', st.word === 'sk8' && st.phase === 'over' && st.winner === 0);

  // out of range
  pay = JSON.parse(LK.b64urlDecode(tok));
  const bad4 = Object.assign({}, pay, { l: [0, 4], r: 'set', w: undefined }); delete bad4.w;
  check('link: S.K.8. link with 4 letters is rejected', !LK.validate(bad4).ok, JSON.stringify(LK.validate(bad4)));
  const bad5 = Object.assign({}, pay, { l: [5, 0] });
  check('link: S.K.8. link with 5 letters is rejected', !LK.validate(bad5).ok);
  check('link: unknown game length code rejected', !LK.validate(Object.assign({}, pay, { m: 'sk9' })).ok);

  // backward compatibility: full S.K.A.T.E. links have no m field
  let k = mk('skate', 0); k = play(k, ['Kickflip', 'Heelflip', 'Ollie']);
  const ktok = LK.encode(k, { id: 'oldabc', t: 1 }, { who: 0, action: 'set', tricks: ['Kickflip', 'Heelflip', 'Ollie'] });
  const kpay = JSON.parse(LK.b64urlDecode(ktok));
  check('link: S.K.A.T.E. payload omits the game length field (identical to v0.9.0/v0.9.1 links)', !('m' in kpay));
  const kd = LK.decode(ktok);
  check('link: v0.9.x-style link without m decodes as skate', kd.ok && kd.link.word === 'skate' && LK.stateFromLink(kd.link, M).word === 'skate');
  let k5 = mk('skate', 4); k5 = play(k5, ['Kickflip', 'Heelflip', 'Ollie']);
  const k5d = LK.decode(LK.encode(k5, { id: 'oldabc', t: 9 }, null));
  check('link: S.K.A.T.E. link with 4 letters still valid', k5d.ok && k5d.link.letters[1] === 4, JSON.stringify(k5d));
  let kfull = mk('skate', 5);
  const kfd = LK.decode(LK.encode(kfull, { id: 'oldabc', t: 10 }, { who: 1, action: 'win', letter: 'E' }));
  check('link: S.K.A.T.E. victory (5 letters, E) still valid', kfd.ok && kfd.link.role === 'over' && kfd.link.letters[1] === 5, JSON.stringify(kfd));
}

// ======================= store =======================
{
  const mem = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
  const st = MS.empty();
  let a = M.start(M.setWord(M.setNames(M.create(), 'Dillon', 'Alex'), 'sk8')); a.gid = 'sk8aaa';
  let b = M.start(M.setNames(M.create(), 'Dillon', 'Sam')); b.gid = 'sktbbb';
  MS.put(st, { state: a }, 1000); MS.put(st, { state: b }, 2000);
  const ls = mem(); MS.save(ls, st);
  const back = MS.load(ls, 3000).store;
  const la = M.fromJSON(back.matches.sk8aaa.state), lb = M.fromJSON(back.matches.sktbbb.state);
  check('store: S.K.8. and S.K.A.T.E. matches stored side by side keep their own game length', MS.count(back) === 2 && la.word === 'sk8' && lb.word === 'skate');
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
const OUT = process.env.SK8_SHOTS || '';

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const port = 9700 + Math.floor(Math.random() * 90);
  const ch = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/chr-sk8-v092-' + port, 'about:blank'], { stdio: 'ignore' });
  const done = code => { try { ch.kill(); } catch (e) {} server.close(); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(code); };
  try {
    let ver; for (let i = 0; i < 60; i++) { try { ver = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {} await sleep(150); }
    const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const pend = {}; const errors = [];
    ws.onmessage = e => { const d = JSON.parse(e.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } if (d.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300)); };
    const send = (mth, p = {}, sessionId) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: mth, params: p, sessionId })); });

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
      P.goto = async u => { await S('Page.navigate', { url: u }); await sleep(2500); await ev('SGSkateUI.timing.countMs = 200'); };
      P.center = sel => J('(()=>{const b=document.querySelector(' + JSON.stringify(sel) + '); if(!b) return null; b.scrollIntoView({block:"center"}); const r=b.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}})()');
      P.tap = async sel => { const c = await P.center(sel); if (!c) throw new Error('no element ' + sel);
        await S('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] }); await sleep(60);
        await S('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(220); };
      P.phase = () => ev('SGSkateUI.phase()');
      P.st = () => J('SGSkateUI.state()');
      P.text = () => ev("document.getElementById('skBody').innerText");
      P.board = () => ev("document.getElementById('skBoard').innerText");
      P.title = () => ev("document.querySelector('#skateMode .skhead .labtitle').textContent");
      P.boardPips = () => J("[...document.querySelectorAll('#skBoard .skpips')].map(p => [...p.querySelectorAll('b')].map(b => b.textContent).join('·'))");
      P.sim = async v => { await ev("document.getElementById('simSel').value=" + JSON.stringify(String(v)) + "; document.getElementById('simGo').click()"); await sleep(250); };
      P.banners = () => J("[...document.querySelectorAll('#skBanners .skbanner')].map(b => ({ id: +b.dataset.id, name: b.querySelector('.skbn').textContent, sel: b.classList.contains('sel') }))");
      P.tapBanner = async name => { const bs = await P.banners(); const b = bs.find(x => x.name === name && !x.sel) || bs.find(x => x.name === name); if (!b) throw new Error('no banner ' + name + ' in ' + JSON.stringify(bs)); await P.tap('#skBanners .skbanner[data-id="' + b.id + '"]'); };
      P.ready = async () => { await P.tap('[data-act="ready"]'); await sleep(800); };
      P.turnWith = async (sims, picks) => { await P.ready(); for (const v of sims) await P.sim(v); for (const n of picks) await P.tapBanner(n); await P.tap('[data-act="submit"]'); await sleep(250); };
      P.shareText = () => ev('SGSkateUI.link.shareText()');
      P.has = sel => ev('!!document.querySelector(' + JSON.stringify(sel) + ')');
      P.inputs = () => ev("document.querySelectorAll('#skateMode input, #skateMode textarea, #skateMode [contenteditable=true]').length");
      P.games = () => J('SGSkateUI.games.list()');
      P.view = () => ev('SGSkateUI.games.view()');
      P.cards = () => J("[...document.querySelectorAll('#skGames .skgame')].map(c => ({ id: c.dataset.game, text: c.innerText.replace(/\\n+/g, ' | '), pips: [...c.querySelectorAll('.skpips')].map(p => [...p.querySelectorAll('b')].map(b => b.textContent).join('·')), sk8tag: !!c.querySelector('.sk8tag') }))");
      P.names = async (a, b) => { await P.tap('[data-act="editnames"]'); await sleep(150);
        await ev("(()=>{const a=document.getElementById('skName0'), b=document.getElementById('skName1'); a.value=" + JSON.stringify(a) + "; a.dispatchEvent(new Event('input')); b.value=" + JSON.stringify(b) + "; b.dispatchEvent(new Event('input'));})()");
        await P.tap('[data-act="donenames"]'); await sleep(150); };
      P.shot = async f => { await ev("document.getElementById('skateMode').scrollTop = 0; document.getElementById('skBody').scrollTop = 0"); await sleep(300); const r = await S('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(r.result.data, 'base64')); };
      return P;
    }
    const SIM = { ollie: 0, kick: 5, heel: 6, vh: 8, laser: 12, s360: 3 };

    // ---------- lobby toggle ----------
    const p = await phone(true);
    await p.goto(url);
    await p.ev("localStorage.clear()");
    await p.goto(url);
    await p.tap('#skateBtn'); await sleep(400);
    check('UI: lobby shows the GAME LENGTH selector with S.K.A.T.E. (5 letters) and S.K.8. (3 letters)', (await p.has('#skLen [data-act="word"][data-diff="skate"]')) && (await p.has('#skLen [data-act="word"][data-diff="sk8"]')) && /game length/i.test(await p.text()) && /5 letters/i.test(await p.text()) && /3 letters/i.test(await p.text()));
    check('UI: S.K.A.T.E. is selected by default', (await p.ev("document.querySelector('#skLen [data-diff=\"skate\"]').classList.contains('on')")) && (await p.st()).word === 'skate');
    check('UI: default lobby pips are S·K·A·T·E', eq(await p.boardPips(), ['S·K·A·T·E', 'S·K·A·T·E']), JSON.stringify(await p.boardPips()));
    check('UI: default lobby copy says Spell S.K.A.T.E.', /Spell S\.K\.A\.T\.E\. and you lose/.test(await p.text()));
    check('UI: lobby has no text inputs before editing names (Shake to Undo)', (await p.inputs()) === 0);
    await p.tap('#skLen [data-diff="sk8"]'); await sleep(200);
    check('UI: tapping S.K.8. selects the 3-letter game', (await p.st()).word === 'sk8' && (await p.ev("document.querySelector('#skLen [data-diff=\"sk8\"]').classList.contains('on')")));
    check('UI: S.K.8. lobby shows S·K·8 pips on both cards', eq(await p.boardPips(), ['S·K·8', 'S·K·8']), JSON.stringify(await p.boardPips()));
    check('UI: S.K.8. lobby copy says Spell S.K.8. and you lose', /Spell S\.K\.8\. and you lose/.test(await p.text()), (await p.text()).replace(/\n/g, ' | '));
    check('UI: S.K.8. lobby header reads S.K.8.', (await p.title()) === 'S.K.8.', await p.title());
    check('UI: no text inputs after toggling (Shake to Undo)', (await p.inputs()) === 0);
    await p.tap('#skLen [data-diff="skate"]'); await sleep(150);
    check('UI: toggling back to S.K.A.T.E. restores S·K·A·T·E pips', (await p.st()).word === 'skate' && eq(await p.boardPips(), ['S·K·A·T·E', 'S·K·A·T·E']));
    await p.tap('#skLen [data-diff="sk8"]'); await sleep(150);
    if (OUT) await p.shot(path.join(OUT, 'sk8-lobby.png'));

    // ---------- S.K.8. Pass & Play to the end ----------
    await p.tap('[data-act="play"][data-diff="local"]');
    await p.names('Dillon', 'Alex');
    await p.tap('[data-act="start"]'); await sleep(250);
    let s = await p.st();
    check('UI: started match is S.K.8.', s.word === 'sk8' && s.phase === 'ready');
    check('UI: active S.K.8. match header reads S.K.8. and board shows S·K·8', (await p.title()) === 'S.K.8.' && eq(await p.boardPips(), ['S·K·8', 'S·K·8']), JSON.stringify({ t: await p.title(), p: await p.boardPips() }));
    for (let i = 1; i <= 3; i++) {
      await p.turnWith([SIM.kick], ['KICKFLIP']);                 // Dillon sets
      await p.tap('[data-act="next"]'); await sleep(200);
      await p.turnWith([SIM.heel], ['HEELFLIP']);                  // Alex misses
      s = await p.st();
      const want = ['S', 'K', '8'][i - 1];
      check('UI: S.K.8. miss #' + i + ' -> ' + want + (i === 3 ? ' and game over' : ''), s.players[1].letters === i && s.result.letter === want && (i === 3 ? s.phase === 'over' && s.winner === 0 : s.phase === 'result'),
        JSON.stringify({ l: s.players[1].letters, r: s.result && s.result.letter, phase: s.phase }));
      if (i < 3) { await p.tap('[data-act="next"]'); await sleep(200); }
    }
    const vt = await p.text();
    check('UI: S.K.8. victory screen: "Alex got 8 — Dillon wins S.K.8.!"', /DILLON WINS/.test(vt) && /Alex got 8 — Dillon wins S\.K\.8\.!/.test(vt), vt.replace(/\n/g, ' | '));
    check('UI: victory board shows S·K·8', eq(await p.boardPips(), ['S·K·8', 'S·K·8']));
    await p.tap('[data-act="new"]'); await sleep(250);
    s = await p.st();
    check('UI: PLAY AGAIN keeps S.K.8. selected in the lobby', s.phase === 'lobby' && s.word === 'sk8' && (await p.ev("document.querySelector('#skLen [data-diff=\"sk8\"]').classList.contains('on')")));

    // ---------- full S.K.A.T.E. match alongside (Send Link vs Sam) ----------
    await p.tap('#skLen [data-diff="skate"]'); await sleep(150);
    await p.tap('[data-act="play"][data-diff="link"]');
    await p.tap('[data-diff="easy"]');
    await p.names('Dillon', 'Sam');
    await p.tap('[data-act="start"]'); await sleep(250);
    s = await p.st();
    check('UI: a full S.K.A.T.E. match still starts with S·K·A·T·E pips and S.K.A.T.E. header', s.word === 'skate' && (await p.title()) === 'S.K.A.T.E.' && eq(await p.boardPips(), ['S·K·A·T·E', 'S·K·A·T·E']));
    await p.turnWith([SIM.kick], ['KICKFLIP']);
    check('UI: S.K.A.T.E. share text still starts with S.K.A.T.E. (Easy)', /^S\.K\.A\.T\.E\. \(Easy\) — Dillon set Kickflip/.test(await p.shareText()), await p.shareText());
    const samId = s.linkId;

    // ---------- incoming S.K.8. link from a friend ----------
    let f = M.start(M.setDifficulty(M.setWord(M.setNames(M.create(), 'Jordan', 'Dillon'), 'sk8'), 'medium'));
    f.mode = 'link'; f.linkId = 'jrd888'; f.linkT = 3;
    f = play(f, ['Kickflip', 'Ollie']); f = M.nextTurn(f); f = play(f, ['Heelflip', 'Ollie']);   // Dillon missed -> S
    f = M.nextTurn(f); f = play(f, ['Kickflip', 'Heelflip']);                                   // Jordan sets again
    f.players[1].letters = 2;                                                                   // Dillon already has S K
    const ftok = LK.encode(f, { id: 'jrd888', t: 3 }, { who: 0, action: 'set', tricks: ['Kickflip', 'Heelflip'] });
    const q = await phone(true);
    await q.goto(url + '?skate=' + ftok);
    s = await q.st();
    check('UI: incoming S.K.8. link opens straight into the S.K.8. match', (await q.phase()) !== 'lobby' && s.word === 'sk8' && s.linkId === 'jrd888' && s.role === 'match', JSON.stringify({ phase: s.phase, word: s.word, id: s.linkId }));
    check('UI: incoming S.K.8. link shows S·K·8 pips and the S.K.8. header', eq(await q.boardPips(), ['S·K·8', 'S·K·8']) && (await q.title()) === 'S.K.8.', JSON.stringify({ p: await q.boardPips(), t: await q.title() }));
    check('UI: incoming S.K.8. link shows GET READY and target tricks', (await q.has('[data-act="ready"]')) && /KICKFLIP/.test(await q.text()));
    check('UI: address bar cleaned after opening the link', !/skate=/.test(await q.ev('location.href')));

    // ---------- GAMES list with both lengths ----------
    let g = await p.games();
    check('UI: phone has the finished S.K.8. match and the S.K.A.T.E. match saved', g.length === 2 && g.some(x => x.state.word === 'sk8') && g.some(x => x.state.word === 'skate'), JSON.stringify(g.map(x => x.id + ':' + x.state.word)));
    await p.tap('#skNew'); await sleep(300);
    check('UI: GAMES list open', (await p.view()) === 'games');
    let cards = await p.cards();
    const c8 = cards.find(c => /Alex/i.test(c.text)) || {}, c5 = cards.find(c => /Sam/i.test(c.text)) || {};
    check('UI: GAMES list shows the S.K.8. card with S·K·8 pips and the S.K.8. pill', eq(c8.pips, ['S·K·8', 'S·K·8']) && c8.sk8tag && /S\.K\.8\./.test(c8.text), JSON.stringify(c8));
    check('UI: GAMES list shows the full S.K.A.T.E. card with S·K·A·T·E pips and no S.K.8. pill', eq(c5.pips, ['S·K·A·T·E', 'S·K·A·T·E']) && !c5.sk8tag, JSON.stringify(c5));
    check('UI: GAMES list has no text inputs (Shake to Undo)', (await p.inputs()) === 0);
    if (OUT) await p.shot(path.join(OUT, 'sk8-games-and-match.png'));

    // reopen the S.K.8. match from the list: header follows
    await p.tap('#skGames .skgame[data-game="' + c8.id + '"] .skgopen'); await sleep(300);
    check('UI: opening the S.K.8. match from GAMES shows the S.K.8. header and victory', (await p.title()) === 'S.K.8.' && (await p.phase()) === 'over', await p.title());

    // S.K.8. share text via an incoming S.K.8. send-link match on phone q: Dillon matches? just check share text label after setting
    const q2 = await phone(true);
    await q2.goto(url);
    await q2.ev('localStorage.clear()'); await q2.goto(url);
    await q2.tap('#skateBtn'); await sleep(400);
    await q2.tap('[data-act="play"][data-diff="link"]');
    await q2.tap('#skLen [data-diff="sk8"]'); await sleep(150);
    await q2.tap('[data-diff="hard"]');
    await q2.names('Dillon', 'Alex');
    await q2.tap('[data-act="start"]'); await sleep(250);
    await q2.turnWith([SIM.kick, SIM.heel, SIM.ollie], ['KICKFLIP', 'HEELFLIP', 'OLLIE']);
    const stext = await q2.shareText();
    check('UI: S.K.8. share message says "S.K.8. (Hard) — Dillon set ..."', /^S\.K\.8\. \(Hard\) — Dillon set /.test(stext), stext);
    const surl = await q2.ev('SGSkateUI.link.shareUrl()');
    const sd = LK.decode(LK.tokenFromUrl(surl).token);
    check('UI: S.K.8. share link encodes the S.K.8. game length', sd.ok && sd.link.word === 'sk8');
    // receiver gets the letter 8? play through: opponent misses 3 times via links would be long; simulate final result text
    await q2.ev("(()=>{const s=SGSkateUI.state(); s.phase='over'; s.winner=0; s.players[1].letters=3; s.result={type:'letter',by:1,letter:'8',next:0,tricks:['Kickflip']}; SGSkateUI.setState(s);})()");
    await sleep(200);
    const vtext = await q2.shareText();
    check('UI: S.K.8. victory share text reflects S.K.8.', /^S\.K\.8\. \(Hard\) — GAME OVER — Dillon won!/.test(vtext) && /wins S\.K\.8\./.test(await q2.text()), vtext + ' || ' + (await q2.text()).replace(/\n/g, ' | '));

    check('UI: no uncaught page errors', errors.length === 0, errors.join(' ; '));
    done(fail ? 1 : 0);
  } catch (e) { console.log('ERROR', e && e.stack || e); fail++; done(1); }
})();
