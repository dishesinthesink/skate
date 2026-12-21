// v0.9.7: sleek Apple / iOS dark-mode polish with subtle early-2000s skate HUD undertones.
// Version 0.9.7 across config / index.html / README / ?v= cache-busters; rounded Apple-style corners; no typewriter font
// or torn clip-path edges on START / landed banners; headless Chrome 390x844 checks across Home, Trick Guide list (6+ cards
// visible), Trick Guide 3D detail, S.K.A.T.E. lobby, S.K.A.T.E. active turn (single-line cap note), Settings (>= 40px) and Lab.
const fs = require('fs'), path = require('path'), http = require('http'), { spawn, execSync } = require('child_process');
const root = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok, extra) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); };

console.log('== version / files ==');
const html = rd('index.html'), css = rd('style.css'), ui = rd('skate-mode-ui.js');
const SG = globalThis.SG = {}; require('../src/config.js');
check('SG.VERSION is 0.9.7', SG.VERSION === '0.9.7', SG.VERSION);
check('title is v0.9.7', /<title>[^<]*v0\.9\.7<\/title>/.test(html));
check('version tag is v0.9.7', /id="ver" class="ver">v0\.9\.7</.test(html));
check('Lab footer is v0.9.7', /Kickflip Lab v0\.9\.7/.test(html));
const vs = [...html.matchAll(/\?v=([\d.]+)/g)].map(x => x[1]);
check('all ?v= cache-busters are 0.9.7', vs.length >= 20 && vs.every(v => v === '0.9.7'), vs.length + ' refs');
check('no stale 0.9.6 in index.html', !/0\.9\.6/.test(html));
check('README documents v0.9.7', /## v0\.9\.7/.test(rd('README.md')));

console.log('== design tokens / iOS polish ==');
check('v0.9.7 polish block present', /v0\.9\.7: SLEEK APPLE/.test(css));
const blk = css.slice(css.indexOf('v0.9.7: SLEEK APPLE'));
for (const [name, val] of [['--ios-bg', '#111215'], ['--ios-card', '#191b20'], ['--ios-fill', '#23262e'], ['--skate-orange', '#ff5a1f'], ['--skate-gold', '#ffc229'], ['--skate-cyan', '#38d6ff']])
  check('token ' + name + ': ' + val, new RegExp(name + ':\\s*' + val, 'i').test(blk));
check('hairline token 1px rgba(255,255,255,.09)', /--ios-hair:\s*rgba\(255,255,255,\.09\)/.test(blk));
check('Apple system font stack for UI', /--ios-font:\s*-apple-system,\s*BlinkMacSystemFont/.test(blk) && /body,button,select,input,textarea\{font-family:var\(--ios-font\)\}/.test(blk));
check('Special Elite typewriter font not used by the v0.9.7 block', !/Special Elite|Zine Type/.test(blk));
check('no torn clip-path polygons in the v0.9.7 block', !/clip-path:\s*polygon|clip-path:\s*var\(--zine-torn\)/.test(blk));
check('no heavy Xerox grain in the v0.9.7 block', !/--zine-grain|--zine-dots/.test(blk));
check('micro-grain is ultra subtle (<= 3% alpha)', (() => { const m = /--ios-micro:[\s\S]*?0 0 0 ([\d.]+) 0'\/%3E/.exec(blk); return !!m && +m[1] <= 0.03; })());
check('bundled Bebas Neue display font kept for hero moments', /fonts\/BebasNeue-Regular\.woff2/.test(css) && fs.existsSync(path.join(root, 'fonts/BebasNeue-Regular.woff2')));
check('no external font / CSS URLs (offline PWA)', !/@import|url\(["']?https?:/.test(css) && !/fonts\.googleapis/.test(html));
check('cap note markup still split into two nowrap parts', /<span class="skcapk">/.test(ui) && /<span class="skcapo"> · LANDED /.test(ui));
check('asphalt full-bleed layer kept', /\.road\{[^}]*z-index:0/.test(css) && /#screen\.screen\{background:transparent;z-index:1\}/.test(css));
check('deck layer kept', /\.decklayer\{/.test(css));
check('mobile guide grid still one column', /\.guidegrid\{grid-template-columns:1fr;/.test(css));

let chrome = null;
for (const c of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) { try { execSync('command -v ' + c, { stdio: 'ignore' }); chrome = c; break; } catch (e) {} }
if (!chrome) { console.log('SKIP UI checks: no Chrome/Chromium found'); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const missing = [];
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { missing.push(p); res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(res); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = process.env.IOS_SHOTS || '';

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const port = 9600 + Math.floor(Math.random() * 90);
  const ch = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/chr-ios-v097-' + port, 'about:blank'], { stdio: 'ignore' });
  try {
    let ver; for (let i = 0; i < 60; i++) { try { ver = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {} await sleep(150); }
    const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const pend = {}; const errors = [];
    ws.onmessage = e => { const d = JSON.parse(e.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } if (d.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300));
      if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push('console: ' + JSON.stringify(d.params.args).slice(0, 200)); };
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
    const shot = async f => { if (!OUT) return; fs.mkdirSync(OUT, { recursive: true }); await sleep(300); const r = await S('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, f), Buffer.from(r.result.data, 'base64')); };
    const load = async () => { await S('Page.navigate', { url }); await sleep(2500); };
    const overflow = (overlay) => J("(()=>{const o=" + (overlay ? "document.querySelector(" + JSON.stringify(overlay) + ")" : "null") + "; return {doc:document.documentElement.scrollWidth, body:document.body.scrollWidth, ov:o?o.scrollWidth:0, inner:innerWidth}})()");
    const noOverflow = o => o.doc <= 390 && o.body <= 390 && o.ov <= 390 && o.inner === 390;
    const targets = (container) => J("[...document.querySelectorAll(" + JSON.stringify(container) + " + ' button, ' + " + JSON.stringify(container) + " + ' select')].filter(b=>{const r=b.getBoundingClientRect(); const cs=getComputedStyle(b); return r.width>0 && r.height>0 && cs.visibility!=='hidden' && !b.closest('[hidden]')}).map(b=>{const r=b.getBoundingClientRect(); return {id:b.id||b.className, w:Math.round(r.width), h:Math.round(r.height)}})");
    const small = list => list.filter(t => t.h < 40 || t.w < 40);
    const font = sel => ev("getComputedStyle(document.querySelector(" + JSON.stringify(sel) + ")).fontFamily");
    const radius = sel => ev("parseFloat(getComputedStyle(document.querySelector(" + JSON.stringify(sel) + ")).borderTopLeftRadius)");

    const cs = (sel, prop) => ev("(()=>{const e=document.querySelector(" + JSON.stringify(sel) + "); return e ? getComputedStyle(e)[" + JSON.stringify(prop) + "] : null})()");
    const rad = async sel => parseFloat(await cs(sel, 'borderTopLeftRadius'));
    const visibleCards = () => J("[...document.querySelectorAll('#guideList .gcard')].filter(c=>{const r=c.getBoundingClientRect(); return r.top>=0 && r.bottom<=innerHeight}).length");
    const dark = c => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c || ''); return !!m && Math.max(+m[1], +m[2], +m[3]) < 70; };

    await load(); await ev('localStorage.clear()'); await load();
    await ev('document.fonts.ready.then(()=>1)');

    console.log('== UI: Home / Free Skate ==');
    check('page reports v0.9.7', await ev('SG.VERSION') === '0.9.7');
    check('START uses Apple system font', /-apple-system/.test(await font('#start')), await font('#start'));
    check('START is a rounded pill (>= 16px radius)', (await rad('#start')) >= 16, String(await rad('#start')));
    check('START has no torn clip-path', (await cs('#start', 'clipPath')) === 'none', await cs('#start', 'clipPath'));
    check('TOSS IT keeps the condensed skate display font', /Zine Display/.test(await cs('.trick', 'fontFamily')), await cs('.trick', 'fontFamily'));
    check('gear button is rounded (>= 12px)', (await rad('#gear')) >= 12, String(await rad('#gear')));
    check('S.K.A.T.E. button is a rounded pill', (await rad('.skatebtn span')) >= 12, String(await rad('.skatebtn span')));
    const sw = await J("(()=>{const s=document.querySelector('#boardToggle .sw'); const c=getComputedStyle(s), a=getComputedStyle(s,'::after'); return {r:parseFloat(c.borderTopLeftRadius), h:s.getBoundingClientRect().height, thumb:a.borderTopLeftRadius, tw:parseFloat(a.width)}})()");
    check('Board toggle is a smooth capsule switch (radius >= half height)', sw.r >= sw.h / 2 - 0.5, JSON.stringify(sw));
    check('Board toggle thumb is circular', /^50%/.test(sw.thumb) || parseFloat(sw.thumb) >= sw.tw / 2 - 0.5, JSON.stringify(sw));
    check('body UI font is the Apple system stack', /-apple-system/.test(await cs('body', 'fontFamily')), await cs('body', 'fontFamily'));
    check('no element on Home uses the Special Elite typewriter font', await ev("![...document.querySelectorAll('#screen *')].some(e=>/Special Elite|Zine Type/.test(getComputedStyle(e).fontFamily))"));
    const road = await J("(()=>{const r=document.getElementById('road').getBoundingClientRect(); return {l:r.left, r:r.right, t:r.top, b:r.bottom, w:innerWidth, h:innerHeight}})()");
    check('asphalt is full-bleed behind Free Skate', road.l <= 0 && road.r >= road.w && road.t <= 0 && road.b >= road.h, JSON.stringify(road));
    let o = await overflow(); check('Home: no horizontal overflow', noOverflow(o), JSON.stringify(o));
    let tg = await targets('#screen'); check('Home: touch targets comfortable (>= 40px)', small(tg).length === 0, JSON.stringify(small(tg)));
    const deck = await J("(()=>{const d=document.getElementById('deckImg'); return {src:!!d.getAttribute('src'), off:document.body.classList.contains('board-off')}})()");
    check('wooden deck drawn on Free Skate', deck.src && !deck.off, JSON.stringify(deck));
    await shot('local-home.png');

    console.log('== UI: 5-digit score header ==');
    await ev("localStorage.setItem('skatephone.v1', JSON.stringify({ axesVer: 3, score: 72590, best: 0, throws: [] }))"); await load();
    const hd = await J("(()=>{const g=document.getElementById('gear').getBoundingClientRect(); const hit=document.elementFromPoint(g.left+g.width/2,g.top+g.height/2); return {score:document.getElementById('score').textContent, gearR:g.right, inner:innerWidth, hit:!!(hit&&hit.closest('#gear')), sw:document.documentElement.scrollWidth}})()");
    check('5-digit score 72590 shown', hd.score === '72590', hd.score);
    check('5-digit score: gear icon stays on screen and tappable', hd.gearR <= hd.inner && hd.hit && hd.sw <= 390, JSON.stringify(hd));
    await shot('local-home-5digit.png');
    await ev('localStorage.clear()'); await load();

    console.log('== UI: Trick Guide list ==');
    await ev("document.getElementById('guideBtn').click()"); await sleep(300);
    if (await ev("document.getElementById('guide').hidden")) { await tap('#guideBtn'); await sleep(200); await tap('#guideBtn'); }
    await sleep(700);
    check('Trick Guide open', !(await ev("document.getElementById('guide').hidden")));
    o = await overflow('#guide'); check('Guide list: no horizontal overflow', noOverflow(o), JSON.stringify(o));
    const cards = await J("[...document.querySelectorAll('#guideList .gcard')].map(c=>{const r=c.getBoundingClientRect(); const p=c.querySelector('.gpts'); return {w:Math.round(r.width), h:Math.round(r.height), pts:p?p.textContent.trim():''}})");
    check('Guide list: single-column full-width cards on phones', cards.length > 5 && cards.every(c => c.w > 330), JSON.stringify(cards.slice(0, 3)));
    check('Guide list: every card has a live NN PTS badge', cards.length > 0 && cards.every(c => /^\d+ PTS$/.test(c.pts)), JSON.stringify(cards.slice(0, 3).map(c => c.pts)));
    check('Guide list: cards are rounded (>= 14px)', (await rad('#guideList .gcard')) >= 14, String(await rad('#guideList .gcard')));
    const cbg = await cs('#guideList .gcard', 'backgroundColor');
    check('Guide list: cards are dark elevated charcoal (not newsprint)', dark(cbg), cbg);
    check('Guide list: PTS badge is a capsule pill', (await rad('#guideList .gpts')) >= 10, String(await rad('#guideList .gpts')));
    const vis = await visibleCards();
    check('Guide list: 6+ trick cards fully visible on one 844px screen', vis >= 6, String(vis));
    check('Guide list: HOW SCORING WORKS box present', await ev("/HOW SCORING WORKS/.test((document.querySelector('#guideList .gscore')||{}).textContent||'')"));
    check('Guide list: no typewriter font', await ev("![...document.querySelectorAll('#guide *')].some(e=>/Special Elite|Zine Type/.test(getComputedStyle(e).fontFamily))"));
    tg = await targets('#guide'); check('Guide list: touch targets comfortable (>= 40px)', small(tg).length === 0, JSON.stringify(small(tg)));
    await shot('local-guide.png');
    await ev("document.getElementById('guide').scrollTop = 99999"); await sleep(300);
    check('Guide bottom: HOW SCORING WORKS card rounded (>= 14px)', (await rad('#guideList .gscore')) >= 14, String(await rad('#guideList .gscore')));
    await shot('local-guide-bottom.png');

    console.log('== UI: Trick Guide 3D detail (Impossible) ==');
    await ev("document.getElementById('guide').scrollTop = 0");
    await ev("(()=>{const c=[...document.querySelectorAll('#guideList .gcard')].find(x=>/Impossible/i.test(x.textContent)); c.click();})()"); await sleep(1500);
    check('Impossible detail open', await ev("/IMPOSSIBLE/i.test(document.getElementById('gName').textContent)"));
    check('Impossible purple pitch readout visible', await ev("!document.getElementById('gPitchBox').hidden"));
    check('3D stage is a rounded panel (>= 18px)', (await rad('.gstage')) >= 18, String(await rad('.gstage')));
    const ctl = await J("[...document.querySelectorAll('.gctl button')].map(b=>parseFloat(getComputedStyle(b).borderTopLeftRadius))");
    check('Play / Slow-mo / Replay buttons rounded (>= 12px)', ctl.length >= 3 && ctl.every(r => r >= 12), JSON.stringify(ctl));
    check('BASE POINTS badge is a capsule pill', (await rad('.gptsbig')) >= 12, String(await rad('.gptsbig')));
    o = await overflow('#guide'); check('Guide detail: no horizontal overflow', noOverflow(o), JSON.stringify(o));
    tg = await targets('#guideDetail'); check('Guide detail: touch targets comfortable (>= 40px)', small(tg).length === 0, JSON.stringify(small(tg)));
    await shot('local-guide-detail.png');

    console.log('== UI: S.K.A.T.E. lobby ==');
    await load(); await ev('SGSkateUI.timing.countMs = 150');
    await tap('#skateBtn'); await sleep(600);
    check('S.K.A.T.E. overlay open', !(await ev("document.getElementById('skateMode').hidden")));
    o = await overflow('#skateMode'); check('Lobby: no horizontal overflow', noOverflow(o), JSON.stringify(o));
    const lob = await ev("document.getElementById('skBody').innerText");
    check('Lobby: SEND LINK / PASS & PLAY, difficulty, game length, cap rule', /SEND LINK/i.test(lob) && /PASS & PLAY/i.test(lob) && /EASY/i.test(lob) && /MEDIUM/i.test(lob) && /HARD/i.test(lob) && /S\.K\.8\./.test(lob) && /MAX 3\u00d7 FLIPS \/ 1080\u00b0 SPINS/.test(lob));
    check('Lobby: setup card rounded (>= 18px)', (await rad('.skcard')) >= 18, String(await rad('.skcard')));
    const segs = await J("['.skplay','.skdiff','.sklen'].map(s=>parseFloat(getComputedStyle(document.querySelector(s)).borderTopLeftRadius))");
    check('Lobby: segmented controls rounded (>= 12px)', segs.every(r => r >= 12), JSON.stringify(segs));
    const segOn = await J("[...document.querySelectorAll('.skplaybtn.on,.skdiffbtn.on,.sklenbtn.on')].map(b=>parseFloat(getComputedStyle(b).borderTopLeftRadius))");
    check('Lobby: active segment pills rounded (>= 10px)', segOn.length >= 3 && segOn.every(r => r >= 10), JSON.stringify(segOn));
    check('Lobby: player name chips rounded (>= 12px)', (await rad('.sknamechip')) >= 12, String(await rad('.sknamechip')));
    check('Lobby: cap rule is a rounded amber pill', (await rad('.skcaprule')) >= 10, String(await rad('.skcaprule')));
    check('Lobby: START MATCH rounded (>= 14px)', (await rad('.skbtn.primary')) >= 14, String(await rad('.skbtn.primary')));
    check('Lobby: no typewriter font', await ev("![...document.querySelectorAll('#skateMode *')].some(e=>/Special Elite|Zine Type/.test(getComputedStyle(e).fontFamily))"));
    tg = await targets('#skateMode'); check('Lobby: touch targets comfortable (>= 40px)', small(tg).length === 0, JSON.stringify(small(tg)));
    await shot('local-skate-lobby.png');

    console.log('== UI: S.K.A.T.E. active turn + capped banner ==');
    await tap('[data-act="play"][data-diff="local"]'); await sleep(300);
    await tap('[data-act="start"]'); await sleep(400);
    await tap('[data-act="ready"]'); await sleep(1000);
    check('turn is recording', (await ev('SGSkateUI.phase()')) === 'recording');
    await ev("(()=>{const orig = SG.synth.specForTrick; SG.synth.__cap = [0, 7]; SG.synth.specForTrick = function (f, s, cfg, extra) { if (SG.synth.__cap) { f = SG.synth.__cap[0]; s = SG.synth.__cap[1]; } return orig.call(this, f, s, cfg, extra); }; const sel = document.getElementById('simSel'); sel.value = 'k540'; document.getElementById('simGo').click(); SG.synth.__cap = null;})()");
    await sleep(1500);
    const bn = await J("[...document.querySelectorAll('#skBanners .skbanner')].map(b=>({name:b.querySelector('.skbn').textContent, cap:(b.querySelector('.skcap')||{}).textContent||''}))");
    check('capped banner: 1260 lands as 1080 POP SHOVE-IT with cap note', bn.length === 1 && bn[0].name === '1080 POP SHOVE-IT' && /CAPPED AT 3\u00d7 \/ 1080\u00b0 MAX/.test(bn[0].cap) && /LANDED 1260 POP SHOVE-IT/.test(bn[0].cap), JSON.stringify(bn));
    const capLay = await J("(()=>{const c=document.querySelector('#skBanners .skcap'); if(!c) return null; const k=c.querySelector('.skcapk'), o=c.querySelector('.skcapo'); const lines=e=>{const r=document.createRange(); r.selectNodeContents(e); return r.getClientRects().length}; const b=c.closest('.skbanner').getBoundingClientRect(), cr=c.getBoundingClientRect(); return {k:lines(k), o:lines(o), all:(()=>{const rr=document.createRange(); rr.selectNodeContents(c); return new Set([].map.call(rr.getClientRects(),x=>Math.round(x.top/6))).size})(), inside:cr.left>=b.left&&cr.right<=b.right&&cr.bottom<=b.bottom, h:Math.round(cr.height)}})()");
    check('cap note: neither half wraps mid-text (no orphan SHOVE-IT)', !!capLay && capLay.k === 1 && capLay.o === 1, JSON.stringify(capLay));
    check('cap note is a single line on a 390px screen', !!capLay && capLay.all === 1, JSON.stringify(capLay));
    check('cap note sits inside its banner', !!capLay && capLay.inside, JSON.stringify(capLay));
    check('landed banner is a rounded card (>= 14px)', (await rad('#skBanners .skbanner')) >= 14, String(await rad('#skBanners .skbanner')));
    check('landed banner has no torn clip-path', (await cs('#skBanners .skbanner', 'clipPath')) === 'none', await cs('#skBanners .skbanner', 'clipPath'));
    const bbg = await cs('#skBanners .skbanner', 'backgroundColor');
    check('landed banner is dark elevated (not wheatpaste)', dark(bbg), bbg);
    check('player scoreboard cards rounded (>= 14px)', (await rad('.skpl')) >= 14, String(await rad('.skpl')));
    o = await overflow('#skateMode'); check('Active turn: no horizontal overflow', noOverflow(o), JSON.stringify(o));
    await shot('local-skate-capped.png');

    console.log('== UI: Settings ==');
    await load(); await tap('#gear'); await sleep(500);
    check('Settings sheet open', !(await ev("document.getElementById('debug').hidden")));
    o = await overflow('#debug'); check('Settings: no horizontal overflow', noOverflow(o), JSON.stringify(o));
    const dbgBg = await ev("getComputedStyle(document.getElementById('debug')).backgroundColor");
    check('Settings: dark sheet (not navy)', dark(dbgBg), dbgBg);
    check('Settings: sheet has rounded top corners (>= 18px)', (await rad('#debug')) >= 18, String(await rad('#debug')));
    const dbtns = await J("[...document.querySelectorAll('#debug button, #debug select')].filter(b=>b.getBoundingClientRect().height>0 && !b.classList.contains('boardtoggle')).map(b=>parseFloat(getComputedStyle(b).borderTopLeftRadius))");
    check('Settings: buttons / selects rounded (>= 10px)', dbtns.length > 0 && dbtns.every(r => r >= 10), JSON.stringify(dbtns));
    tg = await targets('#debug'); check('Settings: touch targets comfortable (>= 40px tall)', tg.filter(t => t.h < 40).length === 0, JSON.stringify(tg.filter(t => t.h < 40)));
    await shot('local-settings.png');

    console.log('== UI: Lab ==');
    await load(); await tap('#labBtn'); await sleep(600);
    check('Lab open', !(await ev("document.getElementById('lab').hidden")));
    check('Lab: cards rounded (>= 14px)', (await rad('#lab .card')) >= 14, String(await rad('#lab .card')));
    o = await overflow('#lab'); check('Lab: no horizontal overflow', noOverflow(o), JSON.stringify(o));
    await shot('local-lab.png');

    check('no missing local assets (fonts etc.)', missing.length === 0, missing.join(', '));
    check('zero page / console errors', errors.length === 0, errors.join(' | '));
  } catch (e) { check('UI checks ran without harness error', false, e.message); }
  ch.kill(); server.close();
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
