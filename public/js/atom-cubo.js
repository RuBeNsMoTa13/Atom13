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
  <g class="a3-mic" transform="translate(560,150)">
    <circle class="a3-ring" r="34"/><circle class="a3-ring a3-ring2" r="34"/>
    <rect x="-9" y="-22" width="18" height="30" rx="9"/>
    <path d="M-16,-2 Q-16,18 0,18 Q16,18 16,-2 M0,18 V27 M-10,27 H10"/>
  </g>
  <g class="a3-dots"><circle cx="420" cy="40" r="10"/><circle cx="452" cy="14" r="13"/><circle cx="490" cy="-16" r="16"/></g>
  <text class="a3-mark a3-q" x="470" y="30">?</text>
  <text class="a3-mark a3-ex" x="470" y="30">!</text>
  <text class="a3-mark a3-zz" x="460" y="40">z</text>
</svg>`;

export const ATOM_CUBO = {
  id: 'atom',
  name: 'Atom',
  html: `<span class="a3-shadow"></span><div class="a3"><img class="a3-img" src="/img/atom/cubo.webp" alt="" draggable="false">${FACE}</div>`,
};
