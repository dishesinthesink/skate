/* v0.7.9: game copy of mockups/board.js (the approved deck-only board). Identical art; only the export differs (SG.deckBoard instead
 * of SGMock.board) so the mockups keep their own file and are not affected by game changes.
 * Original top-down skateboard deck for the design mockups (no brand logos).
 * v3 (mockups feedback): ONLY the wooden deck and the grip tape. No trucks, wheels, axles, bolts, stickers or decals.
 *  - Wood: 7-ply maple edge/rim with thin alternating ply + glue lines following the deck outline, a subtle bevel and
 *    thickness shading, and kick shading where the nose and tail bend up.
 *  - Grip: procedurally generated sandpaper grit on a canvas at device pixel ratio (fine specks light/dark, sparkle,
 *    blotchy wear, darker toward the edges, faint scuff patches near nose and tail). Sits inset, leaving a thin wood rim.
 * Proportions unchanged from v2: viewBox 0 0 440 800, deck x 105..335 (230 wide), y 20..780 (760 long) => 3.30 : 1.
 * SGMock.board(opts) -> SVG markup.  opts are accepted for compatibility but no longer change the art. */
(function (g) {
  const NS = 'http://www.w3.org/2000/svg';
  let uid = 0;
  // deck outline: broad rounded nose and tail, nearly straight sides
  const DECK = 'M220,20 C272,20 318,44 330,92 C338,126 335,170 335,220 L335,580 C335,630 338,674 330,708 C318,756 272,780 220,780 ' +
               'C168,780 122,756 110,708 C102,674 105,630 105,580 L105,220 C105,170 102,126 110,92 C122,44 168,20 220,20 Z';
  // grip tape: inset from the deck edge by ~9 units => thin wood rim all round
  const GRIP = 'M220,32 C268,32 306,54 318,98 C325,130 323,172 323,220 L323,580 C323,628 325,670 318,702 C306,746 268,768 220,768 ' +
               'C172,768 134,746 122,702 C115,670 117,628 117,580 L117,220 C117,172 115,130 122,98 C134,54 172,32 220,32 Z';

  function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  /* ---------- grip-tape texture (canvas at device pixel ratio) ---------- */
  let gripURL = null, gripScale = 0;
  function gripTexture() {
    const dpr = g.devicePixelRatio || 1;
    // SVG is 440 units wide; on screen the deck (~230 units) is ~150 css px => ~0.65 css px per unit.
    // Render the texture at ~3 device px per css px so grains stay crisp, capped for memory.
    /* v0.7.9 game: lighter texture. The deck shows at ~142 css px wide (230 of 440 units), so S = 4 texture px per unit is ~3 px
       per css px on a 3x screen; the mockup keeps its own copy at up to S = 7. */
    const S = 4;
    if (gripURL && gripScale === S) return gripURL;
    gripScale = S;
    const W = Math.round(440 * S), H = Math.round(800 * S);
    const c = g.document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(W, H), px = img.data;
    const rnd = mulberry32(20261208);
    const GW = 14, GH = 26, grid = new Float32Array(GW * GH); for (let i = 0; i < grid.length; i++) grid[i] = rnd();
    const blot = (x, y) => { const fx = x / W * (GW - 1), fy = y / H * (GH - 1); const x0 = Math.floor(fx), y0 = Math.floor(fy); const tx = fx - x0, ty = fy - y0;
      const sm = t => t * t * (3 - 2 * t); const sx = sm(tx), sy = sm(ty);
      const x1 = Math.min(GW - 1, x0 + 1), y1 = Math.min(GH - 1, y0 + 1); const a = grid[y0 * GW + x0], b = grid[y0 * GW + x1], cc = grid[y1 * GW + x0], d = grid[y1 * GW + x1];
      return (a * (1 - sx) + b * sx) * (1 - sy) + (cc * (1 - sx) + d * sx) * sy; };
    // scuff patches near nose and tail (worn smooth: lighter, lower contrast)
    const scuffs = [[160, 190, 55, 80], [280, 610, 55, 85]];
    const scuffAt = (ux, uy) => { let s = 0; for (const [cx, cy, rx, ry] of scuffs) { const dx = (ux - cx) / rx, dy = (uy - cy) / ry; const d = dx * dx + dy * dy; if (d < 1) s += (1 - d) * (1 - d) * 1.3; } return Math.min(1, s); };
    const f = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const ux = x / S, uy = y / S;
      let v = 34 + (blot(x, y) - 0.5) * 14;
      const ex = Math.min(ux - 114, 326 - ux) / 36, ey = Math.min(uy - 29, 771 - uy) / 55;
      const e = Math.max(0, Math.min(1, Math.min(ex, ey)));
      v *= 0.62 + 0.38 * e;                                   // darker toward the edges / tips
      const sc = scuffAt(ux, uy); if (sc > 0) v = v * (1 - 0.6 * sc) + 44 * 0.6 * sc;
      f[y * W + x] = v;
      px[(y * W + x) * 4 + 3] = 255;
    }
    // grit grains: dense sandpaper grains ~0.8-1.6 css px across, each with a lit facet and a tiny shadow
    const grainR = 1.35 * (S / 4);                      // texture px; S = 4 tex px per SVG unit ~ 3 device px per css px
    const grains = Math.round(W * H / 26);
    for (let k = 0; k < grains; k++) {
      const x = rnd() * W, y = rnd() * H;
      const ux = x / S, uy = y / S;
      const sc = scuffAt(ux, uy);
      const r = rnd();
      const light = r > 0.42;
      let amp = light ? 38 + rnd() * 80 : -(14 + rnd() * 14);
      amp *= (1 - 0.65 * sc);
      const rad = grainR * (0.7 + rnd() * 0.9);
      const x0 = Math.max(0, Math.floor(x - rad - 1)), x1 = Math.min(W - 1, Math.ceil(x + rad + 1));
      const y0 = Math.max(0, Math.floor(y - rad - 1)), y1 = Math.min(H - 1, Math.ceil(y + rad + 1));
      for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
        const dx = xx - x, dy = yy - y; const d = Math.sqrt(dx * dx + dy * dy);
        if (d > rad) continue;
        const fall = 1 - (d / rad) * (d / rad) * 0.6;
        // facet lighting: upper-left of each grain brighter
        const facet = 1 + 0.35 * (-(dx + dy) / (rad * 1.4));
        f[yy * W + xx] += amp * fall * facet;
      }
    }
    // sparkle: sparse tiny bright specks (reflections off grit)
    const sp = Math.round(W * H / 900);
    for (let k = 0; k < sp; k++) { const x = Math.floor(rnd() * W), y = Math.floor(rnd() * H); f[y * W + x] += 90 + rnd() * 60; if (x + 1 < W && rnd() > 0.5) f[y * W + x + 1] += 40; }
    for (let i = 0; i < W * H; i++) { const v = Math.max(0, Math.min(255, f[i])); px[i * 4] = v * 1.0; px[i * 4 + 1] = v * 0.99; px[i * 4 + 2] = v * 1.03; }
    ctx.putImageData(img, 0, 0);
    gripURL = c.toDataURL('image/png');
    return gripURL;
  }

  /* ---------- wood rim: 7 plies drawn as constant-width bands ----------
   * Strokes are centred on the deck outline and clipped to the deck, so a stroke of width 2*d paints the band from the
   * outer edge inward by d. Paint large d first, then smaller d on top => thin bands of even width all round. */
  function plyBands() {
    // [distance from outer edge (units), colour]  rim is ~12 units wide
    const bands = [
      [12.0, '#dcba88'],  // ply 7 (innermost, next to grip)
      [11.0, '#7d5836'],  // glue
      [10.5, '#e8cda1'],  // ply 6
      [9.4, '#7d5836'],   // glue
      [8.9, '#c4503e'],   // ply 5 dyed accent (muted red)
      [7.9, '#7d5836'],   // glue
      [7.4, '#eacca0'],   // ply 4
      [6.3, '#7d5836'],   // glue
      [5.8, '#e2c394'],   // ply 3
      [4.7, '#7d5836'],   // glue
      [4.2, '#e9cfa4'],   // ply 2
      [3.1, '#7d5836'],   // glue
      [2.6, '#e4c697'],   // ply 1 (outer)
      [1.2, '#6b4a2c'],   // outer bevel / lip
      [0.0, null]
    ];
    return bands.filter(b => b[1]).map(([d, col]) =>
      `<path d="${DECK}" fill="none" stroke="${col}" stroke-width="${(2 * d).toFixed(2)}"/>`).join('');
  }
  // faint lengthwise wood grain in the rim (only visible on the light maple bands)
  function rimGrain(id) {
    let out = '';
    const rnd = mulberry32(77);
    for (let i = 0; i < 26; i++) {
      const x = 105 + rnd() * 230, y0 = 20 + rnd() * 700, len = 30 + rnd() * 90, dx = (rnd() - 0.5) * 3;
      out += `<path d="M${x.toFixed(1)},${y0.toFixed(1)} q${dx.toFixed(1)},${(len / 2).toFixed(1)} 0,${len.toFixed(1)}" fill="none" stroke="${rnd() > 0.5 ? 'rgba(120,80,40,.28)' : 'rgba(255,240,210,.30)'}" stroke-width="${(0.35 + rnd() * 0.5).toFixed(2)}"/>`;
    }
    return `<g mask="url(#rimMask${id})">${out}</g>`;
  }

  g.SG = g.SG || {};
  g.SG.deckBoard = function () {
    const id = 'b' + (++uid);
    const tex = gripTexture();
    return `<svg class="board-svg" viewBox="0 0 440 800" xmlns="${NS}" aria-label="skateboard deck seen from above">
<defs>
  <linearGradient id="wood${id}" x1="0" x2="1"><stop offset="0" stop-color="#a97d50"/><stop offset=".10" stop-color="#d9b483"/><stop offset=".5" stop-color="#e8c99b"/><stop offset=".90" stop-color="#d9b483"/><stop offset="1" stop-color="#a4794c"/></linearGradient>
  <linearGradient id="woodV${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="rgba(255,255,255,.18)"/><stop offset=".5" stop-color="rgba(255,255,255,0)"/><stop offset="1" stop-color="rgba(90,50,20,.22)"/></linearGradient>
  <clipPath id="deckClip${id}"><path d="${DECK}"/></clipPath>
  <clipPath id="gripClip${id}"><path d="${GRIP}"/></clipPath>
  <mask id="rimMask${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="440" height="800"><rect width="440" height="800" fill="#000"/><path d="${DECK}" fill="#fff"/><path d="${GRIP}" fill="#000"/></mask>
  <filter id="ds${id}" x="-30%" y="-10%" width="160%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="12" flood-color="#000" flood-opacity=".55"/></filter>
  <filter id="soft${id}" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="7"/></filter>
</defs>
<g filter="url(#ds${id})">
  <!-- wooden deck + ply rim -->
  <path d="${DECK}" fill="url(#wood${id})"/>
  <g clip-path="url(#deckClip${id})">
    ${plyBands()}
    ${rimGrain(id)}
    <path d="${DECK}" fill="url(#woodV${id})"/>
    <!-- outer bevel: darker lip at the very edge, light rim just inside -->
    <path d="${DECK}" fill="none" stroke="rgba(70,40,15,.55)" stroke-width="3"/>
  </g>
  <!-- grip tape (procedural canvas texture), inset to leave the wood rim -->
  <image href="${tex}" x="0" y="0" width="440" height="800" clip-path="url(#gripClip${id})" preserveAspectRatio="none"/>
  <g clip-path="url(#gripClip${id})">
    <!-- concave shading: the deck is concave across its width, so the middle sits lower and the rails catch light -->
    <linearGradient id="concave${id}" x1="0" x2="1"><stop offset="0" stop-color="rgba(255,255,255,.10)"/><stop offset=".18" stop-color="rgba(255,255,255,0)"/><stop offset=".5" stop-color="rgba(0,0,0,.16)"/><stop offset=".82" stop-color="rgba(255,255,255,0)"/><stop offset="1" stop-color="rgba(255,255,255,.10)"/></linearGradient>
    <rect x="100" y="0" width="240" height="800" fill="url(#concave${id})"/>
    <!-- kick shading: where the nose / tail bends up, a soft curved shadow sits in the bend and the lifted tip catches light -->
    <linearGradient id="noseK${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="29" y2="185"><stop offset="0" stop-color="rgba(255,255,255,.13)"/><stop offset=".55" stop-color="rgba(255,255,255,.03)"/><stop offset="1" stop-color="rgba(0,0,0,0)"/></linearGradient>
    <linearGradient id="tailK${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="771" y2="615"><stop offset="0" stop-color="rgba(255,255,255,.13)"/><stop offset=".55" stop-color="rgba(255,255,255,.03)"/><stop offset="1" stop-color="rgba(0,0,0,0)"/></linearGradient>
    <rect x="100" y="20" width="240" height="180" fill="url(#noseK${id})"/>
    <rect x="100" y="600" width="240" height="180" fill="url(#tailK${id})"/>
    <path d="M114,104 C160,166 280,166 326,104 L326,132 C280,194 160,194 114,132 Z" fill="rgba(0,0,0,.17)" filter="url(#soft${id})"/>
    <path d="M114,696 C160,634 280,634 326,696 L326,668 C280,606 160,606 114,668 Z" fill="rgba(0,0,0,.17)" filter="url(#soft${id})"/>
    <!-- grip edge: thin dark lip where the tape meets the wood -->
    <path d="${GRIP}" fill="none" stroke="rgba(0,0,0,.6)" stroke-width="2.2"/>
  </g>
</g>
</svg>`;
  };
})(typeof window !== 'undefined' ? window : globalThis);
