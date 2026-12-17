/* v0.7.12: iOS Safari ignores user-scalable=no / maximum-scale (since iOS 10), so a double tap or pinch could still zoom the page,
 * pushing the gear off-screen and leaving the game "stuck". This file blocks the zoom gestures without breaking taps or scrolling:
 *  - gesturestart / gesturechange / gestureend (Safari pinch) -> preventDefault
 *  - dblclick -> preventDefault
 *  - double-tap: if two touchends land within 300 ms, preventDefault the second one, EXCEPT on real controls (buttons, inputs,
 *    selects, labels, links, summary, the Guide's 3D stage) so their clicks still fire (they already have touch-action:manipulation,
 *    which stops double-tap zoom on them anyway). Scrolling is untouched: touchmove is never cancelled.
 *  - if the page still ends up zoomed (visualViewport.scale > 1), the viewport meta is re-applied, which makes iOS snap back to 1x. */
(function () {
  'use strict';
  const SG = window.SG || (window.SG = {});
  const VIEWPORT = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
  const DOUBLE_TAP_MS = 300;
  const CONTROL = 'button, a, input, select, textarea, label, summary, [role="button"], .gstage, [contenteditable]';
  const stop = e => { if (e.cancelable) e.preventDefault(); };

  ['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, stop, { passive: false }));
  document.addEventListener('dblclick', stop, { passive: false });

  let lastEnd = -Infinity;
  function onTouchEnd(e) {
    const now = e.timeStamp || performance.now();
    const isControl = !!(e.target && e.target.closest && e.target.closest(CONTROL));
    const multi = e.touches && e.touches.length > 0;          // second finger of a pinch still down
    if (!isControl && !multi && now - lastEnd < DOUBLE_TAP_MS) stop(e);
    lastEnd = now;
  }
  document.addEventListener('touchend', onTouchEnd, { passive: false });
  // two-finger touches outside the scrollable overlays: no pinch
  document.addEventListener('touchmove', e => { if (e.touches && e.touches.length > 1) stop(e); }, { passive: false });

  // un-zoom if it happens anyway
  function fixZoom() {
    const vv = window.visualViewport;
    if (!vv || vv.scale <= 1.01) return false;
    const m = document.querySelector('meta[name="viewport"]');
    if (m) { m.setAttribute('content', VIEWPORT + ', minimum-scale=1'); setTimeout(() => m.setAttribute('content', VIEWPORT), 60); }
    window.scrollTo(0, 0);
    return true;
  }
  if (window.visualViewport) { window.visualViewport.addEventListener('resize', fixZoom); window.visualViewport.addEventListener('scroll', fixZoom); }

  SG.touchGuard = { VIEWPORT, DOUBLE_TAP_MS, CONTROL, onTouchEnd, fixZoom, _reset: () => { lastEnd = -Infinity; } };
})();
