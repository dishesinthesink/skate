// v0.9.3: Trick Guide layout (full-width compact cards on phones, no orphan half-rows) + exact point values from the live scoring rules.
// Static checks always run; layout / interaction checks run in headless Chrome at 390x844 (skipped with a notice if Chrome is missing).
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn, execSync } = require('child_process');
const root = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

require('../src/config.js'); require('../src/classifier.js');
const G = require('../src/guide.js');
const cfg = SG.DEFAULT_CONFIG;

console.log('== points come from the live scoring rules ==');
check('SG.guide.basePoints exists', typeof G.basePoints === 'function');
const classifyPts = t => { const r = G.rotationFor(t, cfg); return SG.classify({ yawDeg: r.yawDeg, flipDeg: r.flipDeg, pitchDeg: G.rotationFor(t, cfg).pitchDeg || 0, tiltDeg: 0, airMs: G.airMsFor(t), clipped: 0 }, cfg).points; };
check('every guide trick has a non-zero base point value equal to the classifier result', G.tricks.every(t => G.basePoints(t, cfg) > 0 && G.basePoints(t, cfg) === classifyPts(t)),
  G.tricks.map(t => t.name + '=' + G.basePoints(t, cfg)).join(', '));
check('rule-table tricks use the rule pts exactly', cfg.rules.every(r => { const t = G.tricks.find(x => x.name === r.name); return !t || G.basePoints(t, cfg) === r.pts; }));
const c2 = JSON.parse(JSON.stringify(cfg)); c2.rules.find(r => r.name === 'Kickflip').pts = 77; c2.fallbackPts.perShove = 25;
check('re-tuning the rule table / fallback points re-tunes the guide points (no duplicated numbers)', G.basePoints(G.find('kickflip'), c2) === 77 && G.basePoints(G.find('fs-540-shove-it'), c2) === 10 + 3 * 25,
  G.basePoints(G.find('kickflip'), c2) + ' / ' + G.basePoints(G.find('fs-540-shove-it'), c2));
const app = rd('app.js');
const mStreak = /score \+= r\.points \* Math\.max\(1, Math\.min\(streak, (\d+)\)\)/.exec(app);
check('streak multiplier cap in the scoring note matches app.js', !!mStreak && +mStreak[1] === G.MAX_STREAK_MULT, mStreak && mStreak[1]);
check('sketchy landing halves points in the classifier (note says half)', /sloppy \? 0\.5 : 1/.test(rd('src/classifier.js')) && /sketchy landing = half/.test(G.scoringInfo().detail));
check('scoring note mentions no metric units and no invented height bonus', !/\b(cm|centimet|meter|metre)\b/i.test(G.scoringInfo().summary + G.scoringInfo().detail) && !/height|airtime|air time/i.test(G.scoringInfo().summary));
check('fmtPts adds thousands separators', G.fmtPts(1200) === '1,200' && G.fmtPts(40) === '40');

console.log('== guide covers the missing tricks ==');
for (const n of ['Frontside 360 Pop Shove-It', 'Frontside 540 Pop Shove-It', 'Frontside 720 Pop Shove-It', 'Triple Kickflip', 'Triple Heelflip'])
  check('guide has ' + n, G.tricks.some(t => t.name === n && G.classifyTrick(t, cfg).name === n));

console.log('== version / markup ==');
const html = rd('index.html'), css = rd('style.css'), ui = rd('guide-ui.js');
const vge = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return true; };
check('version is 0.9.3 or later', vge(SG.VERSION, '0.9.3') && vge((/<title>[^<]*v([\d.]+)/.exec(html) || [])[1] || '0', '0.9.3') && vge((/id="ver" class="ver">v([\d.]+)/.exec(html) || [])[1] || '0', '0.9.3'), SG.VERSION);
const tags = [...html.matchAll(/\?v=([\d.]+)/g)].map(x => x[1]);
check('every ?v= cache-buster is 0.9.3 or later (all equal)', tags.length >= 10 && tags.every(v => v === tags[0] && vge(v, '0.9.3')), [...new Set(tags)].join(','));
check('README documents v0.9.3', /## v0\.9\.3/.test(rd('README.md')));
check('detail view markup has base points + scoring note', /id="gPts"/.test(html) && /id="gScoreNote"/.test(html));
check('cards render points through SG.guide.basePoints', /G\.basePoints\(t, cfg\)/.test(ui) && /class="gpts"/.test(ui));
check('mobile guide grid is one column', /\.guidegrid\{grid-template-columns:1fr;/.test(css));

// ---- headless Chrome ----
let chrome = null;
for (const c of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) { try { execSync('command -v ' + c, { stdio: 'ignore' }); chrome = c; break; } catch (e) {} }
if (!chrome) { console.log('SKIP layout checks: no Chrome/Chromium found'); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(res); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const port = 9400 + Math.floor(Math.random() * 90);
  const ch = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/chr-guide-v093-' + port, 'about:blank'], { stdio: 'ignore' });
  try {
    let ver; for (let i = 0; i < 60; i++) { try { ver = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json(); if (ver.webSocketDebuggerUrl) break; } catch (e) {} await sleep(150); }
    const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const pend = {}; ws.onmessage = e => { const d = JSON.parse(e.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } };
    const send = (m, p = {}, sessionId) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId })); });
    const { targetId } = (await send('Target.createTarget', { url: 'about:blank' })).result; await sleep(200);
    const sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).result.sessionId; const S = (m, p) => send(m, p, sessionId);
    await S('Runtime.enable'); await S('Page.enable');
    const ev = async e => { const r = await S('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
    const size = async (w, h) => { await S('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); };
    await S('Emulation.setTouchEmulationEnabled', { enabled: true });
    const tap = async sel => { const c = JSON.parse(await ev('JSON.stringify((()=>{const b=document.querySelector(' + JSON.stringify(sel) + '); if(!b) return null; b.scrollIntoView({block:"center"}); const r=b.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}})())'));
      if (!c) throw new Error('no ' + sel);
      await S('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] }); await sleep(60);
      await S('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(450); };
    const load = async () => { await S('Page.navigate', { url: url + '?cb=' + Date.now() }); await sleep(2500); };

    await size(390, 844); await load();
    console.log('== 390x844 layout ==');
    await tap('#guideBtn');
    check('guide opens to the trick list', await ev("!document.getElementById('guide').hidden && !document.getElementById('guideList').hidden && document.getElementById('guideDetail').hidden"));
    const cards = JSON.parse(await ev("JSON.stringify((()=>{const L=document.getElementById('guideList'), lr=L.getBoundingClientRect();" +
      "return [...L.querySelectorAll('.gcard')].map(c=>{const r=c.getBoundingClientRect(), p=c.querySelector('.gpts'), pr=p&&p.getBoundingClientRect(), n=c.querySelector('.gn').getBoundingClientRect();" +
      "return {id:c.dataset.id, left:r.left-lr.left, width:r.width, lw:lr.width, top:r.top, h:r.height, pts:p?p.textContent.replace(/\\s+/g,' ').trim():null, dataPts:+c.dataset.pts," +
      "ptsClipped: !p || p.scrollWidth > p.clientWidth + 1 || pr.right > r.right + 0.5 || pr.left < r.left, nameOverlap: pr.left < n.right - 0.5 && pr.top < n.bottom - 0.5 && pr.bottom > n.top + 0.5};});})())"));
    check('every guide trick has a card', cards.length === G.tricks.length, cards.length + ' cards');
    const narrow = cards.filter(c => Math.abs(c.width - c.lw) > 1 || Math.abs(c.left) > 1);
    check('390px: every card spans the full list width (no orphan half-rows)', narrow.length === 0, narrow.map(c => c.id + ':' + Math.round(c.width)).join(','));
    const rows = {}; cards.forEach(c => { const k = Math.round(c.top); rows[k] = (rows[k] || 0) + 1; });
    check('390px: exactly one card per row', Object.values(rows).every(n => n === 1));
    check('390px: no horizontal overflow in the guide', await ev("(()=>{const g=document.getElementById('guide'); return g.scrollWidth <= g.clientWidth && document.documentElement.scrollWidth <= 390;})()"));
    const badPts = cards.filter(c => { const t = G.find(c.id); const want = G.basePoints(t, cfg); return !(c.dataPts === want && c.pts === G.fmtPts(want) + ' PTS' && want > 0); });
    check('every card shows its non-zero base points ("NN PTS") matching the live rules', badPts.length === 0, badPts.map(c => c.id + '=' + c.pts).join(',') || cards.map(c => c.id + ':' + c.pts).join(' '));
    const clip = cards.filter(c => c.ptsClipped || c.nameOverlap);
    check('no point badge is clipped or overlaps the trick name', clip.length === 0, clip.map(c => c.id).join(','));
    check('cards are compact (under 110 px tall, 6+ fully visible on one 844 px screen)', cards.every(c => c.h < 110) && cards.filter(c => c.top + c.h <= 844).length >= 6, 'max h ' + Math.max(...cards.map(c => c.h)) + ', visible ' + cards.filter(c => c.top + c.h <= 844).length);
    const strip = await ev("(document.getElementById('guideScoring')||{}).innerText || ''");
    check('"How scoring works" strip is in the list and explains streak / half / bail', /HOW SCORING WORKS/.test(strip) && /streak/.test(strip) && /half/.test(strip) && /bail/.test(strip) && !/\bcm\b/.test(strip), strip.replace(/\n/g, ' '));

    console.log('== detail view ==');
    await tap('.gcard[data-id="laser-flip"]');
    check('tapping a card opens the 3D detail view', await ev("!document.getElementById('guideDetail').hidden && document.getElementById('guideList').hidden && document.getElementById('gName').textContent === 'Laser Flip'"));
    const d = JSON.parse(await ev("JSON.stringify({pts: document.getElementById('gPts').innerText.replace(/\\s+/g,' '), note: document.getElementById('gScoreNote').innerText, vis: document.getElementById('gPts').getBoundingClientRect().height > 0})"));
    check('detail shows the trick base points prominently', d.vis && /BASE POINTS/.test(d.pts) && /100 PTS/.test(d.pts), d.pts);
    check('detail explains scoring (clean / half / bail / streak) with no metric units', /half/.test(d.note) && /bail/.test(d.note) && /streak/.test(d.note) && !/\b(cm|centimet|met(er|re)s?)\b/i.test(d.note), d.note);
    const howto = await ev("document.getElementById('gHow').innerText");
    check('how-to still uses imperial inches for the toss height', /12 inches/.test(howto) && !/\bcm\b/.test(howto));
    const p0 = await ev("document.getElementById('gPlay').textContent");
    await tap('#gPlay'); const p1 = await ev("document.getElementById('gPlay').textContent + '|' + SGGuide.state.playing");
    await tap('#gPlay'); const p2 = await ev("document.getElementById('gPlay').textContent + '|' + SGGuide.state.playing");
    check('Play/Pause toggles', p0 === 'Pause' && p1 === 'Play|false' && p2 === 'Pause|true', p0 + ' -> ' + p1 + ' -> ' + p2);
    await ev("document.getElementById('gNext').click()"); await sleep(300);
    check('next arrow moves to another trick and updates its points', await ev("document.getElementById('gName').textContent") !== 'Laser Flip' &&
      await ev("(()=>{const n=document.getElementById('gName').textContent; const t=SG.guide.tricks.find(t=>t.display===n); return +document.getElementById('gPts').dataset.pts === SG.guide.basePoints(t);})()"),
      await ev("document.getElementById('gName').textContent + ' ' + document.getElementById('gPts').innerText.replace(/\\s+/g,' ')"));
    await tap('#guideBackBtn');
    check('back from detail returns to the trick list', await ev("!document.getElementById('guideList').hidden && document.getElementById('guideDetail').hidden && !document.getElementById('guide').hidden"));
    await tap('#guideBackBtn');
    check('back from the list returns to the game', await ev("document.getElementById('guide').hidden"));

    console.log('== other widths ==');
    await size(320, 700); await load(); await tap('#guideBtn');
    check('320px: cards full width, no overflow, badges not clipped', await ev("(()=>{const L=document.getElementById('guideList'), lw=L.getBoundingClientRect().width;" +
      "return [...L.querySelectorAll('.gcard')].every(c=>{const r=c.getBoundingClientRect(), p=c.querySelector('.gpts'); return Math.abs(r.width-lw)<1 && p.scrollWidth<=p.clientWidth+1 && p.getBoundingClientRect().right<=r.right;}) && document.getElementById('guide').scrollWidth<=320;})()"));
    await size(900, 900); await load(); await tap('#guideBtn');
    const wide = JSON.parse(await ev("JSON.stringify((()=>{const L=document.getElementById('guideList'), lr=L.getBoundingClientRect(); const out=[]; let grp=null;" +
      "[...L.children].forEach(el=>{ if(el.classList.contains('gh')){grp={name:el.textContent, cards:[]}; out.push(grp);} else if(el.classList.contains('gcard')){const r=el.getBoundingClientRect(); grp.cards.push({id:el.dataset.id,w:Math.round(r.width)});}});" +
      "return {lw:Math.round(lr.width), groups: out.map(g=>({name:g.name, n:g.cards.length, lastFull: Math.abs(g.cards[g.cards.length-1].w-lr.width)<2, firstW:g.cards[0].w}))};})())"));
    check('900px: two columns, and an odd last card in a group spans the full row', wide.groups.every(g => g.n % 2 === 0 ? !g.lastFull : g.lastFull) && wide.groups.some(g => g.firstW < wide.lw - 10), JSON.stringify(wide));
  } catch (e) { check('headless run completed without errors', false, e.stack); }
  ch.kill(); server.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
