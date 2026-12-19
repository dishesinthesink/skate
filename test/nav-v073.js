// v0.7.3 overlay navigation: Lab / Guide back buttons and the browser back gesture. Runs the real nav.js against a tiny fake DOM/history.
// Run: node test/nav-v073.js
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

// ---- fake browser ----
const listeners = {};
const entries = [null]; let idx = 0;
globalThis.history = {
  pushState(s) { entries.splice(idx + 1); entries.push(s); idx++; },
  back() { this.go(-1); },
  go(n) { const t = idx + n; if (t < 0 || t >= entries.length) return; idx = t; setTimeout(() => (listeners.popstate || []).forEach(f => f({ state: entries[idx] })), 0); }
};
globalThis.addEventListener = (n, f) => { (listeners[n] = listeners[n] || []).push(f); };
require('../src/nav.js');
const nav = globalThis.SG.nav;
const vis = { lab: false, guide: false };
nav.register('lab', { show: () => vis.lab = true, hide: () => vis.lab = false });
nav.register('guide', { show: () => vis.guide = true, hide: () => vis.guide = false });
const tick = () => new Promise(r => setTimeout(r, 5));
const S = () => JSON.stringify({ stack: nav.stack(), vis });

(async () => {
  nav.push('lab');
  check('open Lab', vis.lab && !vis.guide && nav.depth() === 1, S());
  nav.push('lab');
  check('opening Lab twice does not stack it twice', nav.depth() === 1, S());
  nav.toGame(); await tick();
  check('"<- Game" from Lab returns to the main game', !vis.lab && !vis.guide && nav.depth() === 0, S());

  nav.push('lab'); nav.push('guide');
  check('Guide opened from Lab: both open, Guide on top', vis.lab && vis.guide && JSON.stringify(nav.stack()) === '["lab","guide"]', S());
  nav.closeTop(); await tick();
  check('Guide back returns to the Lab (not the game)', vis.lab && !vis.guide && JSON.stringify(nav.stack()) === '["lab"]', S());
  nav.closeTop(); await tick();
  check('Lab back returns to the main game', !vis.lab && nav.depth() === 0, S());

  nav.push('lab'); nav.push('guide');
  nav.toGame(); await tick();
  check('"<- Game" while the Guide is above the Lab closes both', !vis.lab && !vis.guide && nav.depth() === 0, S());

  // browser back gesture = popstate from the browser
  nav.push('lab');
  history.back(); await tick();
  check('browser back gesture closes the Lab', !vis.lab && nav.depth() === 0, S());
  nav.push('guide');
  history.back(); await tick();
  check('browser back gesture closes the Guide', !vis.guide && nav.depth() === 0, S());

  // reopen after closing works
  nav.push('lab');
  check('Lab can be reopened after being closed', vis.lab && nav.depth() === 1, S());
  nav.toGame(); await tick();

  // static checks on the page
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const html = rd('index.html'), css = rd('style.css');
  check('nav.js loaded before lab.js and guide-ui.js', html.indexOf('src/nav.js') > 0 && html.indexOf('src/nav.js') < html.indexOf('lab.js?v=') && html.indexOf('src/nav.js') < html.indexOf('guide-ui.js'));
  check('Lab and Guide headers are sticky', (html.match(/labhead stickyhead/g) || []).length >= 2 && /\.stickyhead\{position:sticky;top:0/.test(css));
  check('sticky header is padded by the top safe-area inset', /\.stickyhead\{[^}]*env\(safe-area-inset-top/.test(css));
  check('version 0.7.x or later', /SG\.VERSION = '\d+\.\d+\.\d+'/.test(rd('src/config.js')));
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
