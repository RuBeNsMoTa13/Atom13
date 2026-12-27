// Gera a voz do Atom fora da tela principal, para nada travar. Recebe frases e devolve o som em pedaços.
import * as ort from './ort.js';
import criaSons from './sons.js';
import criaFonemas from './fonemas.js'; // só para a versão anterior da voz
import { emCodigos, paraLer } from './leitura.js';

const PASSO = 256, JANELA = 128, BORDA = 12; // cada pedaço tem cerca de 1,2 segundo; a borda evita estalo na emenda
let leitura, gerador, programaDeSons, anterior, pedidoAtual = 0, abriu;
let fila = new Promise((r) => { abriu = r; }); // o que pedirem enquanto ela abre espera aqui e sai assim que der

async function prepara({ fala, som, ort: motor, sons, fonemas, dados }, conhecida) {
  anterior = { fonemas, dados };
  programaDeSons = await criaSons({ wasmBinary: sons });
  if (programaDeSons.ccall('comecar', 'number', [], [])) throw new Error('o programa de sons não abriu');
  ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error'; ort.env.wasm.wasmBinary = motor;
  leitura = await ort.InferenceSession.create(new Uint8Array(fala), { executionProviders: ['wasm'] });
  gerador = await ort.InferenceSession.create(new Uint8Array(som), { executionProviders: ['webgpu'] });
  for await (const _ of falar('Oi.', 1)); // a primeira frase da conversa não pode pagar pelo aquecimento
  if (!conhecida) { // na primeira vez neste aparelho, vê se a placa dá conta
    const inicio = performance.now();
    await gera(new Float32Array(192 * JANELA));
    if (performance.now() - inicio > 900) return postMessage({ tipo: 'lenta' });
  }
  postMessage({ tipo: 'pronta' });
  abriu();
}

/** Transforma o texto nos códigos de som que a voz entende. */
function codigos(texto) {
  return emCodigos(programaDeSons.ccall('sons', 'string', ['string'], [paraLer(texto)]));
}

/** Como era antes de 27/12/2026, para comparar: outro programa de sons. */
async function codigosDeAntes(texto) {
  let ids;
  const m = await criaFonemas({
    wasmBinary: anterior.fonemas, getPreloadedPackage: () => anterior.dados, locateFile: (nome) => new URL(nome, import.meta.url).href,
    print: (linha) => { ids = JSON.parse(linha).phoneme_ids; }, printErr: () => {}
  });
  m.callMain(['-l', 'pt-br', '--input', JSON.stringify([{ text: texto }]), '--espeak_data', '/espeak-ng-data']);
  if (!ids) throw new Error('não consegui ler este texto');
  return ids;
}

async function gera(z) {
  const r = await gerador.run({ z: new ort.Tensor('float32', z, [1, 192, JANELA]) });
  return Object.values(r)[0].data;
}

async function* falar(texto, ritmo, versao) {
  const deAntes = versao === 'anterior';
  const ids = deAntes ? await codigosDeAntes(texto) : codigos(texto);
  // variação do timbre, duração e variação do ritmo: com mais variação que isto, ela troca mais palavras
  const r = await leitura.run({
    input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(ids.length)), [1]),
    scales: new ort.Tensor('float32', Float32Array.of(deAntes ? 0.5 : 0.33, 1.1 / ritmo, deAntes ? 0.5 : 0.3), [3])
  });
  const z = Object.values(r)[0], total = z.dims[2];
  for (let i = 0; i < total;) {
    const antes = i ? BORDA : 0, de = i - antes, ultimo = total - de <= JANELA, ate = ultimo ? total : de + JANELA - BORDA;
    const pedaco = new Float32Array(192 * JANELA);
    for (let c = 0; c < 192; c++) pedaco.set(z.data.subarray(c * total + de, c * total + Math.min(total, de + JANELA)), c * JANELA);
    const som = await gera(pedaco);
    yield { som: Float32Array.from(som.subarray(antes * PASSO, (ate - de) * PASSO)), ultimo };
    i = ate;
  }
}

async function dizer({ pedido, texto, ritmo, versao }) {
  if (pedido !== pedidoAtual) return;
  try {
    for await (const { som, ultimo } of falar(texto, ritmo, versao)) {
      await new Promise((r) => setTimeout(r)); // deixa o "parar" chegar
      if (pedido !== pedidoAtual) return;
      postMessage({ tipo: 'som', pedido, som, ultimo }, [som.buffer]);
    }
  } catch (e) { postMessage({ tipo: 'falhou', pedido, texto: String(e?.message || e).slice(0, 200) }); }
}

onmessage = ({ data }) => {
  if (data.tipo === 'pedido') pedidoAtual = data.pedido; // fala nova ou parar: o que era da anterior não vale mais
  else if (data.tipo === 'dizer') fila = fila.then(() => dizer(data));
  else prepara(data.arquivos, data.conhecida).catch((e) => postMessage({ tipo: 'erro', texto: String(e?.message || e).slice(0, 200) }));
};
