# SkatePhone Toss (web, iPhone Safari)

Toss the phone like a skateboard, catch it screen-up, it names the trick. Plain HTML/JS, no build step.

Run: `./serve.sh` (static server on :8765 + Cloudflare quick tunnel; writes ../URL.txt). Test: `node test/run.js`.
NOTE: needs HTTPS for iOS motion permission. See "Hosting status" below.

## Files
- `index.html style.css app.js` UI, `manifest.webmanifest`, `icons/`
- `src/config.js` ALL tunables + the data-driven rule table (`rules`, thresholds, signs, tolerances)
- `src/classifier.js` pure: integrated degrees -> trick name, landing clean/sloppy/bail, points
- `src/engine.js` free-fall/catch state machine + rotation integration
- `src/synth.js` synthetic sensor streams (tests + in-app Simulate); `test/run.js` offline test

## Axes & signs (iOS Safari devicemotion)
Phone flat, screen up, top edge = nose. X = right edge, Y = top edge (long axis), Z = out of screen.
`rotationRate.alpha` = about Z (spin / shove-it), `beta` = about X, `gamma` = about Y (long axis = kickflip/heelflip roll).
Units deg/s in Safari. Positive = right-hand rule (alpha + = counter-clockwise seen from above; gamma + = right edge down).
UNVERIFIED ON HARDWARE. Defaults (regular stance): kickflip = gamma NEGATIVE (board turns CCW seen from tail, heel edge down first),
backside shove-it (pop shove-it) = alpha NEGATIVE (clockwise from above). Goofy mirrors both.
If mirrored on a real phone: Debug > Calibrate (throw one kickflip / one pop shove-it) or toggle "invert flip/spin" - persisted in localStorage.
`accelerationIncludingGravity` has the OPPOSITE sign on iOS vs Android; we only use its magnitude, and the sign of Z at rest
(assumed screen-up) to find "up", so it works either way.

## How rotation is measured
Per-axis integration of alpha/beta/gamma is WRONG for combined tricks: a varial kickflip rolls about the board's own axis while it
shoves about the world vertical, so the shove leaks between body Z and X as the board rolls and the per-axis sums cancel
(the test shows naive yaw = 0 for a real 180 shove). We integrate Euler angles of R = Rz(yaw) Rx(pitch) Ry(roll)
(yaw about world vertical, roll about the long axis), seeded from the pre-toss gravity direction so a tilted palm still works.
Naive sums are shown in Debug for comparison. dt comes from event timestamps (not a fixed 1/60), sub-stepped so one ~17-25 deg
sample step is integrated accurately; gaps > 60 ms are counted.

## Toss detection
Takeoff: |accel incl. gravity| < 0.6 g for 3 samples (back-dated to where it first fell below 0.9 g, plus 40 ms pre-roll so the flick at release counts).
Landing: |a| >= 0.9 g for 3 samples AND (peak >= 1.7 g impact OR mean |rate| < 150 deg/s i.e. rotation stopped); integration is cut at the
START of that run. Air time < 250 ms = ignored hop. Then 250 ms is recorded after the catch to read the final gravity direction:
angle between pre-toss and post-catch gravity > 100 deg, or roll/pitch residual > 140 deg from a whole turn => BAILED.

## Mapping
flip = roll turns (signed): + kickflip, - heelflip; count = round(|roll|/360), >=0.62 turn counts as 1.
shove = yaw in 180 units (signed): + backside, - frontside; >=0.55 of 180 counts as 1.
Table (flip, shove): Kickflip(1,0) Heelflip(-1,0) Varial Kickflip(1,+1) Varial Heelflip(-1,+1) Hardflip(1,-1) Inward Heelflip(-1,-1)
360 Flip(1,+2) Laser Flip(-1,-2) Double/Triple flips, Pop Shove-It(0,+1) Frontside Pop Shove-It(0,-1) 360 Shove-It(0,+2) ...
Anything unlisted -> "<total yaw> <flip name>", e.g. flip + 540 yaw = "540 KICKFLIP" like the reel; 720 shove = "720 Shove-It".
End-over-end (pitch) >= 0.75 turn = "Impossible" (bonus, untested on hardware).

## Limits / gyro saturation
- Safari delivers devicemotion at ~60 Hz and you cannot raise it. Signals are smooth so integration is fine, but very short air times
  or many dropped samples add error.
- iPhone gyro full scale is ~2000 deg/s; samples at/over 1950 deg/s are counted (`clipped`) and the result gets a warning note.
  A clipped peak always UNDER-counts rotation. 720 deg of shove in 0.4 s (+ roll) is near the limit; give the toss >= 0.5 s of air.
- Centripetal acceleration of a fast-spinning phone (sensor is off-axis) raises |a| in the air (~0.5 g at 1000 deg/s for a 0.6 inch offset),
  which can defeat the 0.6 g free-fall test for very fast spins. Tune `ffEnterG/ffExitG` from recorded throws.
- Quick-tunnel URLs change on every restart (a Home Screen icon points at one origin). No service worker is used on purpose.
- Everything was verified with synthetic streams only; real-world thresholds must be tuned from exported throws (Debug > Export).


## v0.2 - Kickflip Lab (what changed and why)
Open `.../skate/?lab` (or `#lab`, or the small LAB tag in the top bar, left of the gear). Lab = live |a| and roll-rate meters, a plain-language verdict
after every toss, a guided "throw 5 kickflips" calibration (learns flip sign + thresholds, saved in localStorage key
`skatephone.cal.v1`, used by the game), and "Send data" (JSON of the rolling 60 s raw buffer + per-toss summaries + learned values).

Skeptical review of v0.1 vs. real iPhones - things fixed/loosened:
1. Free-fall too strict: 0.6 g x 3 samples -> 0.75 g x 2 (a real phone reads 0.1-0.4 g in the air, more when spinning off-centre
   or with hand-release jerk). Exit 0.9 g -> 1.05 g. Min air time 250 -> 150 ms (real palm toss = 250-500 ms).
2. Detection depended on |a| alone: added a rotation-burst detector (|rate| > 300 deg/s until quiet for 80 ms) that integrates
   the roll over the burst even if free-fall is marginal. A burst with no toss is reported as "spin seen but toss not detected"
   with a reason (|a| never below threshold / free-fall too few samples / air too short). Bursts whose |a| dips below 1.0 g for
   >= 4 samples and rotate >= 150 deg are promoted to tosses (`detected: burst-fallback`).
3. Early/false landing (hand jerk or centripetal spike mid-air) used to cut the flip short: the result now waits for any ongoing
   rotation burst to finish, and if the air window counts < 1/1.3 of the burst's roll, the burst's numbers are used (`source: burst`).
4. dt: integrating with raw `event.timeStamp` deltas is wrong when Safari delivers bunched events. dtMode 'auto' advances a
   virtual clock by `event.interval` (seconds on iOS; ms in Chrome - auto-detected) and re-syncs to timeStamp on gaps/drift.
5. Unchanged and still believed right: rotationRate in deg/s with alpha=z, beta=x, gamma=y; accelerationIncludingGravity is
   sign-flipped on iOS but only its magnitude and the sign of Z at rest are used; world-frame drift over < 1 s of gyro is negligible
   (< 1 deg); roll about the long axis is almost independent of the initial tilt estimate.
Offline tests (node test/run.js) now also cover marginal free-fall fallback, spin-without-toss reasons, air-too-short reasons,
false early landing + burst merge, jittery timestamps (auto vs timestamp dt), calibration learning, and the rolling recorder.

## v0.3 - ROOT CAUSE of "kickflips not detected": rotationRate axis mapping
Dillon's Kickflip Lab export (16 real kickflips) showed the dominant rotation on **rotationRate.beta**, ~+330..+440 deg per kickflip,
with alpha and gamma small. v0.1/v0.2 assumed the textbook mapping alpha=Z, beta=X, gamma=Y, so beta (the kickflip axis) was treated as
rotation about the SHORT axis (end-over-end). The Euler decomposition then split it into "yaw"/"pitch"/"roll" depending on the tilt,
giving labels like Frontside 360 Shove-It, Impossible, BAILED, and the guided calibration learned nonsense (mixed sign, flipMin 0.38).
Browsers actually report rotationRate with **alpha=X, beta=Y, gamma=Z** (W3C deviceorientation issue #44 / PR #43, spec updated 2019).
Fix: `cfg.rateAxes = 'xyz'` maps [alpha,beta,gamma] -> body [X,Y,Z]; long-axis roll = beta. Kickflip = +beta (flipSign +1).
Old saved sign settings / learned values are ignored (localStorage key skatephone.cal.v2, axesVer marker).

Other v0.3 fixes:
- Burst-window merge now compares the long-axis roll (naive beta) so a truncated air window is repaired (tosses 8, 10, 16).
- Screen-up override: if gravity says the phone ended screen-up (tilt < 45 deg) the "half-rotated" residual bail is not applied.
- Spin-based toss fallback: burst with >= 200 deg long-axis roll, peak >= 600 deg/s and min |a| < 0.8 g counts as a toss (toss 0).
- Kickflip Lab: Upload data (pastes.dev, CORS ok from the Pages origin), Copy data as text, share-file kept as tertiary.
  Buffer + toss summaries persisted to IndexedDB every 5 s and included as `previousSession` in uploads.
- Version v0.3, cache-busting ?v=0.3.
Tests: `node test/run.js` (synthetic) and `node test/real-data.js` (Dillon's 20 recorded tosses).

## v0.3.1 - learned free-fall threshold too high, burst merge, export precision
Dillon's v0.3 upload (5 real kickflips, all shown as Kickflip on the phone; raw stream included) replayed fine with default
thresholds, but the guided calibration had saved **free-fall enter 0.95 g / exit 1.2 g**. Just handling the phone dips |a| to
0.81-0.84 g, so with 0.95 g the raw replay produced phantom "Ollie" tosses, one of which swallowed a real kickflip.
- Learned values are clamped to safe ranges (`SG.LEARNED_LIMITS`): ffEnterG <= 0.80 g, ffExitG <= 1.10 g, minAirMs <= 200 ms,
  burstEnterDps 200-450, flipMin 0.5-0.7. Applied when learning, when applying, and **on load of saved calibration** (the clamped
  copy is written back to localStorage, so no reset is needed). The lab shows which values were adjusted.
- Burst-window merge (`SG.burstReplacesAir`): also replaces the air-window roll when the air roll is tiny (< 60 deg) even if the
  signs differ, and when a same-direction burst is >= 30 deg larger and >= 20 deg closer to a whole flip (toss 4: air 293, burst 332).
- Export precision: per-column rounding (timestamps 0.1 ms, interval 4 decimals). v0.3 rounded everything to 2 decimals, turning
  interval 0.0167 s into 0.02 s. Motion column labels now say rotationRate alpha=X (short axis), beta=Y (long axis), gamma=Z.
- Tests: `node test/raw-replay-v03.js` replays the raw v0.3 stream through the full engine with timestamp dt (engine restarted at the
  3 s trim gap): exactly 5 Kickflips with defaults and with the saved learned values.

## v0.4 - "Trick I'm attempting" selector, one missed heelflip, heelflip calibration sign
Dillon's v0.3.1 upload (`test/fixtures/dillon-heelflips-v031-raw.json`, 5 heelflips he called out, but the buffer holds 29 records):
5 earlier kickflips (+beta 345..372), 2 bailed upside-down attempts, and 22 heelflip-direction spins (beta -327..-404). His 5 calibrated
heelflips are the last segment (+49.9..+54.8 s), all shown as Heelflip, clean, air 300-383 ms, min |a| 0.26-0.47 g.
- One earlier heelflip (+25.9 s, beta -371, peak beta 1681 deg/s) was classified Heelflip but **not counted as a toss**: the spin-toss
  fallback required min |a| < 0.8 g, and the off-centre sensor read ~1.01 g during the fast spin. New fast-spin rule (c) in the burst
  fallback: long-axis peak rate >= 1000 deg/s and |long-axis roll| >= 250 deg counts as a toss even with no |a| dip.
- The guided calibration assumed kickflips, so calibrating with 5 heelflips saved **flipSign -1** (would swap Kickflip/Heelflip next
  load). Learning is now intent-aware (`SG.learnFromThrows(items, stance, intended, currentFlipSign)`), and a saved flipSign -1 from
  v0.3.x without an intended trick is migrated back to +1 on load (regular stance).
- Lab: big dropdown **"Trick I'm attempting"** near the top (Ollie, Kickflip, Heelflip, Pop Shove-It, Frontside Shove-It, 360 Shove-It,
  Varial Kickflip, Varial Heelflip, Hardflip, Inward Heelflip, 360 Flip, Laser Flip, Double Kickflip, Double Heelflip, Other),
  persisted in localStorage (`skatephone.intended.v1`). Each toss is stamped with `intended` + `match` (MATCH/MISS) at detection time;
  the verdict card shows a MATCH/MISS badge; a running tally per intended trick (e.g. "Heelflip 4/5 match"). Exports (Upload / Copy URL /
  Copy data) include `intended`/`match` per toss, `intendedNow`, `tally`, and `intended` markers in `events` (session start + each
  change, same clock as motion timestamps) so undetected bursts can be aligned. The old per-throw "Label last throw" dropdown was removed.
- Tests: `node test/raw-replay-heelflips.js` replays the raw heelflip stream (timestamp dt, engine restarted at trim gaps): last
  segment = exactly 5 Heelflips with defaults and with the saved learned values; full buffer = 5 Kickflips, 22 Heelflips, 2 bails, no
  uncounted bursts.

## v0.5 - rapid-fire duplicates, whole-session raw capture, Clear session
Dillon's v0.4 Pop Shove-It upload (`test/fixtures/dillon-popshoveit-v04-summaries.json`): tally 41/49 match; the export had 40 throw
summaries but only 110 raw rows (the 60 s rolling buffer, trimmed to +-1 s around events still inside that minute).
- **Direction confirmed**: his backside pop shove-it is yaw about the screen normal (rotationRate.gamma / Z) **negative** (-127..-224 deg,
  mean -181, sd 23, 33/33 matches; `yawBacksideSign -1`). Flip leakage is small (|flip| <= 30, |pitch| <= 27 on all matches).
- **Misses in the 40 summaries** (7; the 8th, an Ollie, was in the 9 oldest throws that the 40-summary cap dropped): 2 stray 34 ms
  rotation blips (hand bump, never a throw), 2 tosses with no spin (yaw -18/-11), 1 genuine kickflip (+343 deg roll, yaw 0), 1 over-rotated
  360 (-329 deg yaw), 1 under-rotated spin (-98.1 deg, 0.9 deg short of the 99 deg shove threshold). No classifier threshold change: matches
  are >= 127 deg and the real misses are <= 98 deg or <= 20 deg, so 0.55 x 180 sits in a clean gap.
- **Engine bug (inflated the tally)**: in rapid-fire throwing the same spin was reported twice (a burst-fallback record followed by the
  free-fall record: #24/#25 and #29/#30 have identical peak-rate triples). The older rotation burst was force-resolved while the throw it
  belonged to was still in 'post'. Now a burst owned by the in-flight throw is held for it, and 'post' no longer waits for a burst that
  starts > 200 ms after the catch (that is the next throw).
- Tally: stray blips (< 150 ms or < 90 deg of rotation, never a throw attempt) are listed but no longer counted as a MISS;
  "Frontside Shove-It" now matches the game's "Frontside Pop Shove-It"; "MATCH (sloppy landing)" is shown; under-rotated spins carry a note.
- **Raw data for every throw**: `src/session.js` keeps raw motion + orientation from 0.5 s before take-off to 0.8 s after the catch for
  EVERY detected throw and every rotation burst for the whole session (overlapping windows merge), plus all throw summaries (no 40 cap)
  and the intended-trick markers. Saved in IndexedDB (restored after a reload; each page load is an `epoch`, because event.timeStamp
  restarts and stops while iOS suspends the page). Upload = all of it as compact arrays: about 0.5 MB per 60 throws, one paste up to
  ~2.9 MB; larger sessions are split into several pastes (+ an index paste) and every link is shown. The lab shows "Session: N throws ·
  raw for M · samples · ~size" and a Clear session button (asks first).
- Export fields: `throws[]` (all, with `intended`, `match`, `epoch`, `rawWindow`), `motion`/`orientation` (all captured rows),
  `segments[]` (epoch, t0, t1, row ranges; `cutFromPrevious` marks overlap cuts in split parts), `epochs[]` (wall-clock start + perfOrigin),
  `intendedMarkers`, `events`. `previousSession` is gone (the session store replaces it).
- app.js no longer writes the raw samples of the last 25 throws to localStorage on every throw (a blocking write that bunched sensor events).
- Tests: `node test/summary-v04-popshoveit.js`, `node test/session.js` (rapid-fire duplicate regression, 60-throw capture, size, split, restore).

## v0.6 - Trick Guide (game side)
Open it from the **TRICK GUIDE** button on the main screen (or the "Trick Guide" button in the Lab header). Deep link: `?guide=kickflip` (opens that trick), `?guide=kickflip&t=0.9` (freezes the animation at 0.9 s - used for screenshots).

- **One data table** in `src/guide.js` (`SG.guide.tricks`): id, display name, classifier name, `flip` (whole 360 rolls, + = kickflip) and `shove` (180-degree units, + = backside), group, one-line blurb. No degrees are typed in the table.
- `rotationFor(trick, cfg)` turns that into raw sensor degrees exactly like `synth.specForTrick`: `flipDeg = flip*360*cfg.flipSign*stance`, `yawDeg = shove*180*cfg.yawBacksideSign*stance`. Goofy stance or flipped signs mirror the animation automatically.
- Difficulty comes from the classifier's own rule points (`cfg.rules[].pts`); thresholds shown in the how-to ("counts from 223 degrees", "150 ms air", ">300 deg/s") come from `cfg.quant` / `cfg.detect` (`G.expects(cfg)`). Direction wording ("RIGHT edge dips first", "clockwise from above") is derived from the signs (`G.describe`).
- Animation: CSS 3D phone (6 faces: screen with orange TOP mark, back with camera bump, orange top / blue right edges) + a 2D canvas overlay for the rotation rings/arrows; same camera maths for both. HOLD -> TOSS -> ROTATE -> CATCH, loops. Orange ring = flip (beta, long axis), blue ring = spin (gamma, screen axis); live degree counters + targets. Drag to orbit, double-tap to reset, Play/Pause, Slow-mo (0.25x), Replay, prev/next trick.
- Sign check: the animation's directions were verified against rotationRate vs orientation-derived rates on the v0.3 upload (correlation 0.94 beta, 0.93 alpha): right-hand rule - +beta = RIGHT edge dips first, -gamma (backside, regular) = clockwise seen from above with the screen up.
- Tests (`node test/guide.js`, 41 checks): table contents, signs, every trick classifies as itself from the animation totals (regular, goofy, mirrored signs), the real engine detects each one at the guide air time, and the animation's pose path differentiated into body gyro rates (+ free-fall accel) is detected as the intended trick by the engine. Also threshold-from-config and DOM-wiring checks.
- Air time in the animation is a coaching value (`G.AIR`), not measured. No service worker / offline cache exists in this app; assets are versioned with `?v=0.6`.

## v0.6.1 - "back to IN THE AIR" after a landed trick (palm wobble)
Bug (Dillon, iPhone 14 Pro): after a correct kickflip call the screen went back to "IN THE AIR" while the phone was still in his palm.

Cause: the free-fall detector started a takeoff on any 2 samples of |a| < 0.75 g. Palm wobble, settling and the catch-impact rebound produce short dips like that (Dillon's v0.3 upload: 2 samples at 0.67 g, +10.4 s, no push before it), and the UI showed "IN THE AIR" the moment the engine entered 'air'. A short dip then ended as a "hop" ("Tiny hop ignored ...") - the trick call was already gone.

Changes:
- **Launch-push rule** (`src/engine.js`, `cfg.detect`): a free-fall dip only becomes a takeoff if a launch push preceded it (peak |a| in the 400 ms before the dip): >= `launchG` 1.5 g after a catch until the phone has settled in the hand, >= `launchArmedG` 1.3 g once settled. "Settled" = |a| within 0.15 g of 1 g and |rate| < 80 deg/s for 250 ms. Dillon's real tosses: launch push 1.83-6.3 g. Palm wobble: <= 1.28 g.
- **Burst fallback**: a burst that starts right after a catch (not yet settled / in cooldown) and would be promoted to a toss must also have a launch push >= 1.5 g; otherwise it is reported as a non-counted burst with `palm: true` (no "Spin seen but no toss" message).
- **Confirmed airborne for the UI**: the engine fires `onAirShown` only after `airShowMs` (90 ms) of uninterrupted free-fall, or when the toss lands as a real throw. Short dips that end as hops are never shown and post no "tiny hop" message.
- **Result hold** (`app.js`): a trick call stays the headline for 1.6 s (`RESULT_HOLD_MS`), and while a rotation burst is running; a confirmed next toss in that window appears as the sub-line ("in the air...", "catch it..."). A shown hop restores the last trick call.
- Tests: `node test/rearm-v061.js` (17 checks) - synth kickflip + real palm-wobble segment from the v0.3 upload (`test/fixtures/dillon-palmwobble-v03.json`), then the real next kickflip; 4 rapid-fire kickflips; softer 1.28 g launch after settling; all raw uploads unchanged.

## v0.6.2 - 360 Flip calibration (real throws no longer read as Double Kickflip)

Dillon's 360-flip attempts (`upload-360flip-1.json`) integrated to about +720° of roll and ~0° of yaw, so they were called
Double Kickflip. The integration was right (an independent exponential-map integration agrees); the *motion* is a tumble:
the long axis swings about ±70° while the phone rolls, so there is no clean 360° world yaw to read, and the Euler yaw is
ill-conditioned there anyway. What separates it from a pure double kickflip is how much of the rotation is **off** the long axis:

| throw type | off-axis share of the rotation path | roll | yaw |
|---|---|---|---|
| pure double / triple kickflip (epoch 1) | 4–26 % (mostly < 11 %) | 740–1100 | ~0 |
| Dillon's 360-flip-style throws | 38–62 % (≥ 340° of off-axis path) | ~720–740 | ~0 |

New measure fields: `tumbleDeg` (∫√(wx²+wz²)), `rollPathDeg` (∫|wy|), `pathDeg` (∫|w|), `tumbleFrac`.
New config `tumble: { enabled, minDeg: 250, minFrac: 0.33 }`: a kickflip-direction, 2-flip, no-shove throw whose off-axis share
passes both thresholds is named **360 Flip**. Everything else (kickflip, heelflip, varials, shove-its, triples, the Guide's
synthetic 360 flip) is untouched. The lab verdict now also shows the plain per-axis sums and the off-axis tumble share.
Only ~15 real throws of one technique back this rule; see the test fixture `test/fixtures/dillon-360flip-v062.json`.

## v0.7 - scrolling blacktop asphalt background

The blue wave background of the main game screen is replaced by a **blacktop asphalt** surface that scrolls **top to bottom**
(as if rolling forward down the street) at **70 CSS px/s**. It is generated procedurally at load by `src/asphalt.js`
(seeded, no image files, no CDN):

- dark charcoal binder with large soft tonal patches and a light film grain;
- aggregate: small chips plus bigger irregular pebbles (light grey / mid grey / warm), lit from the top-left, the bigger
  ones with a thin dark cartoon outline;
- three tar-sealed cracks with branches (dark outline + near-black tar fill + faint sheen);
- two oil stains (dark blobby radial gradients);
- painted markings: a worn, chipped dashed yellow lane line on the left and a short worn white parking-stall stripe
  coming in from the right edge, both with a thin dark outline;
- a soft vignette and centre glow in a fixed overlay (`.road-shade`) so the surface is not flat.

Seamless: one tile (screen width x 1.6 screen heights) is drawn once; all noise blurs wrap in y, stones/cracks/stains/paint
are drawn 3 times (shifted by -H, 0, +H), and the dashed line has a whole number of dash periods per tile. Two copies are
stacked in `.road-track`, which is moved with `translate3d` by requestAnimationFrame and wraps modulo the tile height.
Texture resolution is 1.5 device px per CSS px (tile is encoded as WebP). The animation pauses when the tab is hidden or
the Lab / Trick Guide covers the screen, stops entirely under `prefers-reduced-motion: reduce`, and briefly speeds up
(~3x, decaying over ~1 s) when a trick lands.

The Lab and Trick Guide use a static dark-charcoal backdrop that matches the asphalt; the guide's 3D stage keeps its blue.
The bail state tints the asphalt red instead of replacing it.

## v0.7.1 - full-bleed asphalt (no blue bars), imperial units

- The royal-blue bars behind the iPhone status bar and Safari's bottom toolbar came from `html,body{background:#0a3a9a}`
  (the theme-color meta and manifest were already charcoal `#232325`). html/body are now `#232325`, and the old blue
  background of `.screen` was removed.
- The asphalt layer is `position:fixed`, starts `env(safe-area-inset-top)` above the viewport and is
  `100lvh + safe-area top + bottom` tall, so it runs under the status bar and behind Safari's translucent toolbar.
  The tile is sized from the large viewport height. The main UI keeps its `env(safe-area-inset-*)` padding.
  The Lab and Guide overlays are charcoal (`#1b1b1e`). `viewport-fit=cover` and `black-translucent` status bar were already set.
- Measurements in user-facing text are imperial: "about 12 inches (1 ft)" instead of "30 cm" (Guide how-to, Lab verdict
  placeholder, start message); README sensor-offset note "1.5 cm" -> "0.6 inch".

## v0.7.2 - Laser Flip calibration (mirror of the 360-flip rule)

Dillon's Laser Flip run (`upload-laserflip-1.json`) read as **Double Heelflip**. Same story as the 360 flips in v0.6.2, mirrored:
roll about -740 deg (heelflip direction), yaw ~0, and ~50 % of the rotation path off the long axis (362-454 deg). Pure rolls
have a few percent off-axis. The tumble rule now applies to both roll directions: a 2-turn roll with no shove and a tumble share
>= 33 % / >= 250 deg is **360 Flip** (kickflip direction) or **Laser Flip** (heelflip direction). Flip sign separates the pair
cleanly (all Laser throws negative, all 360 throws positive). Fixture: `test/fixtures/dillon-laserflip-v072.json`,
test: `test/laserflip-v072.js`. Pure Double Heelflip is untouched, but there is no real pure double-heelflip data to verify it.

## v0.7.3 - Lab / Guide: getting back to the game

Bug: in the Lab (a long scrolling page) the "← Game" header scrolled away with the content, so after scrolling down there was
no visible way back to the main game. Fix:
- The Lab and Trick Guide headers (with their back button) are now `position: sticky` at the top, padded by
  `env(safe-area-inset-top)`, with a 44 px minimum tap target, so the back button is always on screen.
- New `src/nav.js`: the open overlays form a stack and each gets one browser-history entry. The back buttons and the browser
  back gesture / iPhone back-swipe go through the same stack: Lab "← Game" always returns to the main game; the Guide's back
  returns to the Lab if it was opened from the Lab (it is labelled "← Lab" then), otherwise to the game; from a trick's detail
  page it first returns to the trick list.
- Test: `test/nav-v073.js`.

## v0.7.4 - Double Heelflip check (tests only, no rule change)

Dillon's flat double heelflips (`upload-doubleheel-1.json`, 18 throws) all read **Double Heelflip** in v0.7.3 already, and
the tumble rule is unchanged. Six clean doubles: roll -692..-742 deg, yaw within +/-18 deg, off-axis share 5-8 % (33-65 deg),
fast enough to clip the gyro (peak 2600-3000 deg/s, 12-17 samples; the roll is still read right). His Laser Flips and 360 Flips
sit at 43-62 % / 271-454 deg off-axis, so the 33 % / 250 deg cut separates the two families with a wide gap (0.08 vs 0.43).
The 10 other throws (rolls of -540..-570, one -930) were under- or over-rotated and are correctly BAILED.
Fixture: `test/fixtures/dillon-doubleheel-v074.json`, test: `test/doubleheel-v074.js` (also asserts the gap against the laser
and 360 fixtures). The nav test now accepts any 0.7.x version.

## v0.7.5 - Varial Kickflip: pole-free yaw / roll

Dillon's varial session (`upload-varialkick-1.json`, 122 throws, dropdown "Varial Kickflip") showed the same toss reading as Varial
Kickflip, Varial Heelflip, "Ollie" (flip +/-205, yaw +36, pitch ~190), Frontside Pop Shove-It or even 360 Flip. Root cause:
the varial swings the board's nose up through vertical (|pitch| ~ 90 deg), the singular point of the Euler (yaw, pitch, roll)
integrator in `engine.js` (the old code only clamped `cos(theta)`). There yaw and roll are only defined together, and the
integrator landed in one of two equivalent representations (flip 377 / yaw -147 / pitch -13, or flip 210 / yaw +37 / pitch 183).
38 of the 122 throws ended in the wrong one, and every one of them had a nearly identical gyro trace.
Fix:
- The engine now also integrates the rotation **matrix** (no singularity) in <= 1.5 deg sub-steps and takes yaw and roll from its
  z-x-y decomposition, unwrapped per sub-step. At a pole pass the yaw and roll jumps are tied (`phi + sin(theta) psi` is continuous).
- The pitch still comes from the old ODE (it counts end-over-end rotations), unless the ODE is on the far side of the pole
  (disagrees with the matrix pitch by > 30 deg); then the matrix pitch is reported.
- If the track passed within 20 deg of the pole, ended on the "no roll" winding although the plain long-axis (beta) sum is >= 150 deg,
  and the tied winding gives a 250-500 deg roll with |yaw| <= 200, that winding is used (varial vs. frontside pop shove-it are the
  same orientation change; beta says there was a roll).
- Result on the session: Varial Kickflip 19 -> 38, Varial Heelflip 7 -> 24, "Ollie" 39 -> 17 (replaying each throw window alone).
  His last toss (flip 397, yaw -140) was already Varial Kickflip and still is.
Fixture `test/fixtures/dillon-varialkick-v075.json`, test `test/varial-v075.js`.


## v0.7.6 - Lab tucked into the top bar

For sharing the game link, the main screen should read as the game. The big orange KICKFLIP LAB button is removed from the bottom
button stack (TRICK GUIDE and START stay). A small dark "LAB" pill with a faint orange outline sits in the top bar between the version
text and the settings gear. Its tap target is 52 x 44 px (the pill itself is 40 x 26 px). It keeps the id `labBtn`, so it opens the Lab
through `src/nav.js` exactly as before (and starts motion if the game has not started). `?lab` / `#lab` deep links are unchanged. Upload
was already only inside the Lab. Test: `test/labtag-v076.js`.


## v0.7.7 - Settings: "Recalibrate: flat & forward"

New section at the top of the Settings panel (gear, top-right): **Phone position: flat & forward**.
- Button **Recalibrate: flat & forward**. Tap -> (iOS) motion permission if not granted yet -> instructions ("Hold the phone flat in your
  palm, screen up, top edge pointing straight away from you. Hold still.") -> countdown 3-2-1 -> capture 1.2 s of devicemotion.
- Rejected if the phone moved (any gyro axis > 25 deg/s, or gravity direction wobble > 3 deg) or if the pose is more than 35 deg from
  flat / screen-up (this also rejects screen-down). The user can tap Try again.
- Saved in localStorage `skatephone.flatforward.v1`: averaged gravity reading (defines "flat"), the device-frame "up", the tilt from
  screen-up, and a forward reference (device long axis +y = top edge = nose, levelled and projected horizontally, plus a
  DeviceOrientation heading if the browser reports one). Stored calibrations that fail validation are ignored on load.
- **Separate** from the Lab's "Guided calibration" (`skatephone.cal.v2`), which learns toss-detection thresholds. Neither reset touches
  the other. Status line: "Calibrated <date, time>" or "Default", with a "Reset to default" link.

What it changes in detection (only when a valid calibration exists):
- **Landing tilt** (`Engine._tiltAfter`): the catch is compared with the calibrated flat gravity instead of the pre-toss gravity. So if
  the phone was tilted / flipping in the hand just before the toss, that no longer skews the landing check, and a landing at the
  calibrated flat pose counts as screen-up even when the pre-toss samples were missing (tilt was null before).
- The trick rotation itself (flip / yaw / pitch integration, takeoff seed) is **not** changed: levelling the takeoff seed was tried and
  changed 150+ rotation read-outs on Dillon's sessions, so it was dropped.
- The forward reference is stored but not used by detection: the nose is the phone's top edge by construction, and browser heading on
  iOS is relative (not compass) and not tied to the user.
- Uncalibrated: byte-identical replay results on all datasets in `data/` (387 records incl. `previousSession`).
Test: `test/flatcal-v077.js`.


## v0.7.8 - Trick Guide moved to a small tag in the top bar

Dillon: "make the trick guide banner smaller so there's a less likely chance of tapping it during a trick attempt."
- The full-width cyan TRICK GUIDE banner is removed from the bottom stack. The guide now opens from a small **GUIDE** tag in the top
  bar, between the version text and the LAB tag (top-right corner area, same low-key style as LAB, faint cyan outline). Tap target
  58 x 40 px, visible pill 52 x 28 px.
- During play (after Start) the bottom of the screen has no buttons at all; START is hidden once the session runs.
- Accidental-tap guard on the GUIDE tag (`guide-ui.js`):
  - deliberate tap only: the press must be shorter than 600 ms with less than 12 px of finger movement (palm swipes / long presses ignored);
  - while a session is running, taps within 1.5 s of any detected toss, catch, spin burst or hop are ignored, and so are taps while the
    engine is tracking a toss (in the air / waiting for the catch). The guard's hook is registered first in each hook list, so another
    hook throwing cannot skip it.
- The Lab's own "Trick Guide" button in the Lab header is unchanged.
Test: `test/guidetag-v078.js`.

## v0.7.9 - Top-down skateboard deck on the main screen + "Board on/off" toggle
- The approved deck-only board from mockup 5 (wood deck + grip tape, no wheels / trucks / stickers) is centred on the main screen over the
  scrolling asphalt. Game copy: `src/board.js` (exports `SG.deckBoard`; same art as `mockups/board.js`, grip texture at S = 4 instead of up to 7).
  Mockups keep their own `mockups/board.js`.
- Layer order: asphalt < deck < main screen, so the trick text, sub-line, points message, START and history always paint on top of the board.
- Static: `board-ui.js` rasterises the SVG once into a PNG at the on-screen pixel size (shown in an `<img>`); nothing redraws it per frame.
- "Board on/off" switch: small toggle top-left of the stage under the score, mirrored in Settings ("Skateboard deck on main screen").
  Saved in localStorage `skatephone.board.v1` (`on` / `off`, default on). Taps use the same deliberate-tap guard as the GUIDE tag
  (< 600 ms, < 12 px; while running, ignored within 1.5 s of a toss / catch / spin or while the engine tracks a toss).
- Detection, Lab, Guide, Settings recalibration and the top bar are unchanged.
Test: `test/board-v079.js`.

## v0.7.10 - GUIDE tag is an open spiral-notebook icon
- The text-only GUIDE pill in the top bar is replaced by an inline-SVG open spiral notebook: two facing cream pages, a wire spiral down
  the middle, ruled lines and a tiny deck doodle with a red flip arrow. Same button (tap target 58 x 40 px, icon 56 x 38 px), same place
  between the version and LAB, same deliberate-tap guard and toss cooldown. aria-label is now "Trick Guide".
- Version checks in tests use numeric comparison, so 0.7.10 > 0.7.9 is handled correctly.
Test: `test/guidenotebook-v0710.js`.

## v0.7.11 - "TRICK GUIDE" label under the notebook icon
- A small 9 px bold cream "TRICK GUIDE" label (dark text shadow) sits centred under the notebook icon, on one line. It is inside the same
  GUIDE button, so it is part of the tap target; the guard is unchanged.
- To fit it, the button is 68 x 44 px (was 58 x 40), growing to the left into the gap before the version text; the right edge and LAB / gear
  stay put. The notebook is 36 x 25 px (was 56 x 38). Header height is unchanged.
Test: `test/guidelabel-v0711.js`.

## v0.7.12 - no double-tap / pinch zoom lockout; "IN THE AIR" never gets stuck
- Zoom lockout (`touchguard.js`, loaded first): iOS Safari ignores `user-scalable=no`, so a double tap or pinch could zoom the page and push
  the gear off-screen. Now: `touch-action: manipulation` on every element (touch-action is not inherited; the Guide's 3D stage keeps
  `touch-action: none`), Safari `gesturestart/change/end` and `dblclick` prevented, the second touchend of a double tap (< 300 ms) prevented
  outside real controls (buttons / toggles / inputs / the 3D stage keep their clicks), two-finger touchmove prevented, and if the page is
  still zoomed the viewport meta is re-applied to snap back to 1x. Scrolling is untouched (touchmove with one finger is never cancelled).
  No text selection / long-press callout on the game UI; decorative layers (asphalt, deck, big text, notebook SVG) have `pointer-events: none`.
- Stuck "IN THE AIR": a rejected toss (hop / "air too short", air too long) only restored the previous trick when `h.shown` was set and a
  previous trick existed; on the first toss after a reload `restoreLast()` did nothing and IN THE AIR stayed. A spin burst rejected with
  "air too short" never touched the headline at all. Now every rejected path calls `clearAirCall()`, which puts back the last trick or the
  resting text (TOSS IT / READY). A 250 ms watchdog also clears a stale in-flight call when the engine is no longer tracking a toss, and
  resets the engine if it has been in the air longer than any real toss or motion events stop for 1.5 s mid-toss.
- Score: persisted across reloads (`skatephone.v1`), one award per detected throw, streak multiplier capped at x5. No double counting found.
Test: `test/stuckair-v0712.js`.

## v0.7.13 - top bar fits 5-6 digit scores (gear no longer cut off)
- Cause: the top bar was a fixed-width flex row (16 px gaps, 30 px score). Once the saved score reached 4-5 digits, the row grew wider than
  the screen and pushed the gear past the right edge (score 72590 on a 393 px iPhone: gear right edge at ~414 px). #screen clips it, so the
  page never scrolled sideways, but the gear was cut off and looked "zoomed in". It was not a zoom: the score digits in Dillon's screenshot
  are the same size as in a 1x render.
- Fix: tighter header gaps, the header uses part of the screen's side padding on the right (and both sides on screens <= 380 px), the LAB tap
  target is 46 px wide (44 on narrow screens, still 44 px tall), tabular numerals, and the score steps down from 5 digits
  (app.js sets `data-score-digits` on the header). LAB + gear stay pinned right. html/body and #screen also get overflow-x: hidden.
  Test: `test/header-v0713.js` (headless Chrome layout checks).

## v0.8.0 - S.K.A.T.E. multiplayer mode (Phase 1: local pass-and-play)
- New orange `S.K.A.T.E.` pill on the main screen, second row top-right (opposite the Board on/off toggle). The top bar is unchanged.
  Same deliberate-tap + 1.5 s post-toss guard as the GUIDE tag / board toggle. Opens through `SG.nav`, so Back / swipe-back closes it.
- `src/skate-mode.js`: pure, JSON-serialisable S.K.A.T.E. state machine (players, letters, setter, turn, role, challenge, phase, attempts,
  log, winner) with `toJSON` / `fromJSON`, ready for Phase 2 challenge links.
- `skate-mode-ui.js`: lobby (edit names) -> ready -> 3, 2, 1 countdown ("Hold phone flat, screen up") -> GO! + 30 s window. Landed tosses
  become tappable torn-paper banners (newest first, attempt #, air time, approx height in inches); bails show a short "Bailed" toast.
  Tap a banner, then SUBMIT. Time-up keeps landed banners selectable. Match banners get a green MATCH! badge.
- Rules: failed set passes the set (no letter, Try Again option); clean match -> matcher sets next; missed match -> letter; 5 letters loses.
- While the overlay is open, detected tosses go to S.K.A.T.E. (`SGApp.setThrowSink`) and never change free-skate score / streak / history.
- Test: `test/skatemode-v080.js`.

## v0.8.1 - fewer iOS "Shake to Undo" pop-ups during tosses
- `shakeundo.js`: `SG.shakeUndo.release()` blurs a focused text field, clears text selections and removes a leftover Lab copy textarea.
  Called on free-skate START (`sg-started`), on every overlay open/close (`src/nav.js`), when a S.K.A.T.E. match or countdown starts,
  and when the page is hidden. `beforeinput` `historyUndo` / `historyRedo` is cancelled while play is active (free skate running or a
  S.K.A.T.E. countdown / recording window) unless a text field is actually focused.
- S.K.A.T.E. lobby shows Player 1 / Player 2 as plain name chips with an EDIT NAMES button. The name inputs are mounted only while
  editing and are blurred and removed from the DOM on DONE, START MATCH, New Match and closing the overlay.
- Test: `test/shakeundo-v081.js`.

## v0.8.2 - Lab 540/720 Shove-It options + "Other" / non-flip recording fix
- Added Frontside 360 Shove-It, 540 Shove-It, Frontside 540 Shove-It, 720 Shove-It, and Frontside 720 Shove-It to the Lab
  "Trick I'm attempting" dropdown (SG.INTENDED_TRICKS) and updated src/classifier.js so frontside 540/720 shove-its report
  Frontside 540 Shove-It / Frontside 720 Shove-It (matching Frontside 360 Shove-It).
- Fixed Guided calibration (showCal / SG.learnFromThrows) so selecting Other or a non-flip trick (like 720 Shove-It) no longer
  prompts for KICKFLIP or rejects spin-only throws with < 100 deg of flip roll; it counts any detected toss and calibrates
  free-fall / burst thresholds while leaving flip settings unchanged.
- Clarified Lab feedback: throws under Other show a RECORDED badge (instead of no check), mismatches show MISS — recorded,
  and the Lab notes that every toss is recorded automatically for Upload data regardless of classification.
- Test: test/labother-v082.js.

## v0.8.3 - Centrifugal-immune flat-spin free-fall detection (360/540/720 Shove-Its)

- **Root cause (from real 720 Shove-It Lab data):** During fast flat spins about the screen normal (`|gamma|` ≈ 750–1250 °/s), the iPhone accelerometer's ~4.7 cm offset from the center of mass produces 0.88–2.25 g of purely in-plane centrifugal acceleration (`|axy| = ω²r`). Total `|a|` stayed above 1.5 g for the entire flight even though screen-normal acceleration `|az|` dropped to 0.02–0.03 g (true free fall), causing both the primary free-fall detector (< 0.75 g) and burst fallback (< 1.0 g) to drop fast 360/540/720 Shove-Its.
- **Fix (`src/engine.js`, `src/config.js`):** Added `_ffG(s)` — when screen-normal spin clearly dominates (`|gamma| >= 400 °/s` and `|gamma| >= 1.5 * hypot(alpha, beta)`), free-fall detection uses `|az|/g` instead of total `|a|/g`. Entering free-fall via `|az|` requires a roughly flat pre-launch pose (`|gz| >= 0.55`, blocking vertical steering-wheel hand twists) plus the existing v0.6.1 launch-push rule (`launchG` / `launchArmedG`) and 90 ms `IN THE AIR` confirmation. Added the matching flat-spin check to burst fallback for rapid-fire tosses during cooldown.
- **Impact:** Recovers all 8 previously missed fast flat-spin throws in `upload-720shove-1.json` (9 → 17 throws, 8 → 0 missed bursts) as primary `freefall` detections with cleaner yaw (no pre-release/post-catch hand-twist inflation), plus recovers 4 previously missed 360 Shove-Its in `upload-360flip-1.json` with zero regressions across all 9 recorded datasets.

## v0.8.4 - S.K.A.T.E. Easy / Medium / Hard difficulties + consistent trick names

- **Difficulty selector in the S.K.A.T.E. lobby:** EASY · 1 trick (default), MEDIUM · 2 tricks, HARD · 3 tricks. Buttons only, no text inputs (Shake-to-Undo stays clean). The 30 s window is unchanged for every difficulty.
- **Set:** the setter selects N distinct landed tricks (tap to toggle; on Easy tapping another banner switches the single selection as before). Submit shows live progress (`SELECT 2 MORE TRICKS` → `SUBMIT 3 TRICKS`).
- **Match:** the defender sees the target tricks as a checklist of chips (`MATCH 3 TRICKS`); chips turn green as matching tricks are landed / selected. Matching is order-independent multiset matching on canonical trick names (two Kickflips set = two separate landed Kickflips needed). All N matched → CLEAN MATCH; otherwise the defender gets a letter.
- **Time-up:** with at least N landed tricks the banners stay selectable; with fewer than N the result says `TIME'S UP — LANDED X OF N TRICKS` with Pass set / Try Again (setter) or a letter (defender).
- A difficulty badge (`HARD · 3 TRICKS`) shows under the scoreboard during a match; results, handoff and the victory recap list every trick (`Varial Heelflip · Laser Flip · 360 Pop Shove-It`).
- Saved v0.8.0–v0.8.3 matches load as Easy (`fromJSON` hydrates `difficulty`, `challengeTricks`, `selectedIds`).
- **Consistent trick names:** every flat spin is now a "Pop Shove-It": `Pop Shove-It`, `Frontside Pop Shove-It`, `360 Pop Shove-It`, `Frontside 360 Pop Shove-It`, `540 Pop Shove-It`, `Frontside 540 Pop Shove-It`, `720 Pop Shove-It`, `Frontside 720 Pop Shove-It` (rules, classifier fallback, `TRICK_NAMES`, Lab dropdown, Trick Guide cards). `SG.canonicalTrickName()` maps legacy labels (`360 Shove-It`, `Frontside Shove-It`, `FS Shove-It`, `Tre Flip`) onto the canonical name; `SG.sameTrick` / `SG.matchOf`, S.K.A.T.E. matching and saved matches / Lab intent use it.
- Tests: `test/skatedifficulty-v084.js`.

## v0.9.3 - Trick Guide: compact layout + point values

- **Layout:** on phones the Trick Guide list is one full-width column of compact cards, so there are no orphan half-rows (Basics had one card, Shove-its three) and no wasted space. Each card: trick name with a gold **NN PTS** badge on the top line, a one-line description, then difficulty dots + label on the left and the rotation pills on the right. About 6 tricks fit on a 390x844 screen. From 600 px wide the list goes back to two columns, and an odd last card in a group spans the full row.
- **Points:** every card shows the trick's base points, read live from the classifier / rule table through SG.guide.basePoints() (rule pts, or fallbackPts for unlisted tricks), so the guide cannot drift from the game. The 3D detail view shows a **BASE POINTS** badge under the description plus a one-line scoring note, and a **HOW SCORING WORKS** strip sits at the bottom of the list.
- **How scoring actually works (unchanged):** base points for a clean catch; a sketchy landing scores half; a bail scores 0 and resets the streak; in free skate the score grows by base points x streak, capped at x5. There is no height / airtime bonus.
- **New guide entries:** Frontside 360 Pop Shove-It (45), Frontside 540 Pop Shove-It (70), Frontside 720 Pop Shove-It (90), Triple Kickflip (140), Triple Heelflip (140). The guide now lists 21 tricks.
- Tests: test/guidelayout-v093.js.

## v0.9.2 - S.K.8.: shorter 3-letter game

- **Game length in the lobby:** a `GAME LENGTH` selector with two buttons, `S.K.A.T.E. · 5 LETTERS` (default) and `S.K.8. · 3 LETTERS`, sits under Difficulty. Buttons only, no new text inputs.
- **Rules:** S.K.8. plays exactly like S.K.A.T.E. (set / match, difficulties, pass & play and send link), but a player spells `S`, `K`, `8`: the 3rd missed match gives `8` and ends the game.
- **Display:** with S.K.8. selected the lobby copy says `Spell S.K.8. and you lose.` and the scoreboard shows `S · K · 8` pips. During an S.K.8. match the overlay header reads `S.K.8.`, both players' cards show `S · K · 8`, and the victory screen says e.g. `Alex got 8 — Dillon wins S.K.8.!`. In YOUR GAMES, S.K.8. cards show `S·K·8` pips and an `S.K.8. · 3 LETTERS` pill.
- **Turn links:** S.K.8. links carry `m: "sk8"`; full S.K.A.T.E. links omit it, so v0.9.0 / v0.9.1 links decode unchanged. Letters are validated against the word (0..3 for S.K.8., 0..5 for S.K.A.T.E.). Share messages start with `S.K.8. (Hard) — ...` for S.K.8. matches.
- **Saves:** the game length lives on the match state (`word`), so the multi-game store keeps S.K.8. and S.K.A.T.E. matches side by side; older saves without `word` load as S.K.A.T.E. PLAY AGAIN keeps the game length.
- Code: `src/skate-mode.js` (`WORDS`, `wordOf`, `wordLetters`, `maxLetters`, `wordLabel`, `letterFor`, `hasLost`, `setWord`). Tests: `test/sk8-v092.js`.

## v0.9.1 - S.K.A.T.E. multi-game: several matches at once

- **Several games at once:** every S.K.A.T.E. match (Send Link and Pass & Play) is saved under its own 6-char id in a multi-game store (`skatephone.skate.games.v1`, `src/skate-store.js`). Send out several challenges and come back to each one separately, whenever the reply arrives.
- **GAMES list:** the top-right button in S.K.A.T.E. is now `GAMES (N)` inside a match (`MY GAMES (N)` in the lobby). It opens a list of every saved match as a tappable card: both players with their S·K·A·T·E letter pips, a difficulty pill (`HARD · 3`), a mode tag (`2 PHONES` / `1 PHONE`), a status badge (`ALEX'S TURN · MATCH`, `DILLON'S TURN · SET`, `READY TO SHARE` when your Send Link turn is waiting on the share card, `FINISHED · DILLON WON`), and turn # / last event / time. The open match is highlighted. `+ NEW GAME` at the top starts a new challenge without deleting anything; `✕` on a card asks `REMOVE? YES / NO` inline (no browser pop-up). Buttons only, no text inputs.
- **Incoming turn links:** a link for a *different* match never overwrites or asks to replace another game: the open match stays in GAMES and the link's match opens (created if new, updated in place if its id is already saved and the link is the same or a newer turn). An *older* turn of the same match still asks first (`This link is from an earlier turn (#1) — your phone already has turn #3 of this match.` with KEEP CURRENT MATCH / LOAD THE LINK), even when another friend's match is open. A live 3-2-1 countdown or 30 s window is never interrupted.
- **Upgrade:** a match saved by v0.8 / v0.9 (single `skatephone.skate.v1` save) is migrated into the games list automatically.
- **Limit:** up to 30 saved matches; finished matches are dropped first when the list is full. Active matches are listed above finished ones, newest first.
- NEW MATCH is replaced by `+ NEW GAME` in the GAMES list (PLAY AGAIN on the victory screen still starts a fresh lobby and keeps the finished match in GAMES).

## v0.9.0 - S.K.A.T.E. Phase 2: shareable turn links (Send Link · 2 phones)

- **Lobby play mode:** two buttons, `SEND LINK · 2 PHONES` and `PASS & PLAY · 1 PHONE` (Pass & Play stays the default and works exactly as in v0.8.4). The Easy / Medium / Hard selector and Edit Names are unchanged; buttons only, no new text inputs.
- **Turn links (`src/skate-link.js`):** after a turn, the whole match position is packed into a compact JSON object with short keys (schema `v`, match `id`, turn counter `t`, difficulty, player names, letters, setter, active player, role, challenge tricks, last-turn summary, and the match log on the final result). It is UTF-8 base64url encoded as `?skate=<token>` on the game URL (`#skate=<token>` is also accepted). Known trick names travel as small codes; every name is canonicalised with `SG.canonicalTrickName()` on decode. Typical links are about 200–350 characters. Malformed links show a friendly error and never crash.
- **Turn flow (like GamePigeon):** set → share to the opponent to match. Clean match → the matcher sets their next trick(s) on the same phone, then shares. Missed match → letter, share back to the setter. Failed set → share to the other player. 5th letter → `SHARE FINAL RESULT`.
- **Handoff card:** recap of what just happened, `SHARE TURN TO <OPPONENT>` (iOS share sheet via `navigator.share`, with a short message like "S.K.A.T.E. (Hard) — Dillon set Varial Heelflip, Laser Flip, 360 Pop Shove-It. Your turn to match all 3!"), `COPY LINK` (clipboard with a fallback that leaves no focused text field), and `CONTINUE ON THIS PHONE`.
- **Opening a link:** the S.K.A.T.E. overlay opens straight into the incoming turn with a recap banner, the scoreboard, difficulty badge, target tricks and `GET READY (3-2-1)`. The link is then removed from the address bar. An older turn of the same match, or a different match while one is in progress, asks `KEEP CURRENT MATCH` / `LOAD THE LINK` first.
- Tests: `test/skatelink-v090.js`.

## v0.9.7 - Sleek Apple / iOS dark-mode polish with early-2000s skate undertones

- **Why:** the v0.9.6 street-zine look (sharp ink boxes, Xerox paper grain, torn edges, typewriter font) felt less finished. Direction: option A, sleek Apple / iOS dark polish with skate accents, keeping subtle grungy early-2000s skate undertones in a modern take.
- **Geometry:** smooth rounded corners everywhere (18-20px cards / sheets / lobby card / 3D stage, 16px guide cards, 12-16px buttons and segmented controls, capsule pills for badges, the cap notices and the iOS-style Board on/off switch with a circular thumb). No torn clip-path edges, no 2px ink rules, no hard-offset print shadows.
- **Surfaces:** obsidian backdrop `#111215`, elevated graphite cards `#191b20`, secondary fills `#23262e`, crisp `1px` hairlines `rgba(255,255,255,.09)`, a subtle top specular edge and soft ambient shadows, plus an ultra-subtle ~2.5% micro-grain.
- **Type:** native Apple system font (`-apple-system` / SF Pro) for all UI, labels, descriptions and buttons; bundled Bebas Neue only on hero / HUD moments (TOSS IT, score numerals, TRICK GUIDE / S.K.A.T.E. titles, trick names, landed trick names). Tabular numerals for scores, timers and points. The Special Elite typewriter font is no longer used.
- **Accents:** curb-orange gradient primary buttons (START, S.K.A.T.E., START MATCH, Pause), gold `NN PTS` / cap pills, cyan for multiplayer / timer accents, orange accent bars on Trick Guide section headers and landed-banner left edges.
- **Kept:** asphalt, wooden deck, LAB tag, notebook Trick Guide button, 5-digit header fit, guide layout (6+ cards per phone screen), multiplayer flow, the 3x / 1080 cap and its single-line cap note, Settings controls >= 40px.
- Tests: `test/iospolish-v097.js`; `test/zineredesign-v096.js` style checks adapted to accept 0.9.6 or later.

## v0.9.6 - Street skate zine redesign (UI audit + taste pass)

- **Audit (v0.9.5, 390x844):** soft rounded translucent "dark SaaS" cards everywhere; START was a white pill with blue text; category headers in the Trick Guide were small and grey; the bright blue 3D stage clashed with the charcoal overlays; Settings was a navy sheet with generic blue buttons while the Lab/Guide/S.K.A.T.E. overlays were charcoal; S.K.A.T.E. letter pips were faint; the amber cap note on landed banners wrapped mid trick name ("LANDED 1260 POP / SHOVE-IT").
- **Look:** photocopied street skate zine / wheatpaste poster. Design tokens in `style.css` `:root` (ink `#0c0c0e` / `#141416`, concrete `#1c1c20`, newsprint `#f3ede0` / `#ebe2cf`, curb orange `#ff5a1f`, caution gold `#ffc229`, spray cyan `#35d4ff`, 2px ink rules, hard-offset `3px 3px 0 #000` shadows). Inline SVG Xerox grain + halftone dots, no network.
- **Type:** bundled OFL fonts in `fonts/` (Bebas Neue display, Anton, Special Elite typewriter) with system condensed fallbacks; monospace tabular readouts, timers and `NN PTS` stamps.
- **Screens:** torn-edge newsprint START strip, stencilled HUD / LAB stamp / S.K.A.T.E. stamp; Trick Guide newsprint index cards with stamped category headers and gold PTS stamps, caution-header HOW SCORING WORKS box, ink-framed 3D stage with halftone concrete backdrop; S.K.A.T.E. poster setup card with sharp segmented toggles, rubber-stamp cap rule, stamped letter pips, wheatpaste landed banners; Settings and Lab restyled to match.
- **Cap note fix:** the cap note is split into two nowrap parts (`.skcapk` + `.skcapo`), so it wraps only between `CAPPED AT 3x / 1080 MAX` and `LANDED <trick>`; text unchanged.
- Asphalt, wooden deck, LAB tag, notebook Trick Guide button, guide layout, multiplayer flow and caps are unchanged.
- Tests: `test/zineredesign-v096.js`.

## v0.9.5 - S.K.A.T.E. multiplayer: 3× flip / 1080° spin cap

- **Why:** in multiplayer, players were throwing the phone very high to reach huge rotations. S.K.A.T.E. and S.K.8. (Pass & Play and Send Link) now cap every landed trick at **3× flips / 1080° spins**. **Free Skate and the Lab stay uncapped.**
- **Cap values (`src/config.js`, `SG.SKATE_CAP`):** `maxFlips: 3` (1 flip = 360°, so 3 = 1080° = Triple), `maxShoves: 6` (1 shove = 180°, so 6 = 1080° = 3 full spins), `maxPitch: 1` (Impossible).
- **Clamping (`SG.capTrick` / `SG.capTrickName`):** a landed toss in a S.K.A.T.E. turn whose |flips| > 3 or |shoves| > 6 is clamped (sign kept) and renamed with the classifier's own naming (`SG.trickName`, shared with `classify()`), keeping the spin direction. Examples: `1260 Pop Shove-It` / `1440 Pop Shove-It` -> `1080 Pop Shove-It`, `Frontside 1260 Pop Shove-It` -> `Frontside 1080 Pop Shove-It`, `4x Kickflip` / `Quad Kickflip` -> `Triple Kickflip`, `5x Heelflip` -> `Triple Heelflip`, `1260 Kickflip` -> `1080 Kickflip`, `1440 4x Kickflip` -> `1080 Triple Kickflip`. The capped trick is what is recorded, shown on the banner, selected, submitted, matched and logged, for the setter and the defender.
- **Links and saves:** turn links cap trick names when encoding and decoding, and saved matches are capped when hydrated, so nothing above 3× / 1080° can be set in S.K.A.T.E.
- **Feedback:** a capped landed banner shows an amber pill `CAPPED AT 3× / 1080° MAX · LANDED <original trick>`. The S.K.A.T.E. lobby shows a small `MAX 3× FLIPS / 1080° SPINS` pill above START MATCH.
- Tests: `test/skatecap-v095.js`.

## v0.9.4 - Trick Guide: Impossible (end-over-end)

- **Impossible added** to the Trick Guide under **Flips**: "360° end-over-end flip over the short axis (nose over tail)." It shows a purple **PITCH 360°** badge and its base points read live from `cfg.pitchRule.pts` (80 PTS) through `SG.guide.basePoints()`, so re-tuning `pitchRule.pts` re-tunes the guide. Difficulty comes from the points (80 = Expert on the guide's scale). The guide now lists 22 tricks.
- **3D preview:** the guide's orientation now takes an optional end-over-end pitch about the phone's short axis (device X), so the 3D phone tumbles nose-over-tail a full 360° during the air phase. A purple pitch ring / arrow (**PITCH α**) is drawn around the short axis, and the readout tile switches to **PITCH α short axis** (current angle, target +360°). The how-to explains the tumble in inches and shows the Lab sensor value pitch α +360°.
- **How Scoring Works:** adds one line for unlisted bigger combos, from the live fallback points: +20 pts per extra 180° of spin and +30 pts per flip (900 Pop Shove-It 110, 540 Kickflip 100, 720 Kickflip 120).
- Tests: `test/guideimpossible-v094.js`.
