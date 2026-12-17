/**
 * A.T.O.M. — corpos (skins) do Atom, recortados das pranchas do design system.
 * Cada skin é uma imagem do cubo sem rosto; o rosto (olhos, boca) é SVG por cima,
 * animado em CSS (atom-cubo.css) conforme o estado .s-* do .atom-char.
 * Os extras (fone, pontinhos, ?, !, z) foram desenhados no espaço do Clássico (510x478)
 * e são levados para cada skin por uma semelhança calculada a partir dos olhos.
 * Recortes gerados pelo script em /mnt/project-files/atom-redesign/skins (cut.py).
 */
export const SKINS = [
 {
  "id": "atom",
  "name": "Clássico",
  "img": "cubo",
  "w": 510,
  "h": 478,
  "eyes": [
   [
    288,
    256,
    32,
    62
   ],
   [
    389.5,
    235,
    32,
    62
   ]
  ],
  "mouth": [
   345,
   308,
   58,
   8
  ],
  "rot": -11.7,
  "geo": {
   "D": [
    174,
    124
   ],
   "X": [
    306,
    -64
   ],
   "Y": [
    23,
    341
   ],
   "Z": [
    -159,
    -55
   ]
  }
 },
 {
  "id": "cartoon",
  "name": "Cartoon",
  "img": "cartoon",
  "w": 316,
  "h": 313,
  "eyes": [
   [
    180.5,
    178.0,
    19.0,
    52.0
   ],
   [
    261.0,
    160.5,
    18.0,
    51.0
   ]
  ],
  "mouth": [
   221.5,
   218.9,
   44.6,
   12.4
  ],
  "rot": -12.3,
  "geo": {
   "D": [
    110.9,
    83.0
   ],
   "X": [
    192.7,
    -42.3
   ],
   "Y": [
    7.8,
    227.7
   ],
   "Z": [
    -101.9,
    -43.2
   ]
  }
 },
 {
  "id": "hq",
  "name": "HQ",
  "img": "hq",
  "w": 317,
  "h": 313,
  "eyes": [
   [
    178.5,
    177.5,
    21.0,
    53.0
   ],
   [
    260.5,
    161.0,
    21.0,
    52.0
   ]
  ],
  "mouth": [
   220.5,
   218.8,
   46.4,
   13.7
  ],
  "rot": -11.4,
  "geo": {
   "D": [
    112.9,
    77.7
   ],
   "X": [
    191.6,
    -37.8
   ],
   "Y": [
    4.8,
    233.0
   ],
   "Z": [
    -101.8,
    -42.5
   ]
  }
 },
 {
  "id": "linha",
  "name": "Linha clara",
  "img": "linha",
  "w": 317,
  "h": 312,
  "eyes": [
   [
    180.5,
    176.5,
    19.0,
    51.0
   ],
   [
    261.0,
    159.0,
    18.0,
    50.0
   ]
  ],
  "mouth": [
   221.6,
   217.3,
   45.1,
   12.6
  ],
  "rot": -12.3,
  "geo": {
   "D": [
    114.8,
    78.5
   ],
   "X": [
    192.8,
    -36.7
   ],
   "Y": [
    4.9,
    231.1
   ],
   "Z": [
    -102.7,
    -44.2
   ]
  }
 },
 {
  "id": "chibi",
  "name": "Chibi",
  "img": "chibi",
  "w": 280,
  "h": 312,
  "eyes": [
   [
    150.0,
    202.5,
    18.0,
    39.0
   ],
   [
    225.5,
    189.5,
    17.0,
    37.0
   ]
  ],
  "mouth": [
   190.5,
   235.5,
   28.6,
   6.5
  ],
  "rot": -9.8,
  "geo": {
   "D": [
    134.0,
    123.1
   ],
   "X": [
    126.3,
    -40.7
   ],
   "Y": [
    -34.4,
    186.8
   ],
   "Z": [
    -111.4,
    -41.8
   ]
  }
 },
 {
  "id": "fanzine",
  "name": "Fanzine",
  "img": "fanzine",
  "w": 325,
  "h": 319,
  "eyes": [
   [
    186.5,
    177.5,
    19.0,
    49.0
   ],
   [
    267.8,
    162.0,
    18.7,
    48.2
   ]
  ],
  "mouth": [
   228.3,
   218.7,
   41.4,
   12.0
  ],
  "rot": -10.8,
  "geo": {
   "D": [
    125.3,
    75.6
   ],
   "X": [
    187.1,
    -35.6
   ],
   "Y": [
    4.3,
    241.0
   ],
   "Z": [
    -105.4,
    -42.7
   ]
  }
 },
 {
  "id": "anime",
  "name": "Anime",
  "img": "anime",
  "w": 477,
  "h": 465,
  "eyes": [
   [
    266.0,
    263.5,
    24.0,
    73.0
   ],
   [
    387.0,
    238.0,
    22.0,
    72.0
   ]
  ],
  "mouth": [
   327.4,
   323.7,
   61.3,
   15.5
  ],
  "rot": -11.9,
  "geo": {
   "D": [
    186.3,
    111.0
   ],
   "X": [
    276.7,
    -50.5
   ],
   "Y": [
    7.6,
    351.0
   ],
   "Z": [
    -163.0,
    -64.2
   ]
  }
 },
 {
  "id": "mecha",
  "name": "Mecha",
  "img": "mecha",
  "w": 482,
  "h": 509,
  "eyes": [
   [
    270.5,
    300.5,
    23.0,
    75.0
   ],
   [
    392.2,
    275.0,
    22.7,
    72.3
   ]
  ],
  "mouth": [
   332.5,
   362.0,
   61.4,
   15.7
  ],
  "rot": -11.8,
  "geo": {
   "D": [
    171.4,
    141.1
   ],
   "X": [
    291.2,
    -49.5
   ],
   "Y": [
    26.5,
    364.8
   ],
   "Z": [
    -149.4,
    -63.7
   ]
  }
 },
 {
  "id": "game3d",
  "name": "Game 3D",
  "img": "game3d",
  "w": 398,
  "h": 384,
  "eyes": [
   [
    223.0,
    223.5,
    26.0,
    61.0
   ],
   [
    322.5,
    204.5,
    23.0,
    59.0
   ]
  ],
  "mouth": [
   274.0,
   269.5,
   52.4,
   12.7
  ],
  "rot": -10.8,
  "geo": {
   "D": [
    135.4,
    84.9
   ],
   "X": [
    247.0,
    -38.5
   ],
   "Y": [
    27.4,
    296.4
   ],
   "Z": [
    -117.5,
    -49.9
   ]
  }
 },
 {
  "id": "pixel",
  "name": "Pixel art",
  "img": "pixel",
  "w": 378,
  "h": 372,
  "eyes": [
   [
    215.5,
    216.5,
    21.0,
    57.0
   ],
   [
    310.5,
    195.5,
    19.0,
    57.0
   ]
  ],
  "mouth": [
   265.7,
   263.2,
   54.0,
   16.1
  ],
  "rot": -12.5,
  "geo": {
   "D": [
    115.9,
    107.4
   ],
   "X": [
    249.4,
    -50.6
   ],
   "Y": [
    14.9,
    262.1
   ],
   "Z": [
    -106.4,
    -58.6
   ]
  }
 },
 {
  "id": "lowpoly",
  "name": "Low poly",
  "img": "lowpoly",
  "w": 351,
  "h": 343,
  "eyes": [
   [
    200.0,
    199.0,
    20.0,
    52.0
   ],
   [
    287.5,
    179.0,
    19.0,
    50.0
   ]
  ],
  "mouth": [
   243.6,
   238.9,
   40.8,
   8.6
  ],
  "rot": -12.9,
  "geo": {
   "D": [
    143.6,
    83.1
   ],
   "X": [
    194.0,
    -38.1
   ],
   "Y": [
    1.1,
    257.4
   ],
   "Z": [
    -123.0,
    -47.7
   ]
  }
 },
 {
  "id": "indie",
  "name": "Indie",
  "img": "indie",
  "w": 355,
  "h": 348,
  "eyes": [
   [
    199.5,
    196.0,
    17.0,
    50.0
   ],
   [
    288.5,
    179.5,
    17.0,
    53.0
   ]
  ],
  "mouth": [
   245.0,
   242.7,
   42.7,
   11.1
  ],
  "rot": -10.5,
  "geo": {
   "D": [
    131.3,
    83.2
   ],
   "X": [
    210.9,
    -38.1
   ],
   "Y": [
    8.5,
    262.3
   ],
   "Z": [
    -114.3,
    -47.9
   ]
  }
 },
 {
  "id": "cel",
  "name": "Cel-shaded",
  "img": "cel",
  "w": 350,
  "h": 343,
  "eyes": [
   [
    198.0,
    193.0,
    16.9,
    54.3
   ],
   [
    285.6,
    173.5,
    16.7,
    53.7
   ]
  ],
  "mouth": [
   242.5,
   237.9,
   44.6,
   11.6
  ],
  "rot": -12.6,
  "geo": {
   "D": [
    120.8,
    84.4
   ],
   "X": [
    217.6,
    -41.5
   ],
   "Y": [
    14.9,
    256.1
   ],
   "Z": [
    -110.1,
    -45.9
   ]
  }
 },
 {
  "id": "matte",
  "name": "Fosco 3D",
  "img": "matte",
  "w": 398,
  "h": 389,
  "eyes": [
   [
    223.5,
    222.0,
    25.0,
    62.0
   ],
   [
    326.0,
    202.0,
    24.0,
    60.0
   ]
  ],
  "mouth": [
   274.1,
   270.1,
   50.7,
   12.2
  ],
  "rot": -11.0,
  "geo": {
   "D": [
    131.8,
    90.3
   ],
   "X": [
    251.6,
    -43.1
   ],
   "Y": [
    17.1,
    296.0
   ],
   "Z": [
    -121.6,
    -50.8
   ]
  }
 },
 {
  "id": "clay",
  "name": "Massinha",
  "img": "clay",
  "w": 404,
  "h": 390,
  "eyes": [
   [
    226.5,
    225.0,
    27.0,
    62.0
   ],
   [
    329.7,
    203.3,
    24.8,
    61.5
   ]
  ],
  "mouth": [
   279.9,
   271.1,
   51.2,
   12.0
  ],
  "rot": -11.8,
  "geo": {
   "D": [
    138.4,
    86.3
   ],
   "X": [
    243.7,
    -42.0
   ],
   "Y": [
    13.4,
    301.0
   ],
   "Z": [
    -119.7,
    -48.3
   ]
  }
 },
 {
  "id": "toy",
  "name": "Vinil",
  "img": "toy",
  "w": 401,
  "h": 393,
  "eyes": [
   [
    227.0,
    226.0,
    26.0,
    60.0
   ],
   [
    330.0,
    204.5,
    24.0,
    59.0
   ]
  ],
  "mouth": [
   277.2,
   273.2,
   47.9,
   10.2
  ],
  "rot": -11.8,
  "geo": {
   "D": [
    144.9,
    97.3
   ],
   "X": [
    247.2,
    -44.2
   ],
   "Y": [
    3.0,
    293.0
   ],
   "Z": [
    -131.0,
    -56.0
   ]
  }
 },
 {
  "id": "semi",
  "name": "Semirrealista",
  "img": "semi",
  "w": 401,
  "h": 390,
  "eyes": [
   [
    225.5,
    222.5,
    21.0,
    61.0
   ],
   [
    328.0,
    201.5,
    20.0,
    61.0
   ]
  ],
  "mouth": [
   277.5,
   274.2,
   51.2,
   12.4
  ],
  "rot": -11.6,
  "geo": {
   "D": [
    142.2,
    91.1
   ],
   "X": [
    243.9,
    -40.8
   ],
   "Y": [
    0.7,
    296.2
   ],
   "Z": [
    -123.8,
    -53.5
   ]
  }
 },
 {
  "id": "vidro",
  "name": "Vidro",
  "img": "vidro",
  "w": 395,
  "h": 389,
  "eyes": [
   [
    221,
    221,
    16,
    58
   ],
   [
    322.5,
    200,
    16,
    58
   ]
  ],
  "mouth": [
   279.6,
   269.7,
   48,
   11
  ],
  "rot": -11.7,
  "geo": {
   "D": [
    119.9,
    94.3
   ],
   "X": [
    265.0,
    -44.2
   ],
   "Y": [
    33.9,
    292.0
   ],
   "Z": [
    -115.0,
    -53.3
   ]
  }
 },
 {
  "id": "flat",
  "name": "Flat",
  "img": "flat",
  "w": 295,
  "h": 302,
  "eyes": [
   [
    167.0,
    175.0,
    18.0,
    48.0
   ],
   [
    242.5,
    157.5,
    17.0,
    47.0
   ]
  ],
  "mouth": [
   205.4,
   212.8,
   40.7,
   10.9
  ],
  "rot": -13.1,
  "geo": {
   "D": [
    99.5,
    82.5
   ],
   "X": [
    187.0,
    -38.8
   ],
   "Y": [
    14.1,
    217.3
   ],
   "Z": [
    -92.4,
    -45.5
   ]
  }
 }
];

const BASE = SKINS[0];
const EXTRAS = `<g class="a3-dots"><circle cx="420" cy="40" r="10"/><circle cx="452" cy="14" r="13"/><circle cx="490" cy="-16" r="16"/></g><text class="a3-mark a3-q" x="470" y="30">?</text><text class="a3-mark a3-ex" x="470" y="30">!</text><text class="a3-mark a3-zz" x="460" y="40">z</text>`;

const f = (n) => Math.round(n * 10) / 10;

/**
 * Fone de ouvido montado em 3D sobre o cubo da skin.
 * geo: D = quina de cima/frente/esquerda; X = largura da frente; Y = altura; Z = profundidade (lateral esquerda).
 */
function phones(s) {
  const { D, X, Y, Z } = s.geo;
  const P = (x, y, z) => [D[0] + x * X[0] + y * Y[0] + z * Z[0], D[1] + x * X[1] + y * Y[1] + z * Z[1]];
  const k = Math.hypot(X[0], X[1]) / 312;
  const band = (t0, t1) => {
    const pts = [];
    for (let i = 0; i <= 60; i++) {
      const t = (t0 + (t1 - t0) * i / 60) * Math.PI / 180;
      const [x, y] = P(0.5 + 0.68 * Math.cos(t), 0.28 - 0.62 * Math.sin(t), 0.5);
      pts.push(`${f(x)},${f(y)}`);
    }
    return 'M' + pts.join(' L');
  };
  const cup = (xs, led) => xs.map((x, i) => {
    const [cx, cy] = P(x, 0.5, 0.5);
    const last = i === xs.length - 1;
    return `<g transform="matrix(${Z[0]},${Z[1]},${Y[0]},${Y[1]},${f(cx)},${f(cy)})">`
      + `<rect class="${last ? 'a3-cup-plate' : 'a3-cup'}" x="-0.17" y="-0.24" width="0.34" height="0.48" rx="0.14" vector-effect="non-scaling-stroke"/>`
      + (last && led ? '<rect class="a3-led" x="-0.025" y="-0.11" width="0.05" height="0.22" rx="0.025"/>' : '')
      + '</g>';
  }).join('');
  const steps = (a) => Array.from({ length: 10 }, (_, i) => a + 0.02 * i * (a < 0.5 ? -1 : 1));
  const sw = `stroke-width:${f(20 * k)}`, swi = `stroke-width:${f(6 * k)}`;
  const bandSvg = (d, cap) => `<path class="a3-band" style="${sw}${cap}" d="${d}"/><path class="a3-band-in" style="${swi}${cap}" d="${d}"/>`;
  return {
    front: `<g class="a3-phones">${bandSvg(band(180, 62), ';stroke-linecap:butt')}${cup(steps(0), true)}</g>`,
    back: `<g class="a3-phones">${cup(steps(1).reverse(), false)}${bandSvg(band(180, 0), '')}</g>`,
  };
}

/** Transformação que leva os olhos do Clássico para os olhos da skin. */
function extrasTransform(s) {
  const [b0, b1] = BASE.eyes; const [e0, e1] = s.eyes;
  const bd = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]);
  const sd = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]);
  const k = sd / bd;
  const ang = Math.atan2(e1[1] - e0[1], e1[0] - e0[0]) - Math.atan2(b1[1] - b0[1], b1[0] - b0[0]);
  return `translate(${f(e0[0])},${f(e0[1])}) rotate(${f(ang * 180 / Math.PI)}) scale(${k.toFixed(3)}) translate(${-b0[0]},${-b0[1]})`;
}

function face(s) {
  const eye = (cls, [x, y, w, h]) => {
    const r = f(Math.min(w * 0.3, 9));
    return `<g transform="translate(${x},${y}) rotate(${s.rot})"><g class="a3-eye ${cls}">`
      + `<rect x="${f(-w / 2)}" y="${f(-h / 2)}" width="${w}" height="${h}" rx="${r}"/>`
      + `<rect class="a3-scanl" x="${f(-w / 2)}" y="-2" width="${w}" height="4"/></g></g>`;
  };
  const [mx, my, mw, mh] = s.mouth;
  const hw = mw / 2;
  return `<svg class="a3-face" viewBox="0 0 ${s.w} ${s.h}" aria-hidden="true">`
    + eye('a3-eye-l', s.eyes[0]) + eye('a3-eye-r', s.eyes[1])
    + `<g transform="translate(${mx},${my}) rotate(${s.rot})">`
    + `<rect class="a3-mouth" x="${f(-hw)}" y="${f(-mh / 2)}" width="${mw}" height="${mh}" rx="${f(mh / 2)}"/>`
    + `<path class="a3-smile" style="stroke-width:${f(Math.max(mh, 6))}" d="M${f(-hw)},${f(-mh)} Q0,${f(hw * 0.75)} ${f(hw)},${f(-mh)}"/></g>`
    + phones(s).front + `<g transform="${extrasTransform(s)}">${EXTRAS}</g></svg>`;
}

function back(s) {
  return `<svg class="a3-face a3-back" viewBox="0 0 ${s.w} ${s.h}" aria-hidden="true">${phones(s).back}</svg>`;
}

/** Caixa da skin dentro do quadrado do personagem (100em), mantendo a proporção. */
function box(s) {
  const r = s.h / s.w;
  const w = r > 0.96 ? 96 / r : 100;
  const h = w * r;
  return `left:${f((100 - w) / 2)}em;width:${f(w)}em;top:${f(Math.max(0, 95 - h))}em;height:${f(h)}em`;
}

export const ATOM_BODIES = SKINS.map((s) => ({
  id: s.id,
  name: s.name,
  html: `<span class="a3-shadow"></span><div class="a3" style="${box(s)}">${back(s)}`
    + `<img class="a3-img" src="/img/atom/${s.img}.webp" alt="" draggable="false">${face(s)}</div>`,
}));
