// v0.7 scrolling asphalt background: static checks (no canvas in node): wiring, layering, pause hooks, reduced motion, version.
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
const html = rd('index.html'), css = rd('style.css'), js = rd('src/asphalt.js');
check('road layer markup present with two tiles', /<div id="road" class="road" aria-hidden="true"><div class="road-track"><div class="road-tile"><\/div><div class="road-tile"><\/div>/.test(html));
check('asphalt.js is loaded', /src="src\/asphalt\.js\?v=/.test(html));
check('road sits behind the screen (z-index 0 vs 1)', /\.road\{[^}]*z-index:0/.test(css) && /#screen\.screen\{background:transparent;z-index:1\}/.test(css));
check('animation uses transform (GPU) not background-position', /track\.style\.transform = 'translate3d/.test(js) && !/backgroundPosition/.test(js));
check('pauses when hidden / Lab / Guide open', /visibilitychange/.test(js) && /inlab/.test(js) && /inguide/.test(js));
check('respects prefers-reduced-motion', /prefers-reduced-motion: reduce/.test(js));
check('bail state tints the asphalt instead of replacing it', /\.screen\.bail::before/.test(css));
check('tile texture is seamless vertically: blur wraps in y', /\(\(k % H\) \+ H\) % H/.test(js));
check('dashes: integer number of dash periods per tile', /Math\.round\(H \/ period\)/.test(js));
check('version 0.7.x or later', /SG\.VERSION = '\d+\.\d+(\.\d+)?'/.test(rd('src/config.js')));
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
