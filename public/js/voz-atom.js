/**
 * A VOZ DO ATOM: gerada dentro do aparelho, sem chave e sem internet depois de baixada.
 * O trabalho pesado fica em voz/trabalho.js; aqui se baixa, se guarda e se toca.
 */

/** Arquivos da voz e o tamanho certo de cada um: um download cortado não passa por inteiro. */
export const ARQUIVOS = {
  fala: ['fala.onnx', 28945120], som: ['som.onnx', 28724086], ort: ['ort.wasm', 28747738], sons: ['sons.wasm', 1261807],
  fonemas: ['fonemas.wasm', 635212], dados: ['fonemas.bin', 1018643] // só a versão anterior usa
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

export class VozDoAtom {
  constructor() {
    // vendo | falta (dá para baixar) | baixando | abrindo | pronta | indisponivel (aparelho sem placa liberada ou lento) | erro
    this.estado = 'vendo';
    this.baixado = 0;
    this.aoMudar = null;
    this.operario = null;
    this.fala = null;
    this.numero = 0;
    this.guardada = false; // já baixada neste aparelho: falta só abrir
    this.versao = lembrado('atom_voz_versao') === 'anterior' ? 'anterior' : 'nova';
  }

  usarVersao(versao) {
    this.versao = versao;
    lembrar('atom_voz_versao', versao);
  }

  /** Dá para pedir uma fala? Enquanto ela abre, a fala espera alguns segundos e sai já com a voz certa. */
  get atende() { return !!this.operario && (this.pronta || this.estado === 'abrindo' || (this.estado === 'baixando' && this.guardada)); }

  get pronta() { return this.estado === 'pronta'; }

  mudar(estado) {
    this.estado = estado;
    this.aoMudar?.(estado);
  }

  /** Vê se o aparelho consegue e se a voz já está guardada. Guardada, já abre. */
  async procurar() {
    if (this.estado !== 'vendo') return;
    let placa = null;
    try { placa = await navigator.gpu?.requestAdapter(); } catch (e) {}
    if (!placa || (placa.info?.isFallbackAdapter ?? placa.isFallbackAdapter)) { this.mudar('indisponivel'); return; }
    try {
      for (const nome of await caches.keys()) if (nome.startsWith('atom-voz-') && nome !== GUARDADO) await caches.delete(nome);
      const guardado = await caches.open(GUARDADO);
      const atuais = Object.values(ARQUIVOS).map(([arquivo]) => `/voz/${arquivo}`);
      for (const pedido of await guardado.keys()) if (!atuais.includes(new URL(pedido.url).pathname)) await guardado.delete(pedido);
      const achados = await Promise.all(atuais.map((caminho) => guardado.match(caminho)));
      this.guardada = achados.every(Boolean);
      if (this.guardada) { await this.preparar(); return; }
    } catch (e) {} // sem lugar para guardar (Python aberta pelo IP da rede): baixa a cada visita
    if (this.estado === 'vendo') this.mudar('falta');
  }

  /** Baixa o que faltar, guarda no aparelho e abre. */
  async preparar() {
    if (['baixando', 'abrindo', 'pronta', 'indisponivel'].includes(this.estado)) return;
    this.baixado = 0;
    const operario = this.ligar();
    this.mudar('baixando');
    try {
      const arquivos = {};
      for (const [nome, [arquivo, tamanho]] of Object.entries(ARQUIVOS)) arquivos[nome] = await this.pegar(arquivo, tamanho);
      if (this.operario !== operario) return; // trocou de voz no meio
      this.mudar('abrindo');
      operario.postMessage({ tipo: 'prepara', arquivos, conhecida: lembrado('atom_voz_boa') === GUARDADO }, Object.values(arquivos));
    } catch (e) {
      if (this.operario === operario) this.quebrou(e.message);
    }
  }

  async pegar(arquivo, tamanho) {
    const url = `/voz/${arquivo}`;
    const guardado = await globalThis.caches?.open(GUARDADO).catch(() => null);
    const antes = this.baixado;
    const salvo = await guardado?.match(url);
    if (salvo) {
      const dados = await salvo.arrayBuffer();
      if (dados.byteLength === tamanho) { this.baixado = antes + tamanho; return dados; }
    }
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${arquivo}: ${r.status}`);
    const dados = new Uint8Array(tamanho);
    const leitor = r.body.getReader();
    let n = 0, avisado = 0;
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      if (n + value.length > tamanho) throw new Error(`${arquivo}: tamanho errado`);
      dados.set(value, n);
      n += value.length;
      this.baixado = antes + n;
      if (n - avisado > 1e6) { avisado = n; this.aoMudar?.(this.estado); }
      if (this.estado !== 'baixando') { leitor.cancel(); throw new Error('parou de baixar'); }
    }
    if (n !== tamanho) throw new Error(`${arquivo}: chegou pela metade`);
    await guardado?.put(url, new Response(dados)).catch(() => {}); // sem espaço: usa agora e baixa de novo na próxima
    return dados.buffer;
  }

  ligar() {
    const operario = this.operario = new Worker('/voz/trabalho.js', { type: 'module' });
    operario.onmessage = ({ data }) => {
      if (data.tipo === 'pronta') { lembrar('atom_voz_boa', GUARDADO); this.mudar('pronta'); }
      else if (data.tipo === 'lenta') this.quebrou('placa lenta', 'indisponivel');
      else if (data.tipo === 'erro') this.quebrou(data.texto);
      else if (data.pedido === this.fala?.pedido) data.tipo === 'som' ? this.fala.chegou(data) : this.fala.falhou(data.texto);
    };
    operario.onerror = (e) => this.quebrou(e.message);
    return operario;
  }

  quebrou(motivo, estado = 'erro') {
    console.warn('Voz do Atom:', motivo);
    const { fala } = this;
    this.soltar();
    this.mudar(estado);
    fala?.falhou(motivo);
  }

  soltar() {
    this.operario?.terminate();
    this.operario = null;
  }

  /** Outra voz foi escolhida: para de baixar e devolve a memória. O que já está guardado fica. */
  fechar() {
    if (this.estado === 'indisponivel') return;
    this.fala?.parar();
    this.soltar();
    this.estado = 'vendo';
  }

  /**
   * Começa uma fala. As frases entram com `dizer`, na ordem, e `fim` avisa que acabou o texto.
   * `saida` = para onde vai o som. Avisos: aoComecar(), aoAcabar(), aoFalhar(jaTocou).
   */
  comecar(ctx, saida, { ritmo = RITMO_NORMAL, aoComecar, aoAcabar, aoFalhar }) {
    this.fala?.parar();
    const pedido = ++this.numero;
    const { operario } = this;
    operario.postMessage({ tipo: 'pedido', pedido });
    const tocando = new Set();
    let quando = 0, faltam = 0, fechou = false, viva = true, tocou = false;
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
        operario.postMessage({ tipo: 'dizer', pedido, texto: f, ritmo: ritmo / RITMO_NORMAL, versao: this.versao });
      }),
      fim: () => { fechou = true; acabar(); },
      parar: () => {
        if (!viva) return;
        viva = false;
        if (this.fala === fala) this.fala = null;
        operario.postMessage({ tipo: 'pedido', pedido: ++this.numero });
        tocando.forEach((f) => { f.onended = null; try { f.stop(); } catch (e) {} });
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
    return fala;
  }
}
