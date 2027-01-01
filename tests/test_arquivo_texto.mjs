/** Leitura dos arquivos salvos (rodar: node --test tests/test_arquivo_texto.mjs). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { comecoDoArquivo, dataPorExtenso, lerArquivo, quandoFoi } from '../public/js/arquivo-texto.js';

const NOVO = `---
title: "Sono \\"leve\\" e profundo"
date: "25/12/2026 04:10:00"
query: "sono"
tags: [Pesquisa Geral, Atom]
---

# Sono "leve" e profundo

O **ciclo** tem quatro fases.
`;

const ANTIGO = `---
title: "Resumo sobre o sono"
date: "25/12/2026 04:10:00"
query: "sono"
tags: [Pesquisa Geral, Atom]
system: "Atom"
author: "A.T.O.M. por Rubens Mota"
---

# Resumo sobre o sono

| Metadado | Informação |
| :--- | :--- |
| **Data de Geração** | 25/12/2026 às 04:10:00 |
| **Mecanismo** | Atom (LLM Híbrido + Web + arXiv) |

---

## 📋 Resumo Executivo
O ciclo do sono tem quatro fases.

| Fase | Duração |
| :--- | :--- |
| N3 | 20 min |

---
*Documento gerado automaticamente pelo Atom.*
`;

test('a leitura começa no assunto, sem os dados técnicos', () => {
  assert.deepEqual(lerArquivo(NOVO), { titulo: 'Sono "leve" e profundo', data: '25/12/2026 04:10:00', texto: 'O **ciclo** tem quatro fases.' });
});

test('arquivo antigo perde a tabela de metadados e o rodapé, mas não as tabelas do texto', () => {
  const { titulo, texto } = lerArquivo(ANTIGO);
  assert.equal(titulo, 'Resumo sobre o sono');
  assert.ok(texto.startsWith('O ciclo do sono tem quatro fases.'), texto);
  assert.ok(texto.includes('| N3 | 20 min |'));
  assert.ok(!/Metadado|Resumo Executivo|gerado automaticamente|Mecanismo/.test(texto));
});

test('título sem emoji; sem título, vale o das propriedades ou o nome do arquivo', () => {
  assert.equal(lerArquivo('# 📋 Relatório do Foco\n\nok').titulo, 'Relatório do Foco');
  assert.equal(lerArquivo('---\ntitle: "Só nas propriedades"\n---\ntexto').titulo, 'Só nas propriedades');
  assert.equal(lerArquivo('texto solto', '2026-12-25_04-10-00_Meu_resumo.md').titulo, 'Meu resumo');
});

test('arquivo comum, sem nada para tirar, fica como está', () => {
  assert.equal(lerArquivo('## Um\n\n---\n\nDois').texto, '## Um\n\n---\n\nDois');
  assert.equal(lerArquivo('').texto, '');
});

test('começo do texto para a lista, sem marcas nem dados técnicos', () => {
  assert.equal(comecoDoArquivo(ANTIGO), 'O ciclo do sono tem quatro fases. Fase Duração N3 20 min');
  assert.equal(comecoDoArquivo('- **um** [link](http://a.b)\n- dois'), 'um link dois');
  const longo = comecoDoArquivo('palavra '.repeat(60), 40);
  assert.ok(longo.length <= 41 && longo.endsWith('palavra…'), longo);
});

test('data por extenso, da gravação ou do navegador', () => {
  const ano = new Date().getFullYear();
  assert.match(dataPorExtenso(`25/12/${ano} 04:10:00`), /^25 de dezembro.*04:10$/);
  assert.match(dataPorExtenso(new Date(ano, 2, 1, 9, 5).getTime()), /^1 de março.*09:05$/);
  assert.match(dataPorExtenso('25/12/2020 04:10:00'), /2020/);
  assert.match(dataPorExtenso(`25/12/${ano} 04:10:00`, true), /^25\/12,? 04:10$/); // na lista de arquivos
  assert.equal(dataPorExtenso(''), '');
});

test('nas listas, a data é dita como a gente fala', () => {
  const agora = new Date(2027, 0, 1, 0, 30);
  assert.equal(quandoFoi(new Date(2027, 0, 1, 0, 10).getTime(), agora), 'Hoje, 00:10');
  assert.equal(quandoFoi('31/12/2026 21:30', agora), 'Ontem, 21:30');
  assert.equal(quandoFoi('23/12/2026', agora), '23 de dezembro'); // virou o ano, mas é recente
  assert.equal(quandoFoi('23/12/2025', agora), '23 de dezembro de 2025');
  assert.equal(quandoFoi(new Date(2027, 0, 1).getTime(), new Date(2027, 2, 1)), '1 de janeiro');
  assert.equal(quandoFoi('', agora), '');
  assert.equal(quandoFoi(undefined, agora), '');
});
