// v0.8.1: iOS "Shake to Undo" mitigation.
//  - static: text-field audit, shakeundo.js loaded before nav.js, version
//  - headless Chrome 390x844: lobby has no text inputs until EDIT NAMES; renaming works; START MATCH / leaving unmounts and blurs
//    the inputs; ready / countdown / recording / match phases have zero text fields mounted and no focused text input;
//    free-skate START and overlay switches blur a focused text field and clear selection; beforeinput historyUndo is prevented
//    while playing (and not while idle / typing).
const fs = require('fs'), path = require('path'), http = require('http'), { spawn, execSync } = require('child_process');
const root = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok, extra) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); };
const ge = (a, b) => { for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; } return true; };

// ---- static ----
const html = rd('index.html'), ui = rd('skate-mode-ui.js'), su = rd('shakeundo.js'), nav = rd('src/nav.js');
const inputs = [...html.matchAll(/<(input|textarea)\b[^>]*>/gi)].map(m => m[0]);
const textInputs = inputs.filter(s => !/type="(checkbox|radio|button|submit|range)"/i.test(s));
check('audit: index.html text fields are only the Lab upload textarea (readonly)', textInputs.length === 1 && /id="uploadUrl"/.test(textInputs[0]) && /readonly/.test(textInputs[0]), textInputs.join(' '));
check('audit: no contenteditable in index.html', !/contenteditable/i.test(html));
check('audit: S.K.A.T.E. name inputs exist only in the lobby edit view markup', (ui.match(/<input id="skName/g) || []).length === 2 && /editingNames\s*\?/.test(ui));
check('shakeundo.js is loaded before nav.js', html.indexOf('shakeundo.js') > 0 && html.indexOf('shakeundo.js') < html.indexOf('src/nav.js'));
check('nav.js releases text focus on overlay open and close', /releaseText\(\)/.test(nav) && /SG\.shakeUndo\.release/.test(nav));
check('beforeinput guard cancels historyUndo / historyRedo', /historyUndo/.test(su) && /historyRedo/.test(su) && /preventDefault/.test(su));
check('free-skate START releases text focus', /sg-started/.test(su));
{
  const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js'));
  check('version 0.8.1 or later (numeric)', !!m && ge(m.slice(1, 4).map(Number), [0, 8, 1]), m && m.slice(1, 4).join('.'));
  const tags = [...html.matchAll(/\?v=([0-9.]+)/g)].map(x => x[1]);
  check('every ?v= cache-buster matches SG.VERSION (incl. shakeundo.js)', m && tags.length >= 13 && tags.every(x => x === m.slice(1, 4).join('.')), [...new Set(tags)].join(','));
  check('README documents v0.8.1', /## v0\.8\.1/.test(rd('README.md')));
}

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
  const ch = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/chr-shake-v081-' + port, 'about:blank'], { stdio: 'ignore' });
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
    await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const center = sel => J('(()=>{const b=document.querySelector(' + JSON.stringify(sel) + '); if(!b) return null; b.scrollIntoView({block:"center"}); const r=b.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}})()');
    const tap = async sel => { const c = await center(sel); if (!c) throw new Error('no element ' + sel);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] }); await sleep(60);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(150); };
    const typeInto = async (sel, text) => { await tap(sel); await ev("(()=>{const e=document.querySelector(" + JSON.stringify(sel) + "); e.focus(); e.select();})()");
      for (const chh of text) { await send('Input.dispatchKeyEvent', { type: 'keyDown', text: chh, key: chh }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: chh }); } await sleep(100); };
    const phase = () => ev('SGSkateUI.phase()');
    const FIELDS = 'input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, [contenteditable]:not([contenteditable=false])';
    // text fields mounted in the S.K.A.T.E. overlay + page-wide focus state
    const fields = () => J("(()=>{const a=document.activeElement; return {skate: document.querySelectorAll('#skateMode " + FIELDS.split(', ').join(", #skateMode ") + "').length, page: document.querySelectorAll('" + FIELDS + "').length, active: a ? (a.id || a.tagName) : null, activeText: SG.shakeUndo.isTextField(a), sel: String(window.getSelection ? window.getSelection() : '')}})()");
    const undoEvent = () => ev("(()=>{const t=document.activeElement && document.activeElement !== document.body ? document.activeElement : document; const e=new InputEvent('beforeinput',{inputType:'historyUndo',bubbles:true,cancelable:true}); t.dispatchEvent(e); return e.defaultPrevented;})()");

    await send('Page.navigate', { url }); await sleep(1500); await ev('localStorage.clear()'); await send('Page.navigate', { url }); await sleep(2500);
    let f = await fields();
    check('fresh load: no text field focused', !f.activeText, JSON.stringify(f));
    check('fresh load: only the Lab upload textarea is mounted (hidden, readonly)', f.page === 1 && (await ev("document.getElementById('uploadUrl').readOnly")), JSON.stringify(f));

    // ---- lobby: chips, no inputs until EDIT NAMES ----
    await tap('#skateBtn'); await sleep(500);
    f = await fields();
    check('lobby: zero text inputs mounted before EDIT NAMES', (await phase()) === 'lobby' && f.skate === 0, JSON.stringify(f));
    check('lobby: shows Player 1 / Player 2 chips and EDIT NAMES', (await ev("document.querySelectorAll('#skBody .sknamechip').length")) === 2 && /EDIT NAMES/.test(await ev("document.getElementById('skBody').innerText")));

    await tap('[data-act=editnames]'); await sleep(200);
    f = await fields();
    check('EDIT NAMES mounts the two name inputs', f.skate === 2, JSON.stringify(f));
    await typeInto('#skName0', 'Dillon');
    await typeInto('#skName1', 'Sam');
    check('typing renames the players (live)', JSON.stringify((await J('SGSkateUI.state()')).players.map(p => p.name)) === '["Dillon","Sam"]', JSON.stringify((await J('SGSkateUI.state()')).players));
    check('while editing, a name input is focused', await ev("SG.shakeUndo.isTextField(document.activeElement)"));
    await tap('[data-act=donenames]'); await sleep(200);
    f = await fields();
    check('DONE: inputs blurred and unmounted, chips show the new names', f.skate === 0 && !f.activeText && /Dillon/.test(await ev("document.getElementById('skBody').innerText")) && /Sam/.test(await ev("document.getElementById('skBody').innerText")), JSON.stringify(f));

    // edit again, then START MATCH straight from the editing view
    await tap('[data-act=editnames]'); await sleep(200);
    await typeInto('#skName1', 'Sammy');
    await tap('[data-act=start]'); await sleep(300);
    f = await fields();
    check('START MATCH from the edit view: inputs blurred and unmounted', (await phase()) === 'ready' && f.skate === 0 && !f.activeText, JSON.stringify(f));
    check('renamed players kept after start', JSON.stringify((await J('SGSkateUI.state()')).players.map(p => p.name)) === '["Dillon","Sammy"]', JSON.stringify((await J('SGSkateUI.state()')).players));
    check('ready: scoreboard shows the new names', /DILLON/i.test(await ev("document.getElementById('skBoard').innerText")));

    // ---- phases ----
    const noFields = async label => { const x = await fields(); check(label + ': zero text fields in S.K.A.T.E., no focused text input', x.skate === 0 && !x.activeText, JSON.stringify(x)); };
    await noFields('ready');
    await ev('SGSkateUI.timing.countMs = 400');
    await tap('[data-act=ready]'); await sleep(200);
    check('countdown running', (await phase()) === 'countdown');
    await noFields('countdown');
    check('countdown: beforeinput historyUndo prevented', (await undoEvent()) === true);
    await sleep(1200);
    check('recording running', (await phase()) === 'recording', await phase());
    await noFields('recording');
    check('recording: beforeinput historyUndo prevented', (await undoEvent()) === true);
    await ev("document.getElementById('simSel').value='5'; document.getElementById('simGo').click()"); await sleep(250);
    await ev("(()=>{const b=document.querySelector('#skBanners .skbanner'); SGSkateUI.pickBanner(+b.dataset.id);})()"); await sleep(100);
    await ev("SGSkateUI.act('submit')"); await sleep(200);
    check('set submitted -> result', (await phase()) === 'result', await phase());
    await noFields('result');
    await ev("SGSkateUI.act('next')"); await sleep(150);
    check('Player 2 match ready', (await phase()) === 'ready' && (await J('SGSkateUI.state()')).role === 'match');
    await noFields('match ready');
    await tap('[data-act=ready]'); await sleep(1500);
    check('match recording', (await phase()) === 'recording', await phase());
    await noFields('match recording');
    check('match recording: beforeinput historyUndo prevented', (await undoEvent()) === true);

    // closing mid-window: nothing left mounted / focused
    await ev('history.back()'); await sleep(700);
    f = await fields();
    check('closing S.K.A.T.E.: overlay hidden, no text field mounted in it, none focused', (await ev("document.getElementById('skateMode').hidden")) && f.skate === 0 && !f.activeText, JSON.stringify(f));

    // reopening to lobby after New Match: still chips only
    await sleep(1600);
    await tap('#skateBtn'); await sleep(500);
    await ev("window.confirm = () => true; SGSkateUI.act('new')"); await sleep(200);
    f = await fields();
    check('New Match -> lobby with chips only (no inputs)', (await phase()) === 'lobby' && f.skate === 0, JSON.stringify(f));
    // edit, then close the overlay while editing
    await tap('[data-act=editnames]'); await sleep(200);
    await typeInto('#skName0', 'Al');
    await tap('#skBack'); await sleep(700);
    f = await fields();
    check('closing while editing names: inputs removed from the DOM, focus released', (await ev("document.getElementById('skateMode').hidden")) && f.skate === 0 && !f.activeText, JSON.stringify(f));
    await sleep(100);
    await tap('#skateBtn'); await sleep(500);
    f = await fields();
    check('reopened lobby: chips only, renamed "Al" kept', f.skate === 0 && /Al/.test(await ev("document.getElementById('skBody').innerText")), JSON.stringify(f));
    await tap('#skBack'); await sleep(700);

    // ---- Lab upload textarea focused + selection, then free-skate START ----
    await ev("SG.nav.push('lab')"); await sleep(400);
    await ev("(()=>{const t=document.getElementById('uploadUrl'); t.closest('[hidden]') && (t.closest('[hidden]').hidden = false); t.value='https://example.test/x'; t.focus(); t.select(); })()");
    check('setup: Lab textarea focused with its text selected', (await ev("document.activeElement.id")) === 'uploadUrl' && (await ev("(()=>{const t=document.getElementById('uploadUrl'); return t.selectionEnd - t.selectionStart;})()")) > 0);
    await ev('SGApp.start()'); await sleep(300);
    f = await fields();
    check('free-skate START blurs the focused text field', (await ev('SGApp.isRunning()')) && !f.activeText && f.active !== 'uploadUrl', JSON.stringify(f));
    check('free-skate START clears text selection', f.sel === '', JSON.stringify(f.sel));
    check('free skate running: beforeinput historyUndo prevented', (await undoEvent()) === true);
    const redo = await ev("(()=>{const e=new InputEvent('beforeinput',{inputType:'historyRedo',bubbles:true,cancelable:true}); document.dispatchEvent(e); return e.defaultPrevented;})()");
    check('free skate running: beforeinput historyRedo prevented', redo === true);

    // ---- overlay switches blur a focused text field ----
    await ev('SG.nav.toGame()'); await sleep(700);
    await ev("(()=>{const t=document.getElementById('uploadUrl'); t.focus();})()");
    await ev("SG.nav.push('lab')"); await sleep(400);
    check('opening the Lab blurs a focused text field', (await ev("document.activeElement.id")) !== 'uploadUrl', await ev("document.activeElement.id || document.activeElement.tagName"));
    await ev("(()=>{const t=document.getElementById('uploadUrl'); t.focus(); t.select();})()");
    await ev('history.back()'); await sleep(700);
    f = await fields();
    check('closing the Lab (Back) blurs the upload textarea and clears its selection', f.active !== 'uploadUrl' && (await ev("(()=>{const t=document.getElementById('uploadUrl'); return t.selectionStart === t.selectionEnd;})()")), JSON.stringify(f));
    await ev("(()=>{const t=document.getElementById('uploadUrl'); t.focus();})()");
    await ev("SG.nav.push('guide')"); await sleep(400);
    check('opening the Trick Guide blurs a focused text field', (await ev("document.activeElement.id")) !== 'uploadUrl');
    await ev('history.back()'); await sleep(700);

    // Settings sheet (gear) has only checkboxes / selects; opening it must not focus a text field
    await tap('#gear'); await sleep(200);
    f = await fields();
    check('Settings open: no text field focused', !f.activeText, JSON.stringify(f));

    check('no uncaught page errors', errors.length === 0, errors.join(' | '));
  } catch (e) { check('browser checks ran without errors', false, String(e && e.stack || e)); }
  ch.kill(); server.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
