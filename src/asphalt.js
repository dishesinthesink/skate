/* v0.7: blacktop-asphalt scrolling background for the main game screen.
 * Two stacked copies of one procedurally generated, vertically seamless tile are moved with transform (GPU).
 * Cheap: the tile is drawn once at load, the animation only changes a transform, and it pauses when hidden. */
(function (g) {
  'use strict';
  const SG = g.SG || (g.SG = {});
  const TAU = Math.PI * 2;

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // separable box blur that wraps in y (tile is seamless vertically) and clamps in x
  function blur(src, W, H, r) {
    if (r < 1) return src.slice();
    const tmp = new Float32Array(W * H), out = new Float32Array(W * H), n = 2 * r + 1;
    for (let y = 0; y < H; y++) {
      let s = 0; for (let k = -r; k <= r; k++) s += src[y * W + Math.min(W - 1, Math.max(0, k))];
      for (let x = 0; x < W; x++) { tmp[y * W + x] = s / n; s += src[y * W + Math.min(W - 1, x + r + 1)] - src[y * W + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < W; x++) {
      let s = 0; for (let k = -r; k <= r; k++) s += tmp[((k % H) + H) % H * W + x];
      for (let y = 0; y < H; y++) { out[y * W + x] = s / n; s += tmp[((y + r + 1) % H) * W + x] - tmp[((y - r) % H + H) % H * W + x]; }
    }
    return out;
  }

  /* Renders one tile: W x H CSS px at `scale` device px per CSS px. Returns a canvas. */
  function renderTile(opts) {
    const W0 = opts.w, H0 = opts.h, S = opts.scale || 1, rand = mulberry32(opts.seed || 7);
    const W = Math.round(W0 * S), H = Math.round(H0 * S);
    const c = g.document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(W, H), px = img.data;
    const N = W * H;

    // ---- noise fields (CSS px units) ----
    const white = new Float32Array(N); for (let i = 0; i < N; i++) white[i] = rand();
    const field = (cellCss) => norm(blur(white, W, H, Math.max(1, Math.round(cellCss * S))));
    function norm(f) { let m = 0, v = 0; for (let i = 0; i < N; i++) m += f[i]; m /= N; for (let i = 0; i < N; i++) v += (f[i] - m) * (f[i] - m); v = Math.sqrt(v / N) || 1; for (let i = 0; i < N; i++) f[i] = (f[i] - m) / v; return f; }
    const micro = field(0.55);        // film grain (very light)
    const blot = field(34);           // large tonal patches
    const stoneN = field(2.4);        // stone-sized lumps: embedded aggregate
    const wear = field(9);            // paint wear

    // ---- base: dark charcoal binder ----
    const lum = new Float32Array(N);
    for (let i = 0; i < N; i++) lum[i] = 43 + blot[i] * 5 + micro[i] * 3.2;

    // ---- embedded aggregate: scatter pebbles on jittered grids (two sizes), irregular rounded-polygon shapes ----
    const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const pebble = (cx, cy, r, tone, outline) => {
      const n = 7 + Math.floor(rand() * 3), rad = [];
      for (let k = 0; k < n; k++) rad.push(0.74 + rand() * 0.36);
      const rot = rand() * TAU, stretch = 0.72 + rand() * 0.4, cr = Math.cos(rot), sr = Math.sin(rot);
      const rr = Math.ceil(r * 1.35) + 2;
      for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) {
        const u = dx * cr + dy * sr, v = (-dx * sr + dy * cr) / stretch;
        const dist = Math.hypot(u, v) / r; if (dist > 1.45) continue;
        let ang = Math.atan2(v, u) - 0; ang = (ang + TAU) % TAU;
        const f = ang / TAU * n, k0 = Math.floor(f) % n, k1 = (k0 + 1) % n, fr = f - Math.floor(f);
        const rb = rad[k0] * (1 - fr) + rad[k1] * fr;           // polygon radius in this direction
        const x = Math.round(cx + dx); if (x < 0 || x >= W) continue;
        const y = ((Math.round(cy + dy) % H) + H) % H, i = y * W + x;
        if (dist > rb) {                                         // outside: thin dark outline ring (cartoon) + contact shade
          if (outline && dist < rb + 0.28 / Math.max(r / S, 1) * 1.0 + 0.12) lum[i] -= 13 * (1 - (dist - rb) / 0.4 > 0 ? 1 - (dist - rb) / 0.4 : 0);
          continue;
        }
        const a = ss(rb, rb * 0.72, dist);                        // soft-ish edge
        // lighting: top-left lighter, bottom-right darker
        const lit = 1 + 0.16 * Math.max(-1, Math.min(1, -(u + v) / (r * 0.9)));
        lum[i] = lum[i] * (1 - a) + tone * lit * a;
      }
    };
    const scatter = (cell, rMin, rMax, keep, outline) => {
      const cols = Math.max(1, Math.round(W / (cell * S))), rows = Math.max(1, Math.round(H / (cell * S)));
      const cw = W / cols, ch = H / rows;
      for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
        if (rand() > keep) continue;
        const cx = (gx + 0.1 + rand() * 0.8) * cw, cy = (gy + 0.1 + rand() * 0.8) * ch;
        const r = (rMin + rand() * (rMax - rMin)) * S;
        const q = rand();
        // stone colours: light grey, mid grey, warm tan, occasional dark
        let tone = q < 0.42 ? 78 + rand() * 26 : q < 0.78 ? 60 + rand() * 16 : q < 0.9 ? 70 + rand() * 18 : 24 + rand() * 8;
        pebble(cx, cy, r, tone, outline);
      }
    };
    scatter(7.5, 1.3, 3.0, 0.62, false);     // small chips
    scatter(24, 2.6, 5.2, 0.5, true);        // bigger pebbles with a cartoon outline
    // subtle dark pits
    for (let i = 0; i < N; i++) { const v = stoneN[i]; lum[i] -= ss(-1.1, -2.0, v) * 9; }

    for (let i = 0; i < N; i++) { const L = lum[i]; px[i * 4] = L * 1.03; px[i * 4 + 1] = L * 1.0; px[i * 4 + 2] = L * 0.96; px[i * 4 + 3] = 255; }
    ctx.putImageData(img, 0, 0);

    const wrapped = (fn) => { for (const oy of [-H, 0, H]) { ctx.save(); ctx.translate(0, oy); fn(); ctx.restore(); } };
    const css = (v) => v * S;

    // ---- oil stains ----
    const stain = (cx, cy, rx, ry, rot) => wrapped(() => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
      // blobby outline
      const pts = []; const np = 14;
      for (let k = 0; k < np; k++) { const a = k / np * TAU, f = 0.72 + rand() * 0.5; pts.push([Math.cos(a) * rx * f, Math.sin(a) * ry * f]); }
      ctx.beginPath();
      for (let k = 0; k <= np; k++) { const p = pts[k % np], q = pts[(k + 1) % np]; const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2; if (k === 0) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(p[0], p[1], mx, my); }
      ctx.closePath();
      const grd = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(rx, ry));
      grd.addColorStop(0, 'rgba(6,5,8,.74)'); grd.addColorStop(0.7, 'rgba(10,8,11,.55)'); grd.addColorStop(1, 'rgba(14,12,14,.0)');
      ctx.fillStyle = grd; ctx.fill();
      // faint oily sheen rim (cartoon: a thin lighter edge on the upper-left)
      ctx.lineWidth = css(1.2); ctx.strokeStyle = 'rgba(120,110,140,.10)'; ctx.stroke();
      ctx.restore();
    });
    stain(W * (0.12 + rand() * 0.1), H * 0.30, css(46), css(30), 0.4);
    stain(W * (0.78 + rand() * 0.08), H * 0.72, css(60), css(38), -0.3);

    // ---- tar-sealed cracks (cartoon: dark outline, black tar fill) ----
    const crack = (x0, y0, ang, len, wid) => {
      const pts = [[x0, y0]]; let a = ang, x = x0, y = y0; const steps = Math.round(len / 9);
      for (let k = 0; k < steps; k++) {
        a += (rand() - 0.5) * 0.9; x += Math.cos(a) * 9 * S; y += Math.sin(a) * 9 * S; pts.push([x, y]);
        if (rand() < 0.12) { // branch
          let ba = a + (rand() < 0.5 ? 1 : -1) * (0.6 + rand() * 0.6), bx = x, by = y; const bp = [[bx, by]];
          for (let j = 0, n = 3 + Math.floor(rand() * 6); j < n; j++) { ba += (rand() - 0.5) * 0.7; bx += Math.cos(ba) * 8 * S; by += Math.sin(ba) * 8 * S; bp.push([bx, by]); }
          pts.branch = (pts.branch || []); pts.branch.push(bp);
        }
      }
      const path = (p) => { ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]); for (let k = 1; k < p.length - 1; k++) { const mx = (p[k][0] + p[k + 1][0]) / 2, my = (p[k][1] + p[k + 1][1]) / 2; ctx.quadraticCurveTo(p[k][0], p[k][1], mx, my); } ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]); };
      const all = [pts].concat(pts.branch || []);
      wrapped(() => {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const p of all) { path(p); ctx.strokeStyle = 'rgba(10,10,12,.85)'; ctx.lineWidth = css(wid + 2.4); ctx.stroke(); }   // outline
        for (const p of all) { path(p); ctx.strokeStyle = '#1b1a1c'; ctx.lineWidth = css(wid); ctx.stroke(); }                       // tar
        for (const p of all) { path(p); ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.lineWidth = css(wid * 0.35); ctx.stroke(); } // slight sheen
      });
    };
    crack(W * 0.05, H * 0.12, 0.9, 150, 3.2);
    crack(W * 0.95, H * 0.50, 2.4, 170, 3.6);
    crack(W * 0.20, H * 0.86, -0.6, 120, 2.8);

    return { canvas: c, W, H, S, wear, rand };
  }

  /* Painted road markings, drawn with the wear field so they look faded/chipped. */
  function paintMarkings(t, opts) {
    const { canvas, W, H, S, wear } = t;
    const ctx = canvas.getContext('2d');
    const mk = g.document.createElement('canvas'); mk.width = W; mk.height = H;
    const m = mk.getContext('2d');
    const css = (v) => v * S;
    const wrapped = (fn) => { for (const oy of [-H, 0, H]) { m.save(); m.translate(0, oy); fn(); m.restore(); } };
    const dash = css(opts.dash || 150), gap = css(opts.gap || 110), period = dash + gap;
    const nD = Math.max(1, Math.round(H / period));             // integer number of dashes per tile => seamless
    const P = H / nD, D = P * dash / period;
    const lw = css(opts.lineW || 11);
    // centre dashed line (yellow), slightly off-centre to the left
    const lx = W * 0.27;
    m.fillStyle = '#f2c21d';
    wrapped(() => { for (let k = 0; k < nD; k++) { const y0 = k * P; m.fillRect(lx - lw / 2, y0, lw, D); } });
    // partial parking-stall line: short white stripe coming in from the right edge
    const py = H * 0.40;
    m.fillStyle = '#ecece6';
    wrapped(() => { m.save(); m.translate(W, py); m.rotate(-0.22); m.fillRect(-W * 0.42, -lw * 0.42, W * 0.46, lw * 0.84); m.restore(); });

    // wear: chip the paint using the wear noise + speckle holes
    const md = m.getImageData(0, 0, W, H), d = md.data, rnd = t.rand;
    for (let i = 0; i < W * H; i++) {
      if (d[i * 4 + 3] === 0) continue;
      const wv = wear[i];
      let a = 0.86 + wv * 0.12;                 // overall fade
      if (wv < -0.9) a *= 0.25; else if (wv < -0.45) a *= 0.6;
      if (rnd() < 0.06) a *= 0.35;              // little chips
      d[i * 4 + 3] = Math.round(255 * Math.max(0, Math.min(1, a)));
    }
    m.putImageData(md, 0, 0);
    // cartoon outline: dark stroke around paint (draw paint silhouette expanded underneath)
    const ol = g.document.createElement('canvas'); ol.width = W; ol.height = H; const o = ol.getContext('2d');
    const r = css(1.6);
    for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r * .7, r * .7], [-r * .7, r * .7], [r * .7, -r * .7], [-r * .7, -r * .7]]) o.drawImage(mk, dx, dy);
    o.globalCompositeOperation = 'source-in'; o.fillStyle = 'rgba(12,12,14,.75)'; o.fillRect(0, 0, W, H);
    ctx.drawImage(ol, 0, 0);
    ctx.drawImage(mk, 0, 0);
  }

  SG.asphalt = { renderTile, paintMarkings, mulberry32 };

  // ---------------- scrolling controller ----------------
  function init(opts) {
    opts = opts || {};
    const doc = g.document, root = doc.getElementById('road');
    if (!root) return null;
    const reduced = g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const vw = doc.documentElement.clientWidth || 390;
    // large viewport height (Safari toolbars collapsed) so the tile is never shorter than the road layer
    let lvh = 0;
    try { const probe = doc.createElement('div'); probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100lvh;visibility:hidden;pointer-events:none';
      doc.body.appendChild(probe); lvh = probe.getBoundingClientRect().height; probe.remove(); } catch (e) { /* ignore */ }
    const vh = Math.max(doc.documentElement.clientHeight || 0, g.innerHeight || 0, lvh || 0) || 844;
    // texture resolution: 1.5 device px per CSS px keeps the grain crisp on retina phones without a heavy tile
    const dpr = Math.min(g.devicePixelRatio || 1, 1.5);
    const tileH = Math.max(vh * 1.6, 1100);          // taller than the screen so the pattern repeats less often
    const t = renderTile({ w: vw, h: tileH, scale: dpr, seed: 20261208 });
    paintMarkings(t, {});
    const url = t.canvas.toDataURL('image/webp', 0.9);
    const track = root.querySelector('.road-track');
    for (const el of track.children) { el.style.backgroundImage = 'url(' + url + ')'; el.style.height = tileH + 'px'; }
    track.style.height = (tileH * 2) + 'px';

    const BASE = reduced ? 0 : (opts.speed || 70);   // CSS px per second, downward
    let y = 0, last = 0, raf = 0, boost = 0, paused = false, speed = BASE;
    function frame(now) {
      raf = 0;
      if (paused) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now;
      boost *= Math.exp(-dt / 0.55);                  // boost decays
      speed = BASE * (1 + 2.2 * boost);
      y = (y + speed * dt) % tileH;
      track.style.transform = 'translate3d(0,' + (y - tileH).toFixed(2) + 'px,0)';
      if (BASE > 0) raf = g.requestAnimationFrame(frame);
    }
    function start() { if (!raf && !paused && BASE > 0) { last = 0; raf = g.requestAnimationFrame(frame); } }
    function stop() { if (raf) g.cancelAnimationFrame(raf); raf = 0; }
    // pause when the tab is hidden or an overlay (Lab / Guide) covers the main screen
    function update() {
      const covered = doc.hidden || doc.body.classList.contains('inlab') || doc.body.classList.contains('inguide');
      if (covered !== paused) { paused = covered; if (paused) stop(); else start(); }
    }
    doc.addEventListener('visibilitychange', update);
    new MutationObserver(update).observe(doc.body, { attributes: true, attributeFilter: ['class'] });
    g.addEventListener('resize', () => { /* tile is fine for small resizes; orientation is locked to portrait */ });
    track.style.transform = 'translate3d(0,' + (-tileH) + 'px,0)';
    update(); start();
    const api = {
      boost() { if (BASE > 0) { boost = 1; start(); } },
      get speed() { return speed; }, reduced
    };
    if (g.SGApp && SGApp.hooks) SGApp.hooks.throw.unshift(() => api.boost());   // first: a later hook (lab) may throw on odd records
    return api;
  }
  SG.asphalt.init = init;
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => SG.asphalt.init());
  else SG.asphalt.init();
}
