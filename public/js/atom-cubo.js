/**
 * A.T.O.M. — corpo padrão "Atom" (cubo da referência do design system).
 * O cubo é uma imagem sem rosto; o rosto (olhos, boca, extras) é SVG por cima,
 * animado em CSS (atom-cubo.css) conforme o estado .s-* do .atom-char.
 * Coordenadas no espaço da imagem (510x478).
 */
const eye = (cls, x, y) =>
  `<g transform="translate(${x},${y}) rotate(-11.7)"><g class="a3-eye ${cls}"><rect x="-16" y="-31" width="32" height="62" rx="8"/><rect class="a3-glint" x="-10" y="-24" width="9" height="16" rx="2"/><rect class="a3-glint a3-glint2" x="-10" y="-4" width="5" height="5" rx="1"/></g></g>`;

const FACE = `
<svg class="a3-face" viewBox="0 0 510 478" aria-hidden="true">
  ${eye('a3-eye-l', 288, 256)}
  ${eye('a3-eye-r', 389.5, 235)}
  <g transform="translate(345,308) rotate(-11.7)">
    <rect class="a3-mouth" x="-29" y="-4" width="58" height="8" rx="4"/>
    <path class="a3-smile" d="M-30,-6 Q0,22 30,-6"/>
  </g>
  <g class="a3-waves"><path d="M528.6,243.5 A30,30 0 0 1 528.6,280.5"/><path d="M550.7,226.3 A58,58 0 0 1 550.7,297.7"/><path d="M572.8,209.1 A86,86 0 0 1 572.8,314.9"/></g>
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
