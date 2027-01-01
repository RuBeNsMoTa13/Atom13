/**
 * A VOZ DO ATOM: gerada dentro do aparelho, sem chave e sem internet depois de baixada.
 * O trabalho pesado fica em voz/trabalho.js; aqui se baixa, se guarda e se toca.
 */

/** Arquivos da voz e o tamanho certo de cada um: um download cortado não passa por inteiro. */
export const ARQUIVOS = {
  fala: ['fala.onnx', 28945120], som: ['som.onnx', 28724086], ort: ['ort.wasm', 28747738], sons: ['sons.wasm', 1261807]
};
export const TOTAL = Object.values(ARQUIVOS).reduce((t, [, n]) => t + n, 0);
export const emMB = (bytes) => Math.round(bytes / 1e6);

/** Trocou o conteúdo de um arquivo sem trocar o nome: mude o número, e cada aparelho baixa tudo de novo. */
const GUARDADO = 'atom-voz-1';
const TAXA = 22050;
const RITMO_NORMAL = 1.05; // a velocidade em que ela foi treinada e aprovada

const lembrado = (chave) => { try { return localStorage.getItem(chave); } catch (e) { return null; } };
const lembrar = (chave, valor) => { try { localStorage.setItem(chave, valor); } catch (e) {} };

const temLetra = (t) => /[\p{L}\p{N}]/u.test(t);

/** Uma frase de cada vez, para a primeira sair logo. O ponto de "3.5" e o de "1. Primeiro" não separam. */
export function emFrasesCurtas(texto, max = 160) {
  return (texto.match(/.+?(?:(?<!(?:^|\s)\d{1,3})[.!?…]+(?=\s|$)|$)/gs) || [])
    .flatMap((f) => (f.length > max ? f.match(new RegExp(`.{1,${max - 1}}(?:[,;:]\\s|\\s|$)|.{1,${max}}`, 'gs')) : [f]))
    .map((f) => f.replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '').trim()).filter(temLetra);
}

/** Do texto que ainda está chegando, só o que já fechou frase. Bloco de código aberto espera. */
export function atePontoFinal(texto) {
  const fins = [...texto.matchAll(/(?<!(?:^|\s)\d{1,3})[.!?…]["”)*_]*\s|\n/g)];
  const ultimo = fins[fins.length - 1];
  const pronto = ultimo ? texto.slice(0, ultimo.index + ultimo[0].length) : '';
  const partes = pronto.split('```');
  return partes.length % 2 ? pronto : partes.slice(0, -1).join('```');
}

/** Quanto esperar antes de cada nova tentativa. Depois da última, segue de minuto em minuto. */
const ESPERAS = [1500, 5000, 15000, 30000, 60000];
const REDE_PARADA = 20000; // sem chegar nada por este tempo, o download recomeça de onde parou
const ABRIR_NO_MAXIMO = 60000;
const FALA_ESPERA = 10000; // quanto uma fala espera a voz abrir antes de sair pela do navegador

export class VozDoAtom {
  constructor() {
    // vendo | baixando | abrindo | pronta | indisponivel (aparelho sem placa liberada ou lento) | erro (tenta de novo sozinha)
    // falta = dá para baixar, mas a economia de dados do aparelho está ligada
    this.estado = 'vendo';
    this.baixado = 0;
    this.aoMudar = null;
    this.operario = null;
    this.fala = null;
    this.numero = 0;
    this.guardada = lembrado('atom_voz_boa') === GUARDADO; // já baixada neste aparelho: falta só abrir
    this.partes = {};     // o que já chegou de um arquivo que parou no meio
    this.pendentes = [];  // o que pediram para falar antes de ela começar a abrir
    this.falhas = 0;
    this.semPlaca = 0;
    this.lentas = 0;
    this.andando = null;  // a tentativa em curso: nunca há duas ao mesmo tempo
  }

  /** Dá para pedir uma fala? Enquanto ela abre, a fala espera alguns segundos e sai já com a voz certa. */
  get atende() { return this.pronta || this.estado === 'abrindo' || (this.guardada && !!this.andando); }

  get pronta() { return this.estado === 'pronta'; }

  mudar(estado) {
    this.estado = estado;
    this.aoMudar?.(estado);
  }

  /**
   * Deixa a voz pronta, venha de onde vier: abre a guardada, baixa o que falta ou tenta de novo o que falhou.
   * Pode ser chamada quantas vezes for. `insistir` = a pessoa pediu: tenta já, mesmo depois de ter desistido.
   */
  garantir({ insistir = false } = {}) {
    if (this.andando || this.pronta || this.estado === 'abrindo') return;
    if (this.estado === 'indisponivel' && !insistir) return;
    if (this.estado === 'falta' && !insistir && navigator.connection?.saveData) return; // só baixa se a pessoa pedir
    if (this.estado === 'erro' && this.espera && !insistir && !this.guardada) return; // já tem hora marcada
    clearTimeout(this.espera);
    this.espera = null;
    if (insistir) this.semPlaca = this.lentas = 0;
    this.andando = this.tentar(insistir).finally(() => { this.andando = null; });
  }

  async tentar(insistir) {
    if (this.estado !== 'vendo') this.mudar('vendo');
    let placa = null;
    try { placa = await navigator.gpu?.requestAdapter(); } catch (e) {}
    if (!placa || (placa.info?.isFallbackAdapter ?? placa.isFallbackAdapter)) {
      // O navegador às vezes nega a placa por um instante: só desiste depois de três vezes
      this.semPlaca += 1;
      if (navigator.gpu && !placa && this.semPlaca < 3) this.quebrou('a placa não respondeu');
      else { this.mudar('indisponivel'); this.calar('sem placa'); }
      return;
    }
    this.guardada = await this.conferir();
    if (!this.guardada) this.calar('ainda baixando'); // baixar demora: quem esperava fala já com a do navegador
    if (!this.guardada && !insistir && navigator.connection?.saveData) { this.mudar('falta'); this.calar('falta baixar'); return; }
    await this.preparar();
  }

  /** Já está inteira neste aparelho? Aproveita e joga fora as versões antigas. */
  async conferir() {
    try {
      for (const nome of await caches.keys()) if (nome.startsWith('atom-voz-') && nome !== GUARDADO) await caches.delete(nome);
      const guardado = await caches.open(GUARDADO);
      const atuais = Object.values(ARQUIVOS).map(([arquivo]) => `/voz/${arquivo}`);
      for (const pedido of await guardado.keys()) if (!atuais.includes(new URL(pedido.url).pathname)) await guardado.delete(pedido);
      return (await Promise.all(atuais.map((caminho) => guardado.match(caminho)))).every(Boolean);
    } catch (e) { return false; } // sem lugar para guardar (Python aberta pelo IP da rede): baixa a cada visita
  }

  /** Baixa o que faltar, guarda no aparelho e abre. */
  async preparar() {
    this.baixado = 0;
    this.mudar('baixando');
    try {
      const arquivos = {};
      for (const [nome, [arquivo, tamanho]] of Object.entries(ARQUIVOS)) arquivos[nome] = await this.pegar(arquivo, tamanho);
      const operario = this.ligar();
      this.mudar('abrindo');
      this.relogio = setTimeout(() => this.quebrou('demorou demais para abrir'), ABRIR_NO_MAXIMO);
      operario.postMessage({ tipo: 'prepara', arquivos, conhecida: lembrado('atom_voz_boa') === GUARDADO }, Object.values(arquivos));
      this.pendentes.splice(0).forEach((m) => operario.postMessage(m));
    } catch (e) { this.quebrou(e.message); }
  }

  async pegar(arquivo, tamanho) {
    const url = `/voz/${arquivo}`;
    const guardado = await globalThis.caches?.open(GUARDADO).catch(() => null);
    const antes = this.baixado;
    const salvo = await guardado?.match(url);
    if (salvo) {
      const dados = await salvo.arrayBuffer();
      if (dados.byteLength === tamanho) { this.baixado = antes + tamanho; return dados; }
      await guardado.delete(url);
      this.guardada = false;
    }
    const parte = this.partes[arquivo] ||= { dados: new Uint8Array(tamanho), n: 0 };
    const rede = new AbortController();
    let vigia;
    const chegouAlgo = () => { clearTimeout(vigia); vigia = setTimeout(() => rede.abort(new Error(`${arquivo}: a rede parou`)), REDE_PARADA); };
    chegouAlgo();
    try {
      const resto = parte.n ? { headers: { Range: `bytes=${parte.n}-`, ...(parte.marca ? { 'If-Range': parte.marca } : {}) } } : {};
      const r = await fetch(url, { signal: rede.signal, ...resto, ...(this.errado ? { cache: 'reload' } : {}) });
      if (r.status === 416) this.naoServe(arquivo);
      if (!r.ok) throw new Error(`${arquivo}: ${r.status}`);
      if (r.status !== 206) parte.n = 0; // o servidor mandou desde o começo
      parte.marca = r.headers?.get('ETag');
      const leitor = r.body.getReader();
      let avisado = parte.n;
      this.baixado = antes + parte.n;
      for (;;) {
        const { done, value } = await leitor.read();
        if (done) break;
        chegouAlgo();
        if (parte.n + value.length > tamanho) { leitor.cancel().catch(() => {}); this.naoServe(arquivo); }
        parte.dados.set(value, parte.n);
        parte.n += value.length;
        this.baixado = antes + parte.n;
        if (!this.errado) this.falhas = 0; // a rede está andando
        if (parte.n - avisado > 1e6) { avisado = parte.n; this.aoMudar?.(this.estado); }
      }
    } finally { clearTimeout(vigia); }
    if (parte.n !== tamanho) throw new Error(`${arquivo}: chegou pela metade`);
    delete this.partes[arquivo];
    this.errado = false;
    await guardado?.put(url, new Response(parte.dados)).catch(() => {}); // sem espaço: usa agora e baixa de novo na próxima
    return parte.dados.buffer;
  }

  /** O arquivo não tem o tamanho esperado: joga fora, e as próximas tentativas vão ficando mais espaçadas. */
  naoServe(arquivo) {
    delete this.partes[arquivo];
    this.errado = true;
    throw new Error(`${arquivo}: tamanho errado`);
  }

  ligar() {
    const operario = this.operario = new Worker('/voz/trabalho.js', { type: 'module' });
    operario.onmessage = ({ data }) => {
      if (operario !== this.operario) return;
      if (data.tipo === 'pronta') {
        clearTimeout(this.relogio);
        this.falhas = 0;
        this.guardada = true;
        lembrar('atom_voz_boa', GUARDADO);
        this.mudar('pronta');
      } else if (data.tipo === 'lenta') {
        // Pode ser só a placa ocupada agora, com a câmera por exemplo: tenta outra vez antes de desistir
        this.lentas += 1;
        this.falhas = Math.max(this.falhas, 2);
        this.quebrou('placa lenta', this.lentas < 2 ? 'erro' : 'indisponivel');
      } else if (data.tipo === 'erro') this.quebrou(data.texto);
      // Parou de gerar no meio do uso (o aparelho tomou a placa de volta): abre de novo em vez de falhar para sempre
      else if (data.tipo === 'falhou') this.reabrir(data.texto);
      else if (data.pedido === this.fala?.pedido) this.fala.chegou(data);
    };
    operario.onerror = (e) => { if (operario === this.operario) this.quebrou(e.message); };
    return operario;
  }

  /** Caiu depois de pronta. A fala que ainda não começou a sair é refeita, em vez de ir para a voz do navegador. */
  reabrir(motivo) {
    const refazer = this.fala?.refazer();
    if (!refazer) { this.quebrou(motivo); return; }
    console.warn('Voz do Atom:', motivo);
    this.operario.terminate();
    this.operario = null;
    this.pendentes = refazer;
    this.mudar('vendo');
    this.garantir({ insistir: true });
  }

  /** Solta tudo e, se ainda vale a pena, marca a próxima tentativa. */
  quebrou(motivo, estado = 'erro') {
    console.warn('Voz do Atom:', motivo);
    clearTimeout(this.relogio);
    this.operario?.terminate();
    this.operario = null;
    this.mudar(estado);
    if (estado === 'erro') {
      clearTimeout(this.espera);
      this.espera = setTimeout(() => { this.espera = null; this.garantir(); }, ESPERAS[Math.min(this.falhas, ESPERAS.length - 1)]);
      this.falhas += 1;
    }
    this.calar(motivo);
  }

  /** Quem esperava para falar segue com outra voz. */
  calar(motivo) {
    this.pendentes = [];
    this.fala?.falhou(motivo);
  }

  mandar(mensagem) {
    if (this.operario) this.operario.postMessage(mensagem);
    else this.pendentes.push(mensagem);
  }

  /**
   * Começa uma fala. As frases entram com `dizer`, na ordem, e `fim` avisa que acabou o texto.
   * `saida` = para onde vai o som. Avisos: aoComecar(), aoAcabar(), aoFalhar(jaTocou).
   */
  comecar(ctx, saida, { ritmo = RITMO_NORMAL, aoComecar, aoAcabar, aoFalhar }) {
    this.fala?.parar();
    const pedido = ++this.numero;
    this.mandar({ tipo: 'pedido', pedido });
    const tocando = new Set();
    let quando = 0, faltam = 0, fechou = false, viva = true, tocou = false;
    let espera = null, refeita = false;
    const pedidas = [{ tipo: 'pedido', pedido }];
    const esperar = () => { espera = setTimeout(() => { if (!this.pronta) fala.falhou('ainda abrindo'); }, FALA_ESPERA); };
    const acabar = () => {
      if (!viva || !fechou || faltam || tocando.size) return;
      viva = false;
      this.fala = null;
      aoAcabar();
    };
    const fala = this.fala = {
      pedido,
      dizer: (texto) => emFrasesCurtas(texto).forEach((f) => {
        faltam += 1;
        const m = { tipo: 'dizer', pedido, texto: f, ritmo: ritmo / RITMO_NORMAL };
        pedidas.push(m);
        this.mandar(m);
      }),
      fim: () => { fechou = true; acabar(); },
      parar: () => {
        if (!viva) return;
        viva = false;
        clearTimeout(espera);
        if (this.fala === fala) this.fala = null;
        this.mandar({ tipo: 'pedido', pedido: ++this.numero });
        tocando.forEach((f) => { f.onended = null; try { f.stop(); } catch (e) {} });
      },
      refazer: () => {
        if (!viva || tocou || refeita) return null;
        refeita = true;
        esperar();
        return [...pedidas];
      },
      falhou: (motivo) => {
        if (!viva) return;
        console.warn('Voz do Atom:', motivo);
        fala.parar();
        aoFalhar(tocou);
      },
      chegou: ({ som, ultimo }) => {
        if (!viva) return;
        const buffer = ctx.createBuffer(1, som.length, TAXA);
        buffer.copyToChannel(som, 0);
        const fonte = ctx.createBufferSource();
        fonte.buffer = buffer;
        fonte.connect(saida);
        // Uma folga no começo e um respiro entre as frases, para nada sair comido
        const inicio = Math.max(ctx.currentTime + (tocou ? 0.02 : 0.15), quando);
        fonte.start(inicio);
        quando = inicio + buffer.duration + (ultimo ? 0.18 : 0);
        tocando.add(fonte);
        fonte.onended = () => { tocando.delete(fonte); acabar(); };
        if (ultimo) faltam -= 1;
        if (!tocou) { tocou = true; aoComecar(); }
      }
    };
    if (!this.pronta) esperar();
    return fala;
  }
}
