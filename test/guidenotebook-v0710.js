// v0.7.10: the text-only GUIDE pill in the top bar is now an open spiral-notebook icon (inline SVG). The button, its tap target,
// position, guard and aria-label semantics stay. Run: node test/guidenotebook-v0710.js
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
const html = rd('index.html'), css = rd('style.css');
const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
const btn = header.slice(header.indexOf('<button id="guideBtn"'), header.indexOf('</button>', header.indexOf('<button id="guideBtn"')) + 9);

check('GUIDE button still in the top bar, between the version and the LAB tag', /id="ver"[\s\S]*id="guideBtn" class="guidetag"[\s\S]*id="labBtn" class="labtag"/.test(header));
check('aria-label is "Trick Guide"', /aria-label="Trick Guide"/.test(btn));
check('text-only GUIDE pill is gone', !/>GUIDE</.test(btn));
const svg = /<svg class="nb-svg"[\s\S]*<\/svg>/.exec(btn);
check('icon is an inline SVG inside the button', !!svg && /<span class="notebook"/.test(btn));
check('SVG is decorative for screen readers (aria-hidden)', /<svg class="nb-svg"[^>]*aria-hidden="true"/.test(btn));
check('two facing pages (left + right page paths)', !!svg && /id="nbPaperL"/.test(svg[0]) && /id="nbPaperR"/.test(svg[0]));
const rings = svg ? (svg[0].match(/<ellipse cx="32"/g) || []).length : 0;
check('spiral binding down the middle (>= 5 rings centred on x=32)', rings >= 5, rings + ' rings');
const ruled = svg ? (svg[0].match(/stroke="#6d8fb5"/g) || []).length : 0;
check('ruled lines on the pages', !!svg && /<g stroke="#6d8fb5"/.test(svg[0]), '');
check('small doodle on a page (tiny deck + red arrow)', !!svg && /doodle/.test(svg[0]) && /#e0563a/.test(svg[0]));
check('paper is light (cream) so it reads on the dark asphalt', !!svg && /#f7f1e1/.test(svg[0]));

const gt = /\.guidetag\{([^}]*)\}/.exec(css);
check('tap target unchanged: 58 x 40 px', !!gt && /width:58px/.test(gt[1]) && /height:40px/.test(gt[1]));
const nb = /\.guidetag span\.notebook\{([^}]*)\}/.exec(css);
const nbh = nb && /height:(\d+)px/.exec(nb[1]), nbw = nb && /width:(\d+)px/.exec(nb[1]);
check('icon is compact (~40 px tall, fits inside the 58 x 40 tap target)', !!nbh && +nbh[1] <= 40 && !!nbw && +nbw[1] <= 58, nbw && nbh ? nbw[1] + 'x' + nbh[1] : '');
check('old dark pill background removed from the icon', !!nb && /background:transparent/.test(nb[1]) && /border:0/.test(nb[1]));

// guard untouched
const gui = rd('guide-ui.js');
check('deliberate-tap guard + toss cooldown unchanged (600 ms / 12 px / 1.5 s)', /const GUARD = \{ windowMs: 1500, maxPressMs: 600, maxMovePx: 12 \};/.test(gui) && /gb\.addEventListener\('click'/.test(gui));

// version: numeric compare, handles 0.7.10 > 0.7.9
const ge = (v, min) => { for (let i = 0; i < 3; i++) { if (v[i] !== min[i]) return v[i] > min[i]; } return true; };
const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js'));
check('version 0.7.10 or later (numeric)', !!m && ge(m.slice(1, 4).map(Number), [0, 7, 10]), m && m.slice(1, 4).join('.'));
const vs = [...html.matchAll(/(?:\?v=|>v|Toss v)(\d+)\.(\d+)\.(\d+)/g)].map(x => x.slice(1, 4).map(Number));
check('index.html version labels / cache-busters are 0.7.10 or later (numeric)', vs.length >= 10 && vs.every(v => ge(v, [0, 7, 10])), vs.length + ' found');
check('numeric compare sanity: 0.7.10 > 0.7.9, 0.7.9 < 0.7.10, 0.8.0 > 0.7.10', ge([0, 7, 10], [0, 7, 9]) && !ge([0, 7, 9], [0, 7, 10]) && ge([0, 8, 0], [0, 7, 10]));

console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
