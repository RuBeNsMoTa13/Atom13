import test from 'node:test';
import assert from 'node:assert/strict';
import {
  falaDoVault, palavrasChave, procurarPorNome, acharNota, vaultsPrimeiro, obsidianParaMarkdown, emFrases
} from '../public/js/vault-texto.js';

const NOTAS = ['Estudos/Python/Funções.md', 'Estudos/Redes.md', 'Diário/2026-12-24.md', 'Python.md'];

test('reconhece quando a pessoa fala das notas dela', () => {
  ['o que tem nas minhas notas sobre redes?', 'procura no meu Vault', 'olha no obsidian', 'nas anotações de ontem']
    .forEach((t) => assert.ok(falaDoVault(t), t));
  ['qual a média das notas da turma?', 'notas fiscais', 'oi, tudo bem?'].forEach((t) => assert.ok(!falaDoVault(t), t));
});

test('tira as palavras vazias da busca', () => {
  assert.deepEqual(palavrasChave('Procura nas minhas notas sobre funções em Python'), ['funções', 'Python']);
});

test('procura por nome sem ligar para acento, nome vale mais que pasta', () => {
  assert.deepEqual(procurarPorNome(NOTAS, ['python']), ['Python.md', 'Estudos/Python/Funções.md']);
  assert.deepEqual(procurarPorNome(NOTAS, ['funcoes']), ['Estudos/Python/Funções.md']);
});

test('mostra primeiro os repositórios com cara de vault', () => {
  const repos = ['ana/app', 'ana/Obsidian-Pessoal', 'ana/site'].map((name) => ({ name }));
  assert.deepEqual(vaultsPrimeiro(repos).map((r) => r.name), ['ana/Obsidian-Pessoal', 'ana/app', 'ana/site']);
});

test('segue links do Obsidian', () => {
  assert.equal(acharNota(NOTAS, 'Funções#Lambda'), 'Estudos/Python/Funções.md');
  assert.equal(acharNota(NOTAS, 'Estudos/Redes'), 'Estudos/Redes.md');
  assert.equal(acharNota(NOTAS, 'Não existe'), null);
});

test('converte a sintaxe do Obsidian e preserva código', () => {
  const md = obsidianParaMarkdown('---\ntags: x\n---\n> [!tip] Dica\n> ver [[Redes|a nota]] ==já== %%oculto%%![[foto.png]]\n`[[x]]`');
  assert.ok(!md.includes('tags') && !md.includes('oculto') && !md.includes('foto'));
  assert.ok(md.includes('**Dica**') && md.includes('[a nota](#nota:Redes)') && md.includes('**já**') && md.includes('`[[x]]`'));
});

test('divide falas longas sem perder texto', () => {
  const texto = 'Uma frase curta. ' + 'palavra '.repeat(80) + '. Fim';
  const partes = emFrases(texto);
  assert.ok(partes.every((p) => p.length <= 221));
  assert.equal(partes.join(' ').replace(/\s+/g, ' '), texto.replace(/\s+/g, ' '));
});

test('leitura pula ligações e assinaturas, mas fala o conteúdo', async () => {
  const { secaoMuda, tituloDeQuadro, limparFala } = await import('../public/js/vault-texto.js');
  ['Ligações', '🔗 Relacionados', 'Peças usadas', 'O que eu errei • Hermes • 2026-10-28', 'Ver também:'].forEach((t) => assert.ok(secaoMuda(t), t));
  ['Como funciona', 'Fontes de energia renovável'].forEach((t) => assert.equal(secaoMuda(t), false, t));
  assert.equal(tituloDeQuadro('Explicação da IA • Hermes • 2026-10-28'), '');
  assert.equal(tituloDeQuadro('Analogia • Claude • 2026-10-28'), 'Analogia');
  assert.equal(tituloDeQuadro('Claude • 2026-10-28'), '');
  assert.equal(tituloDeQuadro('O que é?'), 'O que é?');
  assert.equal(limparFala('🤖 Abra o `.env` → veja https://x.com/a !'), 'Abra o `.env`, veja link!');
});

test('trecho encaixado de outra nota', async () => {
  const { encaixes, pedacoDaNota } = await import('../public/js/vault-texto.js');
  assert.deepEqual(encaixes('a ![[React#^o-que-e]] b ![[foto.png]] ![[DOM]]').map((e) => [e.nota, e.parte]), [['React', '^o-que-e'], ['DOM', '']]);
  const nota = '---\na: 1\n---\nOi\n\n> [!ia] X\n> É uma biblioteca.\n\n^o-que-e\n\n## Uso\nTelas.\n### Mais\nx\n## Fim\ny';
  assert.equal(pedacoDaNota(nota, '^o-que-e'), '> [!ia] X\n> É uma biblioteca.');
  assert.equal(pedacoDaNota(nota, 'Uso'), 'Telas.\n### Mais\nx');
  assert.equal(pedacoDaNota('Frase boa. ^id1\n\nz', '^id1'), 'Frase boa.');
  assert.equal(pedacoDaNota(nota, '^nada'), '');
});
