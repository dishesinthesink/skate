// v0.9.4: Impossible (end-over-end pitch) in the Trick Guide - live 80 PTS from cfg.pitchRule.pts, 3D pitch animation about the short axis, pitch readout.
// Static checks always run; UI checks run in headless Chrome at 390x844 (skipped with a notice if Chrome is missing).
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

console.log('== Impossible in the guide data ==');
const imp = G.find('impossible');
check('guide has Impossible', !!imp && imp.name === 'Impossible' && imp.display === 'Impossible');
check('Impossible is grouped with the Flips', imp && imp.group === 'Flips', imp && imp.group);
check('Impossible is one end-over-end pitch turn, no flip / shove', imp && imp.pitch === 1 && imp.flip === 0 && imp.shove === 0);
check('description says end-over-end over the short axis', imp && /end-over-end/i.test(imp.blurb) && /short axis/i.test(imp.blurb), imp && imp.blurb);
check('Impossible classifies as Impossible (clean) from the guide totals', G.classifyTrick(imp, cfg).name === 'Impossible' && G.classifyTrick(imp, cfg).landing === 'clean');
check('Impossible base points = cfg.pitchRule.pts (80)', G.basePoints(imp, cfg) === cfg.pitchRule.pts && cfg.pitchRule.pts === 80, String(G.basePoints(imp, cfg)));
const c2 = JSON.parse(JSON.stringify(cfg)); c2.pitchRule.pts = 95;
check('re-tuning cfg.pitchRule.pts re-tunes the guide points (live, not duplicated)', G.basePoints(imp, c2) === 95 && G.difficulty(imp, c2).points === 95, String(G.basePoints(imp, c2)));
check('Impossible difficulty comes from its points', G.difficulty(imp, cfg).points === 80, JSON.stringify(G.difficulty(imp, cfg)));
check('rotationFor gives pitch 360, flip 0, yaw 0', (() => { const r = G.rotationFor(imp, cfg); return r.pitchDeg === 360 && r.flipDeg === 0 && r.yawDeg === 0; })());
const d = G.describe(imp, cfg);
check('how-to describes the end-over-end short-axis tumble, imperial only', d.length === 1 && d[0].axis === 'pitch' && /END-OVER-END/.test(d[0].text) && /SHORT axis/.test(d[0].text) && !/\b(cm|centimet|met(er|re)s?)\b/i.test(d[0].text), d[0] && d[0].text);

console.log('== 3D animation pitches about the short axis ==');
const tl = G.timeline(imp), p9 = G.poseAt(imp, cfg, 0.9);
check('t=0.9 is in the air phase', p9.phase === 'air', p9.phase + ' u=' + p9.u);
check('non-zero pitch angle at mid-air t=0.9, flip and yaw stay 0', Math.abs(p9.pitchDeg) > 30 && Math.abs(p9.pitchDeg) < 360 && p9.flipDeg === 0 && p9.yawDeg === 0, 'pitch ' + p9.pitchDeg.toFixed(1));
let prev = 0, mono = true, maxP = 0;
for (let t = tl.hold; t <= tl.hold + tl.air; t += 0.005) { const p = G.poseAt(imp, cfg, t); if (Math.abs(p.pitchDeg) + 1e-9 < prev) mono = false; prev = Math.abs(p.pitchDeg); maxP = Math.max(maxP, Math.abs(p.pitchDeg)); }
check('pitch grows monotonically through the air to 360', mono && Math.abs(maxP - 360) < 1, maxP.toFixed(1));
const M = G.math, top = R => G.deviceAxis(R, 1), sx = R => G.deviceAxis(R, 0);
const R0 = G.orientation(0, 0, 0), R90 = G.orientation(0, 0, 90), R180 = G.orientation(0, 0, 180), R360 = G.orientation(0, 0, 360);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
check('pitch keeps the SHORT axis fixed (rotation axis = device X)', [R90, R180, R360].every(R => dot(sx(R), sx(R0)) > 0.9999));
check('+90 pitch lifts the top edge straight up (end-over-end, not a sideways roll)', top(R90)[1] > 0.999, JSON.stringify(top(R90).map(v => +v.toFixed(3))));
check('180 pitch puts the screen face-down, 360 back to screen-up', G.deviceAxis(R180, 2)[1] < -0.999 && G.deviceAxis(R360, 2)[1] > 0.999);
check('a kickflip roll does NOT move about the short axis the same way (pitch differs from flip)', Math.abs(dot(sx(G.orientation(90, 0, 0)), sx(R0))) < 0.999 || Math.abs(top(G.orientation(90, 0))[1]) < 0.5);
check('existing tricks are unchanged by the new optional pitch argument', G.cssMatrix(G.orientation(123, -45)) === G.cssMatrix(G.orientation(123, -45, 0)));

console.log('== scoring note ==');
const sc = G.scoringInfo(cfg), f = cfg.fallbackPts;
check('scoring note stays crisp and explains clean / half / bail / streak', /clean catch/.test(sc.summary) && /half/.test(sc.summary) && /bail 0/.test(sc.summary) && /streak/.test(sc.summary));
check('scoring note mentions unlisted high-spin combos scaling with the live fallback points', !!sc.extra && sc.extra.includes('+' + f.perShove + ' pts per extra 180') && sc.extra.includes('+' + f.perFlip + ' pts per flip') && /900 Pop Shove-It/.test(sc.extra), sc.extra);
const cls = (fl, sh) => SG.classify({ yawDeg: sh * 180 * cfg.yawBacksideSign, flipDeg: fl * 360 * cfg.flipSign, pitchDeg: 0, tiltDeg: 0, airMs: 800 }, cfg).points;
check('examples in the note match the classifier (900 Pop Shove-It, 540 / 720 Kickflip)', sc.extra.includes('900 Pop Shove-It ' + cls(0, 5)) && sc.extra.includes('540 Kickflip ' + cls(1, 3)) && sc.extra.includes('720 Kickflip ' + cls(1, 4)), [cls(0,5), cls(1,3), cls(1,4)].join('/'));
check('scoring note uses no metric units', !/\b(cm|centimet|met(er|re)s?)\b/i.test(sc.summary + sc.extra));

console.log('== version / markup ==');
const html = rd('index.html');
const vge = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return true; };
check('version is 0.9.4 or later in config, title, version tag', vge(SG.VERSION, '0.9.4') && vge((/<title>[^<]*v([\d.]+)/.exec(html) || [])[1] || '0', '0.9.4') && vge((/id="ver" class="ver">v([\d.]+)/.exec(html) || [])[1] || '0', '0.9.4'), SG.VERSION);
const tags = [...html.matchAll(/\?v=([\d.]+)/g)].map(x => x[1]);
check('every ?v= cache-buster matches SG.VERSION (0.9.4 or later)', tags.length >= 10 && tags.every(v => v === SG.VERSION) && vge(SG.VERSION, '0.9.4'), [...new Set(tags)].join(','));
check('README documents v0.9.4', /## v0\.9\.4/.test(rd('README.md')));
check('pitch readout tile markup exists', /id="gPitchBox"/.test(html) && /PITCH &alpha; short axis/.test(html));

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
    console.log('== 390x844 list ==');
    await tap('#guideBtn');
    const card = JSON.parse(await ev("JSON.stringify((()=>{const c=document.querySelector('.gcard[data-id=\"impossible\"]'); if(!c) return null; const L=document.getElementById('guideList'); let g=c.previousElementSibling; while(g && !g.classList.contains('gh')) g=g.previousElementSibling;" +
      "return {pts:c.querySelector('.gpts').textContent.replace(/\\s+/g,' ').trim(), dataPts:+c.dataset.pts, badge:[...c.querySelectorAll('.gr span')].map(s=>s.textContent).join('|'), group:g&&g.textContent, diff:c.querySelector('.gd').innerText.replace(/\\s+/g,' '), w:c.getBoundingClientRect().width, lw:L.getBoundingClientRect().width, n:L.querySelectorAll('.gcard').length};})())"));
    check('Impossible card is in the Trick Guide list', !!card, JSON.stringify(card));
    check('Impossible card shows live 80 PTS', card && card.pts === '80 PTS' && card.dataPts === cfg.pitchRule.pts, card && card.pts);
    check('Impossible card has the PITCH 360 badge', card && /PITCH 360\u00B0/.test(card.badge), card && card.badge);
    check('Impossible card is under Flips and full width on phones', card && card.group === 'Flips' && Math.abs(card.w - card.lw) < 1, card && card.group);
    check('guide lists 22 cards', card && card.n === 22 && G.tricks.length === 22, card && String(card.n));
    const strip = await ev("(document.getElementById('guideScoring')||{}).innerText || ''");
    check('How scoring works strip includes the high-spin scaling line', /HOW SCORING WORKS/.test(strip) && /900 Pop Shove-It/.test(strip) && /\+20 pts per extra 180/.test(strip), strip.replace(/\n/g, ' '));

    console.log('== tap Impossible -> 3D detail ==');
    await tap('.gcard[data-id="impossible"]');
    check('tapping Impossible opens its 3D detail view', await ev("!document.getElementById('guideDetail').hidden && document.getElementById('guideList').hidden && document.getElementById('gName').textContent === 'Impossible'"));
    const det = JSON.parse(await ev("JSON.stringify({pts: document.getElementById('gPts').innerText.replace(/\\s+/g,' '), diff: document.getElementById('gDiff').innerText.replace(/\\s+/g,' '), pitchHidden: document.getElementById('gPitchBox').hidden, flipHidden: document.getElementById('gFlipBox').hidden, pitchLbl: document.getElementById('gPitchBox').querySelector('small').textContent, how: document.getElementById('gHow').innerText})"));
    check('detail shows BASE POINTS 80 PTS', /BASE POINTS/.test(det.pts) && /80 PTS/.test(det.pts), det.pts);
    check('detail shows the PITCH alpha short axis readout (flip readout hidden)', det.pitchHidden === false && det.flipHidden === true && /PITCH \u03B1 short axis/.test(det.pitchLbl), det.pitchLbl);
    check('how-to uses imperial inches and mentions end-over-end + pitch sensor value', /12 inches/.test(det.how) && /END-OVER-END/.test(det.how) && /pitch \u03B1 \+360\u00B0/.test(det.how) && !/\bcm\b/.test(det.how), det.how.replace(/\n/g, ' | '));
    await ev("SGGuide.seek('impossible', 0.9, false)"); await sleep(300);
    const mid = JSON.parse(await ev("JSON.stringify({t: SGGuide.state.t, pitch: document.getElementById('gPitchVal').textContent, tgt: document.getElementById('gPitchTgt').textContent, tf: document.getElementById('gPhone').style.transform, phase: document.getElementById('gPhase').textContent})"));
    const pv = parseFloat(mid.pitch.replace('\u2212', '-'));
    check('frozen at t=0.9 the pitch readout is non-zero and mid-turn', Math.abs(pv) > 30 && Math.abs(pv) < 360, JSON.stringify(mid));
    check('pitch readout target is +360', /\+360/.test(mid.tgt), mid.tgt);
    // the phone transform must differ from the flat rest pose by a rotation about the short axis: compare with t=0 (hold)
    await ev("SGGuide.seek('impossible', 0.05, false)"); await sleep(200);
    const rest = await ev("document.getElementById('gPhone').style.transform");
    check('phone 3D transform at mid-air differs from the rest pose (it really rotates)', rest !== mid.tf);
    const topMid = await ev("(()=>{const p=SG.guide.poseAt(SG.guide.find('impossible'), SG.DEFAULT_CONFIG, 0.9); const R=SG.guide.orientation(p.flipDeg,p.yawDeg,p.pitchDeg); return JSON.stringify(SG.guide.deviceAxis(R,1).map(v=>+v.toFixed(3)));})()");
    check('at t=0.9 the top edge has swung up and over (end-over-end): it now points toward the viewer instead of away', JSON.parse(topMid)[2] > 0.5, topMid);
    await ev("SGGuide.seek('kickflip', 0.9, false)"); await sleep(200);
    check('other tricks still show the flip readout, pitch readout hidden', await ev("document.getElementById('gPitchBox').hidden && !document.getElementById('gFlipBox').hidden"));
  } catch (e) { check('headless run completed without errors', false, e.stack); }
  ch.kill(); server.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
