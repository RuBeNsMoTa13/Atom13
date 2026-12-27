/**
 * BALÕES DA CONVERSA: pessoa, Atom, resposta chegando, arquivo pronto, aviso com botão e pedido de permissão.
 * Aqui só se desenha; o que cada botão faz vem de quem chama.
 */
import { escapar, markdownSeguro } from './texto-seguro.js';

const ic = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;

function criar(tag, classe, html = '') {
  const el = document.createElement(tag);
  el.className = classe;
  el.innerHTML = html;
  return el;
}

/** Botão com texto. `principal` = o vermelho. */
export function botao(rotulo, aoTocar, { principal = false, icone = '' } = {}) {
  const b = criar('button', `botao${principal ? ' is-main' : ''}`, `${icone ? ic(icone) : ''}${escapar(rotulo)}`);
  b.type = 'button';
  b.addEventListener('click', aoTocar);
  return b;
}

/** Antes de apagar, a pergunta aparece na própria linha, no lugar dos botões. */
export function perguntarNaLinha(botoes, pergunta, apagar, desistir) {
  botoes.replaceChildren(criar('span', '', escapar(pergunta)), botao('Apagar', apagar, { principal: true }), botao('Não', desistir));
}

async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); return true; } catch (e) {}
  // Python aberta pelo IP da rede: sem https o navegador não deixa usar a área de transferência
  const campo = Object.assign(document.createElement('textarea'), { value: texto });
  campo.style.cssText = 'position:fixed;left:-9999px';
  document.body.append(campo);
  campo.select();
  const deu = document.execCommand('copy');
  campo.remove();
  return deu;
}

export class Mensagens {
  constructor(caixa) {
    this.caixa = caixa;
    caixa.addEventListener('click', (e) => this.clicou(e));
  }

  limpar() { this.caixa.replaceChildren(); }

  descer() { this.caixa.scrollTop = this.caixa.scrollHeight; }

  pessoa(texto, { comTela = false, hora = true } = {}) {
    const el = this.balao('is-pessoa', markdownSeguro(texto), { hora });
    if (comTela) el.querySelector('.msg-balao').prepend(criar('p', 'msg-junto', `${ic('tela')}Com a sua tela`));
    return el;
  }

  /** `hora: false` = mensagem de uma conversa salva, que não guarda o horário. */
  atom(texto, { hora = true } = {}) { return this.balao('', markdownSeguro(texto), { hora }); }

  /** O "oi" que abre toda conversa: não é mensagem, então não tem Copiar nem hora. */
  saudacao(texto) { return this.balao('', `<p>${escapar(texto)}</p>`, { rodape: false }); }

  /** Aviso que não faz parte da conversa: não é salvo e some ao recarregar. `botoes` = [[rótulo, ação]]. */
  aviso({ texto, botoes = [] }, aoAgir) {
    const el = this.balao('is-aviso', `<p>${escapar(texto)}</p>`, { rodape: false });
    el.setAttribute('role', 'alert');
    if (botoes.length) this.linhaDeBotoes(el, botoes.map(([rotulo, acao], i) => botao(rotulo, () => aoAgir(acao, el), { principal: i === 0 })));
    this.descer();
    return el;
  }

  /** A pessoa seguiu em frente: o aviso fica escrito, sem botão que não vale mais. */
  aposentarAvisos() {
    this.caixa.querySelectorAll('.is-aviso .msg-botoes').forEach((b) => b.remove());
  }

  /** Vai tentar de novo: o aviso já não diz nada. */
  tirarAvisos() { this.caixa.querySelectorAll('.is-aviso').forEach((a) => a.remove()); }

  /** Resposta chegando aos poucos. */
  chegando() {
    const el = this.balao('', '<span class="msg-pensando" aria-label="Pensando"><i></i><i></i><i></i></span>', { rodape: false });
    const balao = el.querySelector('.msg-balao');
    const texto = el.querySelector('.msg-texto');
    const extras = criar('div', 'msg-extras');
    el.prepend(extras);
    const terminar = () => { if (!el.querySelector('.msg-pe')) el.append(this.rodape()); };
    return {
      el,
      escrever: (md) => { texto.innerHTML = markdownSeguro(md); this.descer(); },
      /** O que o Atom está fazendo: "Pesquisando na internet", com o detalhe ao lado. */
      ferramenta: ({ label, details }) => {
        this.pararGiro(el);
        extras.append(criar('p', 'msg-ferramenta is-rodando', `<i></i><span>${escapar(label)}${details ? ` <small>${escapar(details)}</small>` : ''}</span>`));
        this.descer();
      },
      ferramentaPronta: () => this.pararGiro(el),
      nota: (frase) => { extras.append(criar('p', 'msg-ferramenta', `<i></i><span>${escapar(frase)}</span>`)); this.descer(); },
      arquivo: (dados) => { el.append(this.cartaoDeArquivo(dados)); this.descer(); },
      permissao: (dados) => { balao.remove(); el.append(this.cartaoDePermissao(dados)); this.descer(); },
      /** Sem texto nenhum, o balão some e ficam só o arquivo ou o pedido, se houver. */
      fechar: (md) => {
        this.pararGiro(el);
        if (md) { texto.innerHTML = markdownSeguro(md); terminar(); } else balao.remove();
        if (!md && el.children.length === 1 && !extras.children.length) el.remove();
      },
      remover: () => el.remove()
    };
  }

  /** Algo que roda enquanto a conversa continua: uma linha só, sem balão. */
  tarefa({ label, details }) {
    const el = criar('div', 'msg', `<p class="msg-ferramenta is-rodando"><i></i><span>${escapar(label)}${details ? ` <small>${escapar(details)}</small>` : ''}</span></p>`);
    this.caixa.append(el);
    this.descer();
    return { pronta: () => this.pararGiro(el) };
  }

  /** O navegador segurou a aba nova: a pessoa abre com um toque. */
  site(url) {
    const el = criar('div', 'msg', `<div class="msg-cartao"><strong>${ic('fora')}<span>${escapar(url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''))}</span></strong><div class="msg-botoes"><a class="botao is-main" target="_blank" rel="noopener noreferrer">Abrir site</a></div></div>`);
    el.querySelector('a').href = url;
    this.caixa.append(el);
    this.descer();
  }

  /* ---------- peças ---------- */

  balao(classe, html, { rodape = true, hora = true } = {}) {
    const el = criar('div', `msg ${classe}`.trim(), `<div class="msg-balao"><div class="msg-texto">${html}</div></div>`);
    if (rodape) el.append(this.rodape(hora));
    this.caixa.append(el);
    this.descer();
    return el;
  }

  /** Copiar e a hora: aparecem ao passar o mouse ou ao tocar na mensagem. */
  rodape(comHora = true) {
    const hora = comHora ? `<time>${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>` : '';
    return criar('div', 'msg-pe', `<button type="button" class="msg-copiar">${ic('copiar')}<span>Copiar</span></button>${hora}`);
  }

  linhaDeBotoes(el, botoes) {
    const linha = criar('div', 'msg-botoes');
    linha.append(...botoes);
    el.querySelector('.msg-balao, .msg-cartao').append(linha);
  }

  pararGiro(el) { el.querySelectorAll('.is-rodando').forEach((f) => f.classList.remove('is-rodando')); }

  cartaoDeArquivo({ titulo, aoLer, aoBaixar, aoAbrirNoPc }) {
    const cartao = criar('div', 'msg-cartao', `<strong>${ic('arquivo')}<span>${escapar(titulo)}</span></strong>`);
    const linha = criar('div', 'msg-botoes');
    linha.append(botao('Ler', aoLer, { principal: true }), botao('Baixar', aoBaixar));
    if (aoAbrirNoPc) linha.append(botao('Abrir no Windows', aoAbrirNoPc));
    cartao.append(linha);
    return cartao;
  }

  /** Pergunta do Atom que não faz parte da conversa: some quando a pessoa responde. */
  convite({ titulo, texto, botoes }) {
    const el = criar('div', 'msg', `<div class="msg-cartao"><strong>${escapar(titulo)}</strong><p>${escapar(texto)}</p></div>`);
    this.linhaDeBotoes(el, botoes.map(([rotulo, acao], i) => botao(rotulo, () => { el.remove(); acao(); }, { principal: i === 0 })));
    this.caixa.append(el);
    return el;
  }

  /** O comando só roda depois do sim da pessoa. */
  cartaoDePermissao({ comando, aoRodar, aoNao }) {
    const cartao = criar('div', 'msg-cartao is-permissao', `<p>Posso rodar este comando no seu PC?</p><code>${escapar(comando)}</code>`);
    cartao.setAttribute('role', 'alertdialog');
    cartao.setAttribute('aria-label', 'Permissão para rodar um comando');
    const linha = criar('div', 'msg-botoes');
    const responder = (acao) => () => { linha.remove(); acao(); };
    linha.append(botao('Rodar', responder(aoRodar), { principal: true }), botao('Não rodar', responder(aoNao)));
    cartao.append(linha);
    return cartao;
  }

  async clicou(e) {
    const msg = e.target.closest('.msg');
    const alvo = e.target.closest('.msg-copiar');
    if (alvo) {
      const rotulo = alvo.querySelector('span');
      rotulo.textContent = await copiar(msg.querySelector('.msg-texto').innerText.trim()) ? 'Copiado' : 'Não deu para copiar';
      setTimeout(() => { rotulo.textContent = 'Copiar'; }, 2000);
      return;
    }
    if (e.target.closest('a, button')) return;
    // Celular não tem mouse: tocar na mensagem mostra Copiar e a hora
    this.caixa.querySelectorAll('.msg.is-tocada').forEach((m) => { if (m !== msg) m.classList.remove('is-tocada'); });
    msg?.classList.toggle('is-tocada');
  }
}
