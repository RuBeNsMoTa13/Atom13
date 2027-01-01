/**
 * AJUSTES: uma lista curta em que cada linha abre só o seu assunto (modelo, chaves, voz, aparência...).
 * Quem conhece os modelos, a voz e a conversa é o app; aqui só se mostra e se escolhe.
 */
import { JarvisAPI } from './api.js';
import { THEMES } from './themes.js';
import { SERVICOS, servico, fraseDoModelo, avisoDoModelo, nomeDoModelo, ordenarModelos, partesDoModelo, procurarModelo } from './modelos.js';
import { avisoDaVoz, avisoDoErro, avisoDoMicrofone } from './avisos.js';
import { TOTAL, emMB } from './voz-atom.js';
import { LIGACOES } from './ligacoes.js';
import { VOZES_DO_GPT } from './live-gpt.js';
import { chaveDe, guardar, ler } from './preferencias.js';
import { montarCampoDeChave, opcoesDeServico } from './campo-chave.js';
import { escapar } from './texto-seguro.js';
import { botao, perguntarNaLinha } from './mensagens.js';
import { dinheiro, gasto, lerValor, valorDe, frasesDoPreco, precoCurto, USOS } from './gasto.js';
import { celular, aoMudarDeTela } from './tela.js';

const el = (id) => document.getElementById(id);
const ic = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const lembrar = (chave, valor) => { try { localStorage.setItem(chave, valor); } catch (e) {} };
const lembrado = (chave) => { try { return localStorage.getItem(chave); } catch (e) { return null; } };
const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const comVirgula = (n) => n.toFixed(2).replace('.', ',');

/** "Microsoft Daniel - Portuguese (Brazil)" vira "Daniel"; "Google português do Brasil" vira "Google". */
export const nomeCurtoDaVoz = (nome) => String(nome || 'Padrão').replace(/^(Microsoft|Android)\s+/i, '').split(/\s+-\s+|\s*\(|\s+português|\s+Online/i)[0].trim() || 'Padrão';

const PRINCIPAIS = 5; // quantos modelos de cada serviço aparecem antes de "Mostrar todos"
const EXEMPLOS = { google: 'gemini-3.8-flash', openai: 'gpt-6-luna', claude: 'claude-sonnet-5-6', groq: 'openai/gpt-oss-120b', openrouter: 'openrouter/free', deepseek: 'deepseek-flash', xai: 'grok-4.7', mistral: 'mistral-5-flash', meta: 'muse-ember-1.1', nvidia: 'nvidia/nemotron-3.5-lightning-30b-a3b', ollama: 'llama3.2' };

const VOZES = [
  ['Fenrir', 'empolgada'], ['Charon', 'grave e tranquila'], ['Puck', 'animada'], ['Kore', 'firme e clara'],
  ['Orus', 'firme e mais grave'], ['Aoede', 'leve'], ['Zephyr', 'clara e brilhante'], ['Leda', 'jovem'],
  ['Achird', 'amigável'], ['Sulafat', 'calorosa'], ['Algenib', 'rouca'], ['Enceladus', 'suave']
];

/** O Ollama conta o andamento em inglês. */
const ANDAMENTO = [[/manifest/i, 'Procurando o modelo'], [/verifying|sha256/i, 'Conferindo'], [/writing|removing/i, 'Quase pronto'], [/success/i, 'Pronto']];

/** Em que pé está a voz do Atom, para a tela de Voz e os Ajustes do Gestos. */
export function notaDaVozDoAtom({ estado, baixado, guardada }, botao = 'Baixar') {
  return {
    baixando: guardada ? 'Abrindo. Leva alguns segundos.' : `Baixando: ${emMB(baixado)} de ${emMB(TOTAL)} MB. Até lá, falo com a do navegador.`,
    abrindo: 'Abrindo. Leva alguns segundos.',
    indisponivel: 'Este aparelho ou navegador não consegue gerar a minha voz. Falo com a do navegador.',
    erro: 'Não consegui abrir a minha voz. Vou tentar de novo sozinho; até lá, falo com a do navegador.',
    falta: `A economia de dados está ligada, então não baixei esta voz. Se quiser, toque em ${botao}: são ${emMB(TOTAL)} MB, uma vez só.`
  }[estado] || 'Oficial, grátis e sem chave.';
}

export class AjustesController {
  constructor(app) {
    this.app = app;
    this.painel = el('settings-drawer');
    this.trilha = [];
    this.abertos = new Set(); // serviços com "Mostrar todos" tocado
    this.paginas = Object.fromEntries([...this.painel.querySelectorAll('.ajustes-pagina')].map((p) => [p.dataset.pagina, p]));

    el('ajustes-voltar').addEventListener('click', () => this.voltar());
    el('ajustes-fechar').addEventListener('click', () => this.fechar());
    this.painel.addEventListener('click', (e) => {
      const linha = e.target.closest('[data-ajustes]');
      if (linha) this.ir(linha.dataset.ajustes);
    });
    this.ligarInicio();
    this.ligarGasto();
    this.ligarModelo();
    this.ligarChaves();
    this.ligarVoz();
    this.ligarAparencia();
    this.ligarLocais();
    this.ligarPainel();
    this.ligarAvancado();
  }

  /* ---------- abrir, voltar e fechar ---------- */

  get aberto() { return this.painel.classList.contains('open'); }
  get pagina() { return this.trilha[this.trilha.length - 1]; }

  abrir(pagina = 'inicio') {
    this.app.fecharGavetas();
    this.painel.classList.add('open');
    this.trilha = [];
    this.ir(pagina);
    this.app.gavetasMudaram();
  }

  fechar() {
    if (!this.aberto) return;
    this.painel.classList.remove('open');
    this.trilha = [];
    this.app.refazer = false;
    this.app.gavetasMudaram();
  }

  ir(pagina) {
    this.trilha.push(pagina);
    this.mostrar();
  }

  /** Volta para de onde veio. Quem abriu direto em um assunto volta para a lista. */
  voltar() {
    this.trilha.pop();
    if (!this.trilha.length) this.trilha.push('inicio');
    this.mostrar();
  }

  mostrar() {
    const atual = this.pagina;
    const anterior = this.trilha[this.trilha.length - 2] || (atual === 'inicio' ? null : 'inicio');
    Object.entries(this.paginas).forEach(([nome, p]) => { p.hidden = nome !== atual; });
    el('ajustes-titulo').textContent = this.paginas[atual].dataset.titulo;
    el('ajustes-voltar').hidden = !anterior;
    if (anterior) el('ajustes-voltar').querySelector('span').textContent = this.paginas[anterior].dataset.titulo;
    this.paginas[atual].scrollTop = 0;
    this.paginas[atual].querySelectorAll('[role="status"]').forEach((s) => { if (!s.closest('.baixando')) s.textContent = ''; });
    el('pull-progress-box').hidden = !this.baixando; // o download segue mesmo com a página fechada
    if (atual === 'modelo') el('modelo-busca').value = '';
    this.pintar();
  }

  /** Redesenha a página aberta. O app chama sempre que modelo, chave ou voz muda. */
  pintar() {
    this.pintarInicio();
    ({ modelo: () => this.pintarModelo(), gasto: () => this.pintarGasto(), limite: () => this.pintarLimite(), digitar: () => this.pintarDigitar(), chaves: () => this.pintarChaves(),
      voz: () => this.pintarVoz(), 'voz-gemini': () => this.pintarVoz(), 'voz-aovivo': () => this.pintarVoz(), 'voz-gpt': () => this.pintarVoz(), locais: () => this.pintarLocais(), avancado: () => this.pintarAvancado() })[this.pagina]?.();
    this.app.modos?.gestos.pintarQuemFala();
  }

  /* ---------- lista principal ---------- */

  ligarInicio() {
    const { app } = this;
    el('sfx-toggle').addEventListener('change', (e) => app.ligarEfeitos(e.target.checked));
    el('conversa-toggle').addEventListener('change', (e) => app.ligarConversa(e.target.checked));
  }

  pintarInicio() {
    const { app } = this;
    const servicos = app.servicosComChave();
    const n = app.localModels.length;
    el('valor-chaves').textContent = app.preparando ? '' : servicos.length > 1 ? `${servicos.length} conectadas` : SERVICOS[servicos[0]]?.nome || 'Nenhuma';
    el('valor-gasto').textContent = `${valorDe(gasto.resumo().hoje)} hoje`;
    el('valor-voz').textContent = !app.audio.ttsEnabled ? 'Desligada' : { atom: 'Do Atom', natural: app.audio.geminiVoice, navegador: 'Do navegador' }[app.vozDaConversa()];
    el('valor-aparencia').textContent = THEMES.find((t) => t.id === document.documentElement.dataset.tema)?.name || '';
    el('valor-locais').textContent = app.preparando ? '' : !app.ollamaAberto ? 'Ollama fechado' : n ? `${n} ${n === 1 ? 'baixado' : 'baixados'}` : 'Nenhum';
    el('sfx-toggle').checked = app.audio.sfxEnabled;
    el('conversa-toggle').checked = !!app.conversa;
  }

  /* ---------- gasto ---------- */

  ligarGasto() {
    el('gastar-menos').addEventListener('change', (e) => guardar('gastar_menos', e.target.checked));
    el('limite-valores').innerHTML = [0, 0.25, 0.5, 1, 2].map((v) =>
      `<button type="button" role="radio" class="linha is-opcao" data-limite="${v}"><span>${v ? dinheiro(v) : 'Sem limite'}</span><i class="bolinha"></i></button>`).join('');
    el('limite-valores').addEventListener('click', (e) => {
      const opcao = e.target.closest('[data-limite]');
      if (!opcao) return;
      el('limite-outro').value = '';
      gasto.mudarLimite(Number(opcao.dataset.limite));
    });
    this.paginas.limite.addEventListener('submit', (e) => {
      e.preventDefault();
      const valor = lerValor(el('limite-outro').value);
      el('limite-situacao').textContent = valor ? `Pronto: eu paro em ${dinheiro(valor)} por dia.` : 'Escreva um valor em dólares, de 0,01 a 1000. Por exemplo: 0,75.';
      if (valor) gasto.mudarLimite(valor);
    });
  }

  pintarLimite() {
    el('limite-valores').querySelectorAll('[data-limite]').forEach((o) => o.setAttribute('aria-checked', String(Number(o.dataset.limite) === gasto.limite)));
    const outro = el('limite-outro');
    const deFora = gasto.limite && !el('limite-valores').querySelector('[aria-checked="true"]');
    if (document.activeElement !== outro && deFora) outro.value = gasto.limite.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
  }

  pintarGasto() {
    const { hoje, mes, linhas, linhasHoje, desde } = gasto.resumo();
    const { limite } = gasto;
    const emLinhas = (lista) => lista.map((l) => `<div class="linha"><span>${USOS[l.para] || escapar(l.para)}`
      + `<small>${escapar(nomeDoModelo(`api:${l.provider}:${l.modelo}`))}, ${l.vezes} ${l.vezes === 1 ? 'vez' : 'vezes'}</small></span><span class="linha-valor">${valorDe(l)}</span></div>`).join('');
    el('gasto-hoje').textContent = valorDe(hoje);
    el('gasto-barra').hidden = !limite;
    el('gasto-barra').firstElementChild.style.width = `${limite ? Math.min(100, (hoje.custo / limite) * 100) : 0}%`;
    el('gasto-do-limite').textContent = !limite ? 'Sem limite por dia' : hoje.custo >= limite ? `Chegou ao seu limite de ${dinheiro(limite)} por dia` : `de ${dinheiro(limite)}, o seu limite por dia`;
    el('valor-limite').textContent = limite ? dinheiro(limite) : 'Escolher';
    el('gastar-menos').checked = ler('gastar_menos');
    el('gasto-onde-hoje').hidden = !linhasHoje.length;
    el('gasto-linhas-hoje').innerHTML = emLinhas(linhasHoje);
    el('gasto-mes').textContent = valorDe(mes);
    el('gasto-linhas').innerHTML = emLinhas(linhas);
    el('gasto-onde').hidden = mes.vezes === hoje.vezes; // no primeiro dia seria a mesma lista duas vezes
    el('gasto-desde').textContent = desde ? `Conta só este navegador, desde ${desde.split('-').reverse().join('/')}.` : 'Conta só este navegador, a partir de agora.';
    this.pintarPreco();
  }

  async pintarPreco() {
    const id = this.app.currentModel;
    if (this.precoDe === id) return;
    const { servico: de, nome } = partesDoModelo(id);
    this.precoDe = id;
    el('gasto-preco').textContent = '';
    const preco = de ? await JarvisAPI.getPrice(de, nome) : null;
    if (this.precoDe !== id) return; // trocou de modelo enquanto procurava
    if (preco === undefined) { this.precoDe = null; return; } // sem resposta: pergunta de novo da próxima vez
    el('gasto-preco').textContent = id ? frasesDoPreco(preco, { local: !de }).join(' ') : '';
  }

  /* ---------- modelo ---------- */

  ligarModelo() {
    const { app } = this;
    el('modelo-busca').addEventListener('input', () => this.pintarModelo());
    el('modelo-atualizar').addEventListener('click', async () => {
      const situacao = el('modelo-atualizar').querySelector('.linha-valor');
      situacao.textContent = 'Atualizando';
      app.esquecerFalhas();
      const deu = await app.loadModels();
      situacao.textContent = deu ? 'Pronto' : 'Sem resposta';
      setTimeout(() => { situacao.textContent = ''; }, 2500);
    });
    this.paginas.digitar.addEventListener('submit', (e) => { e.preventDefault(); this.usarDigitado(); });
    el('digitar-servico').addEventListener('change', () => { el('digitar-nome').placeholder = EXEMPLOS[el('digitar-servico').value] || ''; });
  }

  pintarModelo() {
    const { app } = this;
    const busca = el('modelo-busca').value.trim();
    const lista = el('modelo-lista');
    lista.replaceChildren();
    app.servicosProntos().forEach((s) => this.grupoDeModelos(lista, SERVICOS[s].nome, app.modelosDe(s), { servicoId: s, busca }));
    if (app.localModels.length) this.grupoDeModelos(lista, 'No seu PC, sem internet', app.modelosDoPc(), { servicoId: 'ollama', busca });
    if (lista.querySelector('.linha-preco')) lista.insertAdjacentHTML('afterbegin', '<p class="nota">Preços em dólares, por milhão de tokens.</p>');
    if (!lista.children.length) {
      const frase = app.preparando ? 'Preparando' : busca ? 'Não achei nenhum modelo com esse nome.' : 'Conecte uma chave para ver os modelos dela.';
      lista.innerHTML = `<p class="nota">${frase}</p>`;
    }
  }

  grupoDeModelos(lista, titulo, modelos, { servicoId, busca }) {
    const { app } = this;
    const recomendado = app.recomendados[servicoId];
    const erro = app.problemas[servicoId];
    const achados = ordenarModelos(procurarModelo(modelos, busca), recomendado);
    if (busca && !achados.length) return;

    lista.insertAdjacentHTML('beforeend', `<h3 class="rotulo">${escapar(titulo)}</h3>`);
    if (erro) this.avisoNaLista(lista, { provider: servicoId, ...erro }, () => app.loadLiveModels(servicoId));
    if (!achados.length) {
      if (!erro) lista.insertAdjacentHTML('beforeend', `<p class="nota">${app.preparando ? 'Preparando' : 'Esta chave não liberou nenhum modelo de conversa.'}</p>`);
      return;
    }
    if (!['ollama', 'custom'].includes(servicoId) && achados.every((m) => !m.preco)) lista.insertAdjacentHTML('beforeend', `<p class="nota">${escapar(SERVICOS[servicoId].nome)}: preço não informado.</p>`);
    const todos = !!busca || this.abertos.has(servicoId);
    const visiveis = todos ? achados : achados.slice(0, PRINCIPAIS);
    const emUso = achados.find((m) => m.id === app.currentModel);
    if (emUso && !visiveis.includes(emUso)) visiveis.push(emUso);

    const grupo = document.createElement('div');
    grupo.className = 'grupo';
    grupo.setAttribute('role', 'radiogroup');
    grupo.setAttribute('aria-label', titulo);
    const nomes = visiveis.map((m) => m.titulo || nomeDoModelo(m.id));
    visiveis.forEach((m, i) => {
      const aviso = avisoDoModelo(m);
      // Dois modelos com o mesmo nome (uma versão com data, por exemplo): mostra o nome inteiro para distinguir
      const repetido = nomes.filter((n) => n === nomes[i]).length > 1;
      const frases = [m.id === recomendado && 'Recomendado', repetido ? m.model_id : m.detalhe || (aviso && m.fora ? '' : fraseDoModelo(m.id))].filter(Boolean);
      const linha = this.linhaDeEscolha(nomes[i], frases.join('. '), m.id === app.currentModel, () => this.escolher(m.id));
      const preco = precoCurto(m.preco);
      if (preco) linha.firstElementChild.insertAdjacentHTML('beforeend', `<small class="linha-preco">${escapar(preco)}</small>`);
      if (aviso) linha.firstElementChild.insertAdjacentHTML('beforeend', `<small class="is-erro">${escapar(aviso)}</small>`);
      linha.classList.toggle('is-fora', !!(m.fora || m.falhou));
      grupo.append(linha);
    });
    if (visiveis.length < achados.length) {
      const mais = document.createElement('button');
      mais.type = 'button';
      mais.className = 'linha is-acao';
      mais.innerHTML = `<span>Mostrar todos (${achados.length})</span>`;
      mais.addEventListener('click', () => { this.abertos.add(servicoId); this.pintarModelo(); });
      grupo.append(mais);
    }
    lista.append(grupo);
  }

  /** Veio direto da conversa só para trocar o modelo: escolheu, a tela fecha. */
  escolher(id) {
    const direto = this.trilha.length === 1 && this.pagina === 'modelo';
    this.app.escolherModelo(id);
    if (!this.app.resolveu() && direto) setTimeout(() => this.fechar(), 220);
  }

  linhaDeEscolha(nome, detalhe, marcado, aoTocar) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'linha is-opcao';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(marcado));
    b.innerHTML = `<span>${escapar(nome)}${detalhe ? `<small>${escapar(detalhe)}</small>` : ''}</span><i class="bolinha"></i>`;
    b.addEventListener('click', aoTocar);
    return b;
  }

  /** Problema de um serviço no lugar da lista dele, com o botão que resolve. */
  avisoNaLista(lista, erro, repetir) {
    const { texto, botoes } = this.app.avisoDe(erro);
    const caixa = document.createElement('div');
    caixa.className = 'aviso';
    caixa.innerHTML = `<p>${escapar(texto)}</p>`;
    const util = botoes.find(([, acao]) => acao === 'chaves' || acao === 'repetir');
    if (util) caixa.append(botao(util[0], () => (util[1] === 'chaves' ? this.ir('chaves') : repetir())));
    lista.append(caixa);
  }

  pintarDigitar() {
    const { app } = this;
    const servicos = [...app.servicosProntos(), ...(app.isWeb ? [] : ['ollama'])];
    const lista = el('digitar-servico');
    const antes = lista.value;
    lista.innerHTML = servicos.map((s) => `<option value="${s}">${s === 'ollama' ? 'Ollama, no seu PC' : SERVICOS[s].nome}</option>`).join('');
    if (servicos.includes(antes)) lista.value = antes;
    el('digitar-nome').placeholder = EXEMPLOS[lista.value] || '';
    this.paginas.digitar.querySelector('[type="submit"]').disabled = !servicos.length;
    if (!servicos.length) this.dizer('digitar', 'Conecte uma chave primeiro.');
  }

  usarDigitado() {
    const { app } = this;
    const de = el('digitar-servico').value;
    const nome = el('digitar-nome').value.trim().replace(/^api:[a-z]+:/, '').replace(/^models\//, '');
    if (!nome) { this.dizer('digitar', 'Escreva o nome do modelo.'); return; }
    const id = de === 'ollama' ? nome : `api:${de}:${nome}`;
    const conhecidos = de === 'ollama' ? app.modelosDoPc() : app.modelosDe(de);
    app.escolherModelo(id);
    el('digitar-nome').value = '';
    if (!conhecidos.length || conhecidos.some((m) => m.id === id)) { this.voltar(); return; }
    this.dizer('digitar', de === 'ollama'
      ? `Escolhi ${nome}, mas ele não está no seu PC. Baixe em Ajustes, Modelos no seu PC.`
      : `Escolhi ${nome}. Ele não está na lista da sua chave: se não responder, escolha outro.`);
  }

  dizer(pagina, texto) { this.paginas[pagina].querySelector('.nota[role="status"]').textContent = texto; }

  /* ---------- chaves ---------- */

  ligarChaves() {
    document.querySelectorAll('[data-campo-chave]').forEach((lugar) => montarCampoDeChave(this.app, lugar));
    this.testes = {}; // o que o teste de cada chave respondeu
  }

  pintarChaves() {
    const { app } = this;
    const lista = el('chaves-lista');
    const servicos = app.servicosComChave();
    lista.hidden = !servicos.length;
    lista.replaceChildren(...servicos.map((s) => this.linhaDeChave(s)));
    const doSite = app.isWeb && app.limitePorHora > 0 && servicos.some((s) => !chaveDe(s));
    el('chaves-do-site').hidden = !doSite;
    if (doSite) el('chaves-do-site').textContent = `Você está usando a chave deste site, com limite de ${app.limitePorHora} mensagens por hora. Coloque a sua para usar sem limite.`;
  }

  linhaDeChave(s) {
    const { app } = this;
    const minha = !!chaveDe(s);
    const problema = this.testes[s]?.erro || app.problemas[s];
    const estado = this.testes[s]?.texto || (problema ? app.avisoDe({ provider: s, ...problema }).texto : minha ? 'Conectada' : app.isWeb ? 'Chave deste site' : 'Chave do arquivo .env');
    const linha = document.createElement('div');
    linha.className = 'linha';
    linha.innerHTML = `<span>${SERVICOS[s].nome}<small class="${problema ? 'is-erro' : 'is-ok'}">${escapar(estado)}</small></span><span class="linha-botoes"></span>`;
    const testar = botao('Testar', () => this.testarChave(s));
    testar.disabled = !!this.testes[s]?.testando;
    linha.lastElementChild.append(testar);
    if (minha) linha.lastElementChild.append(botao('Remover', () => { delete this.testes[s]; app.removerChave(s); }));
    return linha;
  }

  async testarChave(s) {
    this.testes[s] = { texto: 'Testando', testando: true };
    this.pintarChaves();
    const res = await JarvisAPI.testApiModel({ provider: s, api_key: chaveDe(s) || '' });
    this.testes[s] = res.success ? { texto: 'Funcionando' } : { erro: res };
    if (this.pagina === 'chaves') this.pintarChaves();
  }

  /* ---------- voz ---------- */

  ligarVoz() {
    const { app } = this;
    const { audio } = app;
    this.painel.querySelectorAll('[data-vozes]').forEach((lista) => {
      const aoVivo = lista.dataset.vozes === 'aovivo';
      lista.append(...VOZES.map(([nome, jeito]) => {
        const cartao = document.createElement('div');
        cartao.className = 'voz';
        cartao.dataset.voz = nome;
        cartao.innerHTML = `<button type="button" class="voz-escolher" aria-pressed="false">${nome}<small>${jeito}</small></button><button type="button" class="voz-ouvir" title="Ouvir ${nome}" aria-label="Ouvir ${nome}">${ic('tocar')}</button>`;
        cartao.querySelector('.voz-escolher').addEventListener('click', () => (aoVivo ? this.escolherVozDoAoVivo(nome) : this.escolherVozDoGemini(nome)));
        cartao.querySelector('.voz-ouvir').addEventListener('click', () => this.ouvirVoz('natural', nome, cartao));
        return cartao;
      }));
    });
    el('vozes-gpt').append(...VOZES_DO_GPT.map((nome) => {
      const cartao = document.createElement('div');
      cartao.className = 'voz';
      cartao.dataset.voz = nome;
      cartao.innerHTML = `<button type="button" class="voz-escolher" aria-pressed="false">${maiuscula(nome)}</button>`;
      cartao.firstElementChild.addEventListener('click', () => this.escolherVozDoGpt(nome));
      return cartao;
    }));
    this.painel.querySelectorAll('[data-engine]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.engine === 'natural' && !app.hasKeyFor('google')) { this.ir('chaves'); return; }
      this.usarMotor(b.dataset.engine);
      this.pintar();
    }));
    el('voice-select').addEventListener('change', (e) => {
      const voz = audio.voices[Number(e.target.value)];
      if (!voz) return;
      audio.selectedVoice = voz;
      lembrar('atom_voz_navegador', voz.name);
      this.usarMotor('navegador');
      this.pintar();
    });
    el('voz-atom-botao').addEventListener('click', () => {
      if (audio.vozAtom.pronta) { this.ouvirVoz('atom'); return; }
      this.usarMotor('atom');
      this.pintar();
    });
    el('test-voice-btn').addEventListener('click', () => this.ouvirVoz('navegador'));
    this.ligarRegua('voice-rate', () => audio.voiceRate, (v) => { audio.voiceRate = v; guardar('voz_velocidade', v); }, (v) => `${comVirgula(v)}x`);
    this.ligarRegua('voice-pitch', () => audio.voicePitch, (v) => { audio.voicePitch = v; guardar('voz_tom', v); }, comVirgula);
    el('test-mic-hardware-btn').addEventListener('click', () => this.testarMicrofone());
  }

  /** Quem fala nas conversas: "atom", "natural" (Gemini) ou "navegador". */
  usarMotor(motor) {
    const { audio } = this.app;
    audio.voiceEngine = motor;
    audio.falhaDoGemini = null;
    lembrar('atom_voz_motor', motor);
    this.erroDaVoz = null;
    if (motor === 'atom') audio.vozAtom.garantir({ insistir: true });
  }

  /** Escolher uma voz na lista já passa a usar o tipo dela: ninguém troca de voz para continuar ouvindo a outra. */
  escolherVozDoGemini(nome) {
    const { audio } = this.app;
    // O Ao vivo tem escolha própria: mexer na voz das conversas não muda a dele
    if (!lembrado('atom_voz_aovivo')) lembrar('atom_voz_aovivo', audio.liveVoice);
    audio.geminiVoice = nome;
    lembrar('atom_voz_gemini', nome);
    this.usarMotor('natural');
    this.pintar();
  }

  escolherVozDoAoVivo(nome) {
    const { app } = this;
    if (nome === app.audio.liveVoice) return;
    app.audio.liveVoice = nome;
    lembrar('atom_voz_aovivo', nome);
    this.pintar();
    if (app.live.provider === 'google' && !app.live.vozFixa) app.religarAoVivo();
  }

  escolherVozDoGpt(nome) {
    const { app } = this;
    if (nome === ler('voz_gpt')) return;
    guardar('voz_gpt', nome);
    this.pintar();
    if (app.live.provider === 'openai') app.religarAoVivo();
  }

  ligarRegua(id, valor, mudar, escrever) {
    const regua = el(id);
    const pintar = () => {
      regua.style.setProperty('--p', `${((regua.value - regua.min) / (regua.max - regua.min)) * 100}%`);
      el(`${id.replace('-slider', '')}-val`).textContent = escrever(Number(regua.value));
    };
    regua.value = valor();
    pintar();
    regua.addEventListener('input', () => { mudar(Number(regua.value)); pintar(); });
  }

  async ouvirVoz(motor, nome, cartao = null) {
    this.erroDaVoz = null;
    cartao?.classList.add('is-buscando');
    try { await this.app.audio.previewVoice(motor, nome); } catch (e) { this.erroDaVoz = { provider: 'google', code: e.code || 'desconhecido', ...e }; }
    cartao?.classList.remove('is-buscando');
    this.pintarVoz();
  }

  pintarVoz() {
    const { app } = this;
    const { audio } = app;
    const escolhida = app.vozDaConversa();
    this.marcar('[data-engine]', (b) => b.dataset.engine === escolhida);
    this.pintarVozDoAtom(audio.vozAtom, escolhida === 'atom');
    el('voz-gemini-nota').textContent = app.preparando || app.hasKeyFor('google')
      ? 'Natural. Usa sua chave do Google e fala com qualquer modelo.' : 'Precisa de uma chave do Google.';
    el('voz-gemini-nome').textContent = audio.geminiVoice;
    el('voz-navegador-nome').textContent = nomeCurtoDaVoz(audio.selectedVoice?.name);
    el('voz-aovivo-nome').textContent = audio.liveVoice;
    el('voz-gpt-nome').textContent = maiuscula(ler('voz_gpt'));
    el('voz-gpt-linha').hidden = !LIGACOES.some((l) => l.provider === 'openai' && app.podeLigar(l));
    [...this.painel.querySelectorAll('[data-vozes]'), el('vozes-gpt')].forEach((lista) => {
      const atual = lista.id === 'vozes-gpt' ? ler('voz_gpt') : lista.dataset.vozes === 'aovivo' ? audio.liveVoice : audio.geminiVoice;
      lista.querySelectorAll('.voz').forEach((c) => {
        const ativa = c.dataset.voz === atual;
        c.classList.toggle('is-ativa', ativa);
        c.firstElementChild.setAttribute('aria-pressed', String(ativa));
      });
    });
    if (!el('mic-teste').textContent) this.dizerDoMicrofone('Confere se o Atom consegue ouvir você.');
    this.pintarAvisoDaVoz(escolhida === 'natural');
  }

  pintarVozDoAtom(voz, escolhida) {
    const { estado } = voz;
    el('voz-atom-nota').textContent = notaDaVozDoAtom(voz);
    const b = el('voz-atom-botao');
    b.hidden = !['falta', 'erro', 'indisponivel', 'pronta'].includes(estado) || (!['falta', 'pronta'].includes(estado) && !escolhida);
    b.textContent = { falta: 'Baixar', erro: 'Tentar de novo', indisponivel: 'Tentar de novo' }[estado] || 'Ouvir';
  }

  /** A voz do Gemini falhou, no teste daqui ou no meio de uma conversa: diz o porquê. */
  pintarAvisoDaVoz(natural) {
    const erro = this.erroDaVoz || (natural && this.app.audio.falhaDoGemini);
    this.painel.querySelectorAll('[data-aviso-voz]').forEach((caixa) => {
      caixa.replaceChildren();
      caixa.hidden = !erro;
      if (!erro) return;
      const { texto, botoes } = avisoDaVoz(erro, { testando: erro === this.erroDaVoz });
      caixa.innerHTML = `<p>${escapar(texto)}</p>`;
      if (botoes.some(([, acao]) => acao === 'chaves')) caixa.append(botao('Trocar a chave', () => this.ir('chaves')));
    });
  }

  dizerDoMicrofone(texto, classe = '') {
    el('mic-teste').className = classe;
    el('mic-teste').textContent = texto;
  }

  testarMicrofone() {
    const { audio } = this.app;
    const b = el('test-mic-hardware-btn');
    if (audio.isListening) audio.stopListening();
    b.disabled = true;
    this.dizerDoMicrofone('Fale alguma coisa agora');
    audio.testMicrophoneHardware((nivel) => { if (nivel > 25) this.dizerDoMicrofone('Estou ouvindo você'); }, (maior, erro) => {
      b.disabled = false;
      const ouviu = !erro && maior > 25;
      this.dizerDoMicrofone(ouviu ? 'Está funcionando' : erro ? avisoDoMicrofone(erro, { celular: celular() }).texto : 'Não ouvi nada. Veja se o microfone está no mudo ou se é o certo.', ouviu ? 'is-ok' : 'is-erro');
      if (ouviu) audio.playCompletionChime();
    });
  }

  marcar(quais, ativo) {
    this.painel.querySelectorAll(quais).forEach((b) => b.setAttribute('aria-checked', String(ativo(b))));
  }

  /* ---------- aparência ---------- */

  ligarAparencia() {
    const html = document.documentElement;
    const modoDe = (t) => (t.dark ? 'escuro' : 'claro');
    const corDe = (modo) => (THEMES.find((t) => t.id === lembrado(`atom_pal_${modo}`) && modoDe(t) === modo) || THEMES.find((t) => modoDe(t) === modo)).id;
    const aplicar = (modo) => {
      const tema = THEMES.find((t) => t.id === corDe(modo));
      html.dataset.modo = modo;
      html.dataset.tema = tema.id;
      lembrar('atom_modo', modo);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tema.bg);
      document.querySelectorAll('button[data-modo]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.modo === modo)));
      // As cores aparecem aqui e no botão Tema do topo
      document.querySelectorAll('.temas').forEach((lista) => lista.replaceChildren(...THEMES.filter((t) => modoDe(t) === modo).map((t) => {
        const linha = this.linhaDeEscolha(t.name, '', t.id === tema.id, () => { lembrar(`atom_pal_${modo}`, t.id); aplicar(modo); });
        linha.insertAdjacentHTML('afterbegin', `<b class="tema-amostra" aria-hidden="true"><i style="background:${t.bg}"></i><i style="background:${t.line}"></i><i style="background:${t.red}"></i></b>`);
        return linha;
      })));
      this.pintarInicio();
    };
    document.querySelectorAll('button[data-modo]').forEach((b) => b.addEventListener('click', () => aplicar(b.dataset.modo)));
    aplicar(html.dataset.modo === 'claro' ? 'claro' : 'escuro');
  }

  /* ---------- modelos no PC (só na Python) ---------- */

  ligarLocais() {
    el('baixar-modelo').addEventListener('submit', (e) => { e.preventDefault(); this.baixarModelo(); });
  }

  pintarLocais() {
    const { app } = this;
    const lista = el('locais-lista');
    lista.replaceChildren();
    if (app.localModels.length) {
      const grupo = document.createElement('div');
      grupo.className = 'grupo';
      grupo.setAttribute('role', 'radiogroup');
      grupo.setAttribute('aria-label', 'Modelos no seu PC');
      grupo.append(...app.modelosDoPc().map((m) => this.linhaDeEscolha(m.titulo, m.detalhe, m.id === app.currentModel, () => app.escolherModelo(m.id))));
      lista.append(grupo);
    } else if (app.ollamaAberto) lista.innerHTML = '<p class="nota">Nenhum modelo baixado ainda.</p>';
    else this.avisoNaLista(lista, { code: 'ollama_fechado' }, () => app.loadModels());
  }

  async baixarModelo() {
    const { app } = this;
    const campo = el('pull-model-input');
    const nome = campo.value.trim();
    if (!nome) { campo.focus(); return; }
    const dizer = (texto, por) => {
      el('pull-status-text').textContent = texto;
      el('pull-percent-text').textContent = por === undefined ? '' : `${por}%`;
      if (por !== undefined) el('pull-bar-fill').style.width = `${por}%`;
    };
    this.baixando = true;
    el('pull-progress-box').hidden = false;
    el('pull-model-btn').disabled = true;
    dizer(`Procurando ${nome}`, 0);
    let erro = null;
    await JarvisAPI.pullModel(nome, (p) => {
      if (p.status === 'error') { erro = p; return; }
      const [, frase] = ANDAMENTO.find(([jeito]) => jeito.test(p.status || '')) || [null, `Baixando ${nome}`];
      dizer(frase, p.percent);
    });
    this.baixando = false;
    el('pull-model-btn').disabled = false;
    if (erro) {
      dizer(erro.code === 'desconhecido' || erro.code === 'modelo_indisponivel' ? 'Não achei esse modelo. Confira o nome no site do Ollama.' : erro.code === 'interrompida' ? 'O download parou no meio. Toque em Baixar para continuar.' : app.avisoDe(erro).texto);
      return;
    }
    dizer(`${nome} está pronto para usar`, 100);
    campo.value = '';
    app.audio.playCompletionChime();
    await app.loadModels();
  }

  /* ---------- painel ---------- */

  ligarPainel() {
    el('painel-btn').addEventListener('click', () => {
      lembrar('atom_side_panel', lembrado('atom_side_panel') === '1' ? '0' : '1');
      this.posicionarPainel();
    });
    aoMudarDeTela(() => this.posicionarPainel());
    this.posicionarPainel();
  }

  /** O painel é um só: no PC abre embaixo dos modos, no celular mora aqui. */
  posicionarPainel() {
    const fixo = lembrado('atom_side_panel') === '1' && !celular();
    el('painel-btn').setAttribute('aria-expanded', String(fixo));
    el('painel-btn').lastElementChild.textContent = fixo ? 'Esconder painel' : 'Mostrar painel';
    const casa = fixo ? document.querySelector('.hud-telemetry-panel') : el('painel-casa');
    document.body.classList.toggle('side-panel-open', fixo);
    if (el('painel-pc').parentElement !== casa) casa.append(el('painel-pc'));
  }

  /* ---------- avançado ---------- */

  ligarAvancado() {
    this.ligarRegua('temp-slider', () => ler('criatividade'), (v) => guardar('criatividade', v), comVirgula);
    el('cadastrar-modelo').addEventListener('submit', (e) => { e.preventDefault(); this.cadastrar(); });
    el('new-model-provider').addEventListener('change', () => this.exemploDoCadastro());
  }

  pintarAvancado() {
    const { app } = this;
    const lista = el('new-model-provider');
    if (!lista.options.length) { lista.innerHTML = opcoesDeServico(app.isWeb, 'google'); this.exemploDoCadastro(); }
    const meus = app.meusModelos();
    const caixa = el('cadastrados-lista');
    caixa.innerHTML = meus.length ? '<div class="grupo"></div>' : '<p class="nota">Nenhum ainda.</p>';
    meus.forEach((m) => {
      const linha = document.createElement('div');
      linha.className = 'linha';
      linha.innerHTML = `<span>${escapar(m.name)}<small>${escapar(`${SERVICOS[m.provider]?.nome || m.provider}: ${m.model_id}`)}</small></span><span class="linha-botoes"></span>`;
      const botoes = linha.lastElementChild;
      botoes.append(botao('Apagar', () => perguntarNaLinha(botoes, 'Apagar este modelo da lista?', async () => {
        const res = await app.apagarModelo(m.id);
        if (!res.success) this.dizer('avancado', app.avisoDe(res).texto);
      }, () => this.pintarAvancado())));
      caixa.firstElementChild.append(linha);
    });
  }

  exemploDoCadastro() {
    const exemplo = EXEMPLOS[el('new-model-provider').value];
    el('new-model-id').placeholder = `Nome na API${exemplo ? `, como ${exemplo}` : ''}`;
  }

  async cadastrar() {
    const { app } = this;
    const campos = { provider: el('new-model-provider'), model_id: el('new-model-id'), name: el('new-model-name'), base_url: el('new-model-base-url') };
    const dados = Object.fromEntries(Object.entries(campos).map(([k, c]) => [k, c.value.trim()]));
    if (!dados.model_id) { this.dizer('avancado', 'Escreva o nome do modelo na API.'); campos.model_id.focus(); return; }
    const res = await app.cadastrarModelo({ ...dados, name: dados.name || nomeDoModelo(`api:${dados.provider}:${dados.model_id}`) });
    if (!res.success) { this.dizer('avancado', app.avisoDe(res).texto); return; }
    [campos.model_id, campos.name, campos.base_url].forEach((c) => { c.value = ''; });
    this.dizer('avancado', app.hasKeyFor(dados.provider)
      ? 'Cadastrado. Ele já aparece na lista de modelos.'
      : `Cadastrado. Para usar, conecte a chave ${servico(dados.provider, 'd')}.`);
  }
}
