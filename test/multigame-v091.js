// v0.9.1: S.K.A.T.E. multi-game support.
//  - src/skate-store.js: dictionary of matches keyed by id, legacy v0.8/v0.9 single-save migration, ordering, 30-match cap.
//  - headless Chrome 390x844: migration of a v0.9.0 saved match; 3 simultaneous matches (Alex / Hard / 2 phones, Sam / Medium /
//    1 phone, Jordan / Easy / 2 phones finished) listed in GAMES with pips, pills and status; switching between them keeps
//    letters / turns / difficulty / roles independent; a link from Friend B while Friend A's match is open keeps both; a later
//    turn for Friend A updates it in place; an older turn link for Friend A still asks; removing a match drops only that match;
//    no text inputs on the GAMES list (Shake to Undo).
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

// ======================= store unit checks =======================
{
  check('version bumped to 0.9.1 or later', SG.VERSION >= '0.9.1', SG.VERSION);
  const html = rd('index.html');
  check('index.html loads src/skate-store.js before skate-mode-ui.js', html.indexOf('src/skate-store.js') > 0 && html.indexOf('src/skate-store.js') < html.indexOf('skate-mode-ui.js?'));
  check('README documents v0.9.1', /## v0\.9\.1/.test(rd('README.md')));

  const mem = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, m }; };
  // legacy v0.9.0 save: a started link match
  let a = M.start(M.setNames(M.setDifficulty(M.create(['Dillon', 'Alex']), 'hard'), 'Dillon', 'Alex'));
  a.mode = 'link'; a.linkId = 'aaa111'; a.linkT = 1; a = play(a, ['Kickflip', 'Heelflip', 'Ollie']);
  const ls = mem();
  ls.setItem(MS.LEGACY_KEY, JSON.stringify({ state: a, resume: null, lobbyPlay: 'link', notice: null, incoming: false }));
  let r = MS.load(ls, 1000);
  check('store: legacy v0.9.0 link match migrates into the store under its link id', r.migrated && r.store.activeId === 'aaa111' && MS.count(r.store) === 1 && r.store.matches.aaa111.state.players[1].name === 'Alex');
  // legacy local pass & play gets a generated 6-char id
  let loc = M.start(M.create(['P1', 'P2']));
  const ls2 = mem(); ls2.setItem(MS.LEGACY_KEY, JSON.stringify({ state: loc }));
  r = MS.load(ls2, 1000);
  const lid = r.store.activeId;
  check('store: legacy local Pass & Play match migrates with a generated 6-char id', r.migrated && /^[a-z2-9]{6}$/.test(lid) && r.store.matches[lid].state.mode === 'local', lid);
  // legacy lobby save -> draft, no match
  const ls3 = mem(); ls3.setItem(MS.LEGACY_KEY, JSON.stringify({ state: M.create(['X', 'Y']) }));
  r = MS.load(ls3, 1000);
  check('store: legacy lobby save becomes the lobby draft (no phantom match)', r.migrated && MS.count(r.store) === 0 && !!r.store.draft);
  // existing store wins over legacy
  MS.save(ls, r.store); ls.setItem(MS.LEGACY_KEY, JSON.stringify({ state: a }));
  const r2 = MS.load(ls, 2000);
  check('store: once the store exists the legacy key is not migrated again', !r2.migrated);

  // ordering + cap
  const st = MS.empty();
  for (let i = 0; i < 33; i++) {
    let s = M.start(M.create(['A' + i, 'B' + i])); s.gid = 'g' + String(i).padStart(4, '0');
    if (i < 3) { s.phase = 'over'; s.winner = 0; }
    MS.put(st, { state: s }, 1000 + i);
  }
  check('store: capped at 30 matches', MS.count(st) === 30, MS.count(st));
  check('store: finished matches are dropped first when over the cap', !st.matches.g0000 && !st.matches.g0001 && !st.matches.g0002 && !!st.matches.g0003);
  const lst = MS.list(st);
  check('store: list is newest-updated first', lst.every((x, i) => i === 0 || lst[i - 1].updatedAt >= x.updatedAt));
  MS.remove(st, 'g0003');
  let f = M.start(M.create(['F', 'G'])); f.gid = 'gfin01'; f.phase = 'over'; f.winner = 1;
  MS.put(st, { state: f }, 99999);
  const lst2 = MS.list(st);
  check('store: active matches sort above finished ones even if finished was updated later', !MS.isFinished(lst2[0]) && MS.isFinished(lst2[lst2.length - 1]));
  const before = MS.count(st);
  check('store: remove drops only that match', MS.remove(st, 'gfin01') && MS.count(st) === before - 1 && !MS.remove(st, 'nope00'));
  const id1 = MS.newId(), id2 = MS.newId();
  check('store: generated ids are 6 chars', /^[a-z2-9]{6}$/.test(id1) && /^[a-z2-9]{6}$/.test(id2));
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
  const port = 9800 + Math.floor(Math.random() * 90);
  const ch = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/chr-multigame-v091-' + port, 'about:blank'], { stdio: 'ignore' });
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
      P.sim = async v => { await ev("document.getElementById('simSel').value=" + JSON.stringify(String(v)) + "; document.getElementById('simGo').click()"); await sleep(250); };
      P.banners = () => J("[...document.querySelectorAll('#skBanners .skbanner')].map(b => ({ id: +b.dataset.id, name: b.querySelector('.skbn').textContent, sel: b.classList.contains('sel') }))");
      P.tapBanner = async name => { const bs = await P.banners(); const b = bs.find(x => x.name === name && !x.sel) || bs.find(x => x.name === name); if (!b) throw new Error('no banner ' + name + ' in ' + JSON.stringify(bs)); await P.tap('#skBanners .skbanner[data-id="' + b.id + '"]'); };
      P.ready = async () => { await P.tap('[data-act="ready"]'); await sleep(800); };
      P.turnWith = async (sims, picks) => { await P.ready(); for (const v of sims) await P.sim(v); for (const n of picks) await P.tapBanner(n); await P.tap('[data-act="submit"]'); await sleep(250); };
      P.shareUrl = () => ev('SGSkateUI.link.shareUrl()');
      P.has = sel => ev('!!document.querySelector(' + JSON.stringify(sel) + ')');
      P.inputs = () => ev("document.querySelectorAll('#skateMode input, #skateMode textarea, #skateMode [contenteditable=true]').length");
      P.open = () => ev("!document.getElementById('skateMode').hidden");
      P.games = () => J('SGSkateUI.games.list()');
      P.view = () => ev('SGSkateUI.games.view()');
      P.hdr = () => ev("(document.getElementById('skNew').hidden ? 'hidden:' : '') + document.getElementById('skNew').textContent");
      P.cards = () => J("[...document.querySelectorAll('#skGames .skgame')].map(c => ({ id: c.dataset.game, text: c.innerText.replace(/\\n+/g, ' | '), current: c.classList.contains('current'), pips: c.querySelectorAll('.skpips').length }))");
      P.names = async (a, b) => { await P.tap('[data-act="editnames"]'); await sleep(150);
        await ev("(()=>{const a=document.getElementById('skName0'), b=document.getElementById('skName1'); a.value=" + JSON.stringify(a) + "; a.dispatchEvent(new Event('input')); b.value=" + JSON.stringify(b) + "; b.dispatchEvent(new Event('input'));})()");
        await P.tap('[data-act="donenames"]'); await sleep(150); };
      P.shot = async f => { await ev("document.getElementById('skateMode').scrollTop = 0"); await sleep(300); const r = await S('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(r.result.data, 'base64')); };
      return P;
    }
    const SIM = { ollie: 0, kick: 5, heel: 6, vh: 8, laser: 12, s360: 3 };
    const byPlayers = (list, a, b) => list.find(m => m.state.players[0].name === a && m.state.players[1].name === b);

    // ---------- migration from the v0.9.0 single-match key ----------
    const mig = await phone(true);
    await mig.goto(url);
    let legacy = M.start(M.setDifficulty(M.setNames(M.create(), 'Dillon', 'Alex'), 'hard'));
    legacy.mode = 'link'; legacy.linkId = 'leg123'; legacy.linkT = 1; legacy = play(legacy, ['Kickflip', 'Heelflip', 'Ollie']);
    await mig.ev("localStorage.clear(); localStorage.setItem('skatephone.skate.v1', " + JSON.stringify(JSON.stringify({ state: legacy, resume: null, lobbyPlay: 'link', notice: null, incoming: false })) + ")");
    await mig.goto(url);
    await mig.tap('#skateBtn'); await sleep(400);
    let s = await mig.st();
    check('migration: the v0.9.0 saved match with the friend is still open after the update', s.linkId === 'leg123' && s.phase === 'result' && s.difficulty === 'hard' && (await mig.has('#skHandoff')), JSON.stringify({ id: s.linkId, phase: s.phase }));
    let g = await mig.games();
    check('migration: it is now in the games store under its link id', g.length === 1 && g[0].id === 'leg123' && (await mig.ev("!!localStorage.getItem('skatephone.skate.games.v1')")), JSON.stringify(g.map(x => x.id)));
    check('migration: header shows GAMES (1)', /games \(1\)/i.test(await mig.hdr()), await mig.hdr());

    // ---------- three simultaneous matches on one phone ----------
    const p = mig;   // continue on the migrated phone: Dillon vs Alex (Hard, 2 phones) is match #1, waiting on the share card
    const alexId = 'leg123';
    await p.tap('#skNew'); await sleep(250);
    check('GAMES: header button opens the games list', (await p.view()) === 'games' && (await p.has('#skGames')));
    check('GAMES: + NEW GAME button at the top', await p.has('#skGames [data-act="new"]') && /\+ NEW GAME/i.test(await p.text()));
    await p.tap('#skGames [data-act="new"]'); await sleep(250);
    s = await p.st();
    check('+ NEW GAME opens a fresh lobby and keeps the existing match', s.phase === 'lobby' && (await p.games()).length === 1, JSON.stringify({ phase: s.phase }));
    check('lobby shows MY GAMES (1) while a match is saved', /my games \(1\)/i.test(await p.hdr()), await p.hdr());

    // match #2: Pass & Play (1 phone) vs Sam, Medium
    await p.tap('[data-act="play"][data-diff="local"]');
    await p.names('Dillon', 'Sam');
    await p.tap('[data-diff="medium"]');
    await p.tap('[data-act="start"]'); await sleep(200);
    s = await p.st();
    const samId = s.gid;
    check('Pass & Play match gets a stable 6-char id', s.mode === 'local' && /^[a-z2-9]{6}$/.test(samId), samId);
    await p.turnWith([SIM.kick, SIM.heel], ['KICKFLIP', 'HEELFLIP']);
    await p.tap('[data-act="next"]'); await sleep(200);
    await p.turnWith([SIM.ollie, SIM.kick], ['OLLIE', 'KICKFLIP']);   // Sam misses -> letter S
    s = await p.st();
    check('Sam missed -> Sam has S', s.players[1].letters === 1 && s.result.type === 'letter', JSON.stringify(s.result));
    await p.tap('[data-act="next"]'); await sleep(200);

    // match #3: Send Link vs Jordan, Easy -> play to the end (Jordan spells SKATE)
    await p.tap('#skNew'); await sleep(250);
    await p.tap('#skGames [data-act="new"]'); await sleep(250);
    await p.tap('[data-act="play"][data-diff="link"]');
    await p.tap('[data-diff="easy"]');
    await p.names('Dillon', 'Jordan');
    await p.tap('[data-act="start"]'); await sleep(200);
    const jordanId = (await p.st()).linkId;
    for (let i = 0; i < 5; i++) {
      await p.turnWith([SIM.kick], ['KICKFLIP']);           // Dillon sets
      if ((await p.has('[data-act="next"]'))) await p.tap('[data-act="next"]');
      await p.turnWith([SIM.heel], ['HEELFLIP']);            // Jordan misses
      if ((await p.phase()) !== 'over') await p.tap('[data-act="next"]');
    }
    s = await p.st();
    check('Jordan match finished: Dillon won', s.phase === 'over' && s.winner === 0 && s.players[1].letters === 5, JSON.stringify({ phase: s.phase, w: s.winner }));
    g = await p.games();
    check('three matches saved side by side', g.length === 3 && !!byPlayers(g, 'Dillon', 'Alex') && !!byPlayers(g, 'Dillon', 'Sam') && !!byPlayers(g, 'Dillon', 'Jordan'), JSON.stringify(g.map(x => x.id + ':' + x.state.players[1].name)));

    // ---------- GAMES list ----------
    await p.tap('#skNew'); await sleep(300);
    let cards = await p.cards();
    const txt = (opp) => (cards.find(c => new RegExp(opp, 'i').test(c.text)) || {}).text || '';
    check('GAMES list shows 3 cards', cards.length === 3, JSON.stringify(cards));
    check('GAMES cards show S·K·A·T·E pips for both players', cards.every(c => c.pips === 2));
    check('GAMES: Alex card HARD · 3 + 2 PHONES + READY TO SHARE', /HARD · 3/.test(txt('Alex')) && /2 PHONES/.test(txt('Alex')) && /READY TO SHARE/.test(txt('Alex')), txt('Alex'));
    check('GAMES: Sam card MEDIUM · 2 + 1 PHONE + turn status with Sam having S', /MEDIUM · 2/.test(txt('Sam')) && /1 PHONE/.test(txt('Sam')) && /TURN · SET/.test(txt('Sam')), txt('Sam'));
    check('GAMES: Jordan card EASY · 1 + FINISHED · DILLON WON', /EASY · 1/.test(txt('Jordan')) && /FINISHED · DILLON WON/.test(txt('Jordan')), txt('Jordan'));
    check('GAMES: finished match listed below active matches', /jordan/i.test(cards[cards.length - 1].text), JSON.stringify(cards.map(c => c.text.slice(0, 30))));
    check('GAMES: cards show the turn number', cards.every(c => /Turn \d+/.test(c.text)));
    check('GAMES: currently open match highlighted', cards.filter(c => c.current).length === 1 && /jordan/i.test(cards.find(c => c.current).text));
    check('GAMES: remove (✕) button on every card', (await p.ev("document.querySelectorAll('#skGames .skgrm[data-act=rmask]').length")) === 3);
    check('Shake to Undo: zero text inputs on the GAMES list', (await p.inputs()) === 0);
    if (process.env.SHOT_DIR) await p.shot(path.join(process.env.SHOT_DIR, 'skate-games-list.png'));

    // switch to Sam
    const samCard = cards.find(c => /sam/i.test(c.text)).id;
    await p.tap('.skgame[data-game="' + samCard + '"] .skgopen'); await sleep(250);
    s = await p.st();
    check('switch: tapping the Sam card opens the Sam match (Medium, local, Sam has S)', s.players[1].name === 'Sam' && s.difficulty === 'medium' && s.mode === 'local' && s.players[1].letters === 1 && s.phase === 'ready' && s.role === 'set' && s.turn === 0, JSON.stringify({ p: s.players, d: s.difficulty, ph: s.phase }));
    check('switch: header shows GAMES (3)', /games \(3\)/i.test(await p.hdr()), await p.hdr());
    if (process.env.SHOT_DIR) await p.shot(path.join(process.env.SHOT_DIR, 'skate-switch-match.png'));

    // switch to Alex -> share card restored
    await p.tap('#skNew'); await sleep(250);
    await p.tap('.skgame[data-game="' + alexId + '"] .skgopen'); await sleep(250);
    s = await p.st();
    check('switch: Alex match restored exactly (Hard, link, result + Share Turn card)', s.linkId === alexId && s.difficulty === 'hard' && s.phase === 'result' && s.players[1].name === 'Alex' && (await p.has('#skHandoff')), JSON.stringify({ id: s.linkId, ph: s.phase }));
    const alexLink1 = await p.shareUrl();

    // switch to Jordan -> victory screen
    await p.tap('#skNew'); await sleep(250);
    cards = await p.cards();
    check('GAMES: Alex highlighted as OPEN NOW after switching', cards.find(c => c.id === alexId).current);
    await p.tap('.skgame[data-game="' + jordanId + '"] .skgopen'); await sleep(250);
    check('switch: Jordan match shows the finished victory screen', (await p.phase()) === 'over' && /DILLON WINS/i.test(await p.text()));

    // reload keeps all three and resumes the last open one
    await p.goto(url);
    check('reload: all 3 matches survive, last open (Jordan) resumes', (await p.games()).length === 3 && (await p.st()).linkId === jordanId);

    // ---------- Friend B link while the Jordan match is open ----------
    // Friend B (Sam? no) new friend: Riley challenges Dillon on Medium
    const riley1 = LK.encodePayload({ v: 1, id: 'ril111', t: 1, d: 'm', p: ['Riley', 'Dillon'], l: [0, 0], s: 0, a: 1, r: 'match', c: [5, 6], last: { w: 0, a: 'set', k: [5, 6] } });
    await p.goto(url + '?skate=' + riley1);
    s = await p.st();
    check('incoming Friend B link opens straight into Friend B match, no prompt', !(await p.has('#skPrompt')) && s.linkId === 'ril111' && s.role === 'match' && s.turn === 1 && (await p.open()));
    g = await p.games();
    check('incoming Friend B link keeps the other 3 matches in GAMES', g.length === 4 && [alexId, samId, jordanId].every(x => g.some(m => m.id === x)), JSON.stringify(g.map(m => m.id)));

    // switch back to Alex: share card still there
    await p.tap('#skNew'); await sleep(250);
    await p.tap('.skgame[data-game="' + alexId + '"] .skgopen'); await sleep(250);
    check('switching back to Alex restores the READY TO SHARE card', (await p.st()).linkId === alexId && (await p.has('#skHandoff')));

    // Riley later... Alex replies with turn #3 (Alex matched and set new tricks)
    const alex3 = LK.encodePayload({ v: 1, id: alexId, t: 3, d: 'h', p: ['Dillon', 'Alex'], l: [0, 0], s: 1, a: 0, r: 'match', c: [7, 12, 3], last: { w: 1, a: 'match_ok', k: [7, 12, 3] } });
    // open Riley first so Alex is not the open match
    await p.tap('#skNew'); await sleep(250);
    await p.tap('.skgame[data-game="ril111"] .skgopen'); await sleep(250);
    const rileyBefore = await p.st();
    await p.goto(url + '?skate=' + alex3);
    s = await p.st();
    g = await p.games();
    check('later turn #3 for Alex updates the Alex match in place (no duplicate card)', s.linkId === alexId && s.linkT === 3 && s.role === 'match' && g.length === 4 && g.filter(m => m.id === alexId).length === 1, JSON.stringify({ id: s.linkId, t: s.linkT, ids: g.map(m => m.id) }));
    const ril = g.find(m => m.id === 'ril111').state;
    check('Riley match untouched by the Alex update', ril.linkT === rileyBefore.linkT && ril.role === rileyBefore.role && eq(ril.challengeTricks, rileyBefore.challengeTricks));

    // older turn #1 link for Alex while Riley is open
    await p.tap('#skNew'); await sleep(250);
    await p.tap('.skgame[data-game="ril111"] .skgopen'); await sleep(250);
    await p.goto(url + '?skate=' + LK.tokenFromUrl(alexLink1).token);
    let t = await p.text();
    check('older turn #1 link for Alex asks first (stale guard), even with Riley open', (await p.has('#skPrompt')) && /earlier turn \(#1\)/.test(t) && /turn #3/.test(t), t.replace(/\n/g, ' | '));
    await p.tap('[data-act="keeplink"]'); await sleep(200);
    g = await p.games();
    check('KEEP CURRENT MATCH keeps Alex at turn #3 and Riley open', g.find(m => m.id === alexId).state.linkT === 3 && (await p.st()).linkId === 'ril111' && !(await p.has('#skPrompt')));
    check('all 4 matches still saved', g.length === 4);

    // live turn guard: countdown running, incoming other link ignored
    await p.ev('SGSkateUI.timing.countMs = 4000');
    await p.tap('[data-act="ready"]'); await sleep(300);
    check('setup: countdown running', (await p.phase()) === 'countdown');
    const other = LK.encodePayload({ v: 1, id: 'oth222', t: 1, d: 'e', p: ['Kim', 'Dillon'], l: [0, 0], s: 0, a: 1, r: 'match', c: [5], last: { w: 0, a: 'set', k: [5] } });
    await p.ev("history.pushState(null, '', '#skate=' + " + JSON.stringify(other) + "); window.dispatchEvent(new HashChangeEvent('hashchange'))"); await sleep(400);
    check('live turn guard: a link arriving during the countdown does not switch games', (await p.phase()) === 'countdown' && (await p.st()).linkId === 'ril111' && !(await p.games()).some(m => m.id === 'oth222'));
    await p.tap('[data-act="cancel"]'); await sleep(200);

    // ---------- remove ----------
    await p.tap('#skNew'); await sleep(250);
    await p.tap('.skgame[data-game="' + jordanId + '"] [data-act="rmask"]'); await sleep(200);
    check('remove: ✕ shows inline REMOVE? YES / NO', /REMOVE\?/.test(await p.text()) && (await p.has('[data-act="rmyes"][data-id="' + jordanId + '"]')) && (await p.games()).length === 4);
    await p.tap('[data-act="rmno"]'); await sleep(200);
    check('remove: NO keeps the match', (await p.games()).length === 4 && !(await p.has('[data-act="rmyes"]')));
    await p.tap('.skgame[data-game="' + jordanId + '"] [data-act="rmask"]'); await sleep(200);
    await p.tap('[data-act="rmyes"][data-id="' + jordanId + '"]'); await sleep(250);
    g = await p.games();
    check('remove: YES drops only the finished Jordan match', g.length === 3 && !g.some(m => m.id === jordanId) && [alexId, samId, 'ril111'].every(x => g.some(m => m.id === x)), JSON.stringify(g.map(m => m.id)));
    check('remove: still on the GAMES list with 3 cards', (await p.view()) === 'games' && (await p.cards()).length === 3);
    check('Shake to Undo: zero text inputs on the GAMES list after removal', (await p.inputs()) === 0);
    await p.goto(url);
    check('reload after removal: Jordan stays removed, others kept', (await p.games()).length === 3 && !(await p.games()).some(m => m.id === jordanId));

    // S.K.A.T.E. pill resumes
    await p.tap('#skateBtn'); await sleep(400);
    check('S.K.A.T.E. pill resumes the last open match', (await p.open()) && (await p.view()) === 'match' && (await p.st()).started);

    check('no uncaught page errors', errors.length === 0, errors.join(' || '));
    done(fail ? 1 : 0);
  } catch (e) { console.log('FAIL browser test crashed: ' + (e && e.stack || e)); fail++; done(1); }
})();
