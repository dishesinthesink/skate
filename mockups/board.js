/* Original top-down skateboard graphic for the design mockups (no brand logos).
 * v2 (mockups feedback): chunkier popsicle street deck, ~3.3:1 (was ~5:1 and read like a longboard).
 * Popsicle deck with kicked nose/tail, grip-tape texture, plywood edge, 8 truck bolts, trucks and wider wheels
 * peeking out on both sides.   SGMock.board(opts) -> SVG markup string.
 * viewBox 0 0 440 800. Deck itself: x 105..335 (230 wide), y 20..780 (760 long) => 3.30 : 1.
 * Trucks at y 234 and y 566: wheelbase 332 = 43.7 % of the deck length (a real 14 in wheelbase on a 32 in deck).
 * opts: { grip, grip2, edge, wheel, stickers: 'street'|'zine'|'park'|'night'|null } */
(function (g) {
  const NS = 'http://www.w3.org/2000/svg';
  let uid = 0;
  // deck outline: broad rounded nose and tail, nearly straight sides
  const DECK = 'M220,20 C272,20 318,44 330,92 C338,126 335,170 335,220 L335,580 C335,630 338,674 330,708 C318,756 272,780 220,780 ' +
               'C168,780 122,756 110,708 C102,674 105,630 105,580 L105,220 C105,170 102,126 110,92 C122,44 168,20 220,20 Z';
  const GRIP = 'M220,33 C266,33 306,55 317,99 C324,130 322,172 322,220 L322,580 C322,628 324,670 317,701 C306,745 266,767 220,767 ' +
               'C174,767 134,745 123,701 C116,670 118,628 118,580 L118,220 C118,172 116,130 123,99 C134,55 174,33 220,33 Z';
  const TF = 168, TB = 566;   // truck centres (front / back)

  function bolt(x, y) {
    return `<g class="bolt"><circle cx="${x}" cy="${y}" r="11" fill="url(#boltG)" stroke="#3a3d42" stroke-width="1.8"/>` +
           `<circle cx="${x}" cy="${y}" r="6.5" fill="none" stroke="#5b5f66" stroke-width="1.5"/><path d="M${x - 4.2},${y} h8.4 M${x},${y - 4.2} v8.4" stroke="#4a4e55" stroke-width="1.6" stroke-linecap="round"/></g>`;
  }
  // wheel seen from above: a wide rounded block; the outer part sticks out past the deck edge (deck edge is x=105 / 335)
  function wheel(cx, cy) {
    return `<g class="wheel"><rect x="${cx - 36}" y="${cy - 40}" width="72" height="80" rx="24" fill="url(#wheelG)" stroke="#8d8a80" stroke-width="1.6"/>` +
           `<rect x="${cx - 25}" y="${cy - 29}" width="50" height="58" rx="17" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.8"/>` +
           `<circle cx="${cx}" cy="${cy}" r="8" fill="#b9bcc2" stroke="#6d7076" stroke-width="1.4"/></g>`;
  }
  function stickers(kind) {
    if (!kind) return '';
    const S = {
      street: `
        <g transform="rotate(-14 220 290)"><circle cx="220" cy="290" r="52" fill="#f4efe2" stroke="#1b1b1e" stroke-width="4"/><circle cx="220" cy="290" r="43" fill="none" stroke="#ff7a1a" stroke-width="4" stroke-dasharray="6 5"/>
          <path d="M228,254 L204,293 L220,293 L212,326 L238,282 L221,282 Z" fill="#ff7a1a" stroke="#1b1b1e" stroke-width="2.5" stroke-linejoin="round"/></g>
        <g transform="rotate(9 190 470)"><rect x="146" y="442" width="90" height="56" rx="7" fill="#ffd23f" stroke="#1b1b1e" stroke-width="4"/><text x="191" y="482" text-anchor="middle" font-family="'Bangers',cursive" font-size="38" fill="#1b1b1e">SK8</text></g>
        <g transform="rotate(-8 250 660)"><path d="M250,620 L262,648 L293,650 L269,669 L277,700 L250,682 L223,700 L231,669 L207,650 L238,648 Z" fill="#3fd0c9" stroke="#1b1b1e" stroke-width="4" stroke-linejoin="round"/></g>
        <g transform="rotate(16 262 170)"><rect x="236" y="153" width="54" height="32" rx="16" fill="#ff5a8a" stroke="#1b1b1e" stroke-width="3"/></g>`,
      zine: `
        <g transform="rotate(-10 220 290)"><rect x="168" y="256" width="104" height="68" fill="#f3f1ea" stroke="#111" stroke-width="4"/><text x="220" y="306" text-anchor="middle" font-family="'Anton',sans-serif" font-size="48" fill="#111">SK8</text></g>
        <g transform="rotate(7 220 640)"><circle cx="220" cy="640" r="54" fill="#ff3b30" stroke="#111" stroke-width="4"/><path d="M220,606 L230,633 L259,633 L236,650 L244,677 L220,660 L196,677 L204,650 L181,633 L210,633 Z" fill="#f3f1ea"/></g>
        <g transform="rotate(-6 220 725)"><rect x="164" y="708" width="112" height="36" fill="#111"/><text x="220" y="734" text-anchor="middle" font-family="'Special Elite',monospace" font-size="24" fill="#f3f1ea">DIY OR DIE</text></g>`,
      park: `
        <g transform="rotate(-6 220 290)"><circle cx="220" cy="290" r="54" fill="#fff7e6" stroke="#2b6cb0" stroke-width="5"/><path d="M190,290 q15,-22 30,0 t30,0" fill="none" stroke="#2b6cb0" stroke-width="6" stroke-linecap="round"/><path d="M190,308 q15,-22 30,0 t30,0" fill="none" stroke="#f2a33a" stroke-width="6" stroke-linecap="round"/></g>
        <g transform="rotate(8 220 690)"><rect x="164" y="660" width="112" height="60" rx="30" fill="#3fb27f" stroke="#fff7e6" stroke-width="5"/><text x="220" y="702" text-anchor="middle" font-family="'Fredoka','Bangers',sans-serif" font-weight="700" font-size="34" fill="#fff7e6">GO!</text></g>`,
      night: `
        <g transform="rotate(-8 220 290)"><circle cx="220" cy="290" r="52" fill="#14121f" stroke="#ff4fd8" stroke-width="4"/><circle cx="220" cy="290" r="43" fill="none" stroke="#39e6ff" stroke-width="2.5"/>
          <path d="M228,256 L206,293 L220,293 L214,323 L237,284 L222,284 Z" fill="#ffe45e"/></g>
        <g transform="rotate(6 220 690)"><rect x="160" y="666" width="120" height="48" rx="10" fill="#14121f" stroke="#39e6ff" stroke-width="4"/><text x="220" y="701" text-anchor="middle" font-family="'VT323',monospace" font-size="36" fill="#ff4fd8">NIGHT</text></g>`
    };
    return `<g class="stickers">${S[kind] || ''}</g>`;
  }

  g.SGMock = g.SGMock || {};
  g.SGMock.board = function (o) {
    o = Object.assign({ grip: '#1d1d20', grip2: '#2c2c31', edge: '#d9b98a', wheel: '#efe9d8', stickers: null }, o || {});
    const id = 'b' + (++uid);
    const bolts = [];
    for (const cy of [TF, TB]) for (const dx of [-36, 36]) for (const dy of [-30, 30]) bolts.push(bolt(220 + dx, cy + dy));
    return `<svg class="board-svg" viewBox="0 0 440 800" xmlns="${NS}" aria-label="skateboard seen from above">
<defs>
  <pattern id="grip${id}" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="9" height="9" fill="${o.grip}"/><circle cx="2.3" cy="2.3" r="1.35" fill="${o.grip2}"/><circle cx="6.7" cy="6.9" r="1" fill="${o.grip2}"/><circle cx="6.9" cy="1.5" r=".65" fill="rgba(255,255,255,.10)"/></pattern>
  <linearGradient id="wheelG" x1="0" x2="1"><stop offset="0" stop-color="#bdb7a6"/><stop offset=".35" stop-color="${o.wheel}"/><stop offset=".7" stop-color="${o.wheel}"/><stop offset="1" stop-color="#a9a392"/></linearGradient>
  <radialGradient id="boltG" cx=".38" cy=".34" r=".8"><stop offset="0" stop-color="#f1f2f4"/><stop offset=".55" stop-color="#b4b8bf"/><stop offset="1" stop-color="#6e727a"/></radialGradient>
  <linearGradient id="edgeG" x1="0" x2="1"><stop offset="0" stop-color="#b8946a"/><stop offset=".12" stop-color="${o.edge}"/><stop offset=".5" stop-color="#e6cda4"/><stop offset=".88" stop-color="${o.edge}"/><stop offset="1" stop-color="#b08a5e"/></linearGradient>
  <linearGradient id="truckG" x1="0" x2="1"><stop offset="0" stop-color="#8b8f96"/><stop offset=".5" stop-color="#d5d8dd"/><stop offset="1" stop-color="#8b8f96"/></linearGradient>
  <clipPath id="deckClip${id}"><path d="${DECK}"/></clipPath>
  <clipPath id="gripClip${id}"><path d="${GRIP}"/></clipPath>
  <filter id="ds${id}" x="-30%" y="-10%" width="160%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="12" flood-color="#000" flood-opacity=".55"/></filter>
</defs>
<g filter="url(#ds${id})">
  <!-- wheels + trucks peeking out on both sides -->
  ${wheel(52, TF)}${wheel(388, TF)}${wheel(52, TB)}${wheel(388, TB)}
  <rect x="60" y="${TF - 11}" width="320" height="22" rx="8" fill="url(#truckG)"/>
  <rect x="60" y="${TB - 11}" width="320" height="22" rx="8" fill="url(#truckG)"/>
  <!-- deck: plywood edge, grip tape -->
  <path d="${DECK}" fill="url(#edgeG)" stroke="#7d5f3c" stroke-width="2.5"/>
  <path d="${GRIP}" fill="url(#grip${id})"/>
  <path d="${GRIP}" fill="none" stroke="rgba(0,0,0,.55)" stroke-width="2.5"/>
  <!-- kicked nose / tail: the ends lift, so the tips catch light and a curved kick line shows -->
  <g clip-path="url(#deckClip${id})">
    <path d="M60,10 H380 V96 C330,124 110,124 60,96 Z" fill="rgba(255,255,255,.10)"/>
    <path d="M60,84 C130,116 310,116 380,84" fill="none" stroke="rgba(0,0,0,.38)" stroke-width="4"/>
    <path d="M60,91 C130,123 310,123 380,91" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="2.5"/>
    <path d="M60,790 H380 V704 C330,676 110,676 60,704 Z" fill="rgba(255,255,255,.10)"/>
    <path d="M60,716 C130,684 310,684 380,716" fill="none" stroke="rgba(0,0,0,.38)" stroke-width="4"/>
    <path d="M60,709 C130,677 310,677 380,709" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="2.5"/>
  </g>
  ${bolts.join('')}
  <g clip-path="url(#gripClip${id})">${stickers(o.stickers)}</g>
</g>
</svg>`;
  };
})(window);
