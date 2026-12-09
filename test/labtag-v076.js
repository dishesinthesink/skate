// v0.7.6: the big orange KICKFLIP LAB button left the main screen; the Lab opens from a small "LAB" tag in the top bar (left of the gear).
// Run: node test/labtag-v076.js
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
const html = rd('index.html'), css = rd('style.css'), app = rd('app.js'), lab = rd('lab.js');

const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
const bottom = html.slice(html.indexOf('<section class="bottom">'), html.indexOf('</section>', html.indexOf('<section class="bottom">')));
check('the big orange KICKFLIP LAB button is gone', !/class="labbtn"/.test(html) && !/KICKFLIP LAB <small>/.test(html));
check('bottom button stack keeps START (v0.7.8: TRICK GUIDE moved to the top bar)', /id="start"/.test(bottom) && !/id="labBtn"/.test(bottom) && !/id="guideBtn"/.test(bottom));
check('the LAB tag lives in the top header, between the version and the gear', /id="ver"[\s\S]*id="labBtn" class="labtag"[\s\S]*id="gear"/.test(header));
check('LAB tag keeps the id labBtn so lab.js still wires it', /\$\('labBtn'\)\.addEventListener\('click', \(\) => \{ openLab\(\);/.test(lab));
check('lab.js does not need a start-time unhide of the button', !/labBtn/.test(app));
check('Upload is not on the main screen (only inside the Lab)', !/id="uploadBtn"/.test(html.slice(html.indexOf('<main'), html.indexOf('</main>'))) && /id="uploadBtn"/.test(html));
check('tap target is 44 px tall', /\.labtag\{[^}]*height:44px/.test(css));
check('the pill itself is small and dark / semi-transparent with a subtle orange outline', /\.labtag span\{[^}]*background:rgba\(0,0,0,\.\d+\)/.test(css) && /\.labtag span\{[^}]*border:1px solid rgba\(255,122,26/.test(css));
check('screen is padded by the top safe-area inset', /\.screen\{[^}]*padding:env\(safe-area-inset-top\)/.test(css));
check('deep links ?lab / #lab still open the Lab', /\[\?&\]lab\\b/.test(lab) && /location\.hash === '#lab'/.test(lab));
check('version 0.7.6 or later', (() => { const m = /SG\.VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(rd('src/config.js')); if (!m) return false; const v = m.slice(1).map(Number), min = [0, 7, 6]; for (let i = 0; i < 3; i++) { if (v[i] !== min[i]) return v[i] > min[i]; } return true; })());
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
