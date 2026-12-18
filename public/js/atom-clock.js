/**
 * A.T.O.M. — despertador do Pomodoro no estilo do Atom.
 * O corpo é a mesma skin do Atom (um cubo das pranchas); os sinos, o martelo,
 * os pezinhos e o visor são SVG desenhados na perspectiva 3D do cubo (geo da skin).
 */
import { SKINS } from './atom-cubo.js';

const f = (n) => Math.round(n * 10) / 10;

export function clockHTML(skinId = 'atom') {
  const s = SKINS.find((k) => k.id === skinId) || SKINS[0];
  const { D, X, Y, Z } = s.geo;
  const P = (x, y, z) => [D[0] + x * X[0] + y * Y[0] + z * Z[0], D[1] + x * X[1] + y * Y[1] + z * Z[1]];
  const lx = Math.hypot(X[0], X[1]);
  const ly = Math.hypot(Y[0], Y[1]);
  const tilt = Math.atan2(X[1], X[0]) * 180 / Math.PI;
  const id = `ck-${s.id}`;

  // Sino: base elíptica no plano do topo + cúpula subindo (eixo -Y).
  const bell = (x, side) => {
    const [bx, by] = P(x, 0.0, 0.5);
    const w = 0.19 * lx;
    const h = 0.36 * ly;
    return `<g class="ck-bell ck-bell-${side}" style="transform-origin:${f(bx)}px ${f(by)}px">`
      + `<g transform="translate(${f(bx)},${f(by)}) rotate(${f(tilt + (side === 'l' ? -9 : 9))})">`
      + `<rect class="ck-post" x="${f(-0.03 * lx)}" y="${f(-0.16 * ly)}" width="${f(0.06 * lx)}" height="${f(0.18 * ly)}" rx="3"/>`
      + `<path class="ck-dome" d="M${f(-w)},${f(-0.15 * ly)} C${f(-w)},${f(-h * 1.3)} ${f(w)},${f(-h * 1.3)} ${f(w)},${f(-0.15 * ly)} Z" fill="url(#${id}-bell)"/>`
      + `<ellipse class="ck-rim" cx="0" cy="${f(-0.15 * ly)}" rx="${f(w)}" ry="${f(0.05 * ly)}"/>`
      + `<path class="ck-shine" d="M${f(-w * 0.55)},${f(-0.2 * ly)} C${f(-w * 0.6)},${f(-h * 0.8)} ${f(-w * 0.2)},${f(-h * 0.95)} ${f(w * 0.1)},${f(-h * 0.97)}"/>`
      + `<circle class="ck-knob" cx="0" cy="${f(-h * 0.98)}" r="${f(0.035 * lx)}"/>`
      + `</g></g>`;
  };

  const [hx, hy] = P(0.5, 0.02, 0.5);
  const hammer = `<g class="ck-hammer" style="transform-origin:${f(hx)}px ${f(hy)}px">`
    + `<g transform="translate(${f(hx)},${f(hy)}) rotate(${f(tilt)})">`
    + `<rect class="ck-rod" x="${f(-0.012 * lx)}" y="${f(-0.4 * ly)}" width="${f(0.03 * lx)}" height="${f(0.4 * ly)}" rx="2"/>`
    + `<circle class="ck-ball" cx="0" cy="${f(-0.42 * ly)}" r="${f(0.05 * lx)}"/></g></g>`;

  const leg = (x, side) => {
    const [lx0, ly0] = P(x, 0.93, 0.12);
    return `<g transform="translate(${f(lx0)},${f(ly0)}) rotate(${f(tilt + (side === 'l' ? 18 : -18))})">`
      + `<rect class="ck-leg" x="${f(-0.05 * lx)}" y="0" width="${f(0.1 * lx)}" height="${f(0.15 * ly)}" rx="6"/></g>`;
  };

  // Visor: um quadrado 100x100 mapeado na face da frente.
  const fm = `matrix(${f(X[0] / 100 * 100) / 100},${f(X[1] / 100 * 100) / 100},${f(Y[0] / 100 * 100) / 100},${f(Y[1] / 100 * 100) / 100},${D[0]},${D[1]})`;
  const screen = `<g class="ck-screen" transform="${fm}">`
    + `<rect class="ck-lcd" x="17" y="28" width="66" height="44" rx="6"/>`
    + `<text class="ck-time" x="50" y="55">25:00</text>`
    + `<text class="ck-phase" x="50" y="64.5">ESTUDO</text>`
    + `<rect class="ck-bar-bg" x="24" y="67.5" width="52" height="2" rx="1"/>`
    + `<rect class="ck-bar" x="24" y="67.5" width="52" height="2" rx="1"/>`
    + `</g>`;

  const waves = (x, side) => {
    const [wx, wy] = P(x, -0.35, 0.5);
    const d = side === 'l' ? -1 : 1;
    return `<g class="ck-waves" transform="translate(${f(wx)},${f(wy)}) scale(${d},1)">`
      + `<path d="M${f(0.08 * lx)},${f(-0.08 * ly)} q${f(0.05 * lx)},${f(0.08 * ly)} 0,${f(0.16 * ly)}"/>`
      + `<path d="M${f(0.15 * lx)},${f(-0.13 * ly)} q${f(0.08 * lx)},${f(0.13 * ly)} 0,${f(0.26 * ly)}"/></g>`;
  };

  const pad = 0.5 * ly;
  const vb = `0 ${f(-pad)} ${s.w} ${f(s.h + pad * 1.15)}`;
  return `<div class="ck" style="--ck-ar:${f(s.w / (s.h + pad * 1.15) * 1000) / 1000}">`
    + `<svg class="ck-svg" viewBox="${vb}" aria-hidden="true"><defs>`
    + `<linearGradient id="${id}-bell" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff7a6e"/><stop offset=".35" stop-color="#ef3b2d"/><stop offset=".8" stop-color="#b3171a"/><stop offset="1" stop-color="#7d0f14"/></linearGradient>`
    + `</defs>`
    + `<g class="ck-body">`
    + `<image href="img/atom/${s.img}.webp" x="0" y="0" width="${s.w}" height="${s.h}"/>`
    + leg(0.14, 'l') + leg(0.86, 'r')
    + screen + bell(0.24, 'l') + bell(0.76, 'r') + hammer
    + waves(0.12, 'l') + waves(0.88, 'r')
    + `</g></svg></div>`;
}
