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
