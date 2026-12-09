/* v0.7.9: top-down skateboard deck on the main screen + "Board on/off" toggle.
 *  - Art: SG.deckBoard() (src/board.js, the approved deck-only board from mockup 5: wood deck + grip tape, no wheels/trucks/stickers).
 *  - Static and light: the SVG is rasterised ONCE into a PNG at the on-screen pixel size and shown in an <img>. Nothing redraws it
 *    per frame (the asphalt scroll is a separate CSS-composited layer underneath).
 *  - Toggle: small switch top-left of the stage (under the score), mirrored in Settings. Saved in localStorage
 *    ('skatephone.board.v1' = 'on' | 'off'); default on. Taps use the same deliberate-tap guard as the GUIDE tag:
 *    press < 600 ms and < 12 px movement, and while a session runs nothing within 1.5 s of a toss / catch / spin, nor while the
 *    engine is tracking a toss. */
(function () {
  'use strict';
  const SG = window.SG || (window.SG = {});
  const $ = id => document.getElementById(id);
  const KEY = 'skatephone.board.v1';

  // ---------- persistence ----------
  function loadPref(storage) {
    try { const v = (storage || localStorage).getItem(KEY); return v === 'off' ? false : true; } catch (e) { return true; }
  }
  function savePref(on, storage) {
    try { (storage || localStorage).setItem(KEY, on ? 'on' : 'off'); return true; } catch (e) { return false; }
  }

  let on = loadPref();
  const toggles = [$('boardToggle'), $('boardSetToggle')].filter(Boolean);
  function apply() {
    document.body.classList.toggle('board-off', !on);
    for (const t of toggles) {
      t.setAttribute('aria-pressed', on ? 'true' : 'false');
      const l = t.querySelector('.lbl'); if (l) l.textContent = 'BOARD ' + (on ? 'ON' : 'OFF');
    }
    const layer = $('deckLayer'); if (layer && on) ensureRendered();
  }
  function setOn(v) { on = !!v; savePref(on); apply(); }

  // ---------- render once ----------
  let renderedKey = null, rendering = false;
  function ensureRendered() {
    const img = $('deckImg'), layer = $('deckLayer');
    if (!img || !layer || !SG.deckBoard) return;
    const r = layer.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const key = Math.round(r.width) + 'x' + Math.round(r.height) + '@' + dpr;
    if (key === renderedKey || rendering) return;
    rendering = true;
    const t0 = performance.now();
    const svg = SG.deckBoard();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const src = new Image();
    const done = ok => {
      URL.revokeObjectURL(url); rendering = false;
      if (ok) renderedKey = key;
      layer.dataset.rendered = ok ? 'png' : 'svg';
      layer.dataset.renderMs = String(Math.round(performance.now() - t0));
    };
    src.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(r.width * dpr)); c.height = Math.max(1, Math.round(r.height * dpr));
        const ctx = c.getContext('2d');
        ctx.drawImage(src, 0, 0, c.width, c.height);
        // make sure it really painted (a blocked SVG-as-image would leave it blank)
        const px = ctx.getImageData(Math.round(c.width / 2), Math.round(c.height / 2), 1, 1).data;
        if (px[3] === 0) throw new Error('blank');
        if (c.toBlob) c.toBlob(b => { if (b) { const u = URL.createObjectURL(b); img.onload = () => { URL.revokeObjectURL(u); }; img.src = u; } else img.src = c.toDataURL('image/png'); done(true); }, 'image/png');
        else { img.src = c.toDataURL('image/png'); done(true); }
      } catch (e) {
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); done(false);
      }
    };
    src.onerror = () => { img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); done(false); };
    src.src = url;
  }

  // ---------- deliberate-tap guard (same rules as the GUIDE tag, guide-ui.js v0.7.8) ----------
  const GUARD = { windowMs: 1500, maxPressMs: 600, maxMovePx: 12 };
  function guarded() { return !!(SG.guideTapGuard && SG.guideTapGuard.isGuarded && SG.guideTapGuard.isGuarded()); }
  function guardTaps(btn) {
    let press = null, suppressClick = false;
    const now = () => performance.now();
    btn.addEventListener('pointerdown', e => { suppressClick = false; press = { x: e.clientX, y: e.clientY, t: now(), id: e.pointerId, moved: 0 }; });
    btn.addEventListener('pointermove', e => { if (press && e.pointerId === press.id) press.moved = Math.max(press.moved, Math.hypot(e.clientX - press.x, e.clientY - press.y)); });
    btn.addEventListener('pointercancel', () => { press = null; suppressClick = true; });
    btn.addEventListener('click', e => {
      const p = press; press = null;
      const deliberate = !suppressClick && (!p || (now() - p.t <= GUARD.maxPressMs && p.moved <= GUARD.maxMovePx));
      suppressClick = false;
      if (!deliberate || guarded()) { e.preventDefault(); e.stopPropagation(); return; }
      setOn(!on);
    });
  }
  toggles.forEach(guardTaps);

  apply();
  // warm the cached board art shortly after load even if the board is hidden, so turning it on is instant
  const warm = () => { const layer = $('deckLayer'); if (layer) ensureRendered(); };
  if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 2500 }); else setTimeout(warm, 800);
  // re-render only if the on-screen size changes (rotation / resize); never per frame
  let rt = 0;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (on) ensureRendered(); }, 250); });
  window.addEventListener('orientationchange', () => setTimeout(() => { if (on) ensureRendered(); }, 350));

  SG.boardToggle = { isOn: () => on, set: setOn, KEY, loadPref, savePref, GUARD };
})();
