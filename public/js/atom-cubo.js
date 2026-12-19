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
  "w": 318,
  "h": 316,
  "eyes": [
   [
    181.5,
    179.0,
    19.0,
    52.0
   ],
   [
    262.0,
    161.5,
    18.0,
    51.0
   ]
  ],
  "mouth": [
   222.5,
   219.9,
   44.6,
   12.4
  ],
  "rot": -12.3,
  "geo": {
   "D": [
    118.0,
    99.0
   ],
   "X": [
    204.0,
    -41.3
   ],
   "Y": [
    -6.4,
    212.7
   ],
   "Z": [
    -104.7,
    -60.0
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
    96.2,
    79.4
   ],
   "X": [
    214.1,
    -40.7
   ],
   "Y": [
    15.5,
    235.2
   ],
   "Z": [
    -84.1,
    -42.2
   ]
  },
  "cat": "cartoons"
 },
 {
  "id": "hq",
  "name": "HQ",
  "img": "hq",
  "w": 320,
  "h": 317,
  "eyes": [
   [
    180.5,
    179.5,
    21.0,
    53.0
   ],
   [
    262.5,
    163.0,
    21.0,
    52.0
   ]
  ],
  "mouth": [
   222.5,
   220.8,
   46.4,
   13.7
  ],
  "rot": -11.4,
  "geo": {
   "D": [
    99.9,
    82.1
   ],
   "X": [
    206.2,
    -39.4
   ],
   "Y": [
    12.8,
    230.6
   ],
   "Z": [
    -86.6,
    -44.0
   ]
  },
  "cat": "cartoons"
 },
 {
  "id": "linha",
  "name": "Linha clara",
  "img": "linha",
  "w": 318,
  "h": 314,
  "eyes": [
   [
    181.5,
    177.5,
    19.0,
    51.0
   ],
   [
    262.0,
    160.0,
    18.0,
    50.0
   ]
  ],
  "mouth": [
   222.6,
   218.3,
   45.1,
   12.6
  ],
  "rot": -12.3,
  "geo": {
   "D": [
    101.9,
    82.1
   ],
   "X": [
    206.2,
    -38.4
   ],
   "Y": [
    11.8,
    228.6
   ],
   "Z": [
    -88.6,
    -46.0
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
    106.5,
    70.8
   ],
   "X": [
    210.3,
    -29.5
   ],
   "Y": [
    2.7,
    234.4
   ],
   "Z": [
    -85.0,
    -47.8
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
    79.2,
    108.3
   ],
   "X": [
    193.7,
    -28.6
   ],
   "Y": [
    4.1,
    216.1
   ],
   "Z": [
    -78.6,
    -43.5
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
    104.8,
    78.1
   ],
   "X": [
    207.3,
    -37.4
   ],
   "Y": [
    8.9,
    238.6
   ],
   "Z": [
    -85.5,
    -44.0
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
    153.3,
    109.9
   ],
   "X": [
    304.6,
    -50.9
   ],
   "Y": [
    12.7,
    348.2
   ],
   "Z": [
    -134.2,
    -63.9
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
    158.3,
    113.9
   ],
   "X": [
    304.6,
    -52.9
   ],
   "Y": [
    19.7,
    348.1
   ],
   "Z": [
    -137.2,
    -65.9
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
    148.6,
    112.2
   ],
   "X": [
    312.5,
    -53.2
   ],
   "Y": [
    21.4,
    357.8
   ],
   "Z": [
    -129.7,
    -64.1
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
    172.7,
    142.3
   ],
   "X": [
    288.8,
    -50.3
   ],
   "Y": [
    5.3,
    363.9
   ],
   "Z": [
    -149.2,
    -63.6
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
    123.4,
    88.0
   ],
   "X": [
    258.1,
    -41.2
   ],
   "Y": [
    36.4,
    293.3
   ],
   "Z": [
    -103.3,
    -51.0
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
    137.2,
    128.7
   ],
   "X": [
    247.0,
    -50.9
   ],
   "Y": [
    -7.4,
    245.7
   ],
   "Z": [
    -121.9,
    -81.8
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
    113.9,
    109.8
   ],
   "X": [
    250.5,
    -52.0
   ],
   "Y": [
    14.9,
    259.5
   ],
   "Z": [
    -100.6,
    -61.9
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
    154.3,
    206.7
   ],
   "X": [
    229.0,
    -103.9
   ],
   "Y": [
    9.5,
    194.7
   ],
   "Z": [
    -159.9,
    -106.8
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
    113.3,
    85.7
   ],
   "X": [
    224.2,
    -40.0
   ],
   "Y": [
    8.4,
    254.8
   ],
   "Z": [
    -95.4,
    -49.4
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
    114.0,
    85.9
   ],
   "X": [
    227.6,
    -40.1
   ],
   "Y": [
    12.7,
    259.6
   ],
   "Z": [
    -97.2,
    -49.4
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
    104.5,
    87.1
   ],
   "X": [
    233.3,
    -43.4
   ],
   "Y": [
    17.3,
    253.4
   ],
   "Z": [
    -92.8,
    -47.6
   ]
  },
  "cat": "games"
 },
 {
  "id": "live",
  "name": "Live-action",
  "img": "live",
  "w": 344,
  "h": 314,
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
    100.6,
    57.1
   ],
   "X": [
    234.2,
    -25.3
   ],
   "Y": [
    14.1,
    261.4
   ],
   "Z": [
    -88.9,
    -35.5
   ]
  },
  "cat": "cinema"
 },
 {
  "id": "scifi",
  "name": "Sci-fi",
  "img": "scifi",
  "w": 334,
  "h": 295,
  "eyes": [
   [
    184.0,
    157.0,
    22.0,
    56.0
   ],
   [
    273.0,
    149.0,
    20.0,
    50.0
   ]
  ],
  "mouth": [
   228.6,
   205.9,
   46.6,
   12.7
  ],
  "rot": -5.1,
  "geo": {
   "D": [
    110.6,
    40.8
   ],
   "X": [
    227.9,
    -15.0
   ],
   "Y": [
    -15.6,
    251.6
   ],
   "Z": [
    -87.3,
    -58.0
   ]
  },
  "cat": "cinema"
 },
 {
  "id": "noir",
  "name": "Noir",
  "img": "noir",
  "w": 341,
  "h": 309,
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
    103.4,
    53.7
   ],
   "X": [
    234.5,
    -25.1
   ],
   "Y": [
    -5.5,
    260.2
   ],
   "Z": [
    -92.5,
    -56.2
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
    115.2,
    76.2
   ],
   "X": [
    238.7,
    -26.5
   ],
   "Y": [
    -1.5,
    242.2
   ],
   "Z": [
    -97.6,
    -53.6
   ]
  },
  "cat": "cinema"
 },
 {
  "id": "stop",
  "name": "Stop motion",
  "img": "stop",
  "w": 343,
  "h": 322,
  "eyes": [
   [
    180.5,
    172.5,
    25.0,
    57.0
   ],
   [
    275.0,
    162.5,
    24.0,
    55.0
   ]
  ],
  "mouth": [
   229.2,
   220.7,
   47.9,
   12.9
  ],
  "rot": -6.0,
  "geo": {
   "D": [
    83.3,
    61.6
   ],
   "X": [
    248.9,
    -29.8
   ],
   "Y": [
    4.5,
    257.8
   ],
   "Z": [
    -73.9,
    -35.8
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
    116.7,
    93.4
   ],
   "X": [
    266.1,
    -45.5
   ],
   "Y": [
    19.2,
    292.9
   ],
   "Z": [
    -104.7,
    -52.2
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
    122.3,
    89.1
   ],
   "X": [
    259.3,
    -44.3
   ],
   "Y": [
    15.6,
    298.2
   ],
   "Z": [
    -102.2,
    -49.1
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
    126.8,
    100.3
   ],
   "X": [
    265.0,
    -46.5
   ],
   "Y": [
    13.1,
    289.9
   ],
   "Z": [
    -112.8,
    -58.2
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
    125.2,
    94.1
   ],
   "X": [
    260.4,
    -43.3
   ],
   "Y": [
    9.7,
    293.2
   ],
   "Z": [
    -106.1,
    -55.1
   ]
  },
  "cat": "3d"
 },
 {
  "id": "vidro",
  "name": "Vidro",
  "img": "vidro",
  "w": 396,
  "h": 388,
  "eyes": [
   [
    222.0,
    221.0,
    16.0,
    58.0
   ],
   [
    323.5,
    200.0,
    16.0,
    58.0
   ]
  ],
  "mouth": [
   280.6,
   269.7,
   48.0,
   11.0
  ],
  "rot": -11.7,
  "geo": {
   "D": [
    116.4,
    99.5
   ],
   "X": [
    269.5,
    -46.6
   ],
   "Y": [
    21.5,
    285.7
   ],
   "Z": [
    -104.5,
    -57.3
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
    89.3,
    107.3
   ],
   "X": [
    211.0,
    -50.6
   ],
   "Y": [
    14.4,
    192.3
   ],
   "Z": [
    -94.1,
    -60.2
   ]
  },
  "cat": "design"
 },
 {
  "id": "bauhaus",
  "name": "Bauhaus",
  "img": "bauhaus",
  "w": 307,
  "h": 314,
  "eyes": [
   [
    173.0,
    181.0,
    18.0,
    48.0
   ],
   [
    248.5,
    163.5,
    17.0,
    47.0
   ]
  ],
  "mouth": [
   211.4,
   218.8,
   40.7,
   10.9
  ],
  "rot": -13.1,
  "geo": {
   "D": [
    95.3,
    113.3
   ],
   "X": [
    211.0,
    -50.6
   ],
   "Y": [
    14.4,
    192.3
   ],
   "Z": [
    -94.1,
    -60.2
   ]
  },
  "cat": "design"
 },
 {
  "id": "iso",
  "name": "Isométrico",
  "img": "iso",
  "w": 307,
  "h": 314,
  "eyes": [
   [
    173.0,
    181.0,
    18.0,
    48.0
   ],
   [
    248.5,
    163.5,
    17.0,
    47.0
   ]
  ],
  "mouth": [
   211.4,
   218.8,
   40.7,
   10.9
  ],
  "rot": -13.1,
  "geo": {
   "D": [
    95.3,
    113.3
   ],
   "X": [
    211.0,
    -50.6
   ],
   "Y": [
    14.4,
    192.3
   ],
   "Z": [
    -94.1,
    -60.2
   ]
  },
  "cat": "design"
 },
 {
  "id": "brutal",
  "name": "Brutalismo",
  "img": "brutal",
  "w": 296,
  "h": 305,
  "eyes": [
   [
    167.5,
    175.5,
    17.0,
    45.0
   ],
   [
    238.0,
    158.5,
    16.0,
    45.0
   ]
  ],
  "mouth": [
   203.4,
   211.0,
   38.7,
   11.0
  ],
  "rot": -13.6,
  "geo": {
   "D": [
    98.0,
    82.1
   ],
   "X": [
    181.3,
    -38.5
   ],
   "Y": [
    7.6,
    216.7
   ],
   "Z": [
    -80.1,
    -42.6
   ]
  },
  "cat": "design"
 },
 {
  "id": "suico",
  "name": "Pôster suíço",
  "img": "suico",
  "w": 307,
  "h": 314,
  "eyes": [
   [
    173.0,
    181.0,
    18.0,
    48.0
   ],
   [
    248.5,
    163.5,
    17.0,
    47.0
   ]
  ],
  "mouth": [
   211.4,
   218.8,
   40.7,
   10.9
  ],
  "rot": -13.1,
  "geo": {
   "D": [
    95.3,
    113.3
   ],
   "X": [
    211.0,
    -50.6
   ],
   "Y": [
    14.4,
    192.3
   ],
   "Z": [
    -94.1,
    -60.2
   ]
  },
  "cat": "design"
 },
 {
  "id": "papercraft",
  "name": "Papercraft",
  "img": "papercraft",
  "w": 307,
  "h": 314,
  "eyes": [
   [
    173.0,
    181.0,
    18.0,
    48.0
   ],
   [
    248.5,
    163.5,
    17.0,
    47.0
   ]
  ],
  "mouth": [
   211.4,
   218.8,
   40.7,
   10.9
  ],
  "rot": -13.1,
  "geo": {
   "D": [
    95.3,
    113.3
   ],
   "X": [
    211.0,
    -50.6
   ],
   "Y": [
    14.4,
    192.3
   ],
   "Z": [
    -94.1,
    -60.2
   ]
  },
  "cat": "design"
 },
 {
  "id": "colagem",
  "name": "Colagem",
  "img": "colagem",
  "w": 360,
  "h": 358,
  "eyes": [
   [
    202.5,
    200.0,
    19.0,
    52.0
   ],
   [
    296.0,
    182.0,
    18.0,
    56.0
   ]
  ],
  "mouth": [
   250.0,
   249.3,
   44.8,
   12.2
  ],
  "rot": -10.9,
  "geo": {
   "D": [
    112.5,
    84.1
   ],
   "X": [
    234.4,
    -39.4
   ],
   "Y": [
    15.3,
    271.4
   ],
   "Z": [
    -96.8,
    -48.6
   ]
  },
  "cat": "design"
 },
 {
  "id": "arcane",
  "name": "Pintura digital",
  "img": "arcane",
  "w": 377,
  "h": 380,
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
    117.6,
    85.5
   ],
   "X": [
    244.6,
    -40.7
   ],
   "Y": [
    37.2,
    289.9
   ],
   "Z": [
    -100.1,
    -48.8
   ]
  },
  "cat": "pintura"
 },
 {
  "id": "aquarela",
  "name": "Aquarela",
  "img": "aquarela",
  "w": 377,
  "h": 371,
  "eyes": [
   [
    214.0,
    202.5,
    20.0,
    47.0
   ],
   [
    311.5,
    181.0,
    19.0,
    46.0
   ]
  ],
  "mouth": [
   264.2,
   256.3,
   51.5,
   13.3
  ],
  "rot": -12.4,
  "geo": {
   "D": [
    155.7,
    120.0
   ],
   "X": [
    231.0,
    -40.3
   ],
   "Y": [
    -24.0,
    264.5
   ],
   "Z": [
    -137.0,
    -86.5
   ]
  },
  "cat": "pintura"
 },
 {
  "id": "guache",
  "name": "Guache",
  "img": "guache",
  "w": 377,
  "h": 371,
  "eyes": [
   [
    213.5,
    207.5,
    21.0,
    59.0
   ],
   [
    310.6,
    188.0,
    18.3,
    58.3
   ]
  ],
  "mouth": [
   263.0,
   257.6,
   48.6,
   12.9
  ],
  "rot": -11.3,
  "geo": {
   "D": [
    113.1,
    85.7
   ],
   "X": [
    250.2,
    -41.9
   ],
   "Y": [
    18.7,
    294.6
   ],
   "Z": [
    -96.8,
    -49.9
   ]
  },
  "cat": "pintura"
 },
 {
  "id": "grafite",
  "name": "Grafite",
  "img": "grafite",
  "w": 387,
  "h": 391,
  "eyes": [
   [
    219.0,
    213.0,
    20.0,
    58.0
   ],
   [
    314.1,
    194.9,
    15.6,
    60.4
   ]
  ],
  "mouth": [
   268.9,
   264.6,
   50.4,
   14.8
  ],
  "rot": -10.8,
  "geo": {
   "D": [
    116.1,
    92.7
   ],
   "X": [
    250.2,
    -40.9
   ],
   "Y": [
    17.7,
    291.6
   ],
   "Z": [
    -93.8,
    -51.9
   ]
  },
  "cat": "pintura"
 },
 {
  "id": "cyber",
  "name": "Cyberpunk",
  "img": "cyber",
  "w": 385,
  "h": 373,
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
    131.5,
    89.1
   ],
   "X": [
    233.3,
    -41.3
   ],
   "Y": [
    13.2,
    271.4
   ],
   "Z": [
    -111.8,
    -45.5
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
    139.8,
    122.7
   ],
   "X": [
    212.4,
    -62.7
   ],
   "Y": [
    38.7,
    241.3
   ],
   "Z": [
    -94.9,
    -36.3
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
  const tilt = `rotate(${s.rot})`;
  const eye = (cls, [x, y, w, h]) => {
    const r = f(Math.min(w * 0.3, 9));
    return `<g transform="translate(${x},${y}) ${tilt}"><g class="a3-eye ${cls}">`
      + `<rect x="${f(-w / 2)}" y="${f(-h / 2)}" width="${w}" height="${h}" rx="${r}"/>`
      + `<rect class="a3-scanl" x="${f(-w / 2)}" y="-2" width="${w}" height="4"/></g></g>`;
  };
  const [mx, my, mw, mh] = s.mouth;
  const hw = mw / 2;
  return `<svg class="a3-face" viewBox="0 0 ${s.w} ${s.h}" aria-hidden="true">`
    + eye('a3-eye-l', s.eyes[0]) + eye('a3-eye-r', s.eyes[1])
    + `<g transform="translate(${mx},${my}) ${tilt}">`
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
