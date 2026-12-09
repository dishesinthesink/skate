/* Original top-down skateboard graphic for the design mockups (no brand logos).
 * Popsicle deck with kicked nose/tail (drawn as a darker end cap + the curved kick line), grip-tape texture,
 * plywood edge, 8 truck bolts, trucks and wheels peeking out on both sides.   SGMock.board(opts) -> SVG markup string.
 * viewBox 0 0 300 800. opts: { grip, grip2, edge, wheel, bolt, stickers: 'street'|'zine'|'park'|'night'|null, shadow } */
(function (g) {
  const NS = 'http://www.w3.org/2000/svg';
  let uid = 0;
  const DECK = 'M150,14 C184,14 214,30 222,66 C229,98 226,140 224,190 C222,250 221,320 221,400 C221,480 222,550 224,610 C226,660 229,702 222,734 C214,770 184,786 150,786 ' +
               'C116,786 86,770 78,734 C71,702 74,660 76,610 C78,550 79,480 79,400 C79,320 78,250 76,190 C74,140 71,98 78,66 C86,30 116,14 150,14 Z';
  const GRIP = 'M150,25 C180,25 205,40 212,72 C218,102 215,142 213,190 C211,250 210,320 210,400 C210,480 211,550 213,610 C215,658 218,698 212,728 C205,760 180,775 150,775 ' +
               'C120,775 95,760 88,728 C82,698 85,658 87,610 C89,550 90,480 90,400 C90,320 89,250 87,190 C85,142 82,102 88,72 C95,40 120,25 150,25 Z';

  function bolt(x, y) {
    return `<g class="bolt"><circle cx="${x}" cy="${y}" r="8.5" fill="url(#boltG)" stroke="#3a3d42" stroke-width="1.4"/>` +
           `<circle cx="${x}" cy="${y}" r="5" fill="none" stroke="#5b5f66" stroke-width="1.2"/><path d="M${x - 3.2},${y} h6.4 M${x},${y - 3.2} v6.4" stroke="#4a4e55" stroke-width="1.3" stroke-linecap="round"/></g>`;
  }
  function wheel(cx, cy) {
    return `<g class="wheel"><rect x="${cx - 19}" y="${cy - 27}" width="38" height="54" rx="15" fill="url(#wheelG)" stroke="#8d8a80" stroke-width="1.2"/>` +
           `<rect x="${cx - 12}" y="${cy - 19}" width="24" height="40" rx="10" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.4"/>` +
           `<circle cx="${cx}" cy="${cy}" r="5.5" fill="#b9bcc2" stroke="#6d7076" stroke-width="1"/></g>`;
  }
  function stickers(kind) {
    if (!kind) return '';
    const S = {
      street: `
        <g transform="rotate(-14 150 250)"><circle cx="150" cy="250" r="40" fill="#f4efe2" stroke="#1b1b1e" stroke-width="3"/><circle cx="150" cy="250" r="33" fill="none" stroke="#ff7a1a" stroke-width="3" stroke-dasharray="5 4"/>
          <path d="M156,222 L138,252 L150,252 L144,278 L164,244 L151,244 Z" fill="#ff7a1a" stroke="#1b1b1e" stroke-width="2" stroke-linejoin="round"/></g>
        <g transform="rotate(9 128 470)"><rect x="92" y="446" width="76" height="46" rx="6" fill="#ffd23f" stroke="#1b1b1e" stroke-width="3"/><text x="130" y="478" text-anchor="middle" font-family="'Bangers',cursive" font-size="30" fill="#1b1b1e">SK8</text></g>
        <g transform="rotate(-8 176 600)"><path d="M176,566 L186,590 L212,592 L192,608 L199,634 L176,619 L153,634 L160,608 L140,592 L166,590 Z" fill="#3fd0c9" stroke="#1b1b1e" stroke-width="3" stroke-linejoin="round"/></g>
        <g transform="rotate(16 180 150)"><rect x="160" y="136" width="44" height="26" rx="13" fill="#ff5a8a" stroke="#1b1b1e" stroke-width="2.5"/></g>`,
      zine: `
        <g transform="rotate(-10 150 250)"><rect x="108" y="222" width="84" height="56" fill="#f3f1ea" stroke="#111" stroke-width="3"/><text x="150" y="263" text-anchor="middle" font-family="'Anton',sans-serif" font-size="38" fill="#111">SK8</text></g>
        <g transform="rotate(7 150 520)"><circle cx="150" cy="520" r="44" fill="#ff3b30" stroke="#111" stroke-width="3"/><path d="M150,492 L158,514 L182,514 L163,528 L170,550 L150,536 L130,550 L137,528 L118,514 L142,514 Z" fill="#f3f1ea"/></g>
        <g transform="rotate(-6 150 700)"><rect x="104" y="684" width="92" height="30" fill="#111"/><text x="150" y="706" text-anchor="middle" font-family="'Special Elite',monospace" font-size="20" fill="#f3f1ea">DIY OR DIE</text></g>`,
      park: `
        <g transform="rotate(-6 150 240)"><circle cx="150" cy="240" r="42" fill="#fff7e6" stroke="#2b6cb0" stroke-width="4"/><path d="M126,240 q12,-18 24,0 t24,0" fill="none" stroke="#2b6cb0" stroke-width="5" stroke-linecap="round"/><path d="M126,254 q12,-18 24,0 t24,0" fill="none" stroke="#f2a33a" stroke-width="5" stroke-linecap="round"/></g>
        <g transform="rotate(8 150 690)"><rect x="104" y="664" width="92" height="50" rx="25" fill="#3fb27f" stroke="#fff7e6" stroke-width="4"/><text x="150" y="699" text-anchor="middle" font-family="'Fredoka','Bangers',sans-serif" font-weight="700" font-size="28" fill="#fff7e6">GO!</text></g>`,
      night: `
        <g transform="rotate(-8 150 250)"><circle cx="150" cy="250" r="40" fill="#14121f" stroke="#ff4fd8" stroke-width="3"/><circle cx="150" cy="250" r="33" fill="none" stroke="#39e6ff" stroke-width="2"/>
          <path d="M156,224 L139,253 L150,253 L145,277 L163,245 L151,245 Z" fill="#ffe45e"/></g>
        <g transform="rotate(6 150 680)"><rect x="100" y="660" width="100" height="40" rx="8" fill="#14121f" stroke="#39e6ff" stroke-width="3"/><text x="150" y="689" text-anchor="middle" font-family="'VT323',monospace" font-size="30" fill="#ff4fd8">NIGHT</text></g>`
    };
    return `<g class="stickers">${S[kind] || ''}</g>`;
  }

  g.SGMock = g.SGMock || {};
  g.SGMock.board = function (o) {
    o = Object.assign({ grip: '#1d1d20', grip2: '#2c2c31', edge: '#d9b98a', wheel: '#efe9d8', stickers: null }, o || {});
    const id = 'b' + (++uid);
    const bolts = [];
    for (const cy of [168, 632]) for (const dx of [-27, 27]) for (const dy of [-25, 25]) bolts.push(bolt(150 + dx, cy + dy));
    return `<svg class="board-svg" viewBox="0 0 300 800" xmlns="${NS}" aria-label="skateboard seen from above">
<defs>
  <pattern id="grip${id}" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="7" height="7" fill="${o.grip}"/><circle cx="1.8" cy="1.8" r="1.05" fill="${o.grip2}"/><circle cx="5.2" cy="5.4" r=".8" fill="${o.grip2}"/><circle cx="5.4" cy="1.2" r=".5" fill="rgba(255,255,255,.10)"/></pattern>
  <linearGradient id="wheelG" x1="0" x2="1"><stop offset="0" stop-color="#bdb7a6"/><stop offset=".35" stop-color="${o.wheel}"/><stop offset=".7" stop-color="${o.wheel}"/><stop offset="1" stop-color="#a9a392"/></linearGradient>
  <radialGradient id="boltG" cx=".38" cy=".34" r=".8"><stop offset="0" stop-color="#f1f2f4"/><stop offset=".55" stop-color="#b4b8bf"/><stop offset="1" stop-color="#6e727a"/></radialGradient>
  <linearGradient id="edgeG" x1="0" x2="1"><stop offset="0" stop-color="#b8946a"/><stop offset=".12" stop-color="${o.edge}"/><stop offset=".5" stop-color="#e6cda4"/><stop offset=".88" stop-color="${o.edge}"/><stop offset="1" stop-color="#b08a5e"/></linearGradient>
  <linearGradient id="truckG" x1="0" x2="1"><stop offset="0" stop-color="#8b8f96"/><stop offset=".5" stop-color="#d5d8dd"/><stop offset="1" stop-color="#8b8f96"/></linearGradient>
  <clipPath id="deckClip${id}"><path d="${DECK}"/></clipPath>
  <clipPath id="gripClip${id}"><path d="${GRIP}"/></clipPath>
  <filter id="ds${id}" x="-30%" y="-10%" width="160%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="12" flood-color="#000" flood-opacity=".55"/></filter>
</defs>
<g filter="url(#ds${id})">
  <!-- wheels + trucks peeking out -->
  ${wheel(50, 168)}${wheel(250, 168)}${wheel(50, 632)}${wheel(250, 632)}
  <rect x="56" y="160" width="188" height="16" rx="6" fill="url(#truckG)"/>
  <rect x="56" y="624" width="188" height="16" rx="6" fill="url(#truckG)"/>
  <!-- deck: plywood edge, grip tape -->
  <path d="${DECK}" fill="url(#edgeG)" stroke="#7d5f3c" stroke-width="2"/>
  <path d="${GRIP}" fill="url(#grip${id})"/>
  <path d="${GRIP}" fill="none" stroke="rgba(0,0,0,.55)" stroke-width="2"/>
  <!-- kicked nose / tail: the ends lift, so the tips catch light and a curved kick line shows -->
  <g clip-path="url(#deckClip${id})">
    <path d="M40,20 H260 V104 C226,124 74,124 40,104 Z" fill="rgba(255,255,255,.10)"/>
    <path d="M40,92 C90,116 210,116 260,92" fill="none" stroke="rgba(0,0,0,.38)" stroke-width="3"/>
    <path d="M40,98 C90,122 210,122 260,98" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="2"/>
    <path d="M40,780 H260 V696 C226,676 74,676 40,696 Z" fill="rgba(255,255,255,.10)"/>
    <path d="M40,708 C90,684 210,684 260,708" fill="none" stroke="rgba(0,0,0,.38)" stroke-width="3"/>
    <path d="M40,702 C90,678 210,678 260,702" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="2"/>
  </g>
  ${bolts.join('')}
  <g clip-path="url(#gripClip${id})">${stickers(o.stickers)}</g>
</g>
</svg>`;
  };
})(window);
