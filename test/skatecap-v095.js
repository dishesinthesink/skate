// v0.9.5: S.K.A.T.E. / S.K.8. multiplayer rotation cap - 3x flips / 1080 deg spins. Free Skate and the Lab stay uncapped.
//  - config constants, name clamping (spins, flips, combos), classifier results
//  - state machine: setter + defender, capped flag, matching, saved-match hydration
//  - 2-phone turn links: encode / decode cap
//  - headless Chrome 390x844: lobby pill, S.K.A.T.E. capped banner pill + setter/defender flow, S.K.8., Free Skate uncapped
const fs = require('fs'), path = require('path'), http = require('http'), { spawn, execSync } = require('child_process');
const root = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok, extra) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); };

const SG = globalThis.SG = {};
require('../src/config.js'); require('../src/classifier.js');
const M = require('../src/skate-mode.js');
const LK = require('../src/skate-link.js');
const cfg = SG.DEFAULT_CONFIG;
const cl = (f, s, p) => SG.classify({ yawDeg: s * 180 * cfg.yawBacksideSign, flipDeg: f * 360 * cfg.flipSign, pitchDeg: (p || 0) * 360, tiltDeg: 0, airMs: 700 }, cfg);
const capN = n => SG.capTrick(n, cfg);
const rec = r => ({ name: r.name, landing: r.landing, airMs: 700, attempt: r.attempt, flipN: r.flipN, shoveN: r.shoveN, pitchN: r.pitchN });

console.log('== config ==');
check('SG.SKATE_CAP.maxFlips = 3', SG.SKATE_CAP && SG.SKATE_CAP.maxFlips === 3, JSON.stringify(SG.SKATE_CAP));
check('SG.SKATE_CAP.maxShoves = 6 (6 x 180 = 1080)', SG.SKATE_CAP && SG.SKATE_CAP.maxShoves === 6 && SG.SKATE_CAP.maxShoves * 180 === 1080);
check('SG.SKATE_CAP.maxPitch = 1', SG.SKATE_CAP && SG.SKATE_CAP.maxPitch === 1);
check('SG.capTrick / SG.capTrickName exist', typeof SG.capTrick === 'function' && typeof SG.capTrickName === 'function');

console.log('== flat spins ==');
const spinCases = [['1260 Pop Shove-It', '1080 Pop Shove-It'], ['1440 Pop Shove-It', '1080 Pop Shove-It'], ['Frontside 1260 Pop Shove-It', 'Frontside 1080 Pop Shove-It'],
  ['Frontside 1440 Pop Shove-It', 'Frontside 1080 Pop Shove-It'], ['1260 Shove-It', '1080 Pop Shove-It'], ['1080 Pop Shove-It', '1080 Pop Shove-It'],
  ['Frontside 1080 Pop Shove-It', 'Frontside 1080 Pop Shove-It'], ['720 Pop Shove-It', '720 Pop Shove-It'], ['900 Pop Shove-It', '900 Pop Shove-It'], ['Pop Shove-It', 'Pop Shove-It']];
for (const [a, b] of spinCases) { const r = capN(a); check(a + ' -> ' + b, r.name === b && r.capped === (a !== b && !(a === '1260 Shove-It' && false)), r.name + ' capped=' + r.capped); }
check('1260 Shove-It (legacy label) is flagged capped', capN('1260 Shove-It').capped === true);

console.log('== flips ==');
const flipCases = [['4x Kickflip', 'Triple Kickflip'], ['Quad Kickflip', 'Triple Kickflip'], ['5x Heelflip', 'Triple Heelflip'], ['4x Heelflip', 'Triple Heelflip'],
  ['Quad Heelflip', 'Triple Heelflip'], ['6x Kickflip', 'Triple Kickflip'], ['Triple Kickflip', 'Triple Kickflip'], ['Triple Heelflip', 'Triple Heelflip'],
  ['Double Kickflip', 'Double Kickflip'], ['Kickflip', 'Kickflip']];
for (const [a, b] of flipCases) { const r = capN(a); check(a + ' -> ' + b, r.name === b && r.capped === (a !== b), r.name + ' capped=' + r.capped); }

console.log('== combos / named tricks ==');
const comboCases = [['1260 Kickflip', '1080 Kickflip'], ['1440 4x Kickflip', '1080 Triple Kickflip'], ['1440 Quad Kickflip', '1080 Triple Kickflip'],
  ['900 5x Heelflip', '900 Triple Heelflip'], ['1260 Double Kickflip', '1080 Double Kickflip'], ['1080 Kickflip', '1080 Kickflip'], ['540 Kickflip', '540 Kickflip'],
  ['720 Heelflip', '720 Heelflip'], ['360 Flip', '360 Flip'], ['Laser Flip', 'Laser Flip'], ['Varial Kickflip', 'Varial Kickflip'], ['Impossible', 'Impossible'], ['Ollie', 'Ollie']];
for (const [a, b] of comboCases) { const r = capN(a); check(a + ' -> ' + b, r.name === b && r.capped === (a !== b), r.name + ' capped=' + r.capped); }

console.log('== classifier results (counts) ==');
const clsCases = [[0, 7, '1260 Pop Shove-It', '1080 Pop Shove-It'], [0, -8, 'Frontside 1440 Pop Shove-It', 'Frontside 1080 Pop Shove-It'], [4, 0, '4x Kickflip', 'Triple Kickflip'],
  [-5, 0, '5x Heelflip', 'Triple Heelflip'], [1, 7, '1260 Kickflip', '1080 Kickflip'], [4, 8, '1440 4x Kickflip', '1080 Triple Kickflip'],
  [-4, -9, null, null], [0, 6, '1080 Pop Shove-It', '1080 Pop Shove-It'], [3, 0, 'Triple Kickflip', 'Triple Kickflip'], [0, -6, 'Frontside 1080 Pop Shove-It', 'Frontside 1080 Pop Shove-It']];
for (const [f, s, raw, want] of clsCases) {
  const r = cl(f, s), c = SG.capTrick(rec(r), cfg);
  if (want == null) { check('classifier ' + f + ' flips / ' + s + ' shoves (' + r.name + ') is capped to <= 3 flips / <= 6 shoves', Math.abs(c.flipN) <= 3 && Math.abs(c.shoveN) <= 6 && c.capped, c.name); continue; }
  check('classifier ' + f + ' flips / ' + s + ' shoves: ' + raw + ' -> ' + want, r.name === raw && c.name === want && c.capped === (raw !== want), r.name + ' -> ' + c.name);
}
check('classifier sign kept: frontside over-spin stays Frontside', SG.capTrick(rec(cl(0, -9)), cfg).name === 'Frontside 1080 Pop Shove-It');
check('classifier sign kept: heelflip over-flip stays Heelflip', SG.capTrick(rec(cl(-4, 0)), cfg).name === 'Triple Heelflip');

console.log('== Free Skate / Lab classifier stays uncapped ==');
check('classifier alone still names 1260 Pop Shove-It', cl(0, 7).name === '1260 Pop Shove-It');
check('classifier alone still names 4x Kickflip', cl(4, 0).name === '4x Kickflip');
check('classifier alone still names 1440 4x Kickflip', cl(4, 8).name === '1440 4x Kickflip');
check('capTrick does not mutate the classifier result', (() => { const r = cl(0, 7); SG.capTrick(r, cfg); return r.name === '1260 Pop Shove-It' && r.shoveN === 7; })());
check('app.js free-skate path does not call the cap', !/capTrick/.test(rd('app.js')));
check('lab.js does not call the cap', !/capTrick/.test(rd('lab.js')));

console.log('== S.K.A.T.E. setter / defender ==');
const L = name => ({ name, landing: 'clean', airMs: 650 });
let s = M.start(M.create(['Dillon', 'Alex']));
s = M.go(M.beginCountdown(s));
s = M.addAttempt(s, rec(cl(0, 7)));
check('setter lands 1260 -> recorded as 1080 Pop Shove-It', s.attempts[0].name === '1080 Pop Shove-It', s.attempts[0].name);
check('setter attempt flagged capped with the original name', s.attempts[0].capped === true && s.attempts[0].original === '1260 Pop Shove-It', JSON.stringify(s.attempts[0]));
s = M.select(s, s.attempts[0].id); s = M.submit(s);
check('setter submits the capped trick: challenge = 1080 Pop Shove-It', s.challenge === '1080 Pop Shove-It' && s.result.trick === '1080 Pop Shove-It', s.challenge);
s = M.nextTurn(s); s = M.go(M.beginCountdown(s));
s = M.addAttempt(s, rec(cl(0, 8)));
check('defender lands 1440 -> 1080 Pop Shove-It and it MATCHES the set 1080', s.attempts[0].name === '1080 Pop Shove-It' && s.attempts[0].match === true && s.attempts[0].capped === true, JSON.stringify(s.attempts[0]));
s = M.select(s, s.attempts[0].id); s = M.submit(s);
check('defender clean match with the capped trick', s.result.type === 'matched', s.result.type);

// name-only attempts (no counts) are capped too
s = M.nextTurn(s); s = M.go(M.beginCountdown(s));
s = M.addAttempt(s, L('Quad Kickflip')); s = M.addAttempt(s, L('720 Pop Shove-It'));
check('name-only Quad Kickflip attempt -> Triple Kickflip, capped', s.attempts[0].name === 'Triple Kickflip' && s.attempts[0].capped === true);
check('720 Pop Shove-It attempt unchanged, not capped', s.attempts[1].name === '720 Pop Shove-It' && !s.attempts[1].capped);

// bails keep BAILED
s = M.addAttempt(s, Object.assign(rec(Object.assign(cl(4, 0), { landing: 'bail', name: 'BAILED', attempt: '4x Kickflip' })), {}));
check('a bail stays BAILED (tried trick capped for the record)', s.attempts[2].name === 'BAILED' && !s.attempts[2].capped && s.attempts[2].tried === 'Triple Kickflip', JSON.stringify(s.attempts[2]));

// medium difficulty: capped names in multi-trick sets
let m = M.start(M.create(['A', 'B'], 'medium'));
m = M.go(M.beginCountdown(m)); m = M.addAttempt(m, rec(cl(4, 8))); m = M.addAttempt(m, rec(cl(-5, 0)));
m = M.select(m, 1); m = M.select(m, 2); m = M.submit(m);
check('medium: set [1440 4x Kickflip, 5x Heelflip] -> [1080 Triple Kickflip, Triple Heelflip]', JSON.stringify(m.challengeTricks) === JSON.stringify(['1080 Triple Kickflip', 'Triple Heelflip']), JSON.stringify(m.challengeTricks));

// S.K.8.
let k = M.start(M.create(['A', 'B'], 'easy', 'sk8'));
k = M.go(M.beginCountdown(k)); k = M.addAttempt(k, rec(cl(0, -7)));
check('S.K.8. caps too: Frontside 1260 -> Frontside 1080 Pop Shove-It', k.attempts[0].name === 'Frontside 1080 Pop Shove-It' && k.attempts[0].capped === true, k.attempts[0].name);

console.log('== saved matches / hydration ==');
const saved = JSON.parse(M.toJSON(M.start(M.create(['A', 'B']))));
saved.challenge = '1440 Pop Shove-It'; saved.challengeTricks = ['1440 Pop Shove-It', 'Quad Kickflip'];
saved.attempts = [{ id: 1, n: 1, name: '1260 Pop Shove-It', landing: 'clean' }];
saved.log = [{ turnNo: 1, type: 'set', by: 0, trick: '1260 Kickflip', tricks: ['1260 Kickflip'] }];
const hy = M.fromJSON(JSON.stringify(saved));
check('hydrated challenge capped', hy.challengeTricks[0] === '1080 Pop Shove-It' && hy.challengeTricks[1] === 'Triple Kickflip', JSON.stringify(hy.challengeTricks));
check('hydrated attempts capped + flagged', hy.attempts[0].name === '1080 Pop Shove-It' && hy.attempts[0].capped === true, JSON.stringify(hy.attempts[0]));
check('hydrated log capped', hy.log[0].trick === '1080 Kickflip' && hy.log[0].tricks[0] === '1080 Kickflip', JSON.stringify(hy.log[0]));
const single = JSON.parse(M.toJSON(M.start(M.create(['A', 'B'])))); single.challenge = '1260 Shove-It';
check('hydrated single-string challenge capped + canonical', M.fromJSON(single).challenge === '1080 Pop Shove-It', M.fromJSON(single).challenge);

console.log('== 2-phone turn links ==');
let ls = M.start(M.create(['Dillon', 'Alex'])); ls.mode = 'link';
ls = M.go(M.beginCountdown(ls)); ls = M.addAttempt(ls, rec(cl(0, 7))); ls = M.select(ls, 1); ls = M.submit(ls);
const tok = LK.encode(ls, { id: 'abcdef', t: 1 }, { who: 0, action: 'set', tricks: ls.challengeTricks });
const dl = LK.decode(tok);
check('link carries the capped set trick', dl.ok && dl.link.challenge[0] === '1080 Pop Shove-It' && dl.link.last.tricks[0] === '1080 Pop Shove-It', JSON.stringify(dl.ok ? [dl.link.challenge, dl.link.last.tricks] : dl));
check('link token does not contain the uncapped name', !LK.b64urlDecode(tok).includes('1260'));
// hand-built link with an over-cap trick as a raw string
const payload = JSON.parse(LK.b64urlDecode(tok));
payload.c = ['1440 Quad Kickflip']; payload.last.k = ['Frontside 1260 Pop Shove-It'];
const bad = LK.decode(LK.encodePayload(payload));
check('incoming link with 1440 Quad Kickflip decodes as 1080 Triple Kickflip', bad.ok && bad.link.challenge[0] === '1080 Triple Kickflip', JSON.stringify(bad.ok ? bad.link.challenge : bad));
check('incoming link summary with Frontside 1260 decodes as Frontside 1080 Pop Shove-It', bad.ok && bad.link.last.tricks[0] === 'Frontside 1080 Pop Shove-It', JSON.stringify(bad.ok ? bad.link.last : bad));
const st = bad.ok ? LK.stateFromLink(bad.link, M) : null;
check('state built from that link has the capped challenge', st && st.challenge === '1080 Triple Kickflip', st && st.challenge);

console.log('== version / files ==');
const html = rd('index.html');
const vnum = v => String(v).split('.').map(Number).reduce((a, b) => a * 1000 + b, 0);
check('version is 0.9.5 or later', vnum(SG.VERSION) >= vnum('0.9.5'), SG.VERSION);
check('title / version tag / cache-busters are 0.9.5 or later', /<title>[^<]*v(\d+\.\d+\.\d+)/.test(html) && vnum(html.match(/<title>[^<]*v(\d+\.\d+\.\d+)/)[1]) >= vnum('0.9.5') && /id="ver" class="ver">v(\d+\.\d+\.\d+)/.test(html) && vnum(html.match(/id="ver" class="ver">v(\d+\.\d+\.\d+)/)[1]) >= vnum('0.9.5') && [...html.matchAll(/\?v=([\d.]+)/g)].every(x => vnum(x[1]) >= vnum('0.9.5')));
check('README documents v0.9.5', /## v0\.9\.5/.test(rd('README.md')));

// ---- headless Chrome ----
let chrome = null;
for (const c of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) { try { execSync('command -v ' + c, { stdio: 'ignore' }); chrome = c; break; } catch (e) {} }
if (!chrome) { console.log('SKIP UI checks: no Chrome/Chromium found'); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(res); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = process.env.CAP_SHOTS || '';

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const port = 9500 + Math.floor(Math.random() * 90);
  const ch = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/chr-cap-v095-' + port, 'about:blank'], { stdio: 'ignore' });
  try {
    let ver; for (let i = 0; i < 60; i++) { try { ver = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {} await sleep(150); }
    const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const pend = {}; const errors = [];
    ws.onmessage = e => { const d = JSON.parse(e.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } if (d.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300)); };
    const send = (mth, p = {}, sessionId) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: mth, params: p, sessionId })); });
    const { targetId } = (await send('Target.createTarget', { url: 'about:blank' })).result; await sleep(200);
    const sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).result.sessionId; const S = (m, p) => send(m, p, sessionId);
    await S('Runtime.enable'); await S('Page.enable');
    const ev = async e => { const r = await S('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
    const J = async e => JSON.parse(await ev('JSON.stringify(' + e + ')'));
    await S('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await S('Emulation.setTouchEmulationEnabled', { enabled: true });
    const tap = async sel => { const c = JSON.parse(await ev('JSON.stringify((()=>{const b=document.querySelector(' + JSON.stringify(sel) + '); if(!b) return null; b.scrollIntoView({block:"center"}); const r=b.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}})())'));
      if (!c) throw new Error('no ' + sel);
      await S('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] }); await sleep(60);
      await S('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(450); };
    const shot = async f => { if (!OUT) return; fs.mkdirSync(OUT, { recursive: true }); await ev("document.getElementById('skBody').scrollTop = 0"); await sleep(300); const r = await S('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, f), Buffer.from(r.result.data, 'base64')); };
    // synthetic toss with given flip / shove counts through the in-app Simulate button (fresh engine per toss, same handlers,
    // so it reaches the S.K.A.T.E. sink exactly like a real toss). specForTrick is wrapped to emit the requested counts.
    const toss = async (f, s) => { await ev("window.__capToss(" + f + ", " + s + ")"); await sleep(900); };
    const banners = () => J("[...document.querySelectorAll('#skBanners .skbanner')].map(b => ({ id: +b.dataset.id, name: b.querySelector('.skbn').textContent, cap: (b.querySelector('.skcap')||{}).textContent || '', match: b.classList.contains('match') }))");

    await S('Page.navigate', { url }); await sleep(2500);
    await ev('localStorage.clear()'); await S('Page.navigate', { url }); await sleep(2500);
    await ev('SGSkateUI.timing.countMs = 150');
    // route arbitrary counts: wrap synth.specForTrick so the 'k540' simulate option produces the requested counts
    await ev("(()=>{const orig = SG.synth.specForTrick; SG.synth.__cap = null; SG.synth.specForTrick = function (f, s, cfg, extra) { if (SG.synth.__cap) { f = SG.synth.__cap[0]; s = SG.synth.__cap[1]; } return orig.call(this, f, s, cfg, extra); }; window.__capToss = (f, s) => { SG.synth.__cap = [f, s]; const sel = document.getElementById('simSel'); sel.value = 'k540'; document.getElementById('simGo').click(); SG.synth.__cap = null; };})()");

    console.log('== UI: lobby ==');
    await tap('#skateBtn'); await sleep(500);
    const pill = await J("(()=>{const p=document.getElementById('skCapRule'); if(!p) return null; const r=p.getBoundingClientRect(); const card=p.closest('.sklobby').getBoundingClientRect(); const st=document.querySelector('[data-act=start]').getBoundingClientRect(); return {t:p.textContent.trim(), vis:r.width>0&&r.height>0, l:r.left, rr:r.right, cl:card.left, cr:card.right, aboveStart:r.bottom<=st.top+1, sw:document.documentElement.scrollWidth};})()");
    check('S.K.A.T.E. lobby shows the cap rule pill', !!pill && pill.vis && /MAX 3\u00d7 FLIPS \/ 1080\u00b0 SPINS/.test(pill.t), JSON.stringify(pill));
    check('lobby pill fits inside the lobby card, above START MATCH, no horizontal overflow', !!pill && pill.l >= pill.cl && pill.rr <= pill.cr && pill.aboveStart && pill.sw <= 390, JSON.stringify(pill));
    await shot('local-lobby-cap.png');
    await tap('#skLen [data-diff="sk8"]'); await sleep(300);
    check('S.K.8. lobby shows the cap rule pill too', await ev("!!document.getElementById('skCapRule') && /1080/.test(document.getElementById('skCapRule').textContent)"));
    await tap('#skLen [data-diff="skate"]'); await sleep(200);

    console.log('== UI: setter / defender in S.K.A.T.E. ==');
    await tap('[data-act="play"][data-diff="local"]'); await sleep(200);
    await tap('[data-act="start"]'); await sleep(300);
    await tap('[data-act="ready"]'); await sleep(900);
    check('window is recording', await ev("SGSkateUI.phase()") === 'recording', await ev("SGSkateUI.phase()"));
    await toss(0, 7);
    let bs = await banners();
    check('setter: simulated 1260 spin lands as 1080 POP SHOVE-IT banner', bs.length === 1 && bs[0].name === '1080 POP SHOVE-IT', JSON.stringify(bs));
    check('setter banner shows the CAPPED AT 3x / 1080 MAX pill with the landed trick', bs.length === 1 && /CAPPED AT 3\u00d7 \/ 1080\u00b0 MAX/.test(bs[0].cap) && /LANDED 1260 POP SHOVE-IT/.test(bs[0].cap), JSON.stringify(bs));
    await toss(1, 0);
    bs = await banners();
    check('a normal Kickflip banner has no cap pill', bs.some(b => b.name === 'KICKFLIP' && !b.cap), JSON.stringify(bs));
    const lay = await J("(()=>{const b=[...document.querySelectorAll('#skBanners .skbanner')].find(x=>x.querySelector('.skcap')); if(!b) return null; const c=b.querySelector('.skcap').getBoundingClientRect(), r=b.getBoundingClientRect(); return {inL:c.left>=r.left, inR:c.right<=r.right, inB:c.bottom<=r.bottom, sw:document.documentElement.scrollWidth};})()");
    check('cap pill sits inside its banner, no overflow', !!lay && lay.inL && lay.inR && lay.inB && lay.sw <= 390, JSON.stringify(lay));
    await shot('local-setter-capped.png');
    const capId = bs.find(b => b.name === '1080 POP SHOVE-IT').id;
    await tap('#skBanners .skbanner[data-id="' + capId + '"]');
    await tap('[data-act="submit"]'); await sleep(300);
    let stt = await J('SGSkateUI.state()');
    check('setter submits 1080 Pop Shove-It', stt.challenge === '1080 Pop Shove-It' && stt.result && stt.result.type === 'set', stt.challenge);
    await tap('[data-act="next"]'); await sleep(300);
    await tap('[data-act="ready"]'); await sleep(900);
    await toss(4, 0);
    bs = await banners();
    check('defender: simulated 4x Kickflip lands as TRIPLE KICKFLIP with cap pill', bs.length >= 1 && bs[0].name === 'TRIPLE KICKFLIP' && /CAPPED/.test(bs[0].cap) && /LANDED 4X KICKFLIP/.test(bs[0].cap), JSON.stringify(bs));
    await toss(0, 8);
    bs = await banners();
    const m = bs.find(b => b.name === '1080 POP SHOVE-IT');
    check('defender: simulated 1440 spin lands as 1080 POP SHOVE-IT and is marked MATCH!', !!m && m.match && /LANDED 1440 POP SHOVE-IT/.test(m.cap), JSON.stringify(bs));
    await shot('local-defender-capped.png');
    await tap('#skBanners .skbanner[data-id="' + m.id + '"]');
    await tap('[data-act="submit"]'); await sleep(300);
    stt = await J('SGSkateUI.state()');
    check('defender clean-matches the capped trick', stt.result && stt.result.type === 'matched', stt.result && stt.result.type);

    console.log('== UI: Free Skate stays uncapped ==');
    await tap('#skBack'); await sleep(500);
    check('S.K.A.T.E. closed, free-skate routing restored', await ev('!SGApp.getThrowSink()'));
    await ev("(()=>{const cfg=SGApp.cfg; for (const x of SG.synth.makeStream(SG.synth.specForTrick(0, 7, cfg, { seed: 7 }))) SGApp.engine.push(x);})()"); await sleep(1200);
    const free = await ev("document.body.innerText");
    check('Free Skate still shows 1260 POP SHOVE-IT (uncapped)', /1260 POP SHOVE-IT/i.test(free) && !/CAPPED AT/.test(free), (free.match(/[^\n]*1260[^\n]*/i) || [''])[0]);
    await shot('local-freeskate-uncapped.png');
    check('no page errors', errors.length === 0, errors.join(' | '));
  } catch (e) { check('headless run completed without errors', false, e.stack); }
  ch.kill(); server.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
