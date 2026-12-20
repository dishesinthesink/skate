// v0.8.4: S.K.A.T.E. Easy / Medium / Hard difficulties + consistent trick names.
//  - pure state machine: difficulty -> tricksRequired (1/2/3), submitSet / submitMatch with N distinct landed attempts,
//    order-independent multiset matching, duplicates, partial match -> letter, time-up with < N landed, JSON round trip,
//    v0.8.0 saved-match hydration, legacy trick names ("360 Shove-It") canonicalised to "360 Pop Shove-It".
//  - name consistency: rules, TRICK_NAMES, INTENDED_TRICKS, Trick Guide and classifier fallbacks all use one canonical name.
//  - headless Chrome 390x844: lobby selector, Hard flow (set 3 tricks, match all 3 with the checklist turning green),
//    Medium partial match -> letter, time-up with too few tricks, Easy unchanged.
const fs = require('fs'), path = require('path'), http = require('http'), { spawn, execSync } = require('child_process');
const root = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok, extra) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : '')); };
const ge = (a, b) => { for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; } return true; };

const SG = globalThis.SG = {};
require('../src/config.js'); require('../src/classifier.js'); require('../src/guide.js');
const M = require('../src/skate-mode.js');
const L = name => ({ name, landing: 'clean', airMs: 650 });
const B = () => ({ name: 'BAILED', landing: 'bail', airMs: 600, attempt: 'Kickflip' });
function begin(s, names) { s = M.beginCountdown(s); s = M.go(s); for (const n of names) s = M.addAttempt(s, typeof n === 'string' ? L(n) : n); return s; }
const idsByName = (s, names) => names.map(n => { const a = s.attempts.find(x => x.name === n && x.landing !== 'bail' && !ids_used.has(x.id)); ids_used.add(a.id); return a.id; });
let ids_used = new Set();
function pick(s, names) { ids_used = new Set(); for (const id of idsByName(s, names)) s = M.select(s, id); return s; }
function ids(s, names) { ids_used = new Set(); return idsByName(s, names); }

// ======================= difficulty setup =======================
{
  let s = M.create();
  check('default difficulty is easy (1 trick)', s.difficulty === 'easy' && s.tricksRequired === 1 && M.required(s) === 1);
  check('badge text: EASY · 1 TRICK', M.difficultyBadge(s) === 'EASY · 1 TRICK', M.difficultyBadge(s));
  s = M.setDifficulty(s, 'medium');
  check('lobby: Medium -> 2 tricks', s.difficulty === 'medium' && s.tricksRequired === 2 && M.difficultyBadge(s) === 'MEDIUM · 2 TRICKS');
  s = M.setDifficulty(s, 'hard');
  check('lobby: Hard -> 3 tricks', s.difficulty === 'hard' && s.tricksRequired === 3 && M.difficultyBadge(s) === 'HARD · 3 TRICKS');
  check('unknown difficulty ignored', M.setDifficulty(s, 'insane').difficulty === 'hard');
  const started = M.start(s);
  check('difficulty cannot change after the match starts', M.setDifficulty(started, 'easy').difficulty === 'hard');
  check('New Match keeps names and difficulty', (() => { const r = M.reset(M.setNames(started, 'Dillon', 'Sam')); return r.phase === 'lobby' && r.difficulty === 'hard' && r.players[0].name === 'Dillon'; })());
  check('create(names, difficulty) accepts a difficulty', M.create(['A', 'B'], 'medium').tricksRequired === 2 && M.create(['A', 'B'], 'bogus').difficulty === 'easy');
}

// ======================= Easy = original single-trick game =======================
{
  let s = M.start(M.create());
  s = begin(s, ['Kickflip', 'Heelflip']);
  s = M.select(s, s.attempts[0].id);
  s = M.select(s, s.attempts[1].id);
  check('Easy: tapping another banner switches the single selection', s.selectedIds.length === 1 && s.selected === s.attempts[1].id);
  s = M.submit(s);
  check('Easy: set -> challenge Heelflip', s.result.type === 'set' && s.challenge === 'Heelflip' && s.turn === 1 && s.role === 'match');
  s = M.nextTurn(s); s = begin(s, ['Heelflip']);
  s = M.submitSet(s, [s.attempts[0].id]);
  check('Easy: submitSet is rejected in the match role', s.phase === 'recording');
  s = M.select(s, s.attempts[0].id); s = M.submit(s);
  check('Easy: clean match', s.result.type === 'matched' && s.players.every(p => p.letters === 0));
}

// ======================= Hard: set 3, match 3 in any order =======================
{
  let s = M.start(M.setDifficulty(M.create(['Dillon', 'Sam']), 'hard'));
  check('Hard ready label: "Dillon — Set 3 tricks"', M.turnLabel(s) === 'Dillon — Set 3 tricks', M.turnLabel(s));
  s = begin(s, ['Varial Heelflip', B(), 'Laser Flip', '360 Shove-It', 'Kickflip']);
  check('legacy "360 Shove-It" attempt stored as canonical "360 Pop Shove-It"', s.attempts[3].name === '360 Pop Shove-It', s.attempts[3].name);
  const three = ids(s, ['Varial Heelflip', 'Laser Flip', '360 Pop Shove-It']);
  check('Hard: submitSet with 2 ids rejected', M.submitSet(s, three.slice(0, 2)) === s);
  check('Hard: submitSet with 4 ids rejected', M.submitSet(s, three.concat(ids(s, ['Kickflip']))) === s);
  check('Hard: duplicate ids rejected', M.submitSet(s, [three[0], three[0], three[1]]) === s);
  check('Hard: a bail cannot be part of the set', M.submitSet(s, [three[0], three[1], s.attempts[1].id]) === s);
  s = pick(s, ['Varial Heelflip']);
  s = M.select(s, three[1]); s = M.select(s, three[2]);
  check('Hard: selection badges follow tap order 1,2,3', JSON.stringify(s.selectedIds) === JSON.stringify(three), JSON.stringify(s.selectedIds));
  const four = M.select(s, ids(s, ['Kickflip'])[0]);
  check('Hard: a 4th banner tap is ignored while 3 are selected', four.selectedIds.length === 3);
  s = M.select(s, three[1]);
  check('Hard: tapping a selected banner deselects it', s.selectedIds.length === 2 && !s.selectedIds.includes(three[1]));
  s = M.select(s, three[1]);
  s = M.submit(s);
  const sameSet = (a, b) => JSON.stringify(a.slice().sort()) === JSON.stringify(b.slice().sort());
  check('Hard: set submitted with 3 tricks', s.phase === 'result' && s.result.type === 'set' && sameSet(s.challengeTricks, ['Varial Heelflip', 'Laser Flip', '360 Pop Shove-It']), JSON.stringify(s.result));
  check('Hard: result lists all tricks', s.result.trick.split(' · ').length === 3 && ['VARIAL HEELFLIP', 'LASER FLIP', '360 POP SHOVE-IT'].every(n => s.result.trick.toUpperCase().includes(n)) && s.turn === 1 && s.role === 'match', s.result.trick);
  s = M.nextTurn(s);
  check('Hard match label lists all targets', /^Sam — Match: /.test(M.turnLabel(s)) && ['VARIAL HEELFLIP', 'LASER FLIP', '360 POP SHOVE-IT'].every(n => M.turnLabel(s).includes(n)), M.turnLabel(s));
  s = begin(s, ['360 Pop Shove-It', 'Kickflip', 'Laser Flip', 'Varial Heelflip']);
  check('Hard: match flags on banners that match any target', s.attempts[0].match && !s.attempts[1].match && s.attempts[2].match && s.attempts[3].match);
  const rt = M.fromJSON(M.toJSON(s));
  check('toJSON / fromJSON round trip keeps difficulty + challenge list', JSON.stringify(rt) === JSON.stringify(s) && rt.difficulty === 'hard' && rt.challengeTricks.length === 3);
  s = pick(s, ['360 Pop Shove-It', 'Laser Flip', 'Varial Heelflip']);
  check('multiset: same tricks in a different order is a full match', M.multisetMatch(M.selectedAttempts(s).map(a => a.name), M.challengeList(s)));
  s = M.submit(s);
  check('Hard: clean match in different order -> no letter, matcher sets next', s.result.type === 'matched' && s.players.every(p => p.letters === 0) && s.setter === 1 && s.role === 'set' && s.challengeTricks.length === 0, JSON.stringify(s.result));
  check('Hard: matched result lists the tricks', sameSet(s.result.tricks, ['Varial Heelflip', 'Laser Flip', '360 Pop Shove-It']));
}
// partial match -> letter
{
  let s = M.start(M.setDifficulty(M.create(), 'hard'));
  s = begin(s, ['Varial Heelflip', 'Laser Flip', '360 Pop Shove-It']); s = pick(s, ['Varial Heelflip', 'Laser Flip', '360 Pop Shove-It']); s = M.submit(s); s = M.nextTurn(s);
  s = begin(s, ['Varial Heelflip', 'Laser Flip', 'Kickflip']); s = pick(s, ['Varial Heelflip', 'Laser Flip', 'Kickflip']); s = M.submit(s);
  check('Hard: 2 of 3 matched -> defender gets S', s.result.type === 'letter' && s.result.letter === 'S' && s.players[1].letters === 1 && s.setter === 0 && s.turn === 0, JSON.stringify(s.result));
  check('Hard: letter result records submitted + target lists', JSON.stringify(s.result.submittedTricks) === JSON.stringify(['Varial Heelflip', 'Laser Flip', 'Kickflip']) && s.result.tricks.length === 3);
  check('Hard: submitMatch with too few ids rejected (still recording) ', (() => { let t = M.start(M.setDifficulty(M.create(), 'hard')); t = begin(t, ['Ollie']); t = pick(t, ['Ollie']); t = M.submit(t); t = M.nextTurn(t); t = begin(t, ['Ollie', 'Kickflip']); return M.submitMatch(t, ids(t, ['Ollie'])) === t; })());
}
// duplicates
{
  let s = M.start(M.setDifficulty(M.create(), 'medium'));
  s = begin(s, ['Kickflip', 'Kickflip']); s = pick(s, ['Kickflip', 'Kickflip']);
  check('Medium: two distinct Kickflip attempts can both be selected', s.selectedIds.length === 2);
  s = M.submit(s);
  check('Medium: set [Kickflip, Kickflip]', JSON.stringify(s.challengeTricks) === JSON.stringify(['Kickflip', 'Kickflip']));
  s = M.nextTurn(s); s = begin(s, ['Kickflip', 'Heelflip']); s = pick(s, ['Kickflip', 'Heelflip']); s = M.submit(s);
  check('Medium: one Kickflip + Heelflip does not match two Kickflips -> letter', s.result.type === 'letter' && s.players[1].letters === 1);
  s = M.nextTurn(s);
  s = begin(s, ['Kickflip', 'Kickflip']); s = pick(s, ['Kickflip', 'Kickflip']); s = M.submit(s); s = M.nextTurn(s);
  s = begin(s, ['Kickflip', 'Kickflip', 'Ollie']); s = pick(s, ['Kickflip', 'Kickflip']); s = M.submit(s);
  check('Medium: two separate landed Kickflips match two Kickflips', s.result.type === 'matched', JSON.stringify(s.result));
  check('coverTargets: duplicates consume one landed trick each', JSON.stringify(M.coverTargets(['Kickflip', 'Kickflip'], ['Kickflip'])) === '[true,false]');
  check('multisetMatch is case / spacing / hyphen insensitive', M.multisetMatch(['kickflip', 'LASER  FLIP'], ['Kickflip', 'Laser Flip']));
  check('multisetMatch treats legacy and canonical shove names as equal', M.multisetMatch(['360 Shove-It', 'Frontside Shove-It'], ['360 Pop Shove-It', 'Frontside Pop Shove-It']));
}
// single id compatibility
{
  let s = M.start(M.create());
  s = begin(s, ['Ollie']);
  s = M.submitSet(s, s.attempts[0].id);
  check('submitSet accepts a single id on Easy', s.result && s.result.type === 'set' && s.challenge === 'Ollie');
}

// ======================= time-up =======================
{
  let s = M.start(M.setDifficulty(M.create(), 'hard'));
  s = begin(s, ['Kickflip', 'Heelflip', 'Ollie', 'Pop Shove-It']); s = M.timeUp(s);
  check('Hard: time-up with >= 3 landed -> review (banners stay selectable)', s.phase === 'review');
  s = M.start(M.setDifficulty(M.create(), 'hard'));
  s = begin(s, ['Kickflip', B(), 'Heelflip']); s = M.timeUp(s);
  check('Hard: time-up with 2 of 3 landed while setting -> failed set, landed/need recorded, set passes', s.phase === 'result' && s.result.type === 'failedSet' && s.result.landed === 2 && s.result.need === 3 && s.turn === 1 && s.setter === 1 && s.players.every(p => p.letters === 0), JSON.stringify(s.result));
  s = M.retrySet(s);
  check('Try Again -> same setter sets again', s.phase === 'ready' && s.turn === 0 && s.role === 'set');
  s = M.start(M.setDifficulty(M.create(), 'medium'));
  s = begin(s, []); s = M.timeUp(s);
  check('Medium: time-up with nothing landed -> failed set (classic)', s.result.type === 'failedSet' && s.turn === 1);

  // defender
  s = M.start(M.setDifficulty(M.create(), 'hard'));
  s = begin(s, ['Kickflip', 'Heelflip', 'Ollie']); s = pick(s, ['Kickflip', 'Heelflip', 'Ollie']); s = M.submit(s); s = M.nextTurn(s);
  s = begin(s, ['Kickflip', 'Heelflip', 'Ollie']); s = M.timeUp(s);
  check('Hard: defender time-up with 3 landed -> review', s.phase === 'review');
  s = M.start(M.setDifficulty(M.create(), 'hard'));
  s = begin(s, ['Kickflip', 'Heelflip', 'Ollie']); s = pick(s, ['Kickflip', 'Heelflip', 'Ollie']); s = M.submit(s); s = M.nextTurn(s);
  s = begin(s, ['Kickflip', 'Heelflip']); s = M.timeUp(s);
  check('Hard: defender time-up with 2 of 3 landed -> letter', s.result.type === 'letter' && s.result.landed === 2 && s.result.need === 3 && s.players[1].letters === 1 && s.turn === 0, JSON.stringify(s.result));
  // review "no match" / "pass set"
  s = M.start(M.setDifficulty(M.create(), 'medium'));
  s = begin(s, ['Kickflip', 'Heelflip']); s = M.timeUp(s); s = M.noTrick(s, true);
  check('Medium review: Pass set -> failed set, other player sets', s.result.type === 'failedSet' && s.turn === 1);
}

// ======================= backward compatibility =======================
{
  const v080 = { schema: 1, mode: 'local', players: [{ name: 'Dillon', letters: 1 }, { name: 'Sam', letters: 0 }], setter: 0, turn: 1, role: 'match',
    challenge: '720 Shove-It', phase: 'ready', started: true, attempts: [], attemptSeq: 0, selected: null, result: null, winner: null,
    log: [{ turnNo: 1, type: 'set', by: 0, trick: '720 Shove-It', next: 1 }], turnNo: 1 };
  const s = M.fromJSON(JSON.stringify(v080));
  check('v0.8.0 saved match hydrates as Easy, 1 trick', s.difficulty === 'easy' && s.tricksRequired === 1);
  check('v0.8.0 challenge hydrated into challengeTricks with canonical name', JSON.stringify(s.challengeTricks) === '["720 Pop Shove-It"]' && s.challenge === '720 Pop Shove-It', JSON.stringify(s.challengeTricks));
  check('v0.8.0 log trick canonicalised', s.log[0].trick === '720 Pop Shove-It');
  check('v0.8.0 selected null -> selectedIds []', Array.isArray(s.selectedIds) && s.selectedIds.length === 0);
  let t = M.beginCountdown(s); t = M.go(t); t = M.addAttempt(t, L('720 Pop Shove-It'));
  check('legacy challenge "720 Shove-It" matches a landed "720 Pop Shove-It"', t.attempts[0].match === true);
  t = M.select(t, t.attempts[0].id); t = M.submit(t);
  check('legacy match: clean match', t.result.type === 'matched');
  let threw = false; try { M.fromJSON('{"schema":99}'); } catch (e) { threw = true; }
  check('fromJSON still rejects foreign data', threw);
}

// ======================= trick-name consistency =======================
{
  const cfg = SG.DEFAULT_CONFIG;
  const canon = SG.canonicalTrickName;
  const allNames = [];
  cfg.rules.forEach(r => allNames.push(['rules', r.name]));
  SG.TRICK_NAMES.forEach(n => allNames.push(['TRICK_NAMES', n]));
  SG.INTENDED_TRICKS.forEach(n => allNames.push(['INTENDED_TRICKS', n]));
  SG.guide.tricks.forEach(t => { allNames.push(['guide.name', t.name]); allNames.push(['guide.display', t.display]); });
  // classifier fallbacks for every flat spin and flip+spin combo up to 5 shove units, both directions
  for (const st of ['regular', 'goofy']) for (let f = -4; f <= 4; f++) for (let sh = -6; sh <= 6; sh++) {
    const c = JSON.parse(JSON.stringify(cfg)); c.stance = st;
    const r = SG.classify({ yawDeg: sh * 180 * c.yawBacksideSign * (st === 'goofy' ? -1 : 1), flipDeg: f * 360 * c.flipSign * (st === 'goofy' ? -1 : 1), pitchDeg: 0, tiltDeg: 3 }, c);
    if (r.landing !== 'bail') allNames.push(['classifier', r.name]);
  }
  const bad = allNames.filter(([, n]) => canon(n) !== n);
  check('every trick name in rules / TRICK_NAMES / INTENDED_TRICKS / guide / classifier output is canonical', bad.length === 0, JSON.stringify(bad.slice(0, 8)));
  const bareShove = allNames.filter(([, n]) => /shove/i.test(n) && !/pop shove-it$/i.test(n));
  check('no "Shove-It" name without "Pop" anywhere', bareShove.length === 0, JSON.stringify(bareShove));
  const abbr = allNames.filter(([, n]) => /\b(FS|BS)\b/.test(n) || /tre/i.test(n) && n !== 'Triple Kickflip' && n !== 'Triple Heelflip' && !/Triple/.test(n));
  check('no FS / BS abbreviations or "Tre" in displayed names', abbr.length === 0, JSON.stringify(abbr));
  const want = [['Pop Shove-It', 0, 1], ['Frontside Pop Shove-It', 0, -1], ['360 Pop Shove-It', 0, 2], ['Frontside 360 Pop Shove-It', 0, -2]];
  check('rules use Pop Shove-It names for 180 and 360', want.every(([n, f, s]) => cfg.rules.some(r => r.name === n && r.flip === f && r.shove === s)));
  const cls = (f, s) => SG.classify({ yawDeg: s * 180 * cfg.yawBacksideSign, flipDeg: f * 360 * cfg.flipSign, pitchDeg: 0, tiltDeg: 3 }, cfg).name;
  check('classifier fallback: 540 / 720 / 900 / frontside 900 -> "<spin> Pop Shove-It"', cls(0, 3) === '540 Pop Shove-It' && cls(0, 4) === '720 Pop Shove-It' && cls(0, 5) === '900 Pop Shove-It' && cls(0, -5) === 'Frontside 900 Pop Shove-It', [cls(0, 3), cls(0, 4), cls(0, 5), cls(0, -5)].join(', '));
  check('Lab dropdown: Frontside Pop Shove-It (not "Frontside Shove-It")', SG.INTENDED_TRICKS.includes('Frontside Pop Shove-It') && !SG.INTENDED_TRICKS.includes('Frontside Shove-It'));
  const legacy = { '360 Shove-It': '360 Pop Shove-It', 'Frontside 720 Shove-It': 'Frontside 720 Pop Shove-It', 'Frontside Shove-It': 'Frontside Pop Shove-It', 'Shove It': 'Pop Shove-It',
    'FS Shove-It': 'Frontside Pop Shove-It', 'BS 540 Shove-It': '540 Pop Shove-It', 'Tre Flip': '360 Flip', 'Kickflip': 'Kickflip' };
  check('canonicalTrickName maps legacy labels', Object.entries(legacy).every(([a, b]) => canon(a) === b), Object.keys(legacy).map(a => a + '->' + canon(a)).join('; '));
  check('matchOf: legacy intended "720 Shove-It" matches detected "720 Pop Shove-It"', SG.matchOf({ intended: '720 Shove-It', detected: 'freefall', result: { name: '720 Pop Shove-It', landing: 'clean' } }) === 'MATCH');
  check('matchOf: legacy detected "360 Shove-It" matches intended "360 Pop Shove-It"', SG.matchOf({ intended: '360 Pop Shove-It', detected: 'freefall', result: { name: '360 Shove-It', landing: 'clean' } }) === 'MATCH');
  check('matchOf: legacy "Frontside Shove-It" still matches "Frontside Pop Shove-It"', SG.matchOf({ intended: 'Frontside Shove-It', detected: 'freefall', result: { name: 'Frontside Pop Shove-It', landing: 'clean' } }) === 'MATCH');
}

// ======================= static =======================
{
  const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js'));
  check('version 0.8.4 or later', !!m && ge(m.slice(1, 4).map(Number), [0, 8, 4]), m && m.slice(1, 4).join('.'));
  const html = rd('index.html');
  const tags = [...html.matchAll(/\?v=([0-9.]+)/g)].map(x => x[1]);
  check('every ?v= cache-buster matches SG.VERSION', tags.length >= 13 && tags.every(x => x === m.slice(1, 4).join('.')), [...new Set(tags)].join(','));
  check('README documents v0.8.4', /## v0\.8\.4/.test(rd('README.md')));
  check('difficulty selector uses buttons, not inputs', /data-act="diff"/.test(rd('skate-mode-ui.js')) && !/<input[^>]*diff/i.test(rd('skate-mode-ui.js')));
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
  const port = 9600 + Math.floor(Math.random() * 90);
  const ch = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/chr-skatediff-v084-' + port, 'about:blank'], { stdio: 'ignore' });
  const done = code => { try { ch.kill(); } catch (e) {} server.close(); console.log(pass + ' passed, ' + fail + ' failed'); process.exit(code); };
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
    const load = async () => { await send('Page.navigate', { url }); await sleep(1500); await ev('localStorage.clear()'); await send('Page.navigate', { url }); await sleep(2500); };
    const center = sel => J('(()=>{const b=document.querySelector(' + JSON.stringify(sel) + '); if(!b) return null; b.scrollIntoView({block:"center"}); const r=b.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}})()');
    const tap = async sel => { const c = await center(sel); if (!c) throw new Error('no element ' + sel);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] }); await sleep(60);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(180); };
    const phase = () => ev('SGSkateUI.phase()');
    const st = () => J('SGSkateUI.state()');
    const bodyText = () => ev("document.getElementById('skBody').innerText");
    const flat = s => String(s).replace(/\n/g, ' | ');
    const sim = async v => { await ev("document.getElementById('simSel').value=" + JSON.stringify(String(v)) + "; document.getElementById('simGo').click()"); await sleep(250); };
    const banners = () => J("[...document.querySelectorAll('#skBanners .skbanner')].map(b => ({ id: +b.dataset.id, name: b.querySelector('.skbn').textContent, sel: b.classList.contains('sel'), badge: (b.querySelector('.sksel')||{}).textContent || '', match: !!b.querySelector('.skmatch') }))");
    const tapBanner = async name => { const b = (await banners()).find(x => x.name === name && !x.sel) || (await banners()).find(x => x.name === name); await tap('#skBanners .skbanner[data-id="' + b.id + '"]'); };
    const submitBtn = () => J("(()=>{const b=document.querySelector('.skactions [data-act=submit], .skactions button[disabled]'); return b ? { text: b.innerText.trim(), disabled: b.disabled, act: b.dataset.act } : null})()");
    const chips = () => J("[...document.querySelectorAll('#skTargets .skchip')].map(c => ({ t: c.innerText.trim(), done: c.classList.contains('done') }))");
    const overflow = () => J("({doc: document.documentElement.scrollWidth, inner: innerWidth, ov: document.getElementById('skateMode').scrollWidth, ovClient: document.getElementById('skateMode').clientWidth})");
    const throughCountdown = async () => { await tap('[data-act="ready"]'); await sleep(900); };

    await load();
    await tap('#skateBtn'); await sleep(500);
    check('UI: lobby opens', (await phase()) === 'lobby');
    const diff = await J("[...document.querySelectorAll('#skDiff .skdiffbtn')].map(b => ({ t: b.innerText.replace(/\\n/g, ' '), on: b.classList.contains('on'), h: b.getBoundingClientRect().height }))");
    check('UI: lobby shows EASY 1 trick / MEDIUM 2 tricks / HARD 3 tricks', diff.length === 3 && /EASY.*1 TRICK/i.test(diff[0].t) && /MEDIUM.*2 TRICKS/i.test(diff[1].t) && /HARD.*3 TRICKS/i.test(diff[2].t), JSON.stringify(diff));
    check('UI: Easy selected by default', diff[0].on && !diff[1].on && !diff[2].on);
    check('UI: difficulty buttons are >= 44 px tall', diff.every(b => b.h >= 44));
    check('UI: lobby has no text inputs (Shake-to-Undo clean)', (await ev("document.querySelectorAll('#skateMode input, #skateMode textarea').length")) === 0);
    let o = await overflow();
    check('UI: lobby with selector has no horizontal overflow', o.doc <= o.inner && o.ov <= o.ovClient, JSON.stringify(o));
    await tap('[data-diff="hard"]');
    let s = await st();
    check('UI: tapping HARD selects it', s.difficulty === 'hard' && s.tricksRequired === 3 && (await ev("document.querySelector('[data-diff=hard]').classList.contains('on')")));
    await tap('[data-diff="medium"]');
    check('UI: tapping MEDIUM selects it', (await st()).difficulty === 'medium');
    await tap('[data-diff="hard"]');

    await tap('[data-act="start"]'); await sleep(200);
    s = await st();
    check('UI: Hard ready screen "PLAYER 1 — SET 3 TRICKS"', s.phase === 'ready' && /PLAYER 1 — SET 3 TRICKS/i.test(await bodyText()), flat(await bodyText()));
    check('UI: difficulty badge HARD · 3 TRICKS under the scoreboard', (await ev("(document.getElementById('skDiffBadge')||{}).textContent")) === 'HARD · 3 TRICKS');
    await ev('SGSkateUI.timing.countMs = 200');
    await throughCountdown();
    check('UI: recording', (await phase()) === 'recording');
    const t0 = parseFloat(await ev("document.getElementById('skTime').textContent"));
    check('UI: Hard timer still starts at ~30 s', t0 > 28.5 && t0 <= 30, String(t0));
    check('UI: recording prompt SET 3 TRICKS', /SET 3 TRICKS/i.test(await bodyText()));
    let sb = await submitBtn();
    check('UI: before selection submit area says SELECT 3 TRICKS (disabled)', sb && sb.disabled && sb.text === 'SELECT 3 TRICKS', JSON.stringify(sb));

    await sim(8); await sim(12); await sim(3); await sim(5);   // Varial Heelflip, Laser Flip, 360 Pop Shove-It, Kickflip
    let bn = await banners();
    check('UI: 4 landed banners incl. "360 POP SHOVE-IT" (canonical name)', bn.length === 4 && bn.some(b => b.name === '360 POP SHOVE-IT') && !bn.some(b => b.name === '360 SHOVE-IT'), JSON.stringify(bn.map(b => b.name)));
    await tapBanner('VARIAL HEELFLIP');
    bn = await banners(); sb = await submitBtn();
    check('UI: first selected banner badge 1/3, orange selection', bn.find(b => b.name === 'VARIAL HEELFLIP').badge === '1/3');
    check('UI: SELECT 2 MORE TRICKS (disabled)', sb && sb.disabled && sb.text === 'SELECT 2 MORE TRICKS', JSON.stringify(sb));
    await tapBanner('LASER FLIP');
    sb = await submitBtn();
    check('UI: SELECT 1 MORE TRICK (disabled)', sb && sb.disabled && sb.text === 'SELECT 1 MORE TRICK', JSON.stringify(sb));
    await tapBanner('360 POP SHOVE-IT');
    bn = await banners(); sb = await submitBtn();
    check('UI: badges 1/3 2/3 3/3 in tap order', bn.find(b => b.name === 'VARIAL HEELFLIP').badge === '1/3' && bn.find(b => b.name === 'LASER FLIP').badge === '2/3' && bn.find(b => b.name === '360 POP SHOVE-IT').badge === '3/3', JSON.stringify(bn));
    check('UI: SUBMIT 3 TRICKS enabled', sb && !sb.disabled && sb.text === 'SUBMIT 3 TRICKS', JSON.stringify(sb));
    await tapBanner('KICKFLIP');
    check('UI: tapping a 4th banner does not select it', (await banners()).filter(b => b.sel).length === 3);
    o = await overflow();
    check('UI: Hard set screen no horizontal overflow', o.doc <= o.inner && o.ov <= o.ovClient, JSON.stringify(o));
    await tap('[data-act="submit"]'); await sleep(250);
    s = await st();
    check('UI: submit 3 -> challenge set with 3 tricks, Player 2 to match', s.phase === 'result' && s.result.type === 'set' && s.challengeTricks.length === 3 && s.turn === 1, JSON.stringify(s.result));
    const rt = await bodyText();
    check('UI: result lists VARIAL HEELFLIP · LASER FLIP · 360 POP SHOVE-IT', /VARIAL HEELFLIP · LASER FLIP · 360 POP SHOVE-IT/.test(rt) && /PASS PHONE TO PLAYER 2/i.test(rt), flat(rt));

    await tap('[data-act="next"]'); await sleep(200);
    let ch0 = await chips();
    check('UI: Player 2 ready shows MATCH 3 TRICKS checklist (none checked yet)', ch0.length === 3 && ch0.every(c => !c.done) && /MATCH 3 TRICKS/i.test(await bodyText()), JSON.stringify(ch0));
    await throughCountdown();
    check('UI: Player 2 recording', (await phase()) === 'recording');
    await sim(12); await sim(3); await sim(6); await sim(8);   // Laser, 360 Pop Shove-It, Heelflip, Varial Heelflip
    bn = await banners(); ch0 = await chips();
    check('UI: matching banners get the green MATCH! badge, Heelflip does not', bn.filter(b => b.match).length === 3 && bn.find(b => b.name === 'HEELFLIP') && !bn.find(b => b.name === 'HEELFLIP').match, JSON.stringify(bn));
    check('UI: checklist chips turn green as targets are landed', ch0.length === 3 && ch0.every(c => c.done), JSON.stringify(ch0));
    await tapBanner('LASER FLIP'); await tapBanner('HEELFLIP');
    ch0 = await chips();
    check('UI: once selecting, checklist reflects the selection (Laser only -> 1 green)', ch0.filter(c => c.done).length === 1, JSON.stringify(ch0));
    await tapBanner('360 POP SHOVE-IT');
    sb = await submitBtn();
    check('UI: 3 selected but Heelflip is not a target -> warns NOT A FULL MATCH → LETTER', sb && /NOT A FULL MATCH/.test(sb.text), JSON.stringify(sb));
    await tapBanner('HEELFLIP');   // deselect
    await tapBanner('VARIAL HEELFLIP');
    sb = await submitBtn(); ch0 = await chips();
    check('UI: all 3 targets selected -> SUBMIT MATCH (3/3)', sb && sb.text === 'SUBMIT MATCH (3/3)' && !sb.disabled, JSON.stringify(sb));
    check('UI: all 3 checklist chips green', ch0.every(c => c.done), JSON.stringify(ch0));
    await tap('[data-act="submit"]'); await sleep(250);
    s = await st();
    check('UI: clean match of all 3 -> CLEAN MATCH, no letters', s.phase === 'result' && s.result.type === 'matched' && s.players.every(p => p.letters === 0), JSON.stringify(s.result));
    check('UI: CLEAN MATCH! result lists the 3 tricks', /CLEAN MATCH!/.test(await bodyText()) && /VARIAL HEELFLIP · LASER FLIP · 360 POP SHOVE-IT/.test(await bodyText()), flat(await bodyText()));

    // ---- Medium: partial match -> letter ----
    await ev("window.confirm = () => true; SGSkateUI.act('new')"); await sleep(200);
    await tap('[data-diff="medium"]');
    await tap('[data-act="start"]'); await sleep(150);
    check('UI: Medium ready "SET 2 TRICKS"', /SET 2 TRICKS/i.test(await bodyText()) && (await ev("document.getElementById('skDiffBadge').textContent")) === 'MEDIUM · 2 TRICKS');
    await throughCountdown();
    await sim(5); await sim(6);
    await tapBanner('KICKFLIP'); await tapBanner('HEELFLIP');
    sb = await submitBtn();
    check('UI: Medium SUBMIT 2 TRICKS', sb && sb.text === 'SUBMIT 2 TRICKS', JSON.stringify(sb));
    await tap('[data-act="submit"]'); await sleep(200); await tap('[data-act="next"]'); await sleep(150);
    await throughCountdown();
    await sim(5); await sim(0);
    await tapBanner('KICKFLIP'); await tapBanner('OLLIE');
    sb = await submitBtn();
    check('UI: Medium partial selection warns NOT A FULL MATCH', sb && /NOT A FULL MATCH/.test(sb.text), JSON.stringify(sb));
    await tap('[data-act="submit"]'); await sleep(200);
    s = await st();
    check('UI: Medium partial match -> Player 2 gets S', s.result.type === 'letter' && s.players[1].letters === 1, JSON.stringify(s.result));
    check('UI: letter result shows submitted vs needed', /NO FULL MATCH/.test(await bodyText()) && /KICKFLIP · OLLIE/.test(await bodyText()), flat(await bodyText()));

    // ---- time-up with fewer than N landed (setter) ----
    await tap('[data-act="next"]'); await sleep(150);
    await ev('SGSkateUI.timing.windowMs = 1500');
    await throughCountdown();
    await sim(5);
    await sleep(1800);
    s = await st();
    check('UI: Medium setter time-up with 1 of 2 landed -> failed set', s.phase === 'result' && s.result.type === 'failedSet' && s.result.landed === 1, JSON.stringify(s.result));
    const tu = await bodyText();
    check('UI: "TIME\'S UP — LANDED 1 OF 2 TRICKS" + Pass set + Try Again', /LANDED 1 OF 2 TRICKS/i.test(tu) && /PASS SET TO/i.test(tu) && /TRY AGAIN/i.test(tu), flat(tu));

    // ---- time-up with >= N landed keeps banners selectable ----
    await tap('[data-act="retry"]'); await sleep(150);
    await ev('SGSkateUI.timing.windowMs = 2500');
    await throughCountdown();
    await sim(5); await sim(6);
    await sleep(2800);
    check('UI: Medium time-up with 2 landed -> review', (await phase()) === 'review');
    const rv = await bodyText();
    check('UI: review says "Time\'s up — select 2 tricks to submit" + PASS SET', /select 2 tricks to submit/i.test(rv) && /PASS SET TO/i.test(rv), flat(rv));

    // ---- Easy unchanged ----
    await ev("window.confirm = () => true; SGSkateUI.act('new')"); await sleep(200);
    check('UI: New Match keeps Medium selected', (await st()).difficulty === 'medium');
    await tap('[data-diff="easy"]');
    await tap('[data-act="start"]'); await sleep(150);
    check('UI: Easy ready "PLAYER 1 — SET A TRICK"', /PLAYER 1 — SET A TRICK/i.test(await bodyText()));
    await throughCountdown();
    await sim(5); await sim(6);
    await tapBanner('KICKFLIP'); await tapBanner('HEELFLIP');
    bn = await banners();
    check('UI: Easy tapping another banner switches selection, badge SELECTED', bn.filter(b => b.sel).length === 1 && bn.find(b => b.sel).name === 'HEELFLIP' && bn.find(b => b.sel).badge === 'SELECTED', JSON.stringify(bn));
    check('UI: Easy submit button SUBMIT HEELFLIP', (await submitBtn()).text === 'SUBMIT HEELFLIP');
    check('UI: no uncaught page errors', errors.length === 0, errors.join(' || '));
    done(fail ? 1 : 0);
  } catch (e) { console.log('FAIL browser test crashed: ' + (e && e.stack || e)); fail++; done(1); }
})();
