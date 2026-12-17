/**
 * A.T.O.M. — corpo padrão "Atom" (cubo da referência do design system).
 * O cubo é uma imagem sem rosto; o rosto (olhos, boca, extras) é SVG por cima,
 * animado em CSS (atom-cubo.css) conforme o estado .s-* do .atom-char.
 * Coordenadas no espaço da imagem (510x478).
 */
const eye = (cls, x, y) =>
  `<g transform="translate(${x},${y}) rotate(-11.7)"><g class="a3-eye ${cls}"><rect x="-16" y="-31" width="32" height="62" rx="8"/><rect class="a3-scanl" x="-16" y="-2" width="32" height="4"/></g></g>`;

const FACE = `
<svg class="a3-face" viewBox="0 0 510 478" aria-hidden="true">
  ${eye('a3-eye-l', 288, 256)}
  ${eye('a3-eye-r', 389.5, 235)}
  <g transform="translate(345,308) rotate(-11.7)">
    <rect class="a3-mouth" x="-29" y="-4" width="58" height="8" rx="4"/>
    <path class="a3-smile" d="M-30,-6 Q0,22 30,-6"/>
  </g>
  <g transform="translate(345,262) rotate(-11.7)"><rect class="a3-beam" x="-125" y="-3" width="250" height="6" rx="3"/></g>
  <g class="a3-phones">
    <path class="a3-band" d="M74,206 C30,-50 500,-120 503,150"/>
    <path class="a3-band-in" d="M74,206 C30,-50 500,-120 503,150"/>
    <g transform="matrix(0.945,0.327,0.051,0.999,104.0,262.0)"><rect class="a3-cup" x="-42" y="-62" width="84" height="124" rx="32"/></g><g transform="matrix(0.945,0.327,0.051,0.999,96.2,263.6)"><rect class="a3-cup" x="-42" y="-62" width="84" height="124" rx="32"/></g><g transform="matrix(0.945,0.327,0.051,0.999,88.3,265.2)"><rect class="a3-cup" x="-42" y="-62" width="84" height="124" rx="32"/></g><g transform="matrix(0.945,0.327,0.051,0.999,80.5,266.8)"><rect class="a3-cup" x="-42" y="-62" width="84" height="124" rx="32"/></g><g transform="matrix(0.945,0.327,0.051,0.999,72.6,268.4)"><rect class="a3-cup-plate" x="-42" y="-62" width="84" height="124" rx="32"/><rect class="a3-led" x="-24" y="-6" width="48" height="12" rx="6"/></g>
  </g>
  <g class="a3-dots"><circle cx="420" cy="40" r="10"/><circle cx="452" cy="14" r="13"/><circle cx="490" cy="-16" r="16"/></g>
  <text class="a3-mark a3-q" x="470" y="30">?</text>
  <text class="a3-mark a3-ex" x="470" y="30">!</text>
  <text class="a3-mark a3-zz" x="460" y="40">z</text>
</svg>`;

// Concha direita do fone: fica atrás do cubo (só a borda aparece).
const BACK = `<svg class="a3-face a3-back" viewBox="0 0 510 478" aria-hidden="true"><g class="a3-phones"><path class="a3-band" d="M503,150 L500,160"/><g transform="matrix(0.945,0.327,0.051,0.999,459.0,188.0)"><rect class="a3-cup" x="-42" y="-62" width="84" height="124" rx="32"/></g><g transform="matrix(0.945,0.327,0.051,0.999,468.8,186.0)"><rect class="a3-cup" x="-42" y="-62" width="84" height="124" rx="32"/></g><g transform="matrix(0.945,0.327,0.051,0.999,478.6,184.0)"><rect class="a3-cup" x="-42" y="-62" width="84" height="124" rx="32"/></g><g transform="matrix(0.945,0.327,0.051,0.999,488.4,182.0)"><rect class="a3-cup" x="-42" y="-62" width="84" height="124" rx="32"/></g><g transform="matrix(0.945,0.327,0.051,0.999,498.2,180.0)"><rect class="a3-cup-plate" x="-42" y="-62" width="84" height="124" rx="32"/></g></g></svg>`;

export const ATOM_CUBO = {
  id: 'atom',
  name: 'Atom',
  html: `<span class="a3-shadow"></span><div class="a3">${BACK}<img class="a3-img" src="/img/atom/cubo.webp" alt="" draggable="false">${FACE}</div>`,
};
