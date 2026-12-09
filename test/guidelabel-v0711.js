// v0.7.11: a small "TRICK GUIDE" label centred under the notebook icon, inside the same GUIDE button (part of the tap target).
// Run: node test/guidelabel-v0711.js
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
const html = rd('index.html'), css = rd('style.css');
const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
const bStart = header.indexOf('<button id="guideBtn"');
const btn = header.slice(bStart, header.indexOf('</button>', bStart) + 9);

check('TRICK GUIDE label exists', /class="guidelbl"[^>]*>\s*TRICK GUIDE\s*</.test(html));
check('label is inside the GUIDE button (part of the tap target)', /guidelbl/.test(btn));
check('label comes after the notebook icon in the button (below it)', btn.indexOf('class="notebook"') < btn.indexOf('class="guidelbl"'));
check('label is hidden from screen readers (button already has aria-label="Trick Guide")', /<span class="guidelbl" aria-hidden="true">/.test(btn) && /aria-label="Trick Guide"/.test(btn));
check('GUIDE button still between the version and LAB', /id="ver"[\s\S]*id="guideBtn" class="guidetag"[\s\S]*id="labBtn" class="labtag"/.test(header));

const lbl = /\.guidetag \.guidelbl\{([^}]*)\}/.exec(css);
const fs_ = lbl && /font-size:(\d+(?:\.\d+)?)px/.exec(lbl[1]);
check('label is 9-10 px', !!fs_ && +fs_[1] >= 9 && +fs_[1] <= 10, fs_ && fs_[1]);
check('label is bold', !!lbl && /font-weight:(900|800|bold)/.test(lbl[1]));
check('label is one line, centred', !!lbl && /white-space:nowrap/.test(lbl[1]) && /left:50%/.test(lbl[1]) && /translate\(-50%/.test(lbl[1]));
check('label sits at the bottom of the button (under the icon)', !!lbl && /bottom:\d+px/.test(lbl[1]) && /top:auto/.test(lbl[1]));
check('label colour is light cream / off-white', /color:#f6efdc/.test(css.slice(css.indexOf('v0.7.11'))));
check('label has a dark text shadow for the asphalt', !!lbl && /text-shadow:[^;]*rgba\(0,0,0/.test(lbl[1]));

const gt = /\n\.guidetag\{width:68px;height:(\d+)px/.exec(css);
check('tap target stays compact vertically (36-44 px)', !!gt && +gt[1] >= 36 && +gt[1] <= 44, gt && gt[1]);
const nbAll = [...css.matchAll(/\.guidetag span\.notebook\{([^}]*)\}/g)]; const nb = nbAll[nbAll.length - 1];
const nbh = nb && /height:(\d+)px/.exec(nb[1]);
check('notebook shrunk slightly to make room for the label (<= 30 px tall)', !!nbh && +nbh[1] <= 30 && +nbh[1] >= 22, nbh && nbh[1]);

const gui = rd('guide-ui.js');
check('deliberate-tap guard + toss cooldown unchanged', /const GUARD = \{ windowMs: 1500, maxPressMs: 600, maxMovePx: 12 \};/.test(gui));

const ge = (v, min) => { for (let i = 0; i < 3; i++) { if (v[i] !== min[i]) return v[i] > min[i]; } return true; };
const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js'));
check('version 0.7.11 or later (numeric)', !!m && ge(m.slice(1, 4).map(Number), [0, 7, 11]), m && m.slice(1, 4).join('.'));
const vs = [...html.matchAll(/(?:\?v=|>v|Toss v)(\d+)\.(\d+)\.(\d+)/g)].map(x => x.slice(1, 4).map(Number));
check('index.html version labels / cache-busters are 0.7.11 or later (numeric)', vs.length >= 10 && vs.every(v => ge(v, [0, 7, 11])), vs.length + ' found');

console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
