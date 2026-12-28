// A página e o código combinam: nada procurado que não existe, nada que falte para abrir sem internet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const publico = new URL('../public/', import.meta.url);
const ler = (arquivo) => readFileSync(new URL(arquivo, publico), 'utf8');
const pagina = ler('index.html');
const ids = [...pagina.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
const scripts = readdirSync(new URL('js/', publico)).map((a) => `js/${a}`);
const estilos = readdirSync(new URL('css/', publico)).map((a) => `css/${a}`);

test('cada peça da página tem um nome só dela', () => {
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});

test('o código só procura peças que existem na página', () => {
  const faltam = scripts.flatMap((arquivo) => [...ler(arquivo).matchAll(/(?:\bel|getElementById)\(\s*'([\w-]+)'\s*\)/g)]
    .map((m) => m[1]).filter((id) => !ids.includes(id)).map((id) => `${arquivo}: ${id}`));
  assert.deepEqual(faltam, []);
});

test('todo ícone usado existe', () => {
  const usados = new Set([pagina, ...scripts.map(ler)].flatMap((t) => [...t.matchAll(/#(i-[a-z]+(?:-[a-z]+)*)["'`\\]/g)].map((m) => m[1])));
  assert.ok(usados.size > 30);
  assert.deepEqual([...usados].filter((i) => !ids.includes(i)), []);
});

test('para abrir sem internet, tudo o que a página usa fica guardado', () => {
  const guardados = [...ler('sw.js').match(/STATIC_ASSETS = \[([\s\S]*?)\]/)[1].matchAll(/'\/([^']*)'/g)].map((m) => m[1]);
  assert.deepEqual([...scripts, ...estilos].filter((a) => !guardados.includes(a)), []);
  assert.deepEqual(guardados.filter((a) => a && !existsSync(new URL(a, publico))), [], 'um arquivo que não existe impede guardar os outros');
});
