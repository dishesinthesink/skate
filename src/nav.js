/* v0.7.3 overlay navigation: the Kickflip Lab and the Trick Guide are overlays on top of the main game. Each open overlay
 * gets one browser-history entry, so the iPhone back-swipe / browser Back closes the top overlay instead of leaving the page,
 * and the on-screen back buttons go through the same path. Overlays form a stack: Guide opened from the Lab returns to the Lab. */
(function (g) {
  'use strict';
  const SG = g.SG || (g.SG = {});
  const stack = [];          // names of open overlays, bottom first
  const overlays = {};       // name -> { show(), hide() }
  let pending = 0;           // history.back() calls we issued ourselves and have not seen yet

  function register(name, api) { overlays[name] = api; }
  const depth = () => stack.length;

  // v0.8.1: every overlay transition lets go of any focused text field / text selection (iOS Shake to Undo)
  function releaseText() { try { if (SG.shakeUndo) SG.shakeUndo.release('nav'); } catch (e) { /* ignore */ } }

  function push(name) {
    if (stack.indexOf(name) >= 0) return;
    releaseText();
    stack.push(name);
    overlays[name].show();
    try { history.pushState({ sgNav: stack.slice() }, ''); } catch (e) { /* file:// or sandboxed */ }
  }
  // close the top overlay (or a specific one and everything above it) through history, so the history depth stays in sync
  function closeTop() {
    if (!stack.length) return;
    if (pending) return;
    pending++;
    try { history.back(); } catch (e) { pending--; syncTo(stack.slice(0, -1)); }
    setTimeout(() => { if (pending && stack.length) { pending = 0; syncTo(stack.slice(0, -1)); } }, 400);
  }
  function syncTo(target) {
    // close overlays that are no longer in `target` (from the top), open ones that are missing
    if (stack.length && target.indexOf(stack[stack.length - 1]) < 0) releaseText();
    while (stack.length && target.indexOf(stack[stack.length - 1]) < 0) { const n = stack.pop(); overlays[n].hide(); }
    for (const n of target) if (stack.indexOf(n) < 0 && overlays[n]) { stack.push(n); overlays[n].show(); }
  }
  g.addEventListener('popstate', e => {
    if (pending) pending--;
    const t = e.state && Array.isArray(e.state.sgNav) ? e.state.sgNav : [];
    syncTo(t);
  });
  // close everything down to the main game
  function toGame() {
    const n = stack.length;
    if (!n) return;
    pending++;
    try { history.go(-n); } catch (e) { pending--; syncTo([]); }
    // safety net: if the history traversal never reports back, still show the main game
    setTimeout(() => { if (pending && stack.length) { pending = 0; syncTo([]); } }, 400);
  }
  SG.nav = { register, push, closeTop, toGame, depth, stack: () => stack.slice() };
})(typeof window !== 'undefined' ? window : globalThis);
