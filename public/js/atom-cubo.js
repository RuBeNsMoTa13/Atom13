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
  },
  "cat": "padrao"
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
  },
  "cat": "cartoons"
 },
 {
  "id": "tv",
  "name": "Desenho de TV",
  "img": "tv",
  "w": 325,
  "h": 317,
  "eyes": [
   [
    183.5,
    180.0,
    21.0,
    54.0
   ],
   [
    265.5,
    164.0,
    21.0,
    52.0
   ]
  ],
  "mouth": [
   225.4,
   221.2,
   45.2,
   13.3
  ],
  "rot": -11.0,
  "geo": {
   "D": [
    90.6,
    77.6
   ],
   "X": [
    220.9,
    -39.9
   ],
   "Y": [
    17.1,
    236.9
   ],
   "Z": [
    -79.6,
    -41.3
   ]
  },
  "cat": "cartoons"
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
  },
  "cat": "cartoons"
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
  },
  "cat": "cartoons"
 },
 {
  "id": "editorial",
  "name": "Cartum editorial",
  "img": "editorial",
  "w": 323,
  "h": 309,
  "eyes": [
   [
    182.5,
    173.5,
    19.0,
    51.0
   ],
   [
    264.5,
    160.0,
    19.0,
    44.0
   ]
  ],
  "mouth": [
   224.7,
   215.1,
   45.9,
   12.1
  ],
  "rot": -9.3,
  "geo": {
   "D": [
    114.8,
    69.9
   ],
   "X": [
    209.0,
    -28.7
   ],
   "Y": [
    0.2,
    235.3
   ],
   "Z": [
    -94.5,
    -47.7
   ]
  },
  "cat": "cartoons"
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
  },
  "cat": "cartoons"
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
  },
  "cat": "cartoons"
 },
 {
  "id": "anime90",
  "name": "Anime anos 90",
  "img": "anime90",
  "w": 474,
  "h": 461,
  "eyes": [
   [
    266.5,
    261.0,
    29.0,
    76.0
   ],
   [
    387.0,
    237.0,
    26.0,
    74.0
   ]
  ],
  "mouth": [
   327.6,
   321.1,
   64.5,
   16.8
  ],
  "rot": -11.3,
  "geo": {
   "D": [
    147.7,
    108.1
   ],
   "X": [
    311.3,
    -50.1
   ],
   "Y": [
    14.3,
    349.9
   ],
   "Z": [
    -129.8,
    -63.1
   ]
  },
  "cat": "anime"
 },
 {
  "id": "anime",
  "name": "Anime moderno",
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
  },
  "cat": "anime"
 },
 {
  "id": "manga",
  "name": "Mangá P&B",
  "img": "manga",
  "w": 478,
  "h": 473,
  "eyes": [
   [
    269.5,
    268.0,
    31.0,
    80.0
   ],
   [
    390.5,
    244.5,
    29.0,
    77.0
   ]
  ],
  "mouth": [
   330.6,
   328.6,
   67.5,
   18.4
  ],
  "rot": -11.0,
  "geo": {
   "D": [
    144.1,
    110.4
   ],
   "X": [
    318.2,
    -52.4
   ],
   "Y": [
    19.9,
    359.6
   ],
   "Z": [
    -126.4,
    -63.2
   ]
  },
  "cat": "anime"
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
  },
  "cat": "anime"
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
  },
  "cat": "games"
 },
 {
  "id": "bit8",
  "name": "Retrô 8-bit",
  "img": "bit8",
  "w": 378,
  "h": 377,
  "eyes": [
   [
    217.0,
    218.5,
    26.0,
    59.0
   ],
   [
    312.5,
    196.5,
    25.0,
    57.0
   ]
  ],
  "mouth": [
   265.0,
   265.8,
   56.2,
   17.8
  ],
  "rot": -13.0,
  "geo": {
   "D": [
    135.0,
    126.8
   ],
   "X": [
    249.3,
    -49.9
   ],
   "Y": [
    -6.2,
    247.6
   ],
   "Z": [
    -120.7,
    -80.9
   ]
  },
  "cat": "games"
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
  },
  "cat": "games"
 },
 {
  "id": "voxel",
  "name": "Voxel",
  "img": "voxel",
  "w": 377,
  "h": 404,
  "eyes": [
   [
    235.0,
    249.5,
    30.0,
    65.0
   ],
   [
    328.5,
    216.0,
    31.0,
    64.0
   ]
  ],
  "mouth": [
   281.8,
   289.5,
   64.0,
   16.0
  ],
  "rot": -19.7,
  "geo": {
   "D": [
    147.8,
    204.9
   ],
   "X": [
    235.6,
    -103.1
   ],
   "Y": [
    12.0,
    196.5
   ],
   "Z": [
    -153.5,
    -105.9
   ]
  },
  "cat": "games"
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
  },
  "cat": "games"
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
  },
  "cat": "games"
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
  },
  "cat": "games"
 },
 {
  "id": "live",
  "name": "Live-action",
  "img": "live",
  "w": 344,
  "h": 321,
  "eyes": [
   [
    188.0,
    170.5,
    24.0,
    57.0
   ],
   [
    280.0,
    159.0,
    22.0,
    54.0
   ]
  ],
  "mouth": [
   235.0,
   217.4,
   47.6,
   12.7
  ],
  "rot": -7.1,
  "geo": {
   "D": [
    117.0,
    52.0
   ],
   "X": [
    234.2,
    -22.9
   ],
   "Y": [
    -10.0,
    262.3
   ],
   "Z": [
    -103.3,
    -57.2
   ]
  },
  "cat": "cinema"
 },
 {
  "id": "scifi",
  "name": "Sci-fi",
  "img": "scifi",
  "w": 334,
  "h": 316,
  "eyes": [
   [
    184.0,
    158.0,
    22.0,
    56.0
   ],
   [
    273.0,
    150.0,
    20.0,
    50.0
   ]
  ],
  "mouth": [
   228.6,
   206.9,
   46.6,
   12.7
  ],
  "rot": -5.1,
  "geo": {
   "D": [
    119.6,
    41.5
   ],
   "X": [
    226.4,
    -14.3
   ],
   "Y": [
    -18.4,
    252.3
   ],
   "Z": [
    -97.6,
    -58.6
   ]
  },
  "cat": "cinema"
 },
 {
  "id": "noir",
  "name": "Noir",
  "img": "noir",
  "w": 340,
  "h": 317,
  "eyes": [
   [
    184.0,
    170.5,
    28.0,
    61.0
   ],
   [
    275.5,
    158.5,
    25.0,
    59.0
   ]
  ],
  "mouth": [
   232.9,
   213.5,
   47.5,
   13.4
  ],
  "rot": -7.5,
  "geo": {
   "D": [
    112.6,
    53.0
   ],
   "X": [
    233.0,
    -24.2
   ],
   "Y": [
    -8.4,
    261.1
   ],
   "Z": [
    -103.1,
    -56.3
   ]
  },
  "cat": "cinema"
 },
 {
  "id": "estudio",
  "name": "Animação de estúdio",
  "img": "estudio",
  "w": 348,
  "h": 321,
  "eyes": [
   [
    188.5,
    175.5,
    23.0,
    55.0
   ],
   [
    280.0,
    164.0,
    22.0,
    52.0
   ]
  ],
  "mouth": [
   234.1,
   221.7,
   47.5,
   11.5
  ],
  "rot": -7.2,
  "geo": {
   "D": [
    113.0,
    69.3
   ],
   "X": [
    241.0,
    -25.5
   ],
   "Y": [
    -5.3,
    249.1
   ],
   "Z": [
    -96.5,
    -47.7
   ]
  },
  "cat": "cinema"
 },
 {
  "id": "stop",
  "name": "Stop motion",
  "img": "stop",
  "w": 341,
  "h": 317,
  "eyes": [
   [
    179.5,
    172.5,
    25.0,
    57.0
   ],
   [
    274.0,
    162.5,
    24.0,
    55.0
   ]
  ],
  "mouth": [
   228.2,
   220.7,
   47.9,
   12.9
  ],
  "rot": -6.0,
  "geo": {
   "D": [
    80.0,
    59.8
   ],
   "X": [
    252.3,
    -29.0
   ],
   "Y": [
    17.8,
    254.6
   ],
   "Z": [
    -72.7,
    -34.9
   ]
  },
  "cat": "cinema"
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
  },
  "cat": "3d"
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
  },
  "cat": "3d"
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
  },
  "cat": "3d"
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
  },
  "cat": "3d"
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
  },
  "cat": "3d"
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
  },
  "cat": "design"
 },
 {
  "id": "iso",
  "name": "Isométrico",
  "img": "iso",
  "w": 265,
  "h": 318,
  "eyes": [
   [
    173.5,
    203.5,
    10.0,
    38.0
   ],
   [
    227.5,
    173.5,
    10.0,
    38.0
   ]
  ],
  "mouth": [
   201.5,
   228.0,
   26.0,
   7.0
  ],
  "rot": -29.5,
  "geo": {
   "D": [
    105.3,
    150.0
   ],
   "X": [
    163.9,
    -78.4
   ],
   "Y": [
    17.3,
    165.9
   ],
   "Z": [
    -109.4,
    -74.5
   ]
  },
  "cat": "design"
 },
 {
  "id": "brutal",
  "name": "Brutalismo",
  "img": "brutal",
  "w": 268,
  "h": 297,
  "eyes": [
   [
    163.5,
    171.5,
    17.0,
    45.0
   ],
   [
    234.0,
    154.5,
    16.0,
    45.0
   ]
  ],
  "mouth": [
   199.4,
   207.0,
   38.7,
   11.0
  ],
  "rot": -13.6,
  "geo": {
   "D": [
    86.6,
    74.3
   ],
   "X": [
    185.8,
    -37.7
   ],
   "Y": [
    11.0,
    220.5
   ],
   "Z": [
    -73.9,
    -39.6
   ]
  },
  "cat": "design"
 },
 {
  "id": "suico",
  "name": "Pôster suíço",
  "img": "suico",
  "w": 181,
  "h": 200,
  "eyes": [
   [
    118.0,
    130.0,
    9.0,
    28.0
   ],
   [
    159.0,
    109.0,
    9.0,
    28.0
   ]
  ],
  "mouth": [
   139.0,
   150.0,
   22.0,
   6.0
  ],
  "rot": -27,
  "geo": {
   "D": [
    64.5,
    111.1
   ],
   "X": [
    119.3,
    -57.7
   ],
   "Y": [
    7.9,
    87.1
   ],
   "Z": [
    -67.5,
    -55.5
   ]
  },
  "cat": "design"
 },
 {
  "id": "colagem",
  "name": "Colagem",
  "img": "colagem",
  "w": 360,
  "h": 356,
  "eyes": [
   [
    202.5,
    198.0,
    19.0,
    52.0
   ],
   [
    296.0,
    180.0,
    18.0,
    56.0
   ]
  ],
  "mouth": [
   250.0,
   247.3,
   44.8,
   12.2
  ],
  "rot": -10.9,
  "geo": {
   "D": [
    104.6,
    79.5
   ],
   "X": [
    244.5,
    -36.7
   ],
   "Y": [
    19.2,
    273.9
   ],
   "Z": [
    -90.2,
    -46.7
   ]
  },
  "cat": "design"
 },
 {
  "id": "arcane",
  "name": "Pintura digital",
  "img": "arcane",
  "w": 377,
  "h": 377,
  "eyes": [
   [
    212.5,
    210.0,
    21.0,
    60.0
   ],
   [
    310.5,
    187.0,
    19.0,
    54.0
   ]
  ],
  "mouth": [
   262.0,
   259.5,
   49.7,
   13.4
  ],
  "rot": -13.2,
  "geo": {
   "D": [
    114.2,
    83.7
   ],
   "X": [
    249.1,
    -39.9
   ],
   "Y": [
    39.6,
    290.7
   ],
   "Z": [
    -97.9,
    -47.8
   ]
  },
  "cat": "pintura"
 },
 {
  "id": "aquarela",
  "name": "Aquarela",
  "img": "aquarela",
  "w": 405,
  "h": 389,
  "eyes": [
   [
    238.0,
    204.5,
    20.0,
    47.0
   ],
   [
    335.5,
    183.0,
    19.0,
    46.0
   ]
  ],
  "mouth": [
   288.2,
   258.3,
   51.5,
   13.3
  ],
  "rot": -12.4,
  "geo": {
   "D": [
    158.9,
    105.8
   ],
   "X": [
    252.4,
    -39.0
   ],
   "Y": [
    22.9,
    280.6
   ],
   "Z": [
    -118.6,
    -70.9
   ]
  },
  "cat": "pintura"
 },
 {
  "id": "guache",
  "name": "Guache",
  "img": "guache",
  "w": 367,
  "h": 368,
  "eyes": [
   [
    211.5,
    209.5,
    21.0,
    59.0
   ],
   [
    308.6,
    190.0,
    18.3,
    58.3
   ]
  ],
  "mouth": [
   261.0,
   259.6,
   48.6,
   12.9
  ],
  "rot": -11.3,
  "geo": {
   "D": [
    108.7,
    86.9
   ],
   "X": [
    254.7,
    -41.1
   ],
   "Y": [
    13.1,
    278.4
   ],
   "Z": [
    -95.5,
    -50.0
   ]
  },
  "cat": "pintura"
 },
 {
  "id": "grafite",
  "name": "Grafite",
  "img": "grafite",
  "w": 375,
  "h": 367,
  "eyes": [
   [
    211.0,
    206.0,
    20.0,
    58.0
   ],
   [
    306.1,
    187.9,
    15.6,
    60.4
   ]
  ],
  "mouth": [
   260.9,
   257.6,
   50.4,
   14.8
  ],
  "rot": -10.8,
  "geo": {
   "D": [
    119.8,
    85.4
   ],
   "X": [
    242.3,
    -40.7
   ],
   "Y": [
    8.0,
    279.0
   ],
   "Z": [
    -103.3,
    -48.7
   ]
  },
  "cat": "pintura"
 },
 {
  "id": "cyber",
  "name": "Cyberpunk",
  "img": "cyber",
  "w": 385,
  "h": 370,
  "eyes": [
   [
    220.5,
    211.0,
    19.0,
    58.0
   ],
   [
    312.5,
    190.0,
    17.0,
    56.0
   ]
  ],
  "mouth": [
   267.7,
   258.8,
   46.1,
   12.1
  ],
  "rot": -12.9,
  "geo": {
   "D": [
    139.9,
    112.8
   ],
   "X": [
    251.4,
    -45.0
   ],
   "Y": [
    -13.1,
    254.6
   ],
   "Z": [
    -124.7,
    -71.9
   ]
  },
  "cat": "pintura"
 },
 {
  "id": "blueprint",
  "name": "Blueprint",
  "img": "blueprint",
  "w": 376,
  "h": 367,
  "eyes": [
   [
    234.0,
    217.0,
    18.0,
    50.0
   ],
   [
    316.5,
    190.5,
    18.0,
    50.0
   ]
  ],
  "mouth": [
   275.5,
   257.5,
   44.0,
   11.0
  ],
  "rot": -17.8,
  "geo": {
   "D": [
    148.3,
    120.5
   ],
   "X": [
    211.1,
    -61.6
   ],
   "Y": [
    36.3,
    242.6
   ],
   "Z": [
    -104.8,
    -34.7
   ]
  },
  "cat": "pintura"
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

/** Categorias do Vestiário, na ordem das pranchas do design system. */
export const ATOM_CATEGORIES = [
  ['padrao', 'Padrão'],
  ['cartoons', 'Cartoons e HQ'],
  ['anime', 'Anime e mangá'],
  ['games', 'Videogames'],
  ['cinema', 'Cinema'],
  ['3d', '3D e materiais'],
  ['design', 'Design gráfico'],
  ['pintura', 'Pintura e traço'],
];

export const ATOM_BODIES = SKINS.map((s) => ({
  id: s.id,
  name: s.name,
  cat: s.cat,
  html: `<span class="a3-shadow"></span><div class="a3 a3-${s.id}" style="${box(s)}">${back(s)}`
    + `<img class="a3-img" src="/img/atom/${s.img}.webp" alt="" draggable="false">${face(s)}</div>`,
}));
