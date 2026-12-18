/**
 * A.T.O.M. — relógios do Pomodoro (os 6 modelos que o Rubens escolheu no mockup):
 *   'atom'            despertador clássico (sinos dourados) marcando digital  — padrão
 *   'atom-flip'       relógio de cartões (flip)
 *   'atom-nixie'      válvulas Nixie brilhando em laranja
 *   'atom-tomate'     o tomate do Pomodoro com visor
 *   'atom-ampulheta'  ampulheta: a areia desce conforme o tempo
 *   'atom-cronometro' cronômetro com anel de progresso
 * O tempo restante entra pela variável CSS --ck-frac (1 = cheio, 0 = acabou).
 * O texto vai em .ck-time ("MM:SS"); cada dígito separado em [data-ck-d="0..3"].
 */
export const ATOM_CLOCKS = ['atom', 'atom-flip', 'atom-nixie', 'atom-tomate', 'atom-ampulheta', 'atom-cronometro'];

const RED = (id) => `<radialGradient id="${id}" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#ff6b5e"/><stop offset=".55" stop-color="#e3302a"/><stop offset="1" stop-color="#8f1414"/></radialGradient>`;
const RED_V = (id) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5a4f"/><stop offset="1" stop-color="#a8161a"/></linearGradient>`;
const SHINE = (cx, cy, rx, ry, rot) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff" opacity=".25" transform="rotate(${rot} ${cx} ${cy})"/>`;
const waves = (x, y, dir) =>
  `<g class="ck-waves" transform="translate(${x},${y}) scale(${dir},1)"><path d="M6,-10 q8,10 0,20"/><path d="M15,-16 q12,16 0,32"/></g>`;

// Cartão do flip: número fixo + abas que caem mostrando o número antigo/novo
const flipCard = (k, x) => {
  const cx = x + 41;
  const bg = `<rect x="${x}" y="76" width="82" height="96" rx="10" fill="url(#ck-fc)"/>`;
  const txt = (cls, v) => `<text class="ck-flip-t ${cls}" x="${cx}" y="142">${v}</text>`;
  const half = (clip, inner) => `<g clip-path="url(#ck-f${clip}-${k})">${bg}${inner}</g>`;
  return `<clipPath id="ck-ftop-${k}"><rect x="${x}" y="76" width="82" height="48"/></clipPath>`
    + `<clipPath id="ck-fbot-${k}"><rect x="${x}" y="124" width="82" height="48"/></clipPath>`
    + `<g class="ck-card ck-card-${k}" style="--o:${cx}px 124px">`
    + txt(k === 'm' ? 'ck-mm' : 'ck-ss', k === 'm' ? '25' : '00')
    + `<g class="ck-fl ck-fl-oldbot">${half('bot', txt('ck-old', '00'))}</g>`
    + `<g class="ck-fl ck-fl-top">${half('top', txt('ck-old', '00'))}</g>`
    + `<g class="ck-fl ck-fl-bot">${half('bot', txt('ck-new', '00'))}</g>`
    + `</g>`;
};

const CLOCKS = {
  // 1. Despertador clássico, mas com o tempo em digital no mostrador creme
  'atom': {
    vb: '20 20 200 205',
    defs: RED('ck-db') + `<radialGradient id="ck-bel" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#ffd27a"/><stop offset=".6" stop-color="#d9962b"/><stop offset="1" stop-color="#8a5a12"/></radialGradient>`
      + `<radialGradient id="ck-face" cx=".5" cy=".4" r=".7"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#e9dfc9"/></radialGradient>`,
    body: `<g class="ck-bell ck-bell-l" style="transform-origin:80px 55px"><path d="M56 70a36 36 0 0 1 50-36z" fill="url(#ck-bel)"/><circle cx="66" cy="44" r="5" fill="#d9962b"/></g>`
      + `<g class="ck-bell ck-bell-r" style="transform-origin:160px 55px"><path d="M184 70a36 36 0 0 0-50-36z" fill="url(#ck-bel)"/><circle cx="174" cy="44" r="5" fill="#d9962b"/></g>`
      + `<g class="ck-hammer" style="transform-origin:120px 48px"><rect x="116" y="30" width="8" height="18" rx="3" fill="#7d1012"/></g>`
      + `<path d="M78 196l-14 22M162 196l14 22" stroke="#5a0d0f" stroke-width="10" stroke-linecap="round"/>`
      + `<circle cx="120" cy="130" r="82" fill="url(#ck-db)"/>`
      + `<circle cx="120" cy="130" r="64" fill="url(#ck-face)" stroke="#7d1012" stroke-width="4"/>`
      + `<g stroke="#9a8f7a" stroke-width="2" stroke-linecap="round"><path d="M120 72v6M120 182v6M62 130h6M172 130h6"/></g>`
      + `<circle class="ck-ring" cx="120" cy="130" r="52" pathLength="100" transform="rotate(-90 120 130)"/>`
      + `<g class="ck-sec" style="transform-origin:120px 130px"><circle cx="120" cy="84" r="4" fill="#ef4444"/></g>`
      + `<text class="ck-time" x="120" y="142">25:00</text>`
      + `<text class="ck-phase" x="120" y="162">ESTUDO</text>`
      + SHINE(84, 84, 20, 9, -35)
      + waves(52, 50, -1) + waves(188, 50, 1),
  },
  // 2. Flip
  'atom-flip': {
    vb: '8 56 224 150',
    defs: RED_V('ck-fb') + `<linearGradient id="ck-fc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2f3d"/><stop offset=".5" stop-color="#1c202b"/><stop offset=".5" stop-color="#15181f"/><stop offset="1" stop-color="#1d212b"/></linearGradient>`,
    body: `<rect x="40" y="186" width="18" height="12" rx="3" fill="#7d1012"/><rect x="182" y="186" width="18" height="12" rx="3" fill="#7d1012"/>`
      + `<rect x="14" y="62" width="212" height="124" rx="22" fill="url(#ck-fb)"/>`
      + `<rect x="14" y="62" width="212" height="40" rx="22" fill="#fff" opacity=".12"/>`
      + `<rect x="28" y="76" width="82" height="96" rx="10" fill="url(#ck-fc)"/><rect x="130" y="76" width="82" height="96" rx="10" fill="url(#ck-fc)"/>`
      + flipCard('m', 28) + flipCard('s', 130)
      + `<rect x="28" y="123" width="82" height="2" fill="#07080b"/><rect x="130" y="123" width="82" height="2" fill="#07080b"/>`
      + `<circle class="ck-dot" cx="120" cy="112" r="4"/><circle class="ck-dot" cx="120" cy="136" r="4"/>`
      + `<rect x="40" y="180" width="160" height="4" rx="2" fill="#5a0d0f"/><rect class="ck-bar" x="40" y="180" width="160" height="4" rx="2"/>`,
  },
  // 3. Nixie
  'atom-nixie': {
    vb: '4 56 232 140',
    defs: RED_V('ck-nb') + `<linearGradient id="ck-tube" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".3" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/></linearGradient>`,
    body: [18, 66, 130, 178].map((x) => `<rect class="ck-tube" x="${x}" y="62" width="44" height="96" rx="22" fill="url(#ck-tube)" stroke="#9aa3b5" stroke-opacity=".35"/>`).join('')
      + [40, 88, 152, 200].map((x, i) => `<text class="ck-nx" data-ck-d="${i}" x="${x}" y="132">0</text>`).join('')
      + `<circle class="ck-nx-dot" cx="120" cy="96" r="4"/><circle class="ck-nx-dot" cx="120" cy="122" r="4"/>`
      + `<rect x="10" y="156" width="220" height="34" rx="10" fill="url(#ck-nb)"/>`
      + `<rect x="10" y="156" width="220" height="10" rx="5" fill="#fff" opacity=".15"/>`
      + `<text class="ck-phase ck-phase-nx" x="120" y="180">ESTUDO</text>`,
  },
  // 4. Tomate
  'atom-tomate': {
    vb: '20 30 200 190',
    defs: `<radialGradient id="ck-tm" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ff7a6b"/><stop offset=".5" stop-color="#e5302a"/><stop offset="1" stop-color="#9c1414"/></radialGradient>`
      + `<linearGradient id="ck-lf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5fd36f"/><stop offset="1" stop-color="#1f8a3a"/></linearGradient>`,
    body: `<g class="ck-tomato">`
      + `<path d="M120 52c-58 0-96 34-96 82 0 46 40 78 96 78s96-32 96-78c0-48-38-82-96-82z" fill="url(#ck-tm)"/>`
      + `<path d="M120 54c-6 10-6 20 0 30M90 60c4 8 10 14 18 18M150 60c-4 8-10 14-18 18" stroke="#a51a17" stroke-width="3" fill="none" opacity=".5"/>`
      + SHINE(78, 96, 22, 11, -25)
      + `<g class="ck-leaf" style="transform-origin:120px 64px"><path d="M120 62l-30-8 22 16-26 10 32-4 2 20 6-20 32 4-26-10 22-16z" fill="url(#ck-lf)"/><rect x="116" y="38" width="8" height="22" rx="4" fill="#2f9e46"/></g>`
      + `<rect x="66" y="118" width="108" height="50" rx="14" fill="#1a0b0c" opacity=".85"/>`
      + `<text class="ck-time ck-time-w" x="120" y="153">25:00</text>`
      + `<rect x="80" y="174" width="80" height="4" rx="2" fill="#7d1012"/><rect class="ck-bar ck-bar-w" x="80" y="174" width="80" height="4" rx="2"/>`
      + `</g>`
      + `<g class="ck-splash"><path class="ck-puddle" d="M18 206c6-14 30-12 40-18 14-8 30 2 46-2 18-4 36-6 52 0 14 6 34-6 50 4 14 8 18 18 10 24-10 8-40 4-58 8-22 4-48 6-70 2-20-4-36 4-56 0-10-2-17-10-14-18z" fill="#c8191c"/><path class="ck-puddle" d="M60 196c14-4 30-2 46-4" stroke="#ff7a6b" stroke-width="4" stroke-linecap="round" fill="none" opacity=".7"/>`
      + [[-70, -40, 9], [-40, -70, 6], [10, -80, 7], [55, -60, 8], [80, -30, 6], [-90, -10, 5]].map(([dx, dy, r], i) =>
        `<circle class="ck-drop" cx="120" cy="196" r="${r}" fill="#c8191c" style="--dx:${dx}px;--dy:${dy}px;animation-delay:${i * 0.02}s"/>`).join('')
      + `</g>`,
  },
  // 5. Ampulheta
  'atom-ampulheta': {
    vb: '40 16 160 222',
    defs: RED_V('ck-cap')
      + `<clipPath id="ck-top"><path d="M84 44h72c0 40-30 56-30 76h-12c0-20-30-36-30-76z"/></clipPath>`
      + `<clipPath id="ck-bot"><path d="M114 120h12c0 20 30 36 30 76H84c0-40 30-56 30-76z"/></clipPath>`,
    body: `<rect x="68" y="42" width="7" height="156" fill="#7d1012"/><rect x="165" y="42" width="7" height="156" fill="#7d1012"/>`
      + `<path d="M84 44h72c0 40-30 56-30 76s30 36 30 76H84c0-40 30-56 30-76S84 84 84 44z" fill="#9fdff0" fill-opacity=".14" stroke="#cfefff" stroke-opacity=".5" stroke-width="2"/>`
      + `<g clip-path="url(#ck-top)"><rect class="ck-sand ck-sand-top" x="80" y="64" width="80" height="56"/></g>`
      + `<g clip-path="url(#ck-bot)"><rect class="ck-sand ck-sand-bot" x="80" y="140" width="80" height="56"/></g>`
      + `<rect class="ck-stream" x="118.5" y="118" width="3" height="70"/>`
      + [0, 1, 2].map((i) => `<circle class="ck-grain" cx="${i === 1 ? 117 : 123}" cy="124" r="2" style="animation-delay:${i * .25}s"/>`).join('')
      + `<path d="M90 50c4 18 14 28 22 36" stroke="#fff" stroke-width="3" opacity=".35" fill="none"/>`
      + [[98, 176, 0], [140, 182, .3], [120, 160, .6], [108, 190, .9]].map(([x, y, d]) =>
        `<path class="ck-spark" d="M${x} ${y - 7}l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" style="animation-delay:${d}s;transform-origin:${x}px ${y}px"/>`).join('')
      + `<rect x="62" y="22" width="116" height="20" rx="8" fill="url(#ck-cap)"/><rect x="62" y="198" width="116" height="20" rx="8" fill="url(#ck-cap)"/>`
      + `<text class="ck-time ck-time-s" x="120" y="236">25:00</text>`,
  },
  // 6. Cronômetro
  'atom-cronometro': {
    vb: '24 10 192 216',
    defs: RED('ck-sw'),
    body: `<g class="ck-crown"><rect x="108" y="16" width="24" height="18" rx="5" fill="#c9ccd4"/><rect x="114" y="32" width="12" height="12" fill="#9aa0ab"/></g>`
      + `<rect x="170" y="44" width="16" height="12" rx="4" fill="#c9ccd4" transform="rotate(40 178 50)"/>`
      + `<circle cx="120" cy="134" r="88" fill="url(#ck-sw)"/>`
      + `<circle cx="120" cy="134" r="70" fill="#0f1422"/>`
      + `<circle cx="120" cy="134" r="60" fill="none" stroke="#2a1416" stroke-width="6"/>`
      + `<circle class="ck-ring ck-ring-red" cx="120" cy="134" r="60" pathLength="100" transform="rotate(-90 120 134)"/>`
      + `<g stroke="#4a5470" stroke-width="2"><path d="M120 68v6M186 134h-6M120 200v-6M54 134h6"/></g>`
      + `<g class="ck-sec" style="transform-origin:120px 134px"><path d="M120 134V80" stroke="#ef4444" stroke-width="2" stroke-linecap="round" opacity=".7"/><circle cx="120" cy="80" r="3.5" fill="#ef4444"/></g>`
      + `<text class="ck-time ck-time-w ck-time-cr" x="120" y="146">25:00</text>`
      + `<text class="ck-phase ck-phase-g" x="120" y="168">ESTUDO</text>`
      + SHINE(80, 82, 22, 9, -38),
  },
};

export function clockHTML(variant = 'atom') {
  const c = CLOCKS[variant] || CLOCKS.atom;
  const [, , w, h] = c.vb.split(' ').map(Number);
  return `<div class="ck ck-${variant}" style="--ck-ar:${(w / h).toFixed(3)}">`
    + `<svg class="ck-svg" viewBox="${c.vb}" aria-hidden="true"><defs>${c.defs}</defs>`
    + `<g class="ck-body">${c.body}</g></svg></div>`;
}

/** Escreve o tempo ("MM:SS") em todos os lugares que o modelo usa. */
export function setClockTime(ck, text) {
  ck.querySelectorAll('.ck-time').forEach((t) => { t.textContent = text; });
  const [mm = '', ss = ''] = text.split(':').slice(-2);
  flipTo(ck, 'm', mm);
  flipTo(ck, 's', ss);
  const digits = (mm + ss).padStart(4, '0');
  ck.querySelectorAll('[data-ck-d]').forEach((d) => {
    const v = digits[+d.dataset.ckD] || '0';
    if (d.textContent !== v) { d.textContent = v; retrigger(d, 'is-new'); }
  });
}

// Flip: o cartão mostra o número antigo caindo e o novo aparecendo
function flipTo(ck, k, v) {
  const card = ck.querySelector(`.ck-card-${k}`);
  if (!card) return;
  const main = card.querySelector('.ck-mm, .ck-ss');
  if (main.textContent === v) return;
  const old = main.textContent;
  main.textContent = v;
  card.querySelectorAll('.ck-old').forEach((t) => { t.textContent = old; });
  card.querySelectorAll('.ck-new').forEach((t) => { t.textContent = v; });
  retrigger(card, 'is-flip');
}

/** Quando toca: o flip fica virando o mesmo número. */
export function primeRinging(ck) {
  ck.querySelectorAll('.ck-card').forEach((card) => {
    const v = card.querySelector('.ck-mm, .ck-ss')?.textContent || '00';
    card.querySelectorAll('.ck-old, .ck-new').forEach((t) => { t.textContent = v; });
  });
}

// Reinicia uma animação CSS (para o flip e a troca de dígito da Nixie)
function retrigger(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.getBoundingClientRect();
  el.classList.add(cls);
}
