import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nivelDoVault, pastaDeCima, paginaDaRoda, itemMaisPerto, naTela, lerMao, GestoFirme, comandoDeVoz, acharPeloNome, nomeSozinho,
  simOuNao, contarItens, luzDaCamera, ganhoParaLer, botaoPerto
} from '../public/js/gestos-logica.js';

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

test('toda nota aparece em alguma página da roda', () => {
  const itens = Array.from({ length: 20 }, (_, i) => ({ tipo: 'nota', nome: `n${i}` }));
  const vistos = new Set();
  for (let p = 0; p < 3; p++) {
    const pag = paginaDaRoda(itens, p, 8);
    assert.ok(pag.length <= 8);
    assert.equal(pag.at(-1).tipo, 'mais');
    pag.slice(0, -1).forEach((i) => vistos.add(i.nome));
  }
  assert.equal(vistos.size, 20);
  assert.deepEqual(paginaDaRoda(itens, 3, 8), paginaDaRoda(itens, 0, 8));
  assert.equal(paginaDaRoda(itens.slice(0, 8), 0, 8).length, 8);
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

function mao({ pinca = 1, aberta = false }) {
  const p = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8 }));
  [[5, 0.56], [9, 0.52], [13, 0.48], [17, 0.44]].forEach(([b, x]) => {
    p[b] = { x, y: 0.6 }; p[b + 1] = { x, y: 0.5 }; p[b + 2] = { x, y: 0.45 }; p[b + 3] = { x, y: aberta ? 0.38 : 0.62 };
  });
  p[4] = { x: p[8].x + pinca * 0.2, y: p[8].y };
  return p;
}

test('reconhece mão aberta e dedos juntos', () => {
  assert.equal(lerMao(mao({ aberta: true })).aberta, true);
  assert.equal(lerMao(mao({})).aberta, false);
  assert.ok(lerMao(mao({ pinca: 0.1 })).pinca < 0.28);
});

test('gesto vale uma vez, exige segurar e ignora mão que já chega fechada', () => {
  const g = new GestoFirme();
  const t = { pinca: 90, palma: 600 };
  const solta = lerMao(mao({}));
  const junta = lerMao(mao({ pinca: 0.1 }));
  const palma = lerMao(mao({ aberta: true }));
  const roda = (m, de, ate) => { let n = 0; for (let k = de; k <= ate; k += 50) if (g.passo(m, k, t).disparou) n++; return n; };
  assert.equal(roda(junta, 0, 1000), 0);
  assert.equal(roda(solta, 1050, 1100), 0);
  assert.equal(roda(junta, 1150, 3000), 1);
  assert.equal(roda(solta, 3050, 3100), 0);
  assert.equal(roda(palma, 3150, 3600), 0);
  assert.equal(roda(palma, 3650, 5000), 1);
  assert.equal(g.passo(null, 6000, t).ponto, null);
  assert.equal(roda(solta, 6050, 6100), 0);
  assert.equal(roda(junta, 6150, 6400), 1, 'mão que chega solta já pode juntar');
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

test('fechar os dedos não troca o que estava apontado', () => {
  const g = new GestoFirme();
  const t = { pinca: 90, palma: 600 };
  const passo = (y, pinca, k) => g.passo({ x: 0.5, y, pinca, aberta: false }, k, t);
  for (let k = 0; k <= 300; k += 50) passo(0.2, 1, k);
  [[0.24, 0.8], [0.29, 0.6], [0.34, 0.4], [0.38, 0.2]].forEach(([y, p], i) => passo(y, p, 350 + i * 50));
  const r = passo(0.38, 0.15, 600);
  assert.equal(r.disparou, 'pinca');
  assert.ok(Math.abs(r.mira.y - 0.2) < 0.02, `mira em ${r.mira.y}`);
  assert.ok(r.ponto.y > 0.33, 'o círculo continua seguindo o dedo');
  assert.ok(passo(0.6, 1, 700).mira.y > 0.4, 'soltou: a mira volta para o dedo');
});

test('só clareia o quadro quando falta luz', () => {
  assert.equal(ganhoParaLer(150), 1);
  assert.equal(ganhoParaLer(55), 2);
  assert.equal(ganhoParaLer(0), 6);
});
