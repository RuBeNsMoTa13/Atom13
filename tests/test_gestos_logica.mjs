import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nivelDoVault, nivelComManual, pastaDeCima, itemMaisPerto, naTela, lerMao, GestoFirme, Contagem, comandoDeVoz, acharPeloNome, nomeSozinho,
  simOuNao, contarItens, luzDaCamera, luzDaImagem, ganhoParaLer, SENSIBILIDADES, FIRMEZAS, MaoFirme, botaoPerto
} from '../public/js/gestos-logica.js';
import { MANUAL, PASTA_DO_MANUAL, NOTAS_DE_EXEMPLO } from '../public/js/gestos-exemplo.js';

const VAULT = ['Estudos/Redes.md', 'Estudos/Python/Listas.md', 'Estudos/Python/Funções.md', 'Estudos/Lógica.md'];

test('pasta única abre sozinha e voltar respeita isso', () => {
  const n = nivelDoVault(VAULT);
  assert.equal(n.pasta, 'Estudos');
  assert.deepEqual(n.itens.map((i) => [i.tipo, i.nome, i.total]), [['pasta', 'Python', 2], ['nota', 'Redes', undefined], ['nota', 'Lógica', undefined]]);
  assert.equal(pastaDeCima(VAULT, 'Estudos'), null);
  assert.equal(pastaDeCima(VAULT, 'Estudos/Python'), 'Estudos');
  assert.equal(pastaDeCima([...VAULT, 'Solta.md'], 'Estudos'), '');
});

test('MOC, modelos e regras de IA não entram na roda', () => {
  const { itens } = nivelDoVault(['00 - MOC Estudos.md', 'CLAUDE.md', 'Templates/Nota.md', 'Redes.md', 'Mocha.md']);
  assert.deepEqual(itens.map((i) => i.nome), ['Redes', 'Mocha']);
});

test('escolha não fica pulando entre dois itens', () => {
  const c = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  assert.equal(itemMaisPerto(c, { x: 54, y: 0 }, 0, 100), 0);
  assert.equal(itemMaisPerto(c, { x: 80, y: 0 }, 0, 100), 1);
  assert.equal(itemMaisPerto(c, { x: 500, y: 0 }, 0, 100), -1);
});

test('posição da mão é espelhada e segue o corte da imagem', () => {
  const v = { w: 1280, h: 720 };
  assert.deepEqual(naTela({ x: 0.5, y: 0.5 }, v, { w: 390, h: 844 }), { x: 195, y: 422 });
  assert.deepEqual(naTela({ x: 0, y: 0 }, v, v), { x: 1280, y: 0 });
});

function mao({ pinca = 1, aberta = false, fechada = false }) {
  const p = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8 }));
  [[5, 0.56], [9, 0.52], [13, 0.48], [17, 0.44]].forEach(([b, x]) => {
    p[b] = { x, y: 0.6 }; p[b + 1] = { x, y: 0.5 }; p[b + 2] = { x, y: 0.45 }; p[b + 3] = { x, y: aberta ? 0.38 : 0.62 };
  });
  if (!fechada) p[8] = { x: 0.56, y: 0.38 };
  p[4] = { x: p[8].x + pinca * 0.2, y: p[8].y };
  return p;
}

test('reconhece mão aberta e dedos juntos', () => {
  assert.equal(lerMao(mao({ aberta: true })).aberta, true);
  assert.equal(lerMao(mao({})).aberta, false);
  assert.ok(lerMao(mao({ pinca: 0.1 })).pinca < 0.28);
});

test('só atende quem chama pelo nome', () => {
  const a = (f, o) => comandoDeVoz(f, o);
  assert.equal(a('pausa'), null);
  assert.equal(a('bora fazer mais uma série'), null);
  assert.deepEqual(a('Atom, pausa.'), { acao: 'pausar' });
  assert.deepEqual(a('Átomo próxima'), { acao: 'proxima' });
  assert.deepEqual(a('Atom'), { acao: 'chamou' });
  assert.deepEqual(a('pausa', { chamado: true }), { acao: 'pausar' });
  assert.deepEqual(a('você viu o jogo Atom lê pra mim'), { acao: 'continuar' });
  assert.deepEqual(a('Atom, abre redes e lê pra mim'), { acao: 'abrir', alvo: 'redes', ler: true });
  assert.deepEqual(a('Atom, abre redes'), { acao: 'abrir', alvo: 'redes' });
  assert.equal(a('Atom, lê a nota redes').ler, true);
  assert.deepEqual(a('Atom, o que é função?'), { acao: 'perguntar', texto: 'o que é função?' });
  assert.equal(a('átomo', { lendoAgora: 'O átomo tem um núcleo.' }), null, 'não obedece à própria voz');
});

test('acha pelo nome na roda e depois no vault todo', () => {
  const { itens } = nivelDoVault(VAULT);
  assert.equal(acharPeloNome(itens, VAULT, 'python').tipo, 'pasta');
  assert.equal(acharPeloNome(itens, VAULT, 'funcoes').caminho, 'Estudos/Python/Funções.md');
  assert.equal(acharPeloNome(itens, VAULT, 'culinária'), null);
});

test('falar só o nome da nota já abre', () => {
  const nomes = ['IA', 'Embedding', 'CNN (Rede neural convolucional)', 'LangGraph', 'Nó (LangGraph)', 'Compilador e Interpretador', 'JavaScript'];
  const itens = nomes.map((nome) => ({ tipo: 'nota', nome, caminho: `${nome}.md` }));
  const so = (f) => nomeSozinho(itens, f)?.nome;
  assert.equal(so('Embedding.'), 'Embedding');
  assert.equal(so('embeding'), 'Embedding', 'uma letra errada');
  assert.equal(so('java script'), 'JavaScript');
  assert.equal(so('CNN'), 'CNN (Rede neural convolucional)');
  assert.equal(so('langgraph'), 'LangGraph');
  assert.equal(so('compilador e interpretador'), 'Compilador e Interpretador');
  for (const f of ['bora treinar', 'compilador', 'a ia vai acabar com tudo', 'mia', 'rede', 'embedding é difícil']) assert.equal(so(f), undefined, f);
});

test('com "Atom", nome abre e pergunta continua pergunta', () => {
  const paths = ['Estudos/IA/Embedding.md', 'Estudos/IA/Busca semântica.md', 'Estudos/IA/IA.md', 'Estudos/Web/Padrões de Resiliência de APIs.md', 'Estudos/00 - MOC Estudos.md'];
  const abre = (f) => acharPeloNome([], paths, f, { minimo: 0.5 })?.caminho;
  assert.equal(abre('Embedding'), 'Estudos/IA/Embedding.md');
  assert.equal(abre('busca'), 'Estudos/IA/Busca semântica.md');
  assert.equal(abre('padrões de resiliência'), 'Estudos/Web/Padrões de Resiliência de APIs.md');
  assert.equal(abre('web'), 'Estudos/Web');
  for (const f of ['o que é embedding', 'explica a busca semântica', 'por que isso importa', 'e a ia faz o quê']) assert.equal(abre(f), undefined, f);
});

test('confirmação aceita sim, não e "não, é a outra"', () => {
  for (const f of ['Sim.', 'isso mesmo', 'pode abrir', 'Atom, sim', 'é essa']) assert.deepEqual(simOuNao(f), { sim: true }, f);
  assert.deepEqual(simOuNao('Não'), { sim: false, outra: '' });
  assert.deepEqual(simOuNao('não, é a busca semântica'), { sim: false, outra: 'busca semantica' });
  for (const f of ['sim eu vi o jogo', 'bora', 'acho que não', 'embedding']) assert.equal(simOuNao(f), null, f);
});

test('nota e pasta com o mesmo nome, e nota já recusada', () => {
  const paths = ['Estudos/Git/Git.md', 'Estudos/Git/Git avançado.md', 'Estudos/Redes.md'];
  assert.equal(comandoDeVoz('Atom, abre a pasta git').tipo, 'pasta');
  assert.equal(acharPeloNome([], paths, 'git', { tipo: 'pasta' }).caminho, 'Estudos/Git');
  assert.equal(acharPeloNome([], paths, 'git', { tipo: 'nota' }).caminho, 'Estudos/Git/Git.md');
  assert.equal(acharPeloNome([], paths, 'git', { tipo: 'nota', fora: ['Estudos/Git/Git.md'] }).caminho, 'Estudos/Git/Git avançado.md');
  assert.equal(contarItens(nivelDoVault(paths).itens), '1 pasta e 1 nota');
  assert.equal(contarItens(nivelDoVault(paths, 'Estudos/Git').itens), '2 notas');
});

test('webcam escura clareia, clara escurece, com limite', () => {
  assert.ok(luzDaCamera(20) > 2);
  assert.ok(luzDaCamera(150) < 0.7);
  assert.equal(luzDaCamera(0), 2.4);
  assert.equal(luzDaCamera(255), 0.55);
});

test('botão apontado aceita um pouco fora da borda', () => {
  const caixas = [{ x: 100, y: 0, w: 100, h: 50 }, { x: 100, y: 70, w: 100, h: 50 }];
  assert.equal(botaoPerto(caixas, { x: 150, y: 20 }, 36), 0);
  assert.equal(botaoPerto(caixas, { x: 90, y: 100 }, 36), 1);
  assert.equal(botaoPerto(caixas, { x: 10, y: 100 }, 36), -1);
  assert.equal(botaoPerto(caixas, { x: 900, y: 900 }, Infinity), 1);
});

test('só clareia o quadro quando falta luz', () => {
  assert.equal(ganhoParaLer(150), 1);
  assert.equal(ganhoParaLer(55), 2);
  assert.equal(ganhoParaLer(0), 6);
  assert.ok(ganhoParaLer(55, SENSIBILIDADES[5].brilho) > ganhoParaLer(55));
});

test('mão parada para de tremer e mão andando não fica para trás', () => {
  const treme = (nivel) => {
    const f = new MaoFirme(FIRMEZAS[nivel]);
    let pior = 0;
    for (let k = 0; k < 60; k++) {
      const x = f.passo([{ x: 0.5 + (k % 2 ? 0.01 : -0.01), y: 0.5 }], k * 50)[0].x;
      if (k > 20) pior = Math.max(pior, Math.abs(x - 0.5));
    }
    return pior;
  };
  assert.ok(treme(3) < 0.006, `tremor ${treme(3)}`);
  assert.ok(treme(5) < treme(3) && treme(3) < treme(1));
  const f = new MaoFirme(FIRMEZAS[3]);
  let r;
  for (let k = 0; k <= 10; k++) r = f.passo([{ x: 0.2 + k * 0.05, y: 0.5 }], k * 50)[0].x;
  assert.ok(0.7 - r < 0.05, `atraso ${0.7 - r}`);
  assert.equal(f.passo(null, 600), null);
});

test('só o indicador esticado conta como apontar', () => {
  assert.equal(lerMao(mao({})).aponta, true);
  assert.equal(lerMao(mao({ fechada: true })).aponta, false);
  assert.equal(lerMao(mao({ aberta: true })).aponta, false);
});

test('mão aberta pausa uma vez; soltar a pinça não pausa', () => {
  const g = new GestoFirme();
  const [aponta, pinca, palma] = [{}, { pinca: 0.1 }, { aberta: true }].map((m) => lerMao(mao(m)));
  const pausas = (m, de, ate) => { let n = 0; for (let k = de; k <= ate; k += 50) if (g.passo(m, k, 600).pausou) n++; return n; };
  assert.equal(pausas(palma, 0, 1000), 0, 'já chegou aberta');
  pausas(aponta, 1050, 1500);
  assert.equal(pausas(palma, 1550, 3000), 1);
  pausas(aponta, 3050, 3500);
  assert.equal(g.passo(pinca, 3550, 600).gesto, null, 'encostada rápida não é pinça');
  pausas(pinca, 3600, 3900);
  assert.equal(g.gesto, 'pinca');
  assert.equal(pausas(palma, 3950, 5500), 0);
});

/** Passa o tempo de `de` a `ate` com o mesmo gesto e devolve quantos cliques saíram. */
function segura(c, de, ate, alvo, { gesto = 'aponta', x = 0.5 } = {}) {
  let n = 0;
  for (let k = de; k <= ate; k += 50) { c.ver(gesto, { x, y: 0.5 }, k); if (c.contar(alvo).clicou) n++; }
  return n;
}

test('clica com um segundo no mesmo alvo e só de novo depois de tirar o dedo dali', () => {
  const c = new Contagem();
  assert.equal(segura(c, 0, 950, 'a'), 0);
  assert.equal(segura(c, 1000, 1050, 'a'), 1);
  assert.equal(segura(c, 1100, 5000, 'b'), 0, 'a tela mudou debaixo do dedo parado');
  assert.equal(segura(c, 5050, 6200, 'b', { x: 0.7 }), 1);
});

test('trocar de alvo, sair ou relaxar a mão zera a contagem', () => {
  const c = new Contagem();
  segura(c, 0, 800, 'a');
  assert.equal(segura(c, 850, 1700, 'b'), 0);
  assert.equal(segura(c, 1750, 1800, null), 0);
  assert.equal(segura(c, 1850, 2700, 'b'), 0);
  assert.equal(segura(c, 2750, 6000, 'b', { gesto: 'palma' }), 0);
  assert.equal(segura(c, 6050, 6900, 'b'), 0);
});

test('piscada curta da câmera não zera a contagem', () => {
  const c = new Contagem();
  segura(c, 0, 500, 'a');
  segura(c, 550, 700, 'a', { gesto: null });
  assert.equal(segura(c, 750, 1000, 'a'), 1);
});

test('pinça não clica e a contagem só volta meio segundo depois de soltar', () => {
  const c = new Contagem();
  segura(c, 0, 900, 'a');
  assert.equal(segura(c, 950, 4000, 'a', { gesto: 'pinca' }), 0);
  assert.equal(segura(c, 4050, 5400, 'a'), 0);
  assert.equal(segura(c, 5450, 5600, 'a'), 1);
});

test('luz da imagem: automática segue o ambiente; escolhida fica fixa', () => {
  assert.equal(luzDaImagem('auto', 20), luzDaCamera(20));
  assert.equal(luzDaImagem(3, 20), 1);
  assert.equal(luzDaImagem(3, 200), 1);
  assert.ok(luzDaImagem(1, 20) < 1 && luzDaImagem(5, 200) > 2);
});

test('o manual fica sempre em primeiro, com qualquer lista de notas', () => {
  const manual = { pasta: PASTA_DO_MANUAL, notas: Object.keys(MANUAL) };
  [VAULT, ['Solta.md'], [], Object.keys(NOTAS_DE_EXEMPLO)].forEach((notas) => {
    const { itens } = nivelComManual(notas, '', manual);
    assert.equal(itens[0].caminho, PASTA_DO_MANUAL);
    assert.equal(contarItens(itens), contarItens(nivelDoVault(notas).itens), 'não entra na conta das notas da pessoa');
    assert.notEqual(pastaDeCima(notas, PASTA_DO_MANUAL), null, 'dá para voltar do manual');
  });
  assert.ok(!nivelComManual(VAULT, 'Estudos/Python', manual).itens.some((i) => i.manual), 'só no começo da lista');
  assert.deepEqual(nivelComManual(VAULT, PASTA_DO_MANUAL, manual).itens.map((i) => i.nome), ['Gestos com a mão', 'Comandos de voz']);
});

test('todo comando ensinado no manual funciona', () => {
  const frases = [...MANUAL['Manual do Atom/Comandos de voz.md'].matchAll(/“(Atom, [^”]+)”/g)].map((m) => m[1]);
  const acoes = frases.map((f) => comandoDeVoz(f)?.acao);
  assert.deepEqual(acoes, ['abrir', 'abrir', 'mais', 'continuar', 'pausar', 'continuar', 'pular', 'repetir', 'proxima', 'anterior', 'voltar', 'manual', 'sair', 'comecar', 'terminar']);
  ['Atom, abre o manual', 'Atom, ajuda'].forEach((f) => assert.equal(comandoDeVoz(f).acao, 'manual', f));
  assert.equal(comandoDeVoz('Atom, abre a nota manual do carro').acao, 'abrir');
});
