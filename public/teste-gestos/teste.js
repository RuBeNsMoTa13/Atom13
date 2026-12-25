/**
 * Página de teste: a pessoa troca o jeito de abrir e de andar pela lista e compara com a própria mão.
 * Nada daqui é usado pelo modo Gestos. A imagem da webcam não sai do aparelho.
 */
import { carregarMediaPipe } from '/js/focus-vision.js';
import { naTela, luzDaCamera } from '/js/gestos-logica.js';
import { Controle, MaoFirme, resumirMao, itemPelaAltura, velocidade, MEIO, DESCANSO } from './controles.js';

const MODELO = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const OSSOS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
const NOTAS = ['Mercúrio', 'Vênus', 'Terra', 'Lua', 'Marte', 'Júpiter', 'Saturno', 'Urano', 'Netuno', 'Plutão', 'Sol', 'Cometa', 'Galáxia', 'Eclipse'];
const NA_ALTURA = 7; // cabem todas na tela, uma por faixa de altura
const NOTAS_POR_SEGUNDO = 5;
const ROLAGEM_POR_SEGUNDO = 1000;
const ARRASTO = 1.8;
const NOMES = { puxar: 'Puxar', joinha: 'Joinha', duas: 'Duas mãos', segurar: 'Segurar', videogame: 'videogame', altura: 'altura' };
// achar = certeza para suspeitar de uma mão; confirmar = certeza de que é mão; brilho = até onde clarear
const SENSIBILIDADES = {
  1: { achar: 0.6, confirmar: 0.9, brilho: 80 },
  2: { achar: 0.45, confirmar: 0.8, brilho: 100 },
  3: { achar: 0.3, confirmar: 0.7, brilho: 110 },
  4: { achar: 0.2, confirmar: 0.5, brilho: 140 },
  5: { achar: 0.1, confirmar: 0.3, brilho: 170 }
};
const FIRMEZAS = { 1: 6, 2: 3, 3: 1.5, 4: 0.8, 5: 0.4 }; // corte do filtro em Hz: menor = mais firme

const PASSOS = {
  andar: {
    videogame: ['videogame', 'Andar', 'No meio, nada anda. Suba ou desça a mão para andar.'],
    altura: ['mover', 'Andar', 'Suba ou desça a mão até o nome ficar vermelho.']
  },
  rolar: {
    videogame: ['videogame', 'Rolar a nota', 'Suba ou desça a mão a partir do meio.'],
    altura: ['arrastar', 'Rolar a nota', 'Feche a mão e mova para cima ou para baixo.']
  },
  abrir: {
    puxar: ['puxar-direita', 'Abrir', 'Feche a mão e puxe para a direita.'],
    joinha: ['joinha', 'Abrir', 'Faça um joinha para cima.'],
    duas: ['duas-maos', 'Abrir', 'Uma mão escolhe. Levante a outra para abrir.'],
    segurar: ['segurar', 'Abrir', 'Feche a mão e segure até o círculo encher.']
  },
  voltar: {
    puxar: ['puxar-esquerda', 'Voltar', 'Feche a mão e puxe para a esquerda.'],
    joinha: ['joinha-baixo', 'Voltar', 'Faça um joinha para baixo.'],
    duas: ['duas-maos', 'Voltar', 'Abaixe a segunda mão e levante de novo.'],
    segurar: ['segurar', 'Voltar', 'Feche a mão e segure até o círculo encher.']
  }
};

const el = (id) => document.getElementById(id);
const ler = (chave, padrao) => { try { return JSON.parse(localStorage.getItem(chave)) ?? padrao; } catch (e) { return padrao; } };
const guardar = (chave, valor) => { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch (e) {} };

const ajuste = { abrir: 'puxar', rolar: 'videogame', sensibilidade: 3, firmeza: 3, ...ler('atom_teste_gestos', {}) };
let placar = ler('atom_teste_placar', {});
const palco = el('palco');
const nota = el('nota');
const video = el('video');
const quadro = el('quadro');
const desenho = el('desenho');
const lido = document.createElement('canvas');
const claro = document.createElement('canvas');
const mini = Object.assign(document.createElement('canvas'), { width: 16, height: 9 });
const controle = new Controle();
const firme = new MaoFirme();
const estado = { tela: 'lista', posicao: 0, escolhido: 0, alvo: '', certa: false, chegouAoFim: false, inicio: 0, rolagem: null, antes: 0 };
let detector = null;
let brilho = 255;

// ---------- LISTA, NOTA E MISSÃO ----------
const nomes = () => (ajuste.rolar === 'altura' ? NOTAS.slice(0, NA_ALTURA) : NOTAS);

function mostrarLista() {
  estado.tela = 'lista';
  document.body.dataset.tela = 'lista';
  const possiveis = nomes().filter((n, i) => n !== estado.alvo && i !== estado.escolhido);
  estado.alvo = possiveis[Math.floor(Math.random() * possiveis.length)];
  estado.inicio = performance.now();
  missao('Abra a nota ', estado.alvo);
  el('lista').replaceChildren(...nomes().map((nome) => {
    const item = document.createElement('div');
    item.className = 'item';
    item.textContent = nome;
    return item;
  }));
  arrumarLista();
}

function missao(texto, destaque = '') {
  const b = document.createElement('b');
  b.textContent = destaque;
  el('missao').replaceChildren(texto, b);
}

function arrumarLista() {
  const itens = [...el('lista').children];
  const altura = palco.clientHeight;
  const linha = ajuste.rolar === 'altura' ? Math.min(80, altura / (itens.length + 1)) : Math.min(84, altura / 6);
  const centro = ajuste.rolar === 'altura' ? (itens.length - 1) / 2 : estado.posicao;
  itens.forEach((item, i) => {
    item.style.transform = `translate(-50%, calc(-50% + ${(i - centro) * linha}px))`;
    item.classList.toggle('escolhido', i === estado.escolhido);
  });
}

function abrirNota() {
  const nome = nomes()[estado.escolhido];
  if (!nome) return;
  const certa = nome === estado.alvo;
  marcar((p) => {
    if (certa) { p.certas++; p.tempo += (performance.now() - estado.inicio) / 1000; } else p.erradas++;
  });
  Object.assign(estado, { tela: 'nota', certa, chegouAoFim: false, rolagem: null });
  document.body.dataset.tela = 'nota';
  const titulo = document.createElement('h3');
  titulo.textContent = nome;
  const partes = Array.from({ length: 9 }, (_, i) => {
    const p = document.createElement('p');
    p.textContent = `Parte ${i + 1} de 9. Este texto existe só para você testar a rolagem com a mão, sem tocar na tela.`;
    return p;
  });
  const fim = document.createElement('p');
  fim.className = 'fim';
  fim.textContent = 'Fim da nota. Agora volte para a lista.';
  nota.replaceChildren(titulo, ...partes, fim);
  nota.scrollTop = 0;
  missao(certa ? 'Certo! Agora role até o fim e volte.' : `Abriu ${nome} no lugar de ${estado.alvo}. Role até o fim e volte.`);
}

function voltarParaLista() {
  if (!estado.chegouAoFim) marcar((p) => { p.antes++; });
  mostrarLista();
}

function agir(acao) {
  if (estado.tela === 'lista' && acao !== 'voltar') abrirNota();
  else if (estado.tela === 'nota' && acao !== 'abrir') voltarParaLista();
}

// ---------- PLACAR ----------
function marcar(mudar) {
  const chave = `${ajuste.abrir}+${ajuste.rolar}`;
  mudar(placar[chave] ??= { certas: 0, erradas: 0, antes: 0, tempo: 0 });
  guardar('atom_teste_placar', placar);
  mostrarPlacar();
}

function mostrarPlacar() {
  const linhas = Object.entries(placar).map(([chave, p]) => {
    const [abrir, rolar] = chave.split('+');
    const tr = document.createElement('tr');
    [`${NOMES[abrir]} + ${NOMES[rolar]}`, p.certas, p.erradas, p.antes, p.certas ? `${(p.tempo / p.certas).toFixed(1).replace('.', ',')} s` : '–'].forEach((v) => {
      const td = document.createElement('td');
      td.textContent = v;
      tr.append(td);
    });
    return tr;
  });
  if (!linhas.length) {
    const tr = document.createElement('tr');
    const td = Object.assign(document.createElement('td'), { colSpan: 5, textContent: 'Faça as missões para comparar.' });
    tr.append(td);
    linhas.push(tr);
  }
  el('placar').replaceChildren(...linhas);
}

// ---------- TROCAR DE CONTROLE ----------
function opcoesDoDetector() {
  const { achar, confirmar } = SENSIBILIDADES[ajuste.sensibilidade];
  return {
    numHands: ajuste.abrir === 'duas' ? 2 : 1,
    minHandDetectionConfidence: achar, minHandPresenceConfidence: confirmar, minTrackingConfidence: achar
  };
}

function trocar(mudanca) {
  Object.assign(ajuste, mudanca);
  guardar('atom_teste_gestos', ajuste);
  controle.abrir = ajuste.abrir;
  controle.zerar();
  firme.corte = FIRMEZAS[ajuste.firmeza];
  detector?.setOptions(opcoesDoDetector()).catch((e) => console.warn('[TESTE]', e));
  document.body.dataset.rolar = ajuste.rolar;
  for (const id of ['abrir', 'rolar', 'sensibilidade', 'firmeza']) {
    el(id).querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.valor === String(ajuste[id]))));
  }
  el('passos').replaceChildren(...[
    ['lista', PASSOS.andar[ajuste.rolar]], ['lista', PASSOS.abrir[ajuste.abrir]],
    ['nota', PASSOS.rolar[ajuste.rolar]], ['nota', PASSOS.voltar[ajuste.abrir]]
  ].map(([para, [imagem, titulo, texto]]) => {
    const passo = Object.assign(document.createElement('div'), { className: 'passo' });
    passo.dataset.para = para;
    const img = Object.assign(document.createElement('img'), { src: `/img/gestos/teste/${imagem}.svg`, alt: '' });
    const lado = document.createElement('div');
    lado.append(Object.assign(document.createElement('strong'), { textContent: titulo }), Object.assign(document.createElement('span'), { textContent: texto }));
    passo.append(img, lado);
    return passo;
  }));
  if ('abrir' in mudanca || 'rolar' in mudanca) {
    Object.assign(estado, { posicao: 0, escolhido: 0 });
    mostrarLista();
  }
}

// ---------- MÃO ----------
function usarMaos(maosLidas, agora) {
  const cam = { w: video.videoWidth || 1280, h: video.videoHeight || 720 };
  const tela = { w: palco.clientWidth, h: palco.clientHeight };
  const dt = Math.min(0.1, (agora - estado.antes) / 1000);
  estado.antes = agora;
  // Só a mão que escolhe passa pelo filtro de tremor; ela é a mais perto de onde estava
  const pontos = maosLidas.map((p) => [...p]);
  if (pontos.length && controle.antes) pontos.sort((a, b) => Math.abs(a[9].x - controle.antes.x) - Math.abs(b[9].x - controle.antes.x));
  if (pontos.length) pontos[0] = firme.passo(pontos[0], agora);
  const r = controle.passo(pontos.map((p) => resumirMao(p, cam.w / cam.h)), agora);
  el('chip').textContent = !pontos.length ? (brilho < 40 ? 'Pouca luz: aproxime a mão' : 'Mostre sua mão') : pontos.length > 1 ? 'Vendo duas mãos' : 'Vendo sua mão';
  el('chip').classList.toggle('vendo', !!pontos.length);
  if (r) {
    const solta = !r.preso;
    const v = ajuste.rolar === 'videogame' && solta ? velocidade(r.y) : 0;
    if (estado.tela === 'lista') {
      if (ajuste.rolar === 'altura') { if (solta) estado.escolhido = itemPelaAltura(r.y, nomes().length, estado.escolhido); }
      else {
        if (v) estado.posicao = Math.max(0, Math.min(nomes().length - 1, estado.posicao + v * NOTAS_POR_SEGUNDO * dt));
        else estado.posicao += (Math.round(estado.posicao) - estado.posicao) * 0.3; // parou: encaixa no nome
        estado.escolhido = Math.round(estado.posicao);
      }
    } else if (ajuste.rolar === 'altura') {
      if (r.arrasto === null) estado.rolagem = null;
      else nota.scrollTop = (estado.rolagem ??= nota.scrollTop) - r.arrasto * tela.h * ARRASTO;
    } else if (v) nota.scrollTop = nota.scrollTop + v * ROLAGEM_POR_SEGUNDO * dt;
    if (estado.tela === 'nota' && nota.scrollTop + nota.clientHeight >= nota.scrollHeight - nota.clientHeight * 0.3) estado.chegouAoFim = true;
  } else estado.rolagem = null;
  arrumarLista();
  desenhar(pontos, r, cam, tela);
  if (r?.acao) agir(r.acao);
}

function desenhar(pontos, r, cam, tela) {
  const n = Math.min(window.devicePixelRatio || 1, 2);
  if (desenho.width !== Math.round(tela.w * n) || desenho.height !== Math.round(tela.h * n)) {
    desenho.width = Math.round(tela.w * n);
    desenho.height = Math.round(tela.h * n);
  }
  const topo = naTela({ x: 0.5, y: MEIO - DESCANSO }, cam, tela).y;
  el('descanso').style.top = `${topo}px`;
  el('descanso').style.height = `${naTela({ x: 0.5, y: MEIO + DESCANSO }, cam, tela).y - topo}px`;
  const c = desenho.getContext('2d');
  c.setTransform(n, 0, 0, n, 0, 0);
  c.clearRect(0, 0, tela.w, tela.h);
  c.lineCap = 'round';
  pontos.forEach((mao, i) => {
    const p = mao.map((x) => naTela(x, cam, tela));
    c.globalAlpha = 0.6;
    c.strokeStyle = i ? '#fbbf24' : '#5eead4';
    c.lineWidth = 3;
    c.beginPath();
    OSSOS.forEach(([a, b]) => { c.moveTo(p[a].x, p[a].y); c.lineTo(p[b].x, p[b].y); });
    c.stroke();
  });
  if (!r) return;
  const { x, y } = naTela(r, cam, tela);
  const circulo = (raio, cor, grosso, ate = 1) => {
    c.beginPath();
    c.arc(x, y, raio, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ate);
    c.strokeStyle = cor;
    c.lineWidth = grosso;
    c.stroke();
  };
  c.globalAlpha = 1;
  circulo(26, 'rgba(6, 9, 17, .7)', 9);
  circulo(26, '#fff', 4);
  if (r.preso) { c.fillStyle = 'rgba(239, 68, 68, .85)'; c.beginPath(); c.arc(x, y, 16, 0, Math.PI * 2); c.fill(); }
  if (r.progresso) circulo(38, '#ef4444', 9, r.progresso);
  // Trilho do puxar: mostra quanto falta para cada lado
  if (ajuste.abrir === 'puxar' && r.preso && r.arrasto === null) {
    const lado = Math.sign(r.puxao);
    c.lineWidth = 12;
    c.strokeStyle = 'rgba(255, 255, 255, .35)';
    c.beginPath(); c.moveTo(x + lado * 50, y); c.lineTo(x + lado * 170, y); c.stroke();
    c.strokeStyle = '#ef4444';
    c.beginPath(); c.moveTo(x + lado * 50, y); c.lineTo(x + lado * (50 + 120 * Math.abs(r.puxao)), y); c.stroke();
  }
}

// ---------- WEBCAM ----------
/** Com pouca luz, desfocar apaga o ruído e clarear devolve o contraste. A pessoa vê a imagem original. */
function clarear() {
  const ganho = Math.max(1, Math.min(6, SENSIBILIDADES[ajuste.sensibilidade].brilho / Math.max(brilho, 1)));
  if (ganho === 1) return lido;
  if (claro.width !== lido.width || claro.height !== lido.height) { claro.width = lido.width; claro.height = lido.height; }
  const c = claro.getContext('2d');
  c.filter = `blur(${(lido.width / 320).toFixed(1)}px)`;
  c.drawImage(lido, 0, 0);
  c.filter = 'none';
  const k = Math.round(255 * (1 - 1 / ganho)); // color-dodge com cinza k multiplica por 1 / (1 - k)
  c.globalCompositeOperation = 'color-dodge';
  c.fillStyle = `rgb(${k}, ${k}, ${k})`;
  c.fillRect(0, 0, claro.width, claro.height);
  c.globalCompositeOperation = 'source-over';
  return claro;
}

function medirLuz() {
  const c = mini.getContext('2d', { willReadFrequently: true });
  c.drawImage(lido, 0, 0, 16, 9);
  const { data } = c.getImageData(0, 0, 16, 9);
  let soma = 0;
  for (let i = 0; i < data.length; i += 4) soma += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
  brilho = soma / (data.length / 4);
  palco.style.setProperty('--luz', luzDaCamera(brilho).toFixed(2));
}

function olhar() {
  let visto = -1;
  let medido = -Infinity;
  const passo = (agora) => {
    requestAnimationFrame(passo);
    if (!detector || video.readyState < 2 || !video.videoWidth || video.currentTime === visto) return;
    visto = video.currentTime;
    const w = Math.min(960, video.videoWidth);
    const h = Math.round(w * video.videoHeight / video.videoWidth);
    for (const c of [lido, quadro]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    lido.getContext('2d').drawImage(video, 0, 0, w, h);
    if (agora - medido > 700) { medido = agora; medirLuz(); }
    let maos;
    try { maos = detector.detectForVideo(clarear(), agora).landmarks || []; } catch (e) { return; }
    quadro.getContext('2d').drawImage(lido, 0, 0); // o mesmo quadro em que a mão foi lida
    usarMaos(maos, agora);
  };
  requestAnimationFrame(passo);
}

async function ligar() {
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } }, audio: false
    });
    video.play().catch(() => {});
    el('chip').textContent = 'Preparando a leitura da mão…';
    const { mod, fileset } = await carregarMediaPipe();
    const criar = (delegate) => mod.HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODELO, delegate }, runningMode: 'VIDEO', ...opcoesDoDetector()
    });
    detector = await criar('GPU').catch(() => criar('CPU'));
    await detector.setOptions(opcoesDoDetector()); // pode ter trocado enquanto carregava
    olhar();
  } catch (e) {
    console.warn('[TESTE]', e);
    el('chip').textContent = e.name === 'NotAllowedError' ? 'Webcam bloqueada: libere no navegador e recarregue'
      : e.name === 'NotFoundError' ? 'Nenhuma webcam encontrada' : 'Não consegui ligar a leitura da mão. Recarregue a página';
  }
}

for (const id of ['sensibilidade', 'firmeza']) {
  el(id).append(...[1, 2, 3, 4, 5].map((n) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: n });
    b.dataset.valor = n;
    b.setAttribute('aria-label', `Nível ${n} de 5`);
    return b;
  }));
}
for (const id of ['abrir', 'rolar', 'sensibilidade', 'firmeza']) {
  el(id).addEventListener('click', (e) => {
    const { valor } = e.target.closest('button')?.dataset || {};
    if (valor) trocar({ [id]: typeof ajuste[id] === 'number' ? Number(valor) : valor });
  });
}
el('limpar').addEventListener('click', () => { placar = {}; guardar('atom_teste_placar', placar); mostrarPlacar(); });
new ResizeObserver(arrumarLista).observe(palco);
trocar({ abrir: ajuste.abrir, rolar: ajuste.rolar });
mostrarPlacar();
ligar();
window.testeGestos = { usarMaos, estado }; // para o teste automático
