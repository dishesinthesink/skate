// Regression test from Dillon's v0.4 "Pop Shove-It" session (40 of 49 throw summaries; the raw stream had been trimmed away).
// Re-classifies every recorded measurement with the CURRENT classifier and checks the sign / direction of his backside pop shove-it,
// each of the misses, and the duplicate-record signature that exposed the v0.4 rapid-fire engine bug.
// Run: node test/summary-v04-popshoveit.js
const SG = globalThis.SG = {};
const cfgBase = JSON.parse(JSON.stringify(require('../src/config.js')));
require('../src/classifier.js');
const d = require('./fixtures/dillon-popshoveit-v04-summaries.json');
let pass = 0, fail = 0;
const check = (l, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };

const cfg = JSON.parse(JSON.stringify(cfgBase)); cfg.stance = d.config.stance; cfg.flipSign = d.config.flipSign; cfg.yawBacksideSign = d.config.yawBacksideSign;
const T = d.throws;
const re = T.map(t => SG.classify(t.measure, cfg));
const rec = (t, r) => ({ intended: t.intended, detected: t.detected, measure: t.measure, result: r });

check('40 summaries, intended = Pop Shove-It for all', T.length === 40 && T.every(t => t.intended === 'Pop Shove-It'));
check('current classifier reproduces the name the phone showed for all 40 (v0.8.4 canonical names: legacy "360 Shove-It" = "360 Pop Shove-It")', T.every((t, i) => re[i].name === SG.canonicalTrickName(t.result.name)), T.map((t, i) => re[i].name === t.result.name ? '' : i + ':' + re[i].name + '!=' + t.result.name).join(' '));

// ---- direction: his backside pop shove-it is NEGATIVE yaw (gamma/Z), yawBacksideSign -1 ----
const matches = T.filter((t, i) => SG.matchOf(rec(t, re[i])) === 'MATCH');
check('33 of the 40 summaries are Pop Shove-It matches', matches.length === 33, 'matches=' + matches.length);
check('every match has NEGATIVE integrated yaw (backside = -gamma)', matches.every(t => t.measure.yawDeg < 0), 'yaw range ' + Math.min(...matches.map(t => t.measure.yawDeg)).toFixed(0) + '..' + Math.max(...matches.map(t => t.measure.yawDeg)).toFixed(0));
check('every match has negative raw gamma integral (naive)', matches.every(t => t.measure.naive.gamma < 0));
check('every match is read as "backside 180" with cfg.yawBacksideSign -1', matches.every((t, i) => SG.classify(t.measure, cfg).sub === 'backside 180'));
check('yaw of the matches is 127..224 deg (0.70-1.24 of 180): >= 0.15 margin to both quantiser edges',
  matches.every(t => Math.abs(t.measure.yawDeg) > 0.55 * 180 + 25 && Math.abs(t.measure.yawDeg) < 1.5 * 180 - 40));
check('no flip leakage: |flip| <= 35 deg, |pitch| <= 30 deg on all matches (flip quantiser needs 223) (Euler decomposition removes the large naive beta)',
  matches.every(t => Math.abs(t.measure.flipDeg) <= 35 && Math.abs(t.measure.pitchDeg) <= 30) && Math.max(...matches.map(t => Math.abs(t.measure.naive.beta))) > 80);

// ---- the 7 misses visible in the summaries (the 8th miss, an Ollie, was in the 9 throws older than the 40-summary export cap) ----
const miss = T.map((t, i) => ({ i, t, r: re[i] })).filter(x => SG.matchOf(rec(x.t, x.r)) !== 'MATCH');
check('7 misses in the 40 summaries (2 stray blips are no attempt; 5 real misses)', miss.length === 7, miss.map(x => x.i).join(','));
const at = i => T[i], rr = i => re[i];
// 12 and 33: 34 ms rotation blips (hand bump), not throws
check('#12 and #33 are stray 34 ms blips, not toss attempts', [12, 33].every(i => SG.isStrayBurst(at(i)) && SG.matchOf(rec(at(i), rr(i))) === null) && at(12).measure.durationMs < 50 && at(33).measure.durationMs < 50);
// 13 and 39: tossed but no spin at all (yaw -18 / -11 deg, peak gamma 43 / 127)
check('#13 and #39: tossed with no spin (|yaw| < 20 deg, peak gamma < 130) -> Ollie, a real miss', [13, 39].every(i => rr(i).name === 'Ollie' && Math.abs(at(i).measure.yawDeg) < 20 && at(i).measure.peakGamma < 130 && SG.matchOf(rec(at(i), rr(i))) === 'MISS'));
// 32: a real kickflip (beta +340 deg, yaw ~0)
check('#32 is a genuine kickflip: long-axis roll +343, yaw 0, peak beta 927 -> Kickflip', rr(32).name === 'Kickflip' && at(32).measure.naive.beta > 300 && Math.abs(at(32).measure.yawDeg) < 5);
// 36: over-rotated 329 deg of yaw
check('#36 yaw -329 deg (naive gamma -289) = a 360 shove-it, not a 180', rr(36).name === '360 Pop Shove-It' && at(36).measure.yawDeg < -300 && at(36).measure.naive.gamma < -250);
// 38: under-rotated 98.1 deg: 0.9 deg short of the 99 deg (0.55 x 180) shove threshold
check('#38 yaw -98.1 deg: just below the 99 deg shove threshold -> Ollie + under-rotated note',
  rr(38).name === 'Ollie' && Math.abs(at(38).measure.yawDeg) > 95 && Math.abs(at(38).measure.yawDeg) < 99 && /under-rotated/.test(rr(38).note || ''), rr(38).note);
check('threshold choice: no match is below 120 deg and no miss is between 99 and 120 deg (gap 98 -> 127), so 0.55 stays',
  Math.min(...matches.map(t => Math.abs(t.measure.yawDeg))) > 120 && !miss.some(x => Math.abs(x.t.measure.yawDeg) > 99 && Math.abs(x.t.measure.yawDeg) < 120));
check('Ollie-vs-shove: all real spin-less throws have |yaw| <= 20 deg (clear gap to 98 deg)', [13, 39].every(i => Math.abs(at(i).measure.yawDeg) <= 20));

// ---- duplicate records: the v0.4 engine emitted a burst-fallback copy of the same spin as the free-fall throw ----
const sig = t => ['peakAlpha', 'peakBeta', 'peakGamma'].map(k => Math.round(t.measure[k])).join('/');
const dups = [];
for (let i = 0; i + 1 < T.length; i++) if (sig(T[i]) === sig(T[i + 1])) dups.push([i, i + 1]);
check('v0.4 data contains exactly 2 duplicate records of the same spin (#24/#25 and #29/#30: identical peak triple, burst first)',
  dups.length === 2 && dups[0].join() === '24,25' && dups[1].join() === '29,30' && T[24].detected === 'burst-fallback' && T[25].detected === 'freefall' && T[29].detected === 'burst-fallback' && T[30].detected === 'freefall', JSON.stringify(dups) + ' ' + sig(T[24]) + ' ' + sig(T[29]));
const real = matches.length - dups.length;
check('after removing the 2 phantom duplicates, 31 real matches in the 40 summaries (phone tally showed 41/49 incl. 8 older throws)', real === 31, 'real matches=' + real);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
