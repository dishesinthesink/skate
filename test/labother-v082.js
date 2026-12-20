// v0.8.2: Lab 540/720 Pop Shove-It options + Other / mismatch / non-flip recording fix.
const fs = require('fs'), path = require('path'), http = require('http'), { spawn, execSync } = require('child_process');
const root = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok, extra) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); };
const ge = (a, b) => { for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; } return true; };

// ======================= unit checks =======================
const SG = globalThis.SG = {};
const cfgBase = require('../src/config.js');
require('../src/classifier.js');
const Engine = require('../src/engine.js');
const synth = require('../src/synth.js');

const expectedOpts = ['Frontside 360 Pop Shove-It', '540 Pop Shove-It', 'Frontside 540 Pop Shove-It', '720 Pop Shove-It', 'Frontside 720 Pop Shove-It', 'Other'];
for (const opt of expectedOpts) {
  check('SG.INTENDED_TRICKS includes ' + opt, SG.INTENDED_TRICKS.indexOf(opt) >= 0);
}
for (const [f, s, name] of [[0, 3, '540 Pop Shove-It'], [0, -3, 'Frontside 540 Pop Shove-It'], [0, 4, '720 Pop Shove-It'], [0, -4, 'Frontside 720 Pop Shove-It']]) {
  const cfg = JSON.parse(JSON.stringify(cfgBase));
  const throws = [];
  const e = new Engine(cfg, { onThrow: r => throws.push(r) });
  for (const x of synth.makeStream(synth.specForTrick(f, s, cfg, { seed: 77 }))) e.push(x);
  const got = throws[0] && throws[0].result && throws[0].result.name;
  check('engine classifies (' + f + ', ' + s + ') as ' + name, got === name, 'got ' + got);
  check('matchOf matches ' + name, SG.matchOf({ intended: name, detected: 'freefall', result: { name, landing: 'clean' } }) === 'MATCH');
}
{
  // learnFromThrows with non-flip / Other throws succeeds and preserves flipSign
  const spinItems = [1, 2, 3, 4, 5].map(() => ({ flipDeg: 8, yawDeg: -710, airMs: 420, airP80G: 0.35, minAG: 0.15, peakGamma: 1600, peakRoll: 90 }));
  const L1 = SG.learnFromThrows(spinItems, 'regular', '720 Pop Shove-It', 1);
  check('learnFromThrows: 5x 720 Pop Shove-It succeeds without error', !L1.error && L1.n === 5 && L1.flipSign === 1 && L1.flipMin == null && L1.ffEnterG != null, JSON.stringify(L1));
  const L2 = SG.learnFromThrows(spinItems, 'regular', 'Other', -1);
  check('learnFromThrows: 5x Other succeeds and keeps existing flipSign', !L2.error && L2.n === 5 && L2.flipSign === -1 && L2.flipMin == null, JSON.stringify(L2));
}
{
  const html = rd('index.html');
  const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js'));
  check('version 0.8.2 or later (numeric)', !!m && ge(m.slice(1, 4).map(Number), [0, 8, 2]), m && m.slice(1, 4).join('.'));
  const tags = [...html.matchAll(/\?v=([0-9.]+)/g)].map(x => x[1]);
  check('every ?v= cache-buster matches SG.VERSION', m && tags.length >= 13 && tags.every(x => x === m.slice(1, 4).join('.')), [...new Set(tags)].join(','));
  check('README documents v0.8.2', /## v0\.8\.2/.test(rd('README.md')));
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
  const port = 9600 + Math.floor(Math.random() * 90);
  const ch = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/chr-lab-v082-' + port, 'about:blank'], { stdio: 'ignore' });
  try {
    let tabs; for (let i = 0; i < 60; i++) { try { tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); if (tabs.find(t => t.type === 'page')) break; } catch (e) {} await sleep(150); }
    const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const pend = {}; const errors = [];
    ws.onmessage = e => { const d = JSON.parse(e.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } if (d.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300)); };
    const send = (mth, p = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: mth, params: p })); });
    await send('Runtime.enable'); await send('Page.enable');
    const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
    const J = async e => JSON.parse(await ev('JSON.stringify(' + e + ')'));
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } });

    await send('Page.navigate', { url }); await sleep(1500);
    await ev('localStorage.clear()');
    await send('Page.navigate', { url }); await sleep(2200);
    await ev("SGLab.openLab()"); await sleep(400);

    const opts = await J("[...document.getElementById('intentSel').options].map(o => o.value)");
    for (const opt of expectedOpts) {
      check('Lab dropdown (#intentSel) has ' + opt, opts.indexOf(opt) >= 0);
    }

    const setIntent = async val => { await ev("(()=>{const s=document.getElementById('intentSel'); s.value=" + JSON.stringify(val) + "; s.dispatchEvent(new Event('change'));})()"); await sleep(100); };
    const simTrick = async (f, s) => { await ev("(()=>{const cfg=SGApp.cfg; SGApp.engine.reset(); for (const x of SG.synth.makeStream(SG.synth.specForTrick(" + f + ", " + s + ", cfg, { seed: 42 }))) SGApp.engine.push(x);})()"); await sleep(250); };
    const simBail = async () => { await ev("(()=>{const cfg=SGApp.cfg; SGApp.engine.reset(); for (const x of SG.synth.makeStream(SG.synth.specForTrick(0, 0, cfg, { flip: 180 * cfg.flipSign, airMs: 500 }))) SGApp.engine.push(x);})()"); await sleep(250); };

    // ---- Other: Ollie + BAILED both record cleanly ----
    await setIntent('Other');
    await simTrick(0, 0); // Ollie
    let badge = await ev("document.querySelector('#verdict .match') && document.querySelector('#verdict .match').textContent");
    check('Other + Ollie: verdict badge says RECORDED (not no check)', badge === 'RECORDED', String(badge));
    await simBail(); // BAILED
    let payload = await J('SGLab.buildPayload(true)');
    check('Other: Ollie + BAILED both recorded in labThrows & upload payload', payload.throws.length === 2 && payload.throws[0].intended === 'Other' && payload.throws[0].result.name === 'Ollie' && payload.throws[1].intended === 'Other' && payload.throws[1].result.name === 'BAILED', JSON.stringify(payload.throws.map(t => [t.intended, t.result.name])));
    check('Other: tally shows 2/2 detected', /Other[\s\S]*2\/2 detected/.test(await ev("document.getElementById('tally').innerText")));

    // ---- 720 Pop Shove-It: mismatches (Ollie, BAILED) AND match (720 Pop Shove-It) all record ----
    await setIntent('720 Pop Shove-It');
    await simTrick(0, 0); // Ollie (mismatch)
    badge = await ev("document.querySelector('#verdict .match') && document.querySelector('#verdict .match').textContent");
    check('720 Pop Shove-It + Ollie mismatch: badge says MISS — recorded', /MISS.*recorded/i.test(String(badge)), String(badge));
    await simBail(); // BAILED (mismatch)
    await simTrick(0, 4); // actual 720 Pop Shove-It (match)
    badge = await ev("document.querySelector('#verdict .match') && document.querySelector('#verdict .match').textContent");
    check('720 Pop Shove-It + 720 Pop Shove-It: badge says MATCH', /^MATCH/.test(String(badge)), String(badge));
    payload = await J('SGLab.buildPayload(true)');
    const t720 = payload.throws.filter(t => t.intended === '720 Pop Shove-It');
    check('720 Pop Shove-It: all 3 throws (Ollie, BAILED, 720 Pop Shove-It) in upload payload', t720.length === 3 && t720.map(t => t.result.name).join(',') === 'Ollie,BAILED,720 Pop Shove-It', JSON.stringify(t720.map(t => t.result.name)));

    // ---- Guided calibration with Other / 720 Pop Shove-It counts non-flip throws ----
    await setIntent('Other');
    await ev("document.getElementById('calStart').click()"); await sleep(150);
    let calTxt = await ev("document.getElementById('calOut').textContent");
    check('Guided calibration with Other does not demand KICKFLIP', !/Throw KICKFLIP/i.test(calTxt), calTxt);
    for (let i = 0; i < 5; i++) await simTrick(0, 4);
    const onDots = await ev("document.querySelectorAll('#calProg span.on').length");
    calTxt = await ev("document.getElementById('calOut').textContent");
    check('Guided calibration with Other counts all 5 non-flip throws and learns', onDots === 5 && /^LEARNED/.test(calTxt), 'dots=' + onDots + ' ' + calTxt.slice(0, 80));

    // ---- Shake-to-Undo cleanliness preserved when closing Lab ----
    await ev('SG.nav.toGame()'); await sleep(500);
    check('closing Lab leaves no focused text field', !(await ev('SG.shakeUndo.isTextField(document.activeElement)')));
    check('no uncaught page errors', errors.length === 0, errors.join(' | '));
  } catch (e) { check('browser checks ran without errors', false, String(e && e.stack || e)); }
  ch.kill(); server.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
