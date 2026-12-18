/**
 * A.T.O.M. — despertador do Pomodoro no estilo do Atom (mesmo vermelho, contorno
 * escuro, brilho e detalhes em ciano). Três modelos:
 *   'atom'            redondo de sinos com visor digital e anel do tempo
 *   'atom-ponteiros'  redondo de sinos com mostrador, ponteiro e anel do tempo
 *   'atom-radio'      rádio-relógio (pílula deitada) com visor e barra do tempo
 * O tempo restante entra pela variável CSS --ck-frac (1 = cheio, 0 = acabou).
 */
export const ATOM_CLOCKS = ['atom', 'atom-ponteiros', 'atom-radio'];

const DEFS = `<defs>
<radialGradient id="ck-rb" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="#ff6a5c"/><stop offset=".45" stop-color="#e11d1d"/><stop offset="1" stop-color="#9c1014"/></radialGradient>
<linearGradient id="ck-pb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff6a5c"/><stop offset=".35" stop-color="#e11d1d"/><stop offset="1" stop-color="#9c1014"/></linearGradient>
<linearGradient id="ck-bell" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7a6e"/><stop offset=".5" stop-color="#e11d1d"/><stop offset="1" stop-color="#8f1212"/></linearGradient>
<radialGradient id="ck-lcd" cx="50%" cy="40%" r="70%"><stop offset="0" stop-color="#241a30"/><stop offset="1" stop-color="#120c19"/></radialGradient>
</defs>`;

const bell = (side, d, ox, oy, rot) =>
  `<g class="ck-bell ck-bell-${side}" style="transform-origin:${ox}px ${oy}px"><g transform="rotate(${rot} ${ox} ${oy})">`
  + `<path d="${d}" fill="url(#ck-bell)" stroke="#4a080c" stroke-width="5" stroke-linejoin="round"/>`
  + `</g></g>`;

const waves = (x, y, dir) =>
  `<g class="ck-waves" transform="translate(${x},${y}) scale(${dir},1)">`
  + `<path d="M6,-8 q6,8 0,16"/><path d="M13,-13 q9,13 0,26"/></g>`;

const legs = (y1, y2, xl, xr) =>
  `<path class="ck-leg" d="M${xl} ${y1} L${xl - 10} ${y2}"/><path class="ck-leg" d="M${xr} ${y1} L${xr + 10} ${y2}"/>`;

function roundBody(face) {
  return bell('l', 'M14 40 C14 8 66 8 66 40 Z', 40, 34, -28)
    + bell('r', 'M84 40 C84 8 136 8 136 40 Z', 110, 34, 28)
    + `<g class="ck-hammer" style="transform-origin:75px 34px"><rect x="72.5" y="14" width="5" height="22" rx="2" fill="#4a080c"/><circle cx="75" cy="12" r="5" fill="#00F0FF" stroke="#4a080c" stroke-width="3"/></g>`
    + legs(150, 164, 40, 110)
    + `<circle cx="79" cy="100" r="58" fill="#7d0f14"/>`
    + `<circle cx="75" cy="96" r="58" fill="url(#ck-rb)" stroke="#4a080c" stroke-width="5"/>`
    + `<path d="M33 72 A50 50 0 0 1 92 44" stroke="#ffb3aa" stroke-width="6" fill="none" stroke-linecap="round" opacity=".55"/>`
    + face
    + waves(14, 30, -1) + waves(136, 30, 1);
}

const FACE_DIGITAL = `<circle cx="75" cy="98" r="42" fill="#b3171a" stroke="#5a0a0e" stroke-width="3"/>`
  + `<circle cx="75" cy="98" r="36" fill="url(#ck-lcd)" stroke="#2a0608" stroke-width="2"/>`
  + `<circle cx="75" cy="98" r="31" fill="none" stroke="rgba(0,240,255,.18)" stroke-width="4"/>`
  + `<circle class="ck-ring" cx="75" cy="98" r="31" pathLength="100" transform="rotate(-90 75 98)"/>`
  + `<text class="ck-time" x="75" y="104">25:00</text>`
  + `<text class="ck-phase" x="75" y="117">ESTUDO</text>`;

const FACE_ANALOG = `<circle cx="75" cy="98" r="42" fill="#D93838" stroke="#5a0a0e" stroke-width="4"/>`
  + `<g stroke="#5a0a0e" stroke-width="3" stroke-linecap="round"><path d="M75 62v7M75 127v7M39 98h7M104 98h7"/></g>`
  + `<circle cx="75" cy="98" r="34" fill="none" stroke="rgba(0,240,255,.15)" stroke-width="4"/>`
  + `<circle class="ck-ring" cx="75" cy="98" r="34" pathLength="100" transform="rotate(-90 75 98)"/>`
  + `<g class="ck-hand"><path d="M75 98 L75 70" stroke="#1A1323" stroke-width="5" stroke-linecap="round"/></g>`
  + `<circle cx="75" cy="98" r="5" fill="#1A1323"/>`
  + `<text class="ck-time ck-time-mini" x="75" y="120">25:00</text>`;

function radioBody() {
  return bell('l', 'M26 36 C26 10 66 10 66 36 Z', 46, 30, -20)
    + bell('r', 'M94 36 C94 10 134 10 134 36 Z', 114, 30, 20)
    + `<g class="ck-hammer" style="transform-origin:80px 34px"><rect x="77.5" y="18" width="5" height="18" rx="2" fill="#4a080c"/><circle cx="80" cy="16" r="5" fill="#00F0FF" stroke="#4a080c" stroke-width="3"/></g>`
    + legs(108, 122, 38, 122)
    + `<rect x="14" y="40" width="138" height="74" rx="37" fill="#7d0f14"/>`
    + `<rect x="10" y="36" width="138" height="74" rx="37" fill="url(#ck-pb)" stroke="#4a080c" stroke-width="5"/>`
    + `<path d="M30 46 H120" stroke="#ffb3aa" stroke-width="5" stroke-linecap="round" opacity=".5"/>`
    + `<rect x="34" y="54" width="90" height="42" rx="12" fill="#120c19" stroke="#5a0a0e" stroke-width="3"/>`
    + `<text class="ck-time" x="79" y="80">25:00</text>`
    + `<rect x="44" y="86" width="70" height="3" rx="1.5" fill="rgba(0,240,255,.2)"/>`
    + `<rect class="ck-bar" x="44" y="86" width="70" height="3" rx="1.5"/>`
    + waves(22, 26, -1) + waves(138, 26, 1);
}

export function clockHTML(variant = 'atom') {
  const radio = variant === 'atom-radio';
  const vb = radio ? '0 0 160 130' : '0 0 150 168';
  const body = radio ? radioBody() : roundBody(variant === 'atom-ponteiros' ? FACE_ANALOG : FACE_DIGITAL);
  const pivot = radio ? '80px 70px' : '75px 95px';
  return `<div class="ck ck-${variant}" style="--ck-ar:${radio ? '1.23' : '.893'}">`
    + `<svg class="ck-svg" viewBox="${vb}" aria-hidden="true">${DEFS}`
    + `<g class="ck-body" style="transform-origin:${pivot}"><g transform="rotate(-8 ${pivot.replace(/px/g, '')})">${body}</g></g>`
    + `</svg></div>`;
}
