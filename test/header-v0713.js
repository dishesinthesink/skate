// v0.7.13: the top bar must fit 5-6 digit scores without pushing the gear off the right edge, with no horizontal overflow.
// Loads the real page in headless Chrome (skips with a notice if Chrome is not installed). Run: node test/header-v0713.js
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn, execSync } = require('child_process');
const root = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

// ---- static checks ----
const css = rd('style.css'), app = rd('app.js'), html = rd('index.html');
check('html/body: overflow-x hidden, width/max-width 100%', /html,body\{overflow-x:hidden;max-width:100%;width:100%\}/.test(css));
check('main screen clips horizontal overflow', /#screen\.screen\{max-width:100%;overflow-x:hidden\}/.test(css));
check('score uses tabular numerals', /\.stat span\{font-variant-numeric:tabular-nums\}/.test(css));
check('long scores step down in size (5, 6, 7+ digits)', /header\[data-score-digits="5"\] #score\{font-size:/.test(css) && /header\[data-score-digits="6"\] #score\{font-size:/.test(css) && /header\[data-score-digits="7"\] #score/.test(css));
check('app.js tracks score / streak digit counts on the header', /function fitHeader\(\)/.test(app) && /hd\.dataset\.scoreDigits/.test(app) && /MutationObserver\(fitHeader\)/.test(app));
check('viewport meta still locks the scale (v0.7.12)', /<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">/.test(html));
const ge = (v, min) => { for (let i = 0; i < 3; i++) { if (v[i] !== min[i]) return v[i] > min[i]; } return true; };
const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js'));
check('version 0.7.13 or later (numeric)', !!m && ge(m.slice(1, 4).map(Number), [0, 7, 13]), m && m.slice(1, 4).join('.'));
const vs = [...html.matchAll(/(?:\?v=|>v|Toss v)(\d+)\.(\d+)\.(\d+)/g)].map(x => x.slice(1, 4).map(Number));
check('index.html version labels / cache-busters are 0.7.13 or later (numeric)', vs.length >= 10 && vs.every(v => ge(v, [0, 7, 13])), vs.length + ' found');

// ---- layout checks in headless Chrome ----
let chrome = null;
for (const c of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) { try { execSync('command -v ' + c, { stdio: 'ignore' }); chrome = c; break; } catch (e) {} }
if (!chrome) { console.log('SKIP layout checks: no Chrome/Chromium found'); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(res);
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PAD = 4;   // gear must end at least 4 px inside the right edge

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const port = 9300 + Math.floor(Math.random() * 90);
  const ch = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`, `--user-data-dir=/tmp/chr-hdr-v0713-${port}`, 'about:blank'], { stdio: 'ignore' });
  try {
    let tabs; for (let i = 0; i < 60; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.find(t => t.type === 'page')) break; } catch (e) {} await sleep(150); }
    const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const pend = {};
    ws.onmessage = e => { const d = JSON.parse(e.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } };
    const send = (mth, p = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: mth, params: p })); });
    await send('Runtime.enable'); await send('Page.enable');
    const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };

    const cases = [
      [390, 844, 0, 0], [390, 844, 72590, 8], [390, 844, 123456, 99],
      [375, 667, 0, 0], [375, 667, 72590, 8], [375, 667, 123456, 99],
      [360, 740, 72590, 8], [360, 740, 123456, 99], [393, 852, 72590, 8]
    ];
    for (const [W, H, score, streak] of cases) {
      await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true });
      await send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
      await send('Page.navigate', { url }); await sleep(1200);
      // saved score, as on Dillon's phone: reload so the page loads it from localStorage
      await ev(`localStorage.setItem('skatephone.v1', JSON.stringify({ axesVer: 3, score: ${score}, best: 0, throws: [] }))`);
      await send('Page.navigate', { url }); await sleep(2200);
      await ev(`document.getElementById('streak').textContent = '${streak}'`); await sleep(150);
      const j = JSON.parse(await ev(`(() => {
        const R = s => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
        const T = s => { const g = document.createRange(); g.selectNodeContents(document.querySelector(s)); const b = g.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
        const gear = document.getElementById('gear'), hit = document.elementFromPoint(gear.getBoundingClientRect().left + 22, gear.getBoundingClientRect().top + 22);
        return JSON.stringify({ inner: innerWidth, docSW: document.documentElement.scrollWidth, bodySW: document.body.scrollWidth,
          scoreText: document.getElementById('score').textContent, digits: document.querySelector('header').dataset.scoreDigits, fs: getComputedStyle(document.getElementById('score')).fontSize,
          items: { SCORE: T('#score'), STREAK: R('.stat + .stat'), version: R('#ver'), 'TRICK GUIDE': R('#guideBtn'), LAB: R('#labBtn') },
          streakText: T('#streak'), gear: R('#gear'), gearHit: hit ? (hit.closest('#gear') ? 'gear' : hit.id || hit.tagName) : 'none',
          scale: visualViewport ? visualViewport.scale : 1 });
      })()`));
      const tag = `${W}x${H} score ${score} streak ${streak}`;
      check(`${tag}: saved score loaded`, j.scoreText === String(score) && j.digits === String(String(score).length), `shown ${j.scoreText}, digits ${j.digits}, ${j.fs}`);
      check(`${tag}: no horizontal overflow (scrollWidth <= innerWidth)`, j.docSW <= j.inner && j.bodySW <= j.inner, `doc ${j.docSW}, body ${j.bodySW}, inner ${j.inner}`);
      check(`${tag}: gear right edge inside the screen with >= ${PAD} px padding`, j.gear.r <= j.inner - PAD && j.gear.l >= 0, `gear ${j.gear.l.toFixed(1)}-${j.gear.r.toFixed(1)}, inner ${j.inner}`);
      check(`${tag}: gear is fully tappable (hit test at its centre)`, j.gearHit === 'gear', j.gearHit);
      const overlaps = [];
      for (const [name, b] of Object.entries(j.items)) {
        const ox = Math.min(b.r, j.gear.r) - Math.max(b.l, j.gear.l), oy = Math.min(b.b, j.gear.b) - Math.max(b.t, j.gear.t);
        if (ox > 0.5 && oy > 0.5) overlaps.push(name);
        if (b.r > j.gear.l + 0.5) overlaps.push(name + ' not left of gear');
      }
      check(`${tag}: gear does not overlap LAB, TRICK GUIDE, version, STREAK or SCORE`, overlaps.length === 0, overlaps.join(', '));
      const order = [j.items.SCORE, j.streakText, j.items.version, j.items['TRICK GUIDE'], j.items.LAB];
      let ordered = true; for (let i = 1; i < order.length; i++) if (order[i].l < order[i - 1].r - 0.5) ordered = false;
      check(`${tag}: SCORE, STREAK, version, TRICK GUIDE, LAB stay in order without overlap`, ordered,
        order.map(b => b.l.toFixed(0) + '-' + b.r.toFixed(0)).join(' | '));
      check(`${tag}: page not scaled (visualViewport.scale == 1)`, Math.abs(j.scale - 1) < 0.001, String(j.scale));
    }
  } catch (e) { check('layout checks ran without errors', false, String(e && e.message || e)); }
  ch.kill(); server.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
